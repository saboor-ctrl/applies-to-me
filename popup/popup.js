/** Toolbar popup: page status, counts, and the main actions. */
import { showQuestionBox } from '../components/questionBox.js';
import { MESSAGES, STATUS } from '../utils/constants.js';
import { summarize } from '../utils/helpers.js';
import { getProfile, getSettings, saveSettings } from '../utils/storage.js';

const $ = (id) => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

function setStatus(title, text = '') {
  $('status-title').textContent = title;
  $('status-text').textContent = text;
}

/** Asks the page for its analysis. Null when it hasn't been analyzed yet. */
function readPageState() {
  return chrome.tabs.sendMessage(tab.id, { type: MESSAGES.GET_STATE }).catch(() => null);
}

function showAnalysis(state) {
  const counts = summarize(state.requirements);
  const total = counts.applies + counts.does_not_apply + counts.needs_verification + counts.unknown;
  $('counts').hidden = $('breakdown').hidden = state.requirements.length === 0;
  $('count-applies').textContent = counts.applies;
  $('count-verify').textContent = counts.needs_verification;
  $('count-unknown').textContent = counts.unknown;
  $('count-mismatch').textContent = counts.does_not_apply;
  $('analyze').textContent = 'Analyze again';

  const groups = Object.values(state.alternatives);
  $('alternatives').hidden = groups.length === 0;
  $('alternatives').textContent = groups.every((status) => status === STATUS.APPLIES)
    ? 'This page offers alternatives, and you match at least one.'
    : 'This page offers alternatives, so you may not need to match everything.';

  // Offered only after the user has set up AI help in Settings.
  const unclear = state.unclearCount;
  $('ai').hidden = !unclear;
  $('ai-box').hidden = !(state.aiEnabled && unclear);
  $('ai-text').textContent = `${unclear} ${unclear === 1 ? 'rule isn’t' : 'rules aren’t'} fully understood.`;

  showQuestion(state);

  if (!total) setStatus('No requirements found', 'This page may not list any, or may word them in a way we missed.');
  else setStatus(`${total} ${total === 1 ? 'requirement' : 'requirements'} found`, new URL(state.url).hostname);
}

/** At most one optional question. The analysis is already complete without it. */
function showQuestion(state) {
  showQuestionBox($('question-box'), state, {
    profile,
    onChange: async (message) => {
      await chrome.tabs.sendMessage(tab.id, { type: MESSAGES.REFRESH }).catch(() => null);
      const next = await readPageState();
      if (next?.status === 'done') showAnalysis(next);
      $('answer-status').textContent = message;
      $(next?.offer || next?.undecided ? 'question-box' : 'breakdown').focus();
    },
  });
}

async function analyze() {
  $('analyze').disabled = true;
  setStatus('Analyzing…');
  const response = await chrome.runtime.sendMessage({ type: MESSAGES.ANALYZE_TAB, tabId: tab.id });
  $('analyze').disabled = false;
  const state = response.ok ? await readPageState() : null;
  if (state?.status === 'done') showAnalysis(state);
  else setStatus('Couldn’t analyze this page', 'Chrome doesn’t let extensions read some pages, such as its own pages and the Web Store.');
}

async function readWithAi() {
  $('ai').disabled = true;
  $('ai-text').textContent = 'Reading the unclear rules…';
  const response = await chrome.tabs.sendMessage(tab.id, { type: MESSAGES.USE_AI }).catch(() => null);
  $('ai').disabled = false;
  if (!response?.ok) {
    $('ai-text').textContent = response?.error ?? 'Something went wrong. Analyze the page again.';
    return;
  }
  const { read, understood } = response.result;
  showAnalysis(await readPageState());
  $('ai-box').hidden = false;
  $('ai-text').textContent = `AI made sense of ${understood} of ${read} unclear ${read === 1 ? 'rule' : 'rules'}.`;
}

async function setUpAutomaticSwitch() {
  // The address is available here because opening the popup grants access to this tab.
  if (!/^https?:/.test(tab.url ?? '')) return;
  const permission = { origins: [`${new URL(tab.url).origin}/*`] };
  $('auto-row').hidden = false;
  $('auto').checked = await chrome.permissions.contains(permission);
  $('auto').addEventListener('change', async () => {
    // Chrome shows its own prompt. The permission itself is the saved setting.
    if ($('auto').checked) await chrome.permissions.request(permission).catch(() => false);
    else await chrome.permissions.remove(permission).catch(() => false);
    $('auto').checked = await chrome.permissions.contains(permission);
  });
}

const openProfile = () => chrome.runtime.openOptionsPage().then(() => window.close());

$('edit-profile').addEventListener('click', openProfile);
$('ai').addEventListener('click', readWithAi);
$('breakdown').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: MESSAGES.OPEN_BREAKDOWN, tabId: tab.id });
  window.close();
});
$('filtering').addEventListener('change', () => saveSettings({ filteringEnabled: $('filtering').checked }));

const [profile, settings] = await Promise.all([getProfile(), getSettings()]);
$('filtering').checked = settings.filteringEnabled;
await setUpAutomaticSwitch();

if (!profile) {
  setStatus('Set up your profile first', 'Add what you’re comfortable sharing. It stays on this device.');
  $('analyze').textContent = 'Set up profile';
  $('edit-profile').hidden = true;
  $('analyze').addEventListener('click', openProfile);
} else {
  $('analyze').addEventListener('click', analyze);
  const state = await readPageState();
  if (state?.status === 'done') showAnalysis(state);
  else setStatus('Not analyzed yet', 'Compare this page’s requirements with your profile.');
}
