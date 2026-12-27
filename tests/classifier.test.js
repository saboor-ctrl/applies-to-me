import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeCondition, parseConditions } from '../scripts/conditionParser.js';
import { analyze, assess, heading, listItem } from './testHelpers.js';

/** Writes a tree compactly, such as "and(third year, computer science)". */
function show(node) {
  return node.op ? `${node.op}(${node.children.map(show).join(', ')})` : describeCondition(node.condition);
}
const parse = (text) => show(parseConditions(text).tree);

const TREES = [
  ['Applicants must be in their third or fourth year', 'third year or fourth year'],
  ['Applicants must be in third year and studying computer science', 'and(third year, computer science)'],
  ['Applicants must identify as Black or Indigenous', 'or(Black, Indigenous)'],
  ['Open to First Nations, Inuit and Métis students', 'or(First Nations, Inuit, Métis)'],
  ['Must identify as a woman and have a disability', 'and(a woman, a person with a disability)'],
  ['Applicants must not be enrolled in a graduate program', 'not(graduate (master’s) or PhD)'],
  ['Must not be a graduate student or a high school student', 'not(or(graduate (master’s) or PhD, high school))'],
  ['High school students are not eligible', 'not(high school)'],
  ['Applicants cannot be in their first year', 'not(first year)'],
  ['Undergraduate students, except first-year students', 'and(undergraduate, not(first year))'],
  ['Must be a third-year undergraduate or first-year master’s student', 'or(and(third year, undergraduate), and(first year, graduate (master’s)))'],
  ['Third-year students in computer science, mechatronics, or physics', 'and(third year, or(computer science, mechatronics, physics))'],
  ['Applicants must be between 18 and 30 years old', 'ages 18 to 30'],
  ['Applicants must be under 18 years old', 'age 17 or younger'],
];
for (const [text, expected] of TREES) {
  test(`structure: ${text}`, () => assert.equal(parse(text), expected));
}

test('words it does not understand are kept as conditions, not dropped', () => {
  const { conditions } = parseConditions('Applicants must be undergraduate students with a valid boating certificate');
  assert.deepEqual(conditions.map((c) => c.kind), ['level', 'unrecognized']);
});

test('produces the documented data shape', () => {
  const item = assess('Applicants must be enrolled in an undergraduate program.');
  assert.equal(item.requirement, 'Applicants must be enrolled in an undergraduate program.');
  assert.equal(item.category, 'education');
  assert.equal(item.condition, 'undergraduate');
  assert.equal(item.requirementType, 'mandatory');
  assert.equal(item.status, 'applies');
  assert.ok(item.explanation.length > 0);
  assert.ok(item.confidence > 0.9 && item.confidence <= 1);
});

const TYPES = [
  ['Applicants must be undergraduate students.', 'mandatory'],
  ['This program is open to undergraduate students.', 'mandatory'],
  ['Undergraduate students are preferred.', 'preferred'],
  ['Preference will be given to third-year students.', 'preferred'],
  ['Applicants should be enrolled in a graduate program.', 'recommended'],
  ['You do not need to be a Canadian citizen to apply.', 'informational'],
];
for (const [text, expected] of TYPES) {
  test(`${expected}: ${text}`, () => assert.equal(assess(text).requirementType, expected));
}

test('a list under "Nice to have" is preferred, under "Eligibility" it is mandatory', () => {
  const type = (title) => analyze([heading(title), listItem('Fourth-year student')]).requirements[0].requirementType;
  assert.equal(type('Nice to have'), 'preferred');
  assert.equal(type('Eligibility'), 'mandatory');
});

test('"regardless of" lifts only the condition it names', () => {
  const item = assess('Open to all undergraduate students regardless of citizenship.');
  assert.equal(item.requirementType, 'mandatory');
  assert.equal(item.condition, 'undergraduate');
});
