/** Settings: filtering, questions, automatic sites, history, and the optional AI step with its consent. */
import { API_ORIGIN, checkKey } from '../scripts/aiInterpreter.js';
import { element } from '../utils/helpers.js';
import { deleteAiKey, getSettings, saveAiKey, saveSettings } from '../utils/storage.js';

const $ = (id) => document.getElementById(id);
const AI_PERMISSION = { origins: [`${API_ORIGIN}/*`] };

function announce(text) {
  $('status').textContent = text;
}

async function renderSites() {
  const { origins = [] } = await chrome.permissions.getAll();
  const sites = origins.filter((origin) => !AI_PERMISSION.origins.includes(origin));
  $('sites-text').textContent = sites.length
    ? 'These sites are analyzed as soon as you open them.'
    : 'No sites yet. To add one, open it and turn on “Analyze this site automatically” in the popup.';
  $('sites').replaceChildren(...sites.map((origin) => {
    const name = origin.replace(/\/\*$/, '').replace(/^https:\/\//, '');
    return element('li', {}, [
      element('span', { text: name }),
      element('button', {
        className: 'button button-quiet', text: 'Remove', attrs: { type: 'button', 'aria-label': `Stop analyzing ${name}` },
        on: {
          click: async () => {
            await chrome.permissions.remove({ origins: [origin] });
            await renderSites();
            announce(`${name} is no longer analyzed automatically.`);
            $('main').focus();
          },
        },
      }),
    ]);
  }));
}

async function render() {
  const settings = await getSettings();
  $('filtering').checked = settings.filteringEnabled;
  $('history-switch').checked = settings.historyEnabled;
  $('questions-switch').checked = settings.askQuestions;
  $('ai-off').hidden = settings.aiEnabled;
  $('ai-on').hidden = !settings.aiEnabled;
  await renderSites();
}

$('filtering').addEventListener('change', () => saveSettings({ filteringEnabled: $('filtering').checked }));
$('questions-switch').addEventListener('change', () => saveSettings({ askQuestions: $('questions-switch').checked }));
$('history-switch').addEventListener('change', async () => {
  const on = $('history-switch').checked;
  await saveSettings({ historyEnabled: on });
  announce(on ? 'History is on.' : 'History is off. Pages already saved stay until you clear them.');
});

// --------------------------------------------------------------------- AI

$('ai-setup').addEventListener('click', () => {
  $('ai-form').reset();
  $('ai-error').textContent = '';
  $('ai-dialog').showModal();
});
$('ai-cancel').addEventListener('click', () => $('ai-dialog').close());

$('ai-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const key = $('ai-key').value.trim();
  const fail = (text, field) => {
    $('ai-error').textContent = text;
    field?.focus();
  };
  if (!key) return fail('Enter your Claude API key.', $('ai-key'));
  if (!$('ai-agree').checked) return fail('Check the box to agree first.', $('ai-agree'));

  $('ai-enable').disabled = true;
  $('ai-error').textContent = '';
  try {
    // Chrome asks the user to allow this one address.
    if (!(await chrome.permissions.request(AI_PERMISSION))) return fail('Chrome needs your permission to contact Anthropic’s API.');
    await checkKey(key);
    await saveAiKey(key);
    await saveSettings({ aiEnabled: true });
    $('ai-dialog').close();
    await render();
    announce('AI help is on.');
    $('ai-disable').focus();
  } catch (error) {
    await chrome.permissions.remove(AI_PERMISSION).catch(() => {});
    fail(error.message, $('ai-key'));
  } finally {
    $('ai-enable').disabled = false;
  }
  return undefined;
});
// Don't leave the key sitting in a closed form.
$('ai-dialog').addEventListener('close', () => { $('ai-key').value = ''; });

$('ai-disable').addEventListener('click', async () => {
  await saveSettings({ aiEnabled: false });
  await deleteAiKey();
  await chrome.permissions.remove(AI_PERMISSION).catch(() => {});
  await render();
  announce('AI help is off and your key is deleted.');
  $('ai-setup').focus();
});

chrome.permissions.onAdded.addListener(renderSites);
chrome.permissions.onRemoved.addListener(renderSites);
render();
