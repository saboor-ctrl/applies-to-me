/**
 * Background worker. It is the only place where page text meets the profile.
 *
 * Content scripts send page text here, and only results go back. They never
 * receive the profile itself. Page text is used in memory and never stored.
 * The one exception to staying on the device is the optional AI step, which
 * sends unclear sentences when the user asks for it. See scripts/aiInterpreter.js.
 */
import { AiError, MAX_STATEMENTS, interpretRequirements } from '../scripts/aiInterpreter.js';
import { assessRequirements, statementKey, structureBlocks } from '../scripts/analyzer.js';
import { EMPTY_PROFILE, MESSAGES, STORAGE_KEYS } from '../utils/constants.js';
import { summarize } from '../utils/helpers.js';
import { applyAnswer, isAnswered } from '../utils/questions.js';
import { addHistoryEntry, getAiKey, getPageAnswers, getProfile, getSettings, saveProfile } from '../utils/storage.js';

/** Load order matters: content.js uses the files before it. */
const CONTENT_FILES = ['scripts/pageExtractor.js', 'scripts/highlighter.js', 'content/toolbar.js', 'content/pageObserver.js', 'content/content.js'];

// Keep saved data readable by the extension's own pages only, not by content scripts.
const storageReady = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.runtime.onInstalled.addListener(({ reason }) => {
  // Drops fields that an earlier version saved and this one doesn't use.
  if (reason === 'update') getProfile().then((profile) => profile && saveProfile(profile));
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('profile/profile.html?welcome=1') });
});

async function analyzeTab(tabId) {
  await storageReady;
  // Running the files again on an analyzed page starts a fresh analysis.
  await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
}

/**
 * Rules the AI has read, by their wording. Kept in memory only, so a page that
 * updates doesn't send the same sentence twice. Null means it wasn't understood.
 */
const aiReadings = new Map();

/** The most questions one page can lead to. */
const MAX_QUESTIONS = 3;

async function evaluateBlocks({ blocks, page, isNew }, sender) {
  const [saved, settings, { answers, skipped, answeredElsewhere }] = await Promise.all([getProfile(), getSettings(), getPageAnswers(page.url)]);
  // Answers for this page are added to a copy, never to the saved profile, which always comes first.
  const profile = answers.reduce((copy, { id, value }) => (isAnswered(copy, id) ? copy : applyAnswer(copy, id, value)), saved ?? EMPTY_PROFILE);
  const styles = await (await fetch(chrome.runtime.getURL('content/content.css'))).text();
  const analysis = assessRequirements(structureBlocks(blocks), profile, {
    readings: aiReadings, answered: [...answers.map(({ id }) => id), ...answeredElsewhere],
  });
  if (!settings.askQuestions || skipped || answers.length >= MAX_QUESTIONS) analysis.offer = null;
  // An answer waiting for a yes or no comes before any new question.
  const undecided = answers.find(({ decided }) => !decided);
  // A refresh after a profile change isn't a new visit.
  if (isNew && settings.historyEnabled && !sender.tab?.incognito) await remember(page, analysis.requirements);
  return {
    ...analysis,
    aiEnabled: settings.aiEnabled,
    undecided: undecided ? { id: undecided.id, value: undecided.value } : null,
    hasProfile: Boolean(saved),
    filteringEnabled: settings.filteringEnabled,
    styles,
  };
}

async function remember({ url, title }, requirements) {
  const { informational, ...counts } = summarize(requirements);
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (!total || !/^https?:/.test(url)) return;
  await addHistoryEntry({ url: url.split('#')[0], title: title.slice(0, 200) || url, date: Date.now(), counts });
}

/** Runs only when the user presses the AI button for a page. */
async function interpretBlocks({ blocks }) {
  const [settings, apiKey] = await Promise.all([getSettings(), getAiKey()]);
  if (!settings.aiEnabled || !apiKey) throw new AiError('AI reading is turned off. You can turn it on in Settings.');
  const unclear = structureBlocks(blocks).filter((item) => item.unclear && !aiReadings.has(statementKey(item))).slice(0, MAX_STATEMENTS);
  if (!unclear.length) return { read: 0, understood: 0 };
  const trees = await interpretRequirements(unclear, apiKey);
  unclear.forEach((item, index) => aiReadings.set(statementKey(item), trees[index]));
  return { read: unclear.length, understood: trees.filter(Boolean).length };
}

function openBreakdown(tabId) {
  return chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard/dashboard.html?tab=${tabId}`), openerTabId: tabId });
}

const HANDLERS = {
  [MESSAGES.ANALYZE_TAB]: ({ tabId }) => analyzeTab(tabId),
  [MESSAGES.EVALUATE_BLOCKS]: evaluateBlocks,
  [MESSAGES.INTERPRET_BLOCKS]: interpretBlocks,
  [MESSAGES.OPEN_BREAKDOWN]: ({ tabId }, sender) => openBreakdown(tabId ?? sender.tab.id),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = HANDLERS[message?.type];
  if (!handler || sender.id !== chrome.runtime.id) return false;
  Promise.resolve(handler(message, sender)).then(
    (result) => sendResponse({ ok: true, result }),
    (error) => sendResponse({ ok: false, error: error instanceof AiError ? error.message : 'Something went wrong. Try again.' }),
  );
  return true; // the response is sent later
});

/** Analyzes automatically only on sites where the user has switched that on. */
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  // tab.url is hidden from the extension unless the user granted access to the site.
  if (change.status !== 'complete' || !/^https?:/.test(tab.url ?? '')) return;
  const origins = [`${new URL(tab.url).origin}/*`];
  if (!(await chrome.permissions.contains({ origins }))) return;
  const [profile, settings] = await Promise.all([getProfile(), getSettings()]);
  if (profile && settings.filteringEnabled) analyzeTab(tabId).catch(() => {});
});

/** Refreshes analyzed pages when the profile or a setting changes. */
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !(STORAGE_KEYS.PROFILE in changes || STORAGE_KEYS.SETTINGS in changes)) return;
  for (const tab of await chrome.tabs.query({})) {
    // Tabs without an analysis have nobody listening, which is fine.
    chrome.tabs.sendMessage(tab.id, { type: MESSAGES.REFRESH }).catch(() => {});
  }
});
