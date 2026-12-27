/**
 * The specific details the extension may offer to ask about, and how an answer
 * changes the profile.
 *
 * What belongs in the general profile (age, country, education and so on) and
 * anything about identity is deliberately not here. If the user left it blank,
 * it stays Unknown.
 *
 * Questions are named by id. Most ids are profile fields. "language:French"
 * and "certification:First Aid" carry their subject with them.
 */
import {
  AGE_BANDS, BUSINESS_STAGES, COMPLETED_LEVELS, EMPLOYMENT_STATUS, EMPTY_PROFILE, GPA_SCALES, ORGANIZATION_TYPES,
} from './constants.js';
import { normalizeText } from './helpers.js';
import { COUNTRIES, INDUSTRIES, REGIONS } from '../scripts/vocabulary.js';

const YES_NO = [['yes', 'Yes'], ['no', 'No']];
const COUNTRY_OPTIONS = COUNTRIES.map(({ code, name }) => [code, name]);
const GPA_SCALE_OPTIONS = Object.entries(GPA_SCALES).sort((a, b) => a[0] - b[0]);
const LENGTH_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8].map((years) => [years, `${years} ${years === 1 ? 'year' : 'years'}`]);

const choice = (label, prompt, options) => ({ type: 'choice', label, prompt, options });
const number = (label, prompt, limits) => ({ type: 'number', label, prompt, ...limits });
const yesNo = (label, prompt) => ({ type: 'yesNo', label, prompt, options: YES_NO });
/** Answering one of these says that the user has a business. */
const business = (question) => ({ ...question, business: true });

const CATALOGUE = {
  gpa: { type: 'gpa', label: 'GPA', prompt: 'What is your GPA?', scales: GPA_SCALE_OPTIONS },
  goodStanding: yesNo('Good academic standing', 'Are you in good academic standing?'),
  completedLevel: choice('Highest education completed', 'What is the highest education you’ve completed?', Object.entries(COMPLETED_LEVELS)),
  programLength: choice('Length of your program', 'How long is your program?', LENGTH_OPTIONS),
  graduationYear: number('Expected graduation year', 'What year do you expect to graduate?', { min: 2000, max: 2060, whole: true }),
  yearsExperience: number('Years of work experience', 'How many years of work experience do you have?', { min: 0, max: 70 }),
  driversLicence: yesNo('Driver’s licence', 'Do you have a driver’s licence?'),
  householdIncome: number('Household income per year', 'What is your household income per year?', { min: 0, max: 1e7, money: true }),
  employmentStatus: choice('Employment status', 'What is your employment status?', Object.entries(EMPLOYMENT_STATUS)),
  previousFunding: yesNo('Received a grant or award before', 'Have you received a grant, scholarship or award before?'),

  ownsBusiness: yesNo('Runs a business or organization', 'Do you run a business or organization?'),
  organizationType: business(choice('Organization type', 'What type of organization do you run?', Object.entries(ORGANIZATION_TYPES))),
  businessStage: business(choice('Business stage', 'What stage is your business at?', Object.entries(BUSINESS_STAGES))),
  industry: business(choice('Industry', 'What industry is your business in?', [...INDUSTRIES.map(({ id, label }) => [id, label]), ['other', 'Other']])),
  annualRevenue: business(number('Annual revenue', 'What is your business’s annual revenue?', { min: 0, max: 1e12, money: true })),
  employees: business(number('Number of employees', 'How many employees do you have?', { min: 0, max: 1e7, whole: true })),
  businessStartYear: business(number('Year your business started', 'What year did your business start?', { min: 1800, max: 2100, whole: true })),
  businessCountry: business(choice('Country of your business', 'Which country is your business in?', COUNTRY_OPTIONS)),
  businessRegion: business(choice('Province or state of your business', 'Which province or state is your business in?')),
};

/** Kept from version 3.0, which asked for an age range. Shown in the profile, never asked. */
const AGE_BAND = choice('Age range', '', Object.entries(AGE_BANDS).map(([id, [label]]) => [id, label]));

/** Saved details that have no place on the general form. The profile page lists them separately. */
export const EXTRA_FIELDS = [
  'ageBand', 'employmentStatus', 'ownsBusiness', 'organizationType', 'businessStage', 'industry', 'annualRevenue', 'employees',
  'businessStartYear', 'businessCountry', 'businessRegion', 'previousFunding',
];

