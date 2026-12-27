import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_PROFILE } from '../utils/constants.js';
import { STUDENT, analyze, assess, heading, listItem } from './testHelpers.js';

const OWNER = {
  ...EMPTY_PROFILE, ownsBusiness: 'yes', organizationType: 'corporation', businessStage: 'startup', industry: 'technology',
  annualRevenue: 250000, employees: 8, businessStartYear: 2022, businessCountry: 'CA', businessRegion: 'ON',
};

/** [sentence, profile changes, expected status] */
const CASES = [
  ['Businesses must be located in Ontario.', {}, 'applies'],
  ['Businesses must be located in Ontario.', { businessRegion: 'BC' }, 'does_not_apply'],
  ['Businesses must be located in Ontario.', { businessRegion: '' }, 'unknown'],
  ['Applicants must be a sole proprietorship, partnership or corporation.', {}, 'applies'],
  ['Applicants must be a registered charity or non-profit organization.', {}, 'does_not_apply'],
  ['Applicants must be a non-profit organization.', { organizationType: 'charity' }, 'applies'],
  ['Applicants must be a for-profit business.', { organizationType: 'cooperative' }, 'needs_verification'],
  ['Open to startups in the technology or agriculture sector.', {}, 'applies'],
  ['Open to startups in the technology or agriculture sector.', { industry: 'retail' }, 'does_not_apply'],
  ['Companies must be at the growth stage.', {}, 'needs_verification'],
  ['Businesses must have annual revenue between $30,000 and $5 million.', {}, 'applies'],
  ['Businesses must have annual revenue between $30,000 and $5 million.', { annualRevenue: 5000001 }, 'does_not_apply'],
  ['Businesses must have at least $1M in annual sales.', {}, 'does_not_apply'],
  ['Businesses must have annual revenue under $250,000.', {}, 'does_not_apply'],
  ['Businesses must have fewer than 50 employees.', { employees: 50 }, 'does_not_apply'],
  ['Businesses must have fewer than 50 employees.', { employees: 49 }, 'applies'],
  ['Businesses must have at least 5 full-time employees.', {}, 'needs_verification'],
  ['Businesses must have at least 5 full-time employees.', { employees: 4 }, 'does_not_apply'],
  ['Businesses must have been in operation for at least 2 years.', {}, 'applies'],
  ['Businesses must have been in operation for at least 2 years.', { businessStartYear: 2024 }, 'needs_verification'],
  ['Businesses must have been in operation for at least 2 years.', { businessStartYear: 2026 }, 'does_not_apply'],
  ['Businesses must have been in business for less than 5 years.', { businessStartYear: 2015 }, 'does_not_apply'],
  ['Applicants must be entrepreneurs.', {}, 'applies'],
  ['Applicants must be unemployed.', { employmentStatus: 'seeking' }, 'applies'],
  ['Applicants must be unemployed.', { employmentStatus: 'full_time' }, 'does_not_apply'],
  ['Applicants must be employed by a hospital.', { employmentStatus: 'full_time' }, 'needs_verification'],
  ['Previous recipients are not eligible.', { previousFunding: 'no' }, 'applies'],
  ['Previous recipients are not eligible.', { previousFunding: 'yes' }, 'needs_verification'],
  ['Applicants must have a First Aid certification.', { skills: ['first aid'] }, 'applies'],
];
for (const [text, changes, expected] of CASES) {
  test(`${expected}: ${text} ${JSON.stringify(changes)}`, () => assert.equal(assess(text, { ...OWNER, ...changes }).status, expected));
}

test('blank business details never match or conflict', () => {
  for (const [text] of CASES) assert.equal(assess(text, EMPTY_PROFILE).status, 'unknown', text);
});

test('someone who told us they have no business conflicts with business rules, not others', () => {
  const none = { ...STUDENT, ownsBusiness: 'no' };
  assert.equal(assess('Businesses must be located in Ontario.', none).status, 'does_not_apply');
  assert.equal(assess('Applicants must live in Ontario.', none).status, 'applies');
});

test('where a person lives says nothing about where their business is', () => {
  const text = 'Businesses must be located in Ontario.';
  assert.match(assess(text, STUDENT).explanation, /where your business is/);
  const [only] = analyze([heading('Eligible businesses'), listItem('Be located in Ontario')], STUDENT).requirements;
  assert.equal(only.category, 'business');
});

test('business words about a past job or another company are not business rules', () => {
  for (const text of ['Must have experience working at a startup.', 'Must be a member of a student organization.', 'Must be a co-operative education student.']) {
    assert.notEqual(assess(text, OWNER)?.category, 'business', text);
  }
});
