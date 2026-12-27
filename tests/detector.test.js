import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectCandidates, splitSentences } from '../scripts/eligibilityDetector.js';
import { analyze, heading, listItem, paragraph } from './testHelpers.js';

const texts = (value) => splitSentences(value).map((part) => part.text);

test('splits a paragraph into separate sentences', () => {
  assert.deepEqual(texts('Applicants must be 18. They must live in Canada.'), ['Applicants must be 18.', 'They must live in Canada.']);
});

test('splits "and must" into two rules but keeps a plain "and" together', () => {
  assert.equal(texts('Applicants must be 18 and must live in Canada').length, 2);
  assert.equal(texts('Applicants must be in third year and studying computer science').length, 1);
});

test('does not split on abbreviations or decimals', () => {
  assert.equal(texts('Applicants must live in the U.S. Virgin Islands or hold a 3.5 GPA.').length, 1);
  assert.equal(texts('A Ph.D. Candidate may apply.').length, 1);
});

test('offsets point at the original text', () => {
  const text = 'First rule here.  Second rule here; third rule.';
  for (const part of splitSentences(text)) assert.equal(text.slice(part.start, part.end), part.text);
});

test('records the section and the type of section', () => {
  const [, first, , second] = detectCandidates([
    heading('Who can apply'), paragraph('Undergraduates.'), heading('Nice to have'), listItem('A blog'),
  ].map((block, id) => ({ id, ...block })));
  assert.equal(first.section, 'Who can apply');
  assert.equal(first.context.sectionType, 'eligibility');
  assert.equal(second.context.sectionType, 'preferred');
});

test('a "one of the following" list becomes one group of alternatives', () => {
  const { requirements, alternatives } = analyze([
    paragraph('Applicants must meet one of the following:'),
    listItem('Be enrolled in an undergraduate program'),
    listItem('Be a high school student'),
    paragraph('Applicants must live in Canada.'),
  ]);
  assert.equal(requirements.length, 3);
  assert.equal(requirements[0].alternative.groupId, requirements[1].alternative.groupId);
  assert.equal(requirements[2].alternative, null);
  assert.deepEqual(Object.values(alternatives), ['applies']);
  assert.match(requirements[1].explanation, /you match another one/);
});

test('"Option 1" and "Option 2" headings are pathways, and all of one pathway must match', () => {
  const blocks = [
    heading('Eligibility'),
    heading('Option 1', 3), listItem('Must be a graduate student', 1), listItem('Must live in Ontario', 1),
    heading('Option 2', 3), listItem('Must be an undergraduate student', 2), listItem('Must live in Quebec', 2),
  ];
  assert.deepEqual(Object.values(analyze(blocks).alternatives), ['does_not_apply']);
});

test('general text produces no requirements', () => {
  const { requirements } = analyze([
    heading('About us'),
    paragraph('Last year, 40 undergraduate students took part. Our office is in Toronto, Ontario.'),
    paragraph('The black gate must stay closed.'),
  ]);
  assert.deepEqual(requirements, []);
});

test('application steps are not requirements about the person', () => {
  assert.deepEqual(analyze([paragraph('Applicants must submit a resume by March 1.')]).requirements, []);
});

test('"may also apply" widens the rule before it', () => {
  const { requirements, alternatives } = analyze([paragraph('Applicants must be high school students. Undergraduate students may also apply.')]);
  assert.deepEqual(requirements.map((item) => item.status), ['does_not_apply', 'applies']);
  assert.deepEqual(Object.values(alternatives), ['applies']);
});

test('a line that says only "OR", or list items ending in "or", make alternatives', () => {
  const line = analyze([paragraph('Applicants must be high school students'), paragraph('OR'), paragraph('Applicants must live in Ontario'), paragraph('Applicants must be 18 or older')]);
  assert.deepEqual(Object.values(line.alternatives), ['applies']);
  assert.equal(line.requirements[2].alternative, null);
  const list = analyze([heading('Eligibility'), listItem('Must be a graduate student; or'), listItem('Must be an undergraduate student')]);
  assert.deepEqual(Object.values(list.alternatives), ['applies']);
  assert.equal(list.requirements.length, 2);
});

test('an exception in the next sentence softens a conflict', () => {
  const { requirements } = analyze([paragraph('Applicants must be graduate students. Exceptions may be considered.')]);
  assert.equal(requirements[0].status, 'needs_verification');
});
