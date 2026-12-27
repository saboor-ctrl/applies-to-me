import { analyzeBlocks } from '../scripts/analyzer.js';
import { EMPTY_PROFILE } from '../utils/constants.js';

export const TODAY = new Date(2026, 5, 15);

/** A typical user: a third-year computer science student in Ontario. */
export const STUDENT = Object.freeze({
  ...EMPTY_PROFILE,
  age: 20,
  ageRecordedOn: '2026-06-10',
  country: 'CA',
  region: 'ON',
  educationLevel: 'undergraduate',
  institution: 'York University',
  institutionCountry: 'CA',
  fieldOfStudy: 'Computer Science',
  yearOfStudy: 3,
  graduationYear: 2027,
  enrollment: 'full_time',
});

export function paragraph(text) {
  return { kind: 'paragraph', text, level: null, listId: null };
}
export function heading(text, level = 2) {
  return { kind: 'heading', text, level, listId: null };
}
export function listItem(text, listId = 1) {
  return { kind: 'listItem', text, level: null, listId };
}

export function analyze(blocks, profile = STUDENT) {
  return analyzeBlocks(blocks.map((block, id) => ({ id, ...block })), profile, TODAY);
}

/** Analyzes one sentence and returns its single requirement, or undefined. */
export function assess(text, profile = STUDENT) {
  return analyze([paragraph(text)], profile).requirements[0];
}
