import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_PROFILE } from '../utils/constants.js';
import { ageRange } from '../utils/helpers.js';
import { STUDENT, TODAY, assess } from './testHelpers.js';

const identity = (id, answer, label = id) => ({ ...STUDENT, identities: [{ id, label, answer }] });

/** [sentence, profile changes, expected status] */
const CASES = [
  ['Applicants must be enrolled in an undergraduate program.', {}, 'applies'],
  ['Applicants must be high school students.', {}, 'does_not_apply'],
  ['Applicants must be in their third or fourth year.', {}, 'applies'],
  ['Applicants must be in their third or fourth year.', { yearOfStudy: 4 }, 'applies'],
  ['Applicants must be in their third or fourth year.', { yearOfStudy: 2 }, 'does_not_apply'],
  ['Applicants must be in third year and studying computer science.', {}, 'applies'],
  ['Applicants must be in third year and studying computer science.', { fieldOfStudy: 'History' }, 'does_not_apply'],
  ['Applicants must be in third year and studying computer science.', { fieldOfStudy: '' }, 'unknown'],
  ['Applicants must be at least 18 years of age.', {}, 'applies'],
  ['Applicants must be under 18 years old.', {}, 'does_not_apply'],
  ['Applicants must live in Ontario.', {}, 'applies'],
  ['Applicants must live in Canada or the United States.', {}, 'applies'],
  ['Applicants must live in British Columbia.', {}, 'does_not_apply'],
  ['Applicants must live in Ontario.', { region: '' }, 'unknown'],
  ['Applicants must be legally authorized to work in Canada.', {}, 'unknown'],
  ['Applicants must be legally authorized to work in Canada.', { workAuthorized: 'yes' }, 'applies'],
  ['Applicants must be legally authorized to work in Canada.', { workAuthorized: 'no' }, 'does_not_apply'],
  ['Applicants must be legally authorized to work in the United States.', { workAuthorized: 'yes' }, 'needs_verification'],
  ['Applicants must be Canadian citizens or permanent residents.', { residencyStatus: 'permanent_resident' }, 'applies'],
  ['Applicants must be Canadian citizens or permanent residents.', { residencyStatus: 'international_student' }, 'does_not_apply'],
  ['International students are not eligible.', { residencyStatus: 'citizen' }, 'applies'],
  ['Applicants must be graduating in 2027.', {}, 'applies'],
  ['Applicants must be graduating in 2026.', {}, 'does_not_apply'],
  ['Applicants must be graduating between December 2026 and June 2027.', {}, 'needs_verification'],
  ['Applicants must have a minimum GPA of 3.0 on a 4.0 scale.', { gpa: 3.4, gpaScale: 4 }, 'applies'],
  ['Applicants must have a minimum GPA of 3.0 on a 4.0 scale.', { gpa: 7, gpaScale: 9 }, 'needs_verification'],
  ['Applicants must have at least 2 years of experience.', { yearsExperience: 1 }, 'does_not_apply'],
  ['Applicants must have at least 2 years of marketing experience.', { yearsExperience: 3 }, 'needs_verification'],
  ['Applicants must demonstrate financial need.', { financialNeed: 'yes' }, 'applies'],
  ['Applicants must have a valid driver’s licence.', {}, 'unknown'],
  ['Applicants must be undergraduate students with a valid driver’s licence.', {}, 'unknown'],
  ['Applicants must be high school students with a valid driver’s licence.', {}, 'does_not_apply'],
  ['Applicants must be enrolled at the University of Toronto.', {}, 'does_not_apply'],
  ['Applicants must be graduates of a Canadian high school.', {}, 'unknown'],
  ['Applicants must be in their final year of study.', {}, 'unknown'],
  ['Applicants must be in their final year of study.', { programLength: 3 }, 'applies'],
  ['Applicants must be in their penultimate year of study.', { programLength: 4 }, 'applies'],
  ['Applicants must be entering their third year of university.', { yearOfStudy: 2 }, 'needs_verification'],
  ['Applicants must be entering their third year of university.', { yearOfStudy: 5 }, 'does_not_apply'],
  ['Applicants must be the age of majority.', {}, 'applies'],
  ['Applicants must be the age of majority.', { age: 18, region: 'BC' }, 'does_not_apply'],
  ['Applicants must be the age of majority.', { country: 'FR', region: '' }, 'needs_verification'],
  ['Applicants must be fluent in English and French.', { languages: ['English', 'French'] }, 'applies'],
  ['Applicants must be fluent in English and French.', { languages: ['English'] }, 'unknown'],
  ['Applicants must speak Spanish or Portuguese.', { languages: ['Portuguese'] }, 'applies'],
  ['Applicants must have a valid driver’s licence.', { driversLicence: 'yes' }, 'applies'],
  ['Applicants must have a class G driver’s licence.', { driversLicence: 'yes' }, 'needs_verification'],
  ['Applicants must be in good academic standing.', { goodStanding: 'no' }, 'does_not_apply'],
  ['Applicants must have a household income below $60,000.', { householdIncome: 59999 }, 'applies'],
  ['Applicants must have a household income below $60,000.', { householdIncome: 60000 }, 'does_not_apply'],
  ['Applicants must be proficient in Python, Java, or C++.', { skills: ['C++'] }, 'applies'],
  ['Applicants must be proficient in C.', { skills: ['C++', 'C#'] }, 'needs_verification'],
  ['Must be Canadian citizens unless sponsored by an employer.', { residencyStatus: 'international_student' }, 'needs_verification'],
];
for (const [text, changes, expected] of CASES) {
  test(`${expected}: ${text} ${JSON.stringify(changes)}`, () => {
    assert.equal(assess(text, { ...STUDENT, ...changes }).status, expected);
  });
}

