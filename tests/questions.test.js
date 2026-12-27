import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessRequirements, structureBlocks } from '../scripts/analyzer.js';
import { EMPTY_PROFILE, REQUIREMENT_TYPE, STATUS } from '../utils/constants.js';
import { ageRange } from '../utils/helpers.js';
import { applyAnswer, describeAnswer, describeQuestion, findProblem, isAnswered } from '../utils/questions.js';
import { tidyProfile } from '../utils/storage.js';
import { STUDENT, TODAY, analyze, heading, listItem, paragraph } from './testHelpers.js';

const rules = (...texts) => [heading('Eligibility'), ...texts.map((text) => listItem(text))];
const offer = (blocks, profile = STUDENT) => analyze(blocks, profile).offer?.id ?? null;
const status = (blocks, profile = STUDENT) => analyze(blocks, profile).requirements[0].status;
const GPA = 'Must have a GPA above 3.5.';

test('missing information is Unknown, and only the page being unclear needs verification', () => {
  assert.equal(status(rules(GPA)), 'unknown');
  assert.equal(status(rules('Must have organized an event at their school.')), 'needs_verification');
  assert.equal(status(rules('Must have a GPA of 3.0 on a 4.0 scale.'), { ...STUDENT, gpa: 7, gpaScale: 9 }), 'needs_verification');
});

test('a specific missing detail is offered, and reused once it is in the profile', () => {
  assert.equal(offer(rules(GPA)), 'gpa');
  const answered = applyAnswer(STUDENT, 'gpa', { gpa: 3.7, gpaScale: 4 });
  assert.equal(offer(rules(GPA), answered), null);
  assert.equal(status(rules('Minimum GPA of 3.0 on a 4.0 scale.'), answered), 'applies');
});

test('general profile fields and identity stay Unknown without a question', () => {
  const page = rules('Must be at least 18 years old.', 'Must live in Ontario.', 'Must be undergraduate students.', 'Must be Canadian citizens.',
    'Must identify as Indigenous.', 'Must be first-generation students.', 'Must be authorized to work in Canada.', 'Must be studying computer science.');
  const { requirements, offer: offered } = analyze(page, EMPTY_PROFILE);
  assert.deepEqual([...new Set(requirements.map((item) => item.status))], ['unknown']);
  assert.equal(offered, null);
});

test('at most one question is offered, for the detail that settles the most rules', () => {
  const page = rules('Must have a valid driver’s licence.', GPA, 'Must maintain a GPA of 3.0 on a 4.0 scale.');
  assert.equal(offer(page), 'gpa');
});

test('nothing is offered when the answer would not matter', () => {
  assert.equal(offer(rules(GPA, 'Must be high school students.')), null, 'the page already conflicts');
  assert.equal(offer(rules('A driver’s licence is preferred.')), null, 'only a preference');
  assert.equal(offer(rules('Students should have a driver’s licence.')), null, 'only a recommendation');
  const either = (...items) => [paragraph('You must meet one of the following:'), ...items.map((text) => listItem(text))];
  assert.equal(offer(either('Be a third-year student', 'Have a GPA of 3.8 out of 4.0')), null, 'another alternative matches');
  assert.equal(offer(either('Be a high school student', 'Have a GPA of 3.8 out of 4.0')), 'gpa', 'the only alternative left');
  assert.equal(offer(rules('Must have organized an event at their school.')), null, 'not a profile detail');
});

test('a detail the user already answered is not offered again', () => {
  const structured = structureBlocks(rules(GPA, 'Must have a valid driver’s licence.').map((block, id) => ({ id, ...block })));
  const next = (answered) => assessRequirements(structured, STUDENT, { today: TODAY, answered }).offer?.id ?? null;
  assert.equal(next(['gpa']), 'driversLicence');
  assert.equal(next(['gpa', 'driversLicence']), null);
});

test('alternatives report Unknown when only missing information keeps them open', () => {
  const blocks = [paragraph('You must meet one of the following:'), listItem('Be a high school student'), listItem('Have a GPA of 3.8 out of 4.0')];
  assert.deepEqual(Object.values(analyze(blocks).alternatives), ['unknown']);
});

test('"above 3.5" does not include 3.5, and an unstated scale never causes a conflict', () => {
  const at = (gpa, gpaScale) => status(rules(GPA), { ...STUDENT, gpa, gpaScale });
  assert.deepEqual([at(3.6, 4), at(3.5, 4), at(3.6, 4.3)], ['applies', 'needs_verification', 'needs_verification']);
});

test('a no is kept, and reads the same way as a yes', () => {
  for (const [text, id] of [['Must be fluent in French.', 'language:French'], ['Must have a First Aid certification.', 'certification:First Aid']]) {
    assert.equal(offer(rules(text)), id);
    for (const [value, expected] of [['yes', 'applies'], ['no', 'does_not_apply']]) {
      const profile = applyAnswer(STUDENT, id, value);
      assert.equal(status(rules(text), profile), expected);
      assert.ok(isAnswered(profile, id));
    }
  }
});

test('answers are checked, put into words, and never change the original profile', () => {
  const problem = (id, value) => findProblem(describeQuestion(id), value);
  assert.match(problem('gpa', { gpa: 5, gpaScale: 4 }), /higher than its scale/);
  assert.match(problem('gpa', { gpa: null, gpaScale: 4 }), /Enter/);
  assert.match(problem('employees', 2.5), /whole/);
  assert.match(problem('organizationType', ''), /Choose/);
  assert.equal(problem('annualRevenue', 0), null);
  assert.equal(describeAnswer(describeQuestion('gpa'), { gpa: 3.7, gpaScale: 4 }), '3.7 out of 4.0');
  assert.equal(describeAnswer(describeQuestion('annualRevenue'), 120000), '$120,000');
  assert.equal(describeAnswer(describeQuestion('driversLicence'), 'no'), 'No');
  const before = JSON.stringify(STUDENT);
  applyAnswer(STUDENT, 'language:French', 'yes');
  assert.equal(JSON.stringify(STUDENT), before);
  assert.equal(applyAnswer(STUDENT, 'industry', 'retail').ownsBusiness, 'yes');
  assert.equal(describeQuestion('constructor'), null);
  assert.equal(describeQuestion('identity:black'), null);
});

test('a profile saved by version 3.0 keeps its answers', () => {
  const old = { ...STUDENT, age: null, ageBand: '18_24', interests: ['robotics'], goals: ['jobs'], skills: ['Python'], certifications: ['First Aid'],
    specificAnswers: [{ key: 'rule:must have organized an event at their school', label: 'Must have organized an event at their school.', answer: 'yes' }] };
  const profile = tidyProfile(old);
  assert.deepEqual(Object.keys(profile).sort(), Object.keys(EMPTY_PROFILE).sort());
  assert.deepEqual(profile.skills, ['Python', 'First Aid']);
  assert.equal(status(rules('Must be at least 18 years old.'), profile), 'applies');
  assert.equal(status(rules('Must be at least 21 years old.'), profile), 'unknown');
  assert.equal(status(rules('Must have organized an event at their school.'), profile), 'applies');
  assert.deepEqual(ageRange({ ...profile, ageRecordedOn: '2024-06-15' }, TODAY), { min: 19, max: 26 });
  assert.equal(tidyProfile(undefined), null);
});

test('preferences the profile lacks information for are never Unknown requirements', () => {
  const [item] = analyze(rules('A driver’s licence is preferred.')).requirements;
  assert.deepEqual([item.requirementType, item.status], [REQUIREMENT_TYPE.PREFERRED, STATUS.INFORMATIONAL]);
});
