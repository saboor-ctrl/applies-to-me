/** Saved analysis history. Only filled when the user has turned it on in Settings. */
import { element } from '../utils/helpers.js';
import { clearHistory, getHistory, getSettings, removeHistoryEntry } from '../utils/storage.js';

const $ = (id) => document.getElementById(id);
const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function renderEntry(entry) {
  const { applies, needs_verification: verify, unknown = 0, does_not_apply: mismatched } = entry.counts;
  const title = element('a', { text: entry.title, attrs: { href: entry.url } });
  return element('li', {}, [
    element('div', { className: 'page' }, [
      title,
      element('div', { className: 'muted', text: `${new URL(entry.url).hostname} · ${dates.format(entry.date)}` }),
      element('div', { className: 'results' }, [
        element('span', { className: 'applies', text: `${applies} ${applies === 1 ? 'match' : 'matches'}` }),
        element('span', { className: 'verify', text: `${verify} to verify` }),
        ...(unknown ? [element('span', { className: 'muted', text: `${unknown} unknown` })] : []),
        element('span', { className: 'muted', text: `${mismatched} ${mismatched === 1 ? 'doesn’t' : 'don’t'} match` }),
      ]),
    ]),
    element('button', {
      className: 'button button-quiet', text: 'Remove', attrs: { type: 'button', 'aria-label': `Remove ${entry.title}` },
      on: {
        click: async () => {
          await removeHistoryEntry(entry.url);
          await render();
          ($('list').querySelector('a') ?? $('main')).focus();
        },
      },
    }),
  ]);
}

async function render() {
  const [entries, settings] = await Promise.all([getHistory(), getSettings()]);
  const query = $('search').value.trim().toLowerCase();
  const shown = entries.filter(({ title, url }) => `${title} ${url}`.toLowerCase().includes(query));
  $('tools').hidden = !entries.length;
  $('list').replaceChildren(...shown.map(renderEntry));
  $('count').textContent = entries.length ? `${shown.length} ${shown.length === 1 ? 'page' : 'pages'}` : '';
  $('subtitle').textContent = settings.historyEnabled || !entries.length
    ? 'Pages you’ve analyzed, kept only on this device.' : 'History is off, so new pages aren’t being added.';

  $('empty').hidden = entries.length > 0;
  $('empty-title').textContent = settings.historyEnabled ? 'No pages yet' : 'History is off';
  $('empty-text').textContent = settings.historyEnabled
    ? 'Pages where requirements are found will show up here.' : 'You can turn it on in Settings.';
  $('empty-link').hidden = settings.historyEnabled;
}

$('search').addEventListener('input', render);
$('clear').addEventListener('click', () => $('clear-dialog').showModal());
$('clear-dialog').addEventListener('close', async () => {
  if ($('clear-dialog').returnValue !== 'clear') return;
  $('clear-dialog').returnValue = '';
  $('search').value = '';
  await clearHistory();
  await render();
  $('main').focus();
});
chrome.storage.onChanged.addListener(render);
render();
