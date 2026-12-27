/**
 * Eligibility breakdown. It asks the analyzed tab for its results each time,
 * so nothing about the page is ever saved.
 */
import { showQuestionBox } from '../components/questionBox.js';
import { DISCLAIMER, EMPTY_PROFILE, MESSAGES, STATUS, STATUS_LABELS, STORAGE_KEYS } from '../utils/constants.js';
import { confidenceLabel, element, summarize } from '../utils/helpers.js';
import { getProfile } from '../utils/storage.js';

const $ = (id) => document.getElementById(id);
const tabId = Number(new URLSearchParams(location.search).get('tab'));

let state = null;
let filter = 'all';

function askTab(message) {
  return chrome.tabs.sendMessage(tabId, message).catch(() => null);
}

async function jumpTo(id) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const reply = tab && (await askTab({ type: MESSAGES.JUMP_TO, id }));
  if (!reply?.found) {
    showEmpty('That part of the page is gone', 'The page has changed or closed. Open it and analyze it again.');
    return;
  }
  await chrome.windows.update(tab.windowId, { focused: true });
  await chrome.tabs.update(tabId, { active: true });
  // Repeat once visible, because background tabs don't draw the outline.
  askTab({ type: MESSAGES.JUMP_TO, id });
}

function showEmpty(title, text) {
  $('list').replaceChildren(element('div', { className: 'empty' }, [
    element('h2', { text: title }), element('p', { className: 'muted', text }),
  ]));
}

function renderItem(item) {
  const tags = [element('span', { className: `tag tag-${item.status}`, text: STATUS_LABELS[item.status] })];
  if (item.requirementType !== 'informational') {
    const type = item.requirementType[0].toUpperCase() + item.requirementType.slice(1);
    tags.push(element('span', { className: 'tag', text: type }));
  }
  if (item.readByAi) tags.push(element('span', { className: 'tag tag-ai', text: 'Read with AI' }));
  const meta = [`${confidenceLabel(item.confidence)} confidence (${Math.round(item.confidence * 100)}%)`];
  if (item.section) meta.push(`Section: ${item.section}`);
  return element('li', {}, [
    element('button', { className: 'item', attrs: { type: 'button', title: 'Show on page' }, on: { click: () => jumpTo(item.id) } }, [
      element('span', { className: 'line' }, tags),
      element('span', { className: 'requirement', text: item.requirement }),
      element('span', { className: 'explanation muted', text: item.explanation }),
      element('span', { className: 'meta', text: meta.join(' · ') }),
    ]),
  ]);
}

const renderList = (items) => element('ul', { className: 'items' }, items.map(renderItem));

const GROUP_TITLES = {
  [STATUS.APPLIES]: 'You need any one of these, and you match at least one',
  [STATUS.NEEDS_VERIFICATION]: 'You need any one of these, and at least one needs checking',
  [STATUS.UNKNOWN]: 'You need any one of these, and your profile doesn’t say whether you do',
  [STATUS.DOES_NOT_APPLY]: 'You need any one of these, and none match your profile',
};

/** Alternatives share a box. Named pathways, such as "Option 1", get a heading each. */
function renderGroup(groupId, items) {
  const box = element('section', { className: 'group' }, [element('h2', { text: GROUP_TITLES[state.alternatives[groupId]] })]);
  const pathways = Map.groupBy(items, (item) => item.alternative.pathway);
  if ([...pathways.keys()].every((name) => name.startsWith('item-'))) {
    box.append(renderList(items));
  } else {
    for (const [name, list] of pathways) box.append(element('h3', { text: name }), renderList(list));
  }
  return box;
}

function describeOverall(counts) {
  // A mismatch among alternatives isn't a problem while another alternative is still open.
  const blocking = state.requirements.filter((item) => item.status === STATUS.DOES_NOT_APPLY &&
    (!item.alternative || state.alternatives[item.alternative.groupId] === STATUS.DOES_NOT_APPLY)).length;
  const verify = counts.needs_verification;
  const open = [
    ...(verify ? [`${verify} ${verify === 1 ? 'needs' : 'need'} checking`] : []),
    ...(counts.unknown ? [`${counts.unknown} ${counts.unknown === 1 ? 'is' : 'are'} unknown`] : []),
  ];
  const check = open.join(' and ');
  if (blocking) return `${blocking} ${blocking === 1 ? 'requirement conflicts' : 'requirements conflict'} with your profile${check && `, and ${check}`}.`;
  if (check) return `Nothing conflicts with your profile, but ${check}.`;
  return counts.applies ? 'Everything we found matches your profile. Read the page to be sure.' : '';
}