function splitId(id) {
  const at = id.indexOf(':');
  return at === -1 ? [id, ''] : [id.slice(0, at), id.slice(at + 1)];
}

/** The key for the user's own answer to one exact rule, saved by version 3.0. */
export const ruleKey = (text) => `rule:${normalizeText(text)}`;

/** Everything needed to show a question, or null when this detail is never asked about. */
export function describeQuestion(id, profile = EMPTY_PROFILE) {
  const [kind, subject] = splitId(id);
  if (kind === 'language' && subject) return yesNo(`Speaks ${subject} well`, `Do you speak ${subject} well?`);
  if (kind === 'certification' && subject) return yesNo(`${subject} certification`, `Do you have ${subject} certification?`);
  if (!Object.hasOwn(CATALOGUE, id)) return null;
  if (id !== 'businessRegion') return CATALOGUE[id];
  // Provinces and states are listed only for some countries. Elsewhere the name is typed.
  const regions = Object.entries(REGIONS[profile.businessCountry] ?? {}).sort((a, b) => a[1].localeCompare(b[1]));
  return { ...CATALOGUE[id], type: regions.length ? 'choice' : 'text', options: regions };
}

/** Like describeQuestion, for a detail that is already saved. */
export function describeSaved(id, profile) {
  return id === 'ageBand' ? AGE_BAND : describeQuestion(id, profile);
}

/** Checks an answer. @returns {string|null} a message for the user, or null when it's fine */
export function findProblem(question, value) {
  if (question.type === 'gpa') {
    if (value.gpa == null || !(value.gpa >= 0)) return 'Enter your GPA as a number.';
    if (!value.gpaScale) return 'Choose the scale your GPA is on.';
    return value.gpa > value.gpaScale ? 'Your GPA is higher than its scale.' : null;
  }
  if (question.type === 'number') {
    const { min, max, whole, money } = question;
    if (value == null || !(value >= min && value <= max)) return money ? 'Enter a number, without a currency sign.' : `Enter a number between ${min} and ${max}.`;
    return whole && !Number.isInteger(value) ? 'Enter a whole number.' : null;
  }
  if (question.options?.length) return question.options.some(([option]) => String(option) === String(value)) ? null : 'Choose an answer first.';
  return String(value).trim() ? null : 'Type an answer first.';
}

/** An answer in words, such as "3.7 out of 4.0". */
export function describeAnswer(question, value) {
  if (question.type === 'gpa') {
    const scale = GPA_SCALES[value.gpaScale];
    return scale === 'percent' ? `${value.gpa}%` : `${value.gpa} ${scale}`;
  }
  if (question.money) return `$${value.toLocaleString('en')}`;
  return question.options?.find(([option]) => String(option) === String(value))?.[1] ?? String(value);
}

/** Does the saved profile already say this? */
export function isAnswered(profile, id) {
  const [kind, subject] = splitId(id);
  if (!subject) return profile[id] != null && profile[id] !== '';
  if (profile.specificAnswers.some((item) => item.key === id)) return true;
  return (kind === 'language' ? profile.languages : profile.skills).some((item) => normalizeText(item) === normalizeText(subject));
}

/** Returns a copy of the profile with one answer added. */
export function applyAnswer(profile, id, value) {
  const [kind, subject] = splitId(id);
  if (subject) {
    const specificAnswers = profile.specificAnswers.filter((item) => item.key !== id);
    // A yes belongs in the profile's own lists. Those can't hold a no, so it is kept beside them.
    if (value === 'yes') {
      const list = kind === 'language' ? 'languages' : 'skills';
      return { ...profile, specificAnswers, [list]: [...profile[list], subject] };
    }
    return { ...profile, specificAnswers: [...specificAnswers, { key: id, label: describeQuestion(id).label, answer: value }] };
  }
  if (id === 'gpa') return { ...profile, ...value };
  const next = { ...profile, [id]: id === 'programLength' ? Number(value) : typeof value === 'string' ? value.trim() : value };
  if (CATALOGUE[id].business) next.ownsBusiness = 'yes';
  return next;
}
