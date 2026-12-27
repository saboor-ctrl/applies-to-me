/**
 * All reads and writes of saved data go through this file.
 * Everything stays on this device and nothing is synced. The profile, settings
 * and history are kept until deleted. Answers for one page are kept in memory
 * by Chrome and disappear when it closes. No page text is ever written.
 */
import { DEFAULT_SETTINGS, EMPTY_PROFILE, STORAGE_KEYS } from './constants.js';
import { applyAnswer } from './questions.js';

export async function getProfile() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.PROFILE);
  return tidyProfile(stored[STORAGE_KEYS.PROFILE]);
}

/** Fits a profile saved by any version to the current fields. Null when there is none. */
export function tidyProfile(profile) {
  if (!profile) return null;
  const known = Object.keys(EMPTY_PROFILE).map((key) => [key, profile[key] ?? EMPTY_PROFILE[key]]);
  // Version 3.0 kept certifications apart from skills.
  return { ...Object.fromEntries(known), skills: [...new Set([...(profile.skills ?? []), ...(profile.certifications ?? [])])] };
}

export async function saveProfile(profile) {
  await chrome.storage.local.set({ [STORAGE_KEYS.PROFILE]: profile });
}

export async function deleteProfile() {
  await chrome.storage.local.remove(STORAGE_KEYS.PROFILE);
}

export async function getSettings() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored[STORAGE_KEYS.SETTINGS] };
}

export async function saveSettings(changes) {
  const settings = { ...(await getSettings()), ...changes };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
  return settings;
}

// ---------------------------------------------------------------- History
// Off by default. An entry holds a title, address, date and counts, never page text.

const HISTORY_LIMIT = 200;

export async function getHistory() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.HISTORY);
  return stored[STORAGE_KEYS.HISTORY] ?? [];
}

/** Adds a page, or moves it to the top with its new counts. Newest first. */
export async function addHistoryEntry(entry) {
  const others = (await getHistory()).filter((item) => item.url !== entry.url);
  await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: [entry, ...others].slice(0, HISTORY_LIMIT) });
}

export async function removeHistoryEntry(url) {
  const others = (await getHistory()).filter((item) => item.url !== url);
  await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: others });
}

export async function clearHistory() {
  await chrome.storage.local.remove(STORAGE_KEYS.HISTORY);
}

// ------------------------------------------------------------- AI API key

export async function getAiKey() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.AI_KEY);
  return stored[STORAGE_KEYS.AI_KEY] ?? '';
}

export async function saveAiKey(key) {
  await chrome.storage.local.set({ [STORAGE_KEYS.AI_KEY]: key });
}

export async function deleteAiKey() {
  await chrome.storage.local.remove(STORAGE_KEYS.AI_KEY);
}

// ------------------------------------------- Answers given while on a page

/** One page, whatever part of it is showing. */
const pageKey = (url) => url.split('#')[0];

async function readPages() {
  return (await chrome.storage.session.get(STORAGE_KEYS.PAGE_ANSWERS))[STORAGE_KEYS.PAGE_ANSWERS] ?? {};
}

/**
 * `decided` is false until the user has said yes or no to saving the answer.
 * @returns {Promise<{answers: {id: string, value: *, decided: boolean}[], skipped: boolean, answeredElsewhere: string[]}>}
 */
export async function getPageAnswers(url) {
  const { [pageKey(url)]: page, ...others } = await readPages();
  return {
    answers: page?.answers ?? [], skipped: page?.skipped ?? false,
    answeredElsewhere: Object.values(others).flatMap(({ answers }) => answers.map(({ id }) => id)),
  };
}

async function updatePage(url, change) {
  const pages = await readPages();
  const page = pages[pageKey(url)] ?? { answers: [], skipped: false };
  await chrome.storage.session.set({ [STORAGE_KEYS.PAGE_ANSWERS]: { ...pages, [pageKey(url)]: { ...page, ...change(page) } } });
}

/** Uses an answer on this page. It is not saved to the profile. */
export function answerForPage(url, id, value) {
  return updatePage(url, ({ answers }) => ({ answers: [...answers.filter((item) => item.id !== id), { id, value, decided: false }] }));
}

/** Records the user's yes or no to saving an answer. Only a yes changes the profile. */
export async function decideSaving(url, { id, value }, save) {
  if (save) await saveProfile(applyAnswer((await getProfile()) ?? { ...EMPTY_PROFILE }, id, value));
  await updatePage(url, ({ answers }) => ({ answers: answers.map((item) => (item.id === id ? { ...item, decided: true } : item)) }));
}

/** No more questions on this page. */
export function skipQuestions(url) {
  return updatePage(url, () => ({ skipped: true }));
}
