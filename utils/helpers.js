/** Small pure helpers used across the extension. */
import { AGE_BANDS } from './constants.js';

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lower-case, strip accents and punctuation, collapse spaces. For comparing free text. */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

/** "a, b or c" */
export function joinList(items, word = 'or') {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`;
}

export function unique(items) {
  return [...new Set(items)];
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Reads YYYY-MM-DD as a local calendar date, so no time zone shifts the day. */
function parseDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  return match ? new Date(+match[1], +match[2] - 1, +match[3]) : null;
}

export function toDateString(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The user's age as a range. A date of birth gives an exact age, then a typed
 * age, then an age band. Typed ages and bands go stale, so after a month they
 * widen to cover a birthday since then.
 * @returns {{min:number,max:number}|null}
 */
export function ageRange(profile, today = new Date()) {
  const born = parseDate(profile.birthDate);
  if (born) {
    let age = today.getFullYear() - born.getFullYear();
    const beforeBirthday =
      today.getMonth() < born.getMonth() ||
      (today.getMonth() === born.getMonth() && today.getDate() < born.getDate());
    if (beforeBirthday) age -= 1;
    return { min: age, max: age };
  }
  const [, youngest, oldest] = AGE_BANDS[profile.ageBand] ?? [];
  const min = profile.age ?? youngest;
  const max = profile.age ?? oldest;
  if (min == null) return null;
  const recorded = parseDate(profile.ageRecordedOn);
  const days = recorded ? (today - recorded) / MS_PER_DAY : 0;
  if (days <= 31) return { min, max };
  const years = days / 365.25;
  return { min: min + Math.floor(years), max: max + Math.ceil(years) };
}

/** Creates a DOM element. Text is always set with textContent, never as HTML. */
export function element(tag, { text, className, attrs = {}, on = {} } = {}, children = []) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attrs)) {
    if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  for (const [name, handler] of Object.entries(on)) node.addEventListener(name, handler);
  node.append(...children);
  return node;
}

/** Counts results by status. */
export function summarize(requirements) {
  const counts = { applies: 0, does_not_apply: 0, needs_verification: 0, unknown: 0, informational: 0 };
  for (const item of requirements) counts[item.status] += 1;
  return counts;
}

export function confidenceLabel(confidence) {
  if (confidence >= 0.85) return 'High';
  if (confidence >= 0.65) return 'Medium';
  return 'Low';
}