test('an empty profile never matches or conflicts with anything', () => {
  for (const [text] of CASES) assert.match(assess(text, EMPTY_PROFILE).status, /^(?:unknown|needs_verification)$/, text);
  assert.equal(assess('Applicants must be at least 18 years of age.', EMPTY_PROFILE).status, 'unknown');
});

test('identity comes only from the user’s own answers', () => {
  const rule = 'Applicants must identify as Black or Indigenous.';
  // A name, school, place or citizenship that might hint at an identity changes nothing.
  const hints = { ...STUDENT, city: 'Iqaluit', region: 'NU', citizenship: 'NG', institution: 'First Nations University of Canada' };
  assert.equal(assess(rule, hints).status, 'unknown');
  assert.equal(assess(rule, identity('black', 'yes', 'Black')).status, 'applies');
  // Saying no to one alternative says nothing about the other.
  assert.equal(assess(rule, identity('black', 'no', 'Black')).status, 'unknown');
  const neither = { ...STUDENT, identities: [{ id: 'black', label: 'Black', answer: 'no' }, { id: 'indigenous', label: 'Indigenous', answer: 'no' }] };
  assert.equal(assess(rule, neither).status, 'does_not_apply');
});

test('identifying as Métis counts as Indigenous, but not the other way around', () => {
  assert.equal(assess('Applicants must identify as Indigenous.', identity('metis', 'yes', 'Métis')).status, 'applies');
  assert.equal(assess('Applicants must identify as Métis.', identity('indigenous', 'yes', 'Indigenous')).status, 'unknown');
});

test('an identity in the user’s own words matches the same words', () => {
  const profile = { ...STUDENT, identities: [{ id: 'custom:sikh', label: 'Sikh', answer: 'yes', custom: true }] };
  assert.equal(assess('Applicants must identify as Sikh.', profile).status, 'applies');
  assert.equal(assess('Applicants must identify as Buddhist.', profile).status, 'needs_verification');
});

test('a preference that does not match never counts as a conflict', () => {
  const item = assess('Fourth-year students are preferred.');
  assert.equal(item.status, 'informational');
  assert.match(item.explanation, /preference, not a requirement/);
});

test('no explanation claims the user is eligible', () => {
  for (const [text, changes] of CASES) {
    assert.doesNotMatch(assess(text, { ...STUDENT, ...changes }).explanation, /you(?:’re| are) (?:officially )?eligible|you qualify/i);
  }
});

test('age is exact from a date of birth, and widens when a typed age gets old', () => {
  const born = (birthDate) => ageRange({ birthDate }, TODAY);
  assert.deepEqual(born('2008-06-15'), { min: 18, max: 18 });
  assert.deepEqual(born('2008-06-16'), { min: 17, max: 17 });
  assert.deepEqual(ageRange({ age: 17, ageRecordedOn: '2026-01-01' }, TODAY), { min: 17, max: 18 });
  const stale = { ...STUDENT, age: 17, ageRecordedOn: '2026-01-01' };
  assert.equal(assess('Applicants must be at least 18 years of age.', stale).status, 'needs_verification');
});

test('wording taken from real postings', () => {
  const profile = { ...identity('black', 'yes', 'Black'), residencyStatus: 'citizen' };
  const status = (text) => assess(text, profile)?.status;
  assert.equal(status('Applicants must be members of the Black or Indigenous (First Nations, Métis, and Inuit peoples) communities.'), 'applies');
  assert.equal(status('Applicants must self-identify as Black/African Canadian and are required to submit a brief statement'), 'applies');
  assert.equal(status('To be awarded to up to two full-time, domestic undergraduate students who self-identify as Black.'), 'needs_verification');
  // About willingness to travel, not work authorization.
  assert.equal(status('You must be willing and able to work out of one of these locations to qualify.'), 'needs_verification');
});