function showAiBox() {
  const count = state.unclearCount;
  $('ai-box').hidden = !(state.aiEnabled && count);
  $('ai').hidden = !count;
  $('ai-text').textContent = `${count} ${count === 1 ? 'rule isn’t' : 'rules aren’t'} fully understood.`;
}

async function readWithAi() {
  $('ai').disabled = true;
  $('ai-text').textContent = 'Reading the unclear rules…';
  const response = await askTab({ type: MESSAGES.USE_AI });
  $('ai').disabled = false;
  if (!response?.ok) {
    $('ai-text').textContent = response?.error ?? 'The page has changed or closed. Open it and analyze it again.';
    return;
  }
  state = await askTab({ type: MESSAGES.GET_STATE });
  render();
  await showQuestion();
  $('ai').hidden = !state.unclearCount;
  $('ai-box').hidden = false;
  $('ai-text').textContent = `AI made sense of ${response.result.understood} of ${response.result.read} unclear ${response.result.read === 1 ? 'rule' : 'rules'}. Check them against the page.`;
}

async function showQuestion() {
  showQuestionBox($('question-box'), state, {
    profile: (await getProfile()) ?? EMPTY_PROFILE,
    onChange: async (message) => {
      await refresh();
      $('answer-status').textContent = message;
      $(state?.offer || state?.undecided ? 'question-box' : 'main').focus();
    },
  });
}

/** Has the page analyzed again with the newest answers, and shows the results. */
async function refresh() {
  await askTab({ type: MESSAGES.REFRESH });
  const next = await askTab({ type: MESSAGES.GET_STATE });
  if (next?.status !== 'done') {
    showEmpty('That page isn’t open any more', 'Open it and analyze it again.');
    return;
  }
  state = next;
  render();
  showAiBox();
  await showQuestion();
}

function render() {
  const counts = summarize(state.requirements);
  $('summary').textContent = describeOverall(counts);
  const options = [['all', 'All', state.requirements.length], ...Object.entries(STATUS_LABELS).map(([key, label]) => [key, label, counts[key]])];
  $('filters').replaceChildren(...options.map(([key, label, count]) =>
    element('button', {
      text: `${label} (${count})`,
      attrs: { type: 'button', 'aria-pressed': String(filter === key) },
      on: {
        click: () => {
          filter = key;
          render();
          $('filters').querySelector('[aria-pressed="true"]').focus();
          $('announce').textContent = `Showing ${count} ${count === 1 ? 'requirement' : 'requirements'}`;
        },
      },
    })));

  const shown = state.requirements.filter((item) => filter === 'all' || item.status === filter);
  if (!shown.length) {
    showEmpty(state.requirements.length ? 'Nothing in this category' : 'No requirements found',
      state.requirements.length ? '' : 'Read the page itself to be sure.');
    return;
  }

  // Keep page order, collecting neighbours into plain lists or alternative groups.
  const sections = [];
  for (const item of shown) {
    const groupId = item.alternative?.groupId ?? null;
    const last = sections[sections.length - 1];
    if (last?.groupId === groupId) last.items.push(item);
    else sections.push({ groupId, items: [item] });
  }
  $('list').replaceChildren(...sections.map(({ groupId, items }) => (groupId ? renderGroup(groupId, items) : renderList(items))));
}

$('disclaimer').textContent = DISCLAIMER;
state = tabId ? await askTab({ type: MESSAGES.GET_STATE }) : null;
if (state?.status === 'done') {
  $('page-title').textContent = state.title || 'Eligibility breakdown';
  $('page-url').textContent = state.url;
  $('ai').addEventListener('click', readWithAi);
  render();
  showAiBox();
  await showQuestion();
  // Changes made elsewhere, such as in the popup or on the profile page, show up here too.
  chrome.storage.onChanged.addListener((changes) => {
    if (document.hidden && [STORAGE_KEYS.PROFILE, STORAGE_KEYS.SETTINGS, STORAGE_KEYS.PAGE_ANSWERS].some((key) => key in changes)) refresh();
  });
} else {
  showEmpty('No analysis to show', 'Open a page, click the Applies To Me icon and choose “Analyze this page”.');
}
