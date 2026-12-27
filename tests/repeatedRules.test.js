import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_PROFILE } from '../utils/constants.js';
import { analyze, heading, listItem, paragraph } from './testHelpers.js';

const RESIDENT = { ...EMPTY_PROFILE, age: 18, birthDate: '2007-08-30', country: 'CA', region: 'ON', city: 'Toronto' };
const RULES = [heading('Who Can Apply'), paragraph('To apply you must:')];
const one = (text, profile = RESIDENT) => analyze([...RULES, listItem(text)], profile).requirements[0];
const INCOME = 'Have a total after tax family income (for all family members over the age of 18) below the Low-Income Measure After-Tax (LIM-AT) threshold';

test('a rule stated twice counts once and is marked in both places', () => {
  const { requirements } = analyze([
    heading('Eligibility Requirements'), paragraph('An applicant must meet the following criteria:'),
    listItem('Be 18 years of age or older (Main Applicant)', 1), listItem('Live in the city of Toronto', 1),
    ...RULES,
    listItem('Be 18 years of age or older (Main Applicant)', 2), listItem('Live in the City of Toronto', 2),
  ], RESIDENT);
  assert.deepEqual(requirements.map(({ status, places }) => [status, places.map((place) => place.blockId)]), [['applies', [2, 6]], ['applies', [3, 7]]]);
});

test('a rule seen first as general information keeps the firmer reading', () => {
  const { requirements } = analyze([heading('Eligibility'), paragraph('Residents of Toronto enjoy our many different local programs'), ...RULES, listItem('Residents of Toronto enjoy our many different local programs')], RESIDENT);
  assert.equal(requirements.length, 1);
  assert.equal(requirements[0].requirementType, 'mandatory');
  assert.equal(requirements[0].places.length, 2);
});

test('"main applicant" and "city of" do not get in the way of a match', () => {
  assert.equal(one('Be 18 years of age or older (Main Applicant)').status, 'applies');
  assert.equal(one('Be 21 years of age or older (Main Applicant)').status, 'does_not_apply');
  assert.equal(one('Live in the City of Toronto').status, 'applies');
  assert.equal(one('Live in the City of Toronto', { ...RESIDENT, city: 'Ottawa' }).status, 'needs_verification');
  assert.equal(one('Live in the City of Toronto', EMPTY_PROFILE).status, 'unknown');
});

test('an income limit without an amount is one rule to check, never a match', () => {
  for (const profile of [RESIDENT, EMPTY_PROFILE, { ...RESIDENT, householdIncome: 20000, financialNeed: 'yes' }]) {
    const result = one(INCOME, profile);
    assert.equal(result.status, 'needs_verification');
    assert.equal(result.category, 'financial');
    assert.match(result.explanation, /Compare your family’s income/);
  }
  assert.equal(one('Have a household income below $80,000', { ...RESIDENT, householdIncome: 20000 }).status, 'applies');
});

test('papers to send in are not eligibility rules', () => {
  const papers = analyze([
    heading('Who Can Apply'), paragraph('Provide one of the following as proof of income:'),
    listItem('Income documents for you and any family members 18 years old or older', 1), listItem('Program identification number for recipients of:', 1),
    listItem('Ontario Disability Support Program (ODSP)', 2),
  ], RESIDENT).requirements;
  assert.deepEqual(papers.filter((item) => item.requirementType !== 'informational'), []);
  for (const lead of ['You must have proof of one of the following:', 'We provide funding to:', 'Eligible applicants (supporting documents required):']) {
    assert.equal(analyze([heading('Who Can Apply'), paragraph(lead), listItem('Residents of Toronto')], RESIDENT).requirements.at(-1)?.status, 'applies', lead);
  }
});

test('pointers, table labels and footnotes are not rules, but real ones stay', () => {
  const cell = (text, extra) => ({ kind: 'cell', text, level: null, listId: null, ...extra });
  const rules = (blocks) => analyze([heading('Who Can Apply'), ...blocks], RESIDENT).requirements.filter((item) => item.requirementType === 'mandatory');
  assert.deepEqual(rules([
    listItem('Go to “Who Can Apply” tab for more details.'), cell('Family Size*', { columnLabel: true }), cell('2 people'),
    cell('*Total income will only be calculated for family members aged 18 and above.'),
  ]), []);
  assert.equal(rules([cell('Valid driver’s licence'), cell('*Applicants must be 18 or older'), cell('*Open to residents of Toronto only')]).length, 3);
});
