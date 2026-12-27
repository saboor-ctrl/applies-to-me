/**
 * Compares structured conditions with the saved profile. Fully deterministic.
 *
 * Every check answers yes, no or unknown. A blank profile field is always
 * unknown, never a yes or a no, and nothing is inferred from another field.
 */
import {
  AGE_BANDS, BUSINESS_STAGES, COMPLETED_LEVELS, EDUCATION_LEVELS, EMPLOYMENT_STATUS, ENROLLMENT, ORGANIZATION_TYPES,
  REQUIREMENT_TYPE, RESIDENCY_STATUS, STATUS, YEARS_OF_STUDY,
} from '../utils/constants.js';
import { ageRange, joinList, normalizeText, unique } from '../utils/helpers.js';
import { FIELD_BY_ID, IDENTITY_BY_ID, INDUSTRY_BY_ID, ageOfMajority, countryName, fieldIsWithin, fieldsInText, REGIONS } from './vocabulary.js';
import { BUSINESS_KINDS } from './businessConditions.js';
import { ruleKey } from '../utils/questions.js';

const YES = 'yes';
const NO = 'no';
const UNKNOWN = 'unknown';

const answer = (result, reason, confidence = 1) => ({ result, reason, confidence });
/** Unknown because of a gap in the profile. `ids` name the questions in utils/questions.js that would fill it. */
const ask = (ids, reason) => ({ ...answer(UNKNOWN, reason), missing: [ids].flat() });
const missing = (id, what) => ask(id, `You haven’t added ${what} to your profile.`);
const money = (amount) => `$${amount.toLocaleString('en')}`;
const inRange = (value, { min, max }) => (min == null || value >= min) && (max == null || value <= max);

/** A yes or no the user gave to one specific question, such as a certification. */
function specificAnswer(profile, key) {
  return profile.specificAnswers.find((item) => item.key === key)?.answer;
}

/** Rules about a business don't fit someone who told us they don't have one. */
const aboutBusiness = (check) => (condition, profile, today) =>
  (profile.ownsBusiness === 'no' ? answer(NO, 'Your profile says you don’t run a business or organization.') : check(condition, profile, today));
const levelName = (level) => EDUCATION_LEVELS[level].toLowerCase().replace('phd', 'PhD');

const CHECKS = {
  age(condition, profile, today) {
    const age = ageRange(profile, today);
    if (!age) return missing('ageBand', 'your age');
    const { min, max } = condition;
    const reason = age.min === age.max ? `Your profile says you are ${age.min}.`
      : profile.age == null ? `Your age range is ${AGE_BANDS[profile.ageBand][0].toLowerCase()}.`
      : `Your saved age may be out of date. You could be ${age.min} or ${age.max} now.`;
    // An age range that only partly fits needs the exact age. It replaces the range.
    const unsettled = (text) => (profile.age == null && age.min !== age.max ? ask('age', text) : answer(UNKNOWN, text));
    if (condition.unclearMin && age.min === min) {
      return unsettled(`${reason} The wording doesn’t make clear whether ${min} itself counts.`);
    }
    if (inRange(age.min, condition) && inRange(age.max, condition)) return answer(YES, reason);
    // The two ranges can still overlap in the middle, as with 18 to 24 and "ages 19 to 22".
    if ((max != null && age.min > max) || (min != null && age.max < min)) return answer(NO, reason);
    return unsettled(reason);
  },

  ageOfMajority(condition, profile, today) {
    const majority = ageOfMajority(profile.country, profile.region);
    if (!majority) {
      const gap = !profile.country ? ['country'] : REGIONS[profile.country] && !profile.region ? ['region'] : [];
      return ask(gap, 'The age of majority depends on where you live. Add your province or state, or check it yourself.');
    }
    const outcome = CHECKS.age({ min: majority, max: null }, profile, today);
    return { ...outcome, reason: `${outcome.reason} The age of majority where you live is ${majority}.` };
  },

  level(condition, profile) {
    const { educationLevel, enrollment } = profile;
    if (!educationLevel) return missing('educationLevel', 'your education level');
    if (educationLevel === 'other') return answer(UNKNOWN, 'Your education level is saved as “Other”, so this needs a manual check.');
    const reason = `Your current education level is ${levelName(educationLevel)}.`;
    if (!condition.levels.includes(educationLevel)) return answer(NO, reason);
    if (enrollment === 'not_enrolled') {
      return answer(UNKNOWN, `${reason} Your profile also says you aren’t currently enrolled.`);
    }
    return answer(YES, reason);
  },

  completedLevel(condition, profile) {
    const order = Object.keys(COMPLETED_LEVELS);
    if (!profile.completedLevel) return missing('completedLevel', 'your highest completed education');
    const reason = `Your highest completed education is: ${COMPLETED_LEVELS[profile.completedLevel].toLowerCase()}.`;
    return answer(order.indexOf(profile.completedLevel) >= order.indexOf(condition.level) ? YES : NO, reason);
  },

  year(condition, profile) {
    const { educationLevel, yearOfStudy } = profile;
    if (educationLevel === 'high_school') return answer(NO, 'Your current education level is high school.');
    if (condition.completed && ['graduate', 'phd'].includes(educationLevel)) {
      return answer(UNKNOWN, `Your current education level is ${levelName(educationLevel)}, so check how earlier years of study count.`);
    }
    if (!yearOfStudy) return missing('yearOfStudy', 'your year of study');
    return answer(condition.years.includes(yearOfStudy) ? YES : NO, `You are in ${YEARS_OF_STUDY[yearOfStudy].toLowerCase()}.`);
  },

  enteringYear({ year }, profile) {
    if (profile.educationLevel === 'high_school') {
      return year === 1 ? answer(UNKNOWN, 'You are in high school, so check whether you’ll be starting your first year in time.')
        : answer(NO, 'Your current education level is high school.');
    }
    if (!profile.yearOfStudy) return missing('yearOfStudy', 'your year of study');
    const reason = `You are in ${YEARS_OF_STUDY[profile.yearOfStudy].toLowerCase()}.`;
    if (profile.yearOfStudy === year || profile.yearOfStudy === year - 1) {
      return answer(UNKNOWN, `${reason} Check which year you’ll be in when this starts.`);
    }
    return answer(NO, reason);
  },

  finalYear(condition, profile) {
    const { programLength, yearOfStudy } = profile;
    if (profile.educationLevel === 'high_school' && condition.before) return answer(NO, 'Your current education level is high school.');
    if (programLength && yearOfStudy && !condition.entering && profile.educationLevel !== 'high_school') {
      const reason = `You are in ${YEARS_OF_STUDY[yearOfStudy].toLowerCase()} of a ${programLength}-year program.`;
      // Year 5 means "fifth or above", so a longer program can't be placed exactly.
      if (yearOfStudy === 5 && programLength > 5) return answer(UNKNOWN, reason);
      const wanted = programLength - (condition.before ?? 0);
      return answer(yearOfStudy === wanted || condition.years.includes(yearOfStudy) ? YES : NO, reason);
    }
    if (condition.years.includes(profile.yearOfStudy) && profile.educationLevel !== 'high_school') {
      return answer(YES, `You are in ${YEARS_OF_STUDY[profile.yearOfStudy].toLowerCase()}.`);
    }
    const gaps = [...(yearOfStudy ? [] : ['yearOfStudy']), ...(programLength || condition.entering ? [] : ['programLength'])];
    return ask(gaps, 'This depends on how long your program is. Add your year and program length to your profile.');
  },

  field(condition, profile) {
    const studied = `${profile.fieldOfStudy} ${profile.degree}`.trim();
    if (!studied) return missing('fieldOfStudy', 'your field of study');
    const wanted = condition.field;
    const mine = unique(fieldsInText(studied));
    const reason = `Your field of study is ${profile.fieldOfStudy || profile.degree}.`;
    if (mine.some((id) => fieldIsWithin(id, wanted))) return answer(YES, reason);
    // A broad field, such as "engineering", may or may not include the one asked for.
    if (!mine.length || mine.some((id) => fieldIsWithin(wanted, id))) {
      return answer(UNKNOWN, `${reason} Check whether it counts as ${FIELD_BY_ID.get(wanted).label}.`);
    }
    return answer(NO, reason, 0.95);
  },

  relatedField(condition, profile) {
    if (!profile.fieldOfStudy) return missing('fieldOfStudy', 'your field of study');
    return answer(UNKNOWN, `Your field of study is ${profile.fieldOfStudy}. The organization decides what counts as a related field.`);
  },

  graduationYear(condition, profile) {
    const year = profile.graduationYear;
    if (!year) return missing('graduationYear', 'your expected graduation year');
    const reason = `Your expected graduation year is ${year}.`;
    const { years, min = null, max = null, partial } = condition;
    const inside = years ? years.includes(year) : (min == null || year >= min) && (max == null || year <= max);
    if (!inside) return answer(NO, reason);
    const onEdge = years || year === min || year === max;
    if (partial && onEdge) return answer(UNKNOWN, `${reason} The page also gives a month or season, so check the exact date.`);
    return answer(YES, reason);
  },

  identity(condition, profile) {
    const given = new Map(profile.identities.map((item) => [item.id, item]));
    // An answer covers a wider group only by definition: Inuit are an Indigenous people.
    const yes = profile.identities.filter(
      (item) => item.answer === 'yes' &&
        condition.ids.some((id) => id === item.id || IDENTITY_BY_ID.get(item.id)?.includedIn === id),
    );
    if (yes.length) return answer(YES, `You told us you identify as ${joinList(yes.map((item) => IDENTITY_BY_ID.get(item.id)?.phrase ?? item.label), 'and')}.`);
    if (condition.ids.every((id) => given.get(id)?.answer === 'no')) {
      return answer(NO, `You told us you don’t identify as ${condition.label}.`);
    }
    return ask(condition.ids.filter((id) => !given.has(id)).map((id) => `identity:${id}`), `You haven’t said in your profile whether you identify as ${condition.label}.`);
  },

  location(condition, profile) {
    const { place, outside } = condition;
    if (!profile.country) return missing('country', 'your country');
    const mine = [profile.city, REGIONS[profile.country]?.[profile.region] ?? profile.region, countryName(profile.country)]
      .filter(Boolean).join(', ');
    const reason = `Your profile location is ${mine}.`;
    const decide = (inside) => answer(inside !== outside ? YES : NO, reason);
    if (place.country !== profile.country) return decide(false);
    if (!place.region) return decide(true);
    if (!profile.region) return missing('region', 'your province or state');
    if (place.region !== profile.region) return decide(false);
    if (!place.city) return decide(true);
    if (!profile.city) return missing('city', 'your city');
    if (normalizeText(place.city) === normalizeText(profile.city)) return decide(true);
    return answer(UNKNOWN, `${reason} Check whether it counts as ${place.label}.`);
  },

  status(condition, profile) {
    const { country, residencyStatus, citizenship } = profile;
    const wantsCitizen = condition.statuses.includes('citizen');
    if (condition.statuses.includes('international_student')) {
      if (!residencyStatus) return missing('residencyStatus', 'your citizenship or immigration status');
      if (condition.country && !country) return missing('country', 'your country');
      if (condition.country && condition.country !== country) return answer(UNKNOWN, `This is about status in ${countryName(condition.country)}.`);
      return answer(residencyStatus === 'international_student' ? YES : NO, statusReason(profile));
    }
    if (condition.country && wantsCitizen && citizenship === condition.country) {
      return answer(YES, `Your country of citizenship is ${countryName(citizenship)}.`);
    }
    if (!residencyStatus) return missing('residencyStatus', 'your citizenship or immigration status');
    if (condition.country && !country) return missing('country', 'your country');
    if (condition.country && condition.country !== country) {
      return answer(UNKNOWN, `Your profile doesn’t say what status you have in ${countryName(condition.country)}.`);
    }
    if (residencyStatus === 'other') return answer(UNKNOWN, 'Your status is saved as “Other”, so this needs a manual check.');
    const matches = condition.statuses.includes(residencyStatus);
    if (!condition.country) return answer(UNKNOWN, `${statusReason(profile)} The page doesn’t say which country this is about.`);
    return answer(matches ? YES : NO, statusReason(profile));
  },

  workAuthorization(condition, profile) {
    const { country, residencyStatus, workAuthorized } = profile;
    if (condition.country && country && condition.country !== country) {
      return answer(UNKNOWN, `Your profile doesn’t say whether you can work in ${countryName(condition.country)}.`);
    }
    if (!workAuthorized) return ask('workAuthorized', 'Your profile doesn’t say whether you are authorized to work.');
    if (!country) return missing('country', 'your country');
    const reason = `Your profile says you are ${workAuthorized === 'yes' ? '' : 'not '}authorized to work in ${countryName(country)}.`;
    if (!condition.country) return answer(UNKNOWN, `${reason} The page doesn’t say which country this is about.`);
    // A work permit is one way to be authorized. Citizens don't hold one, so check the wording.
    if (/permit/i.test(condition.text) && residencyStatus !== 'temporary_worker') {
      return answer(UNKNOWN, `${reason} Check whether a work permit itself is needed.`);
    }
    return answer(workAuthorized === 'yes' ? YES : NO, reason);
  },

  enrollment(condition, profile) {
    const { enrollment } = profile;
    if (!enrollment) return missing('enrollment', 'your enrollment status');
    const reason = `Your enrollment status is: ${ENROLLMENT[enrollment].toLowerCase()}.`;
    const matches = condition.value === 'any' ? enrollment !== 'not_enrolled' : enrollment === condition.value;
    return answer(matches ? YES : NO, reason);
  },

  institution(condition, profile) {
    if (!profile.institution) return missing('institution', 'your university or college');
    const reason = `Your school is ${profile.institution}.`;
    const mine = normalizeText(profile.institution);
    const wanted = normalizeText(condition.name);
    if (mine === wanted) return answer(YES, reason);
    const full = (name) => /\b(?:university|college|polytechnic)\b/.test(name);
    const overlaps = mine.includes(wanted) || wanted.includes(mine);
    return overlaps || !full(mine) ? answer(UNKNOWN, `${reason} Check whether it counts here.`) : answer(NO, reason, 0.9);
  },

  institutionCountry(condition, profile) {
    if (!profile.institutionCountry) return missing('institutionCountry', 'the country of your school');
    const reason = `Your school is in ${countryName(profile.institutionCountry)}.`;
    if (profile.institutionCountry !== condition.country) return answer(NO, reason);
    return condition.exact ? answer(YES, reason) : answer(UNKNOWN, `${reason} Check whether it is in ${condition.label}.`);
  },

  goodStanding(condition, profile) {
    if (!profile.goodStanding) return ask('goodStanding', 'Your profile doesn’t say whether you’re in good academic standing.');
    return answer(profile.goodStanding === 'yes' ? YES : NO, `Your profile says you’re ${profile.goodStanding === 'yes' ? '' : 'not '}in good academic standing.`);
  },

  driversLicence({ specific }, profile) {
    if (!profile.driversLicence) return ask('driversLicence', 'Your profile doesn’t say whether you have a driver’s licence.');
    if (profile.driversLicence === 'no') return answer(NO, 'Your profile says you don’t have a driver’s licence.');
    return specific ? answer(UNKNOWN, 'You have a driver’s licence. Check that it’s the class this page asks for.')
      : answer(YES, 'Your profile says you have a driver’s licence.');
  },

  language({ language }, profile) {
    const id = `language:${language}`;
    if (profile.languages.some((item) => normalizeText(item) === normalizeText(language))) return answer(YES, `Your languages include ${language}.`);
    if (specificAnswer(profile, id) === 'no') return answer(NO, `You told us you don’t speak ${language} well.`);
    return ask(id, `Your languages don’t include ${language}.`);
  },

  income({ max, household }, profile) {
    if (profile.householdIncome == null) return missing('householdIncome', 'your household income');
    const reason = `Your household income is saved as $${profile.householdIncome.toLocaleString('en')}.`;
    if (!household) return answer(UNKNOWN, `${reason} The page doesn’t say whose income counts.`);
    return answer(profile.householdIncome <= max ? YES : NO, `${reason} Check the currency and how income is defined.`, 0.8);
  },

  incomeMeasure(condition, { householdIncome }) {
    const mine = householdIncome == null ? '' : `Your household income is saved as ${money(householdIncome)}. `;
    return answer(UNKNOWN, `${mine}This limit isn’t a single amount and may depend on family size. Compare your family’s income with the figures the page gives.`);
  },

  financialNeed(condition, profile) {
    if (!profile.financialNeed) return ask('financialNeed', 'Your profile doesn’t say whether you have financial need.');
    if (profile.financialNeed === 'no') return answer(NO, 'Your profile says you don’t have financial need.');
    return answer(YES, 'Your profile says you have financial need. You may be asked to show proof.', 0.8);
  },

  experience(condition, profile) {
    if (profile.yearsExperience == null) return missing('yearsExperience', 'your years of experience');
    const years = profile.yearsExperience;
    const reason = `Your profile lists ${years} ${years === 1 ? 'year' : 'years'} of experience.`;
    if (years < condition.min) return answer(NO, reason);
    return condition.specific ? answer(UNKNOWN, `${reason} Check that it is the kind this page asks for.`) : answer(YES, reason);
  },

  gpa(condition, profile) {
    if (profile.gpa == null || !profile.gpaScale) return missing('gpa', 'your GPA');
    const scale = profile.gpaScale;
    const reason = `Your GPA is ${scale === 100 ? `${profile.gpa}%` : `${profile.gpa} out of ${scale}`}.`;
    const { min, above } = condition;
    const meets = above ? profile.gpa > min : profile.gpa >= min;
    // No common scale tops out below 4, so meeting an unstated scale's number on a 4.0 scale meets it on any other.
    if (!condition.scale && scale === 4 && min > 1 && min <= 4 && meets) {
      return answer(YES, `${reason} The page doesn’t state its scale, so check it.`, 0.8);
    }
    if (condition.scale !== scale) return answer(UNKNOWN, `${reason} ${condition.scale ? 'The page uses a different scale.' : 'The page doesn’t state its scale.'}`);
    return answer(meets ? YES : NO, reason);
  },

  employmentStatus({ statuses, specific }, { employmentStatus }) {
    if (!employmentStatus) return missing('employmentStatus', 'your employment status');
    const reason = `Your employment status is: ${EMPLOYMENT_STATUS[employmentStatus].toLowerCase()}.`;
    if (!statuses.includes(employmentStatus)) {
      // Working for yourself full-time may count as full-time work, and some retired people count as unemployed.
      const unsure = employmentStatus === 'self_employed' ? statuses.includes('full_time') || statuses.includes('part_time')
        : employmentStatus === 'retired' && statuses.includes('not_working');
      return unsure ? answer(UNKNOWN, `${reason} Check whether that counts here.`) : answer(NO, reason);
    }
    return specific ? answer(UNKNOWN, `${reason} Check that it’s the kind of work this page asks for.`) : answer(YES, reason);
  },

  ownsBusiness(condition, { ownsBusiness }) {
    if (!ownsBusiness) return ask('ownsBusiness', 'Your profile doesn’t say whether you run a business or organization.');
    return answer(YES, 'Your profile says you run a business or organization.');
  },

  organizationType({ types }, { organizationType: mine }) {
    if (!mine) return missing('organizationType', 'your organization type');
    const reason = `Your organization type is: ${ORGANIZATION_TYPES[mine].toLowerCase()}.`;
    if (types.includes(mine)) return answer(YES, reason);
    // These can overlap: a co-operative may be incorporated, and a non-profit may also be a charity.
    const mayOverlap = ['cooperative', 'social_enterprise', 'other'].includes(mine) || types.includes('social_enterprise') ||
      (mine === 'nonprofit' && (types.includes('charity') || types.includes('corporation') && types.length === 1)) ||
      (mine === 'charity' && types.includes('corporation') && types.length === 1);
    return mayOverlap ? answer(UNKNOWN, `${reason} Check whether it also counts as a ${joinList(types.map((type) => ORGANIZATION_TYPES[type].toLowerCase()))}.`)
      : answer(NO, reason);
  },

  businessStage({ stages }, { businessStage: mine }) {
    if (!mine) return missing('businessStage', 'your business stage');
    const reason = `Your business stage is: ${BUSINESS_STAGES[mine].toLowerCase()}.`;
    if (stages.includes(mine)) return answer(YES, reason, 0.9);
    // Organizations draw the line between neighbouring stages differently.
    const order = Object.keys(BUSINESS_STAGES);
    const close = stages.some((stage) => Math.abs(order.indexOf(stage) - order.indexOf(mine)) === 1);
    return close ? answer(UNKNOWN, `${reason} Check how this page defines the stage it asks for.`) : answer(NO, reason, 0.9);
  },

  businessAge(condition, { businessStartYear }, today) {
    if (!businessStartYear) return missing('businessStartYear', 'the year your business started');
    const reason = `Your business started in ${businessStartYear}.`;
    const most = today.getFullYear() - businessStartYear + 1;
    // Only the year is saved, so the true age lies between `most - 2` and `most` years.
    const least = Math.max(0, most - 2);
    const limits = { min: condition.min, max: condition.max };
    if (inRange(least, limits) && inRange(most, limits)) return answer(YES, reason);
    if ((condition.max != null && least >= condition.max && most > condition.max) || (condition.min != null && most <= condition.min)) return answer(NO, reason);
    return answer(UNKNOWN, `${reason} Check the exact date against this rule.`);
  },

  industry(condition, { industry }) {
    if (!industry) return missing('industry', 'your industry');
    const reason = `Your industry is: ${INDUSTRY_BY_ID.get(industry)?.label ?? 'other'}.`;
    if (industry === condition.industry) return answer(YES, reason, 0.9);
    return answer(industry === 'other' ? UNKNOWN : NO, reason, 0.85);
  },

  revenue(condition, { annualRevenue }) {
    if (annualRevenue == null) return missing('annualRevenue', 'your annual revenue');
    return answer(inRange(annualRevenue, condition) ? YES : NO, `Your annual revenue is saved as ${money(annualRevenue)}. Check the currency.`, 0.9);
  },

  employees(condition, { employees }) {
    if (employees == null) return missing('employees', 'your number of employees');
    const reason = `Your profile says you have ${employees} ${employees === 1 ? 'employee' : 'employees'}.`;
    // "5 full-time employees" can't be settled by a total that meets it.
    if (condition.specific && (condition.min == null || employees >= condition.min)) return answer(UNKNOWN, `${reason} Check which kinds of employees count.`);
    return answer(inRange(employees, condition) ? YES : NO, reason);
  },

  businessLocation({ place, outside }, { businessCountry, businessRegion }) {
    if (!businessCountry) return missing('businessCountry', 'where your business is');
    const reason = `Your business is in ${[REGIONS[businessCountry]?.[businessRegion] ?? businessRegion, countryName(businessCountry)].filter(Boolean).join(', ')}.`;
    const decide = (inside) => answer(inside !== outside ? YES : NO, reason);
    if (place.country !== businessCountry) return decide(false);
    if (!place.region) return decide(true);
    if (!businessRegion) return missing('businessRegion', 'the province or state of your business');
    if (place.region !== businessRegion) return decide(false);
    return place.city ? answer(UNKNOWN, `${reason} Check whether it is in ${place.label}.`) : decide(true);
  },

  previousFunding({ specific }, { previousFunding }) {
    if (!previousFunding) return ask('previousFunding', 'Your profile doesn’t say whether you’ve received a grant or award before.');
    if (previousFunding === 'no') return answer(NO, 'Your profile says you haven’t received a grant or award before.');
    return specific ? answer(UNKNOWN, 'You’ve received a grant or award before. Check whether it’s the one this page means.')
      : answer(YES, 'Your profile says you’ve received a grant or award before.');
  },

  certification({ name }, profile) {
    const wanted = normalizeSkill(name);
    const mine = profile.skills.find((item) => normalizeSkill(item) === wanted);
    if (mine) return answer(YES, `Your profile lists ${mine}. Check that it’s current.`, 0.9);
    if (specificAnswer(profile, `certification:${name}`) === 'no') return answer(NO, `You told us you don’t have ${name} certification.`);
    return ask(`certification:${name}`, `Your profile doesn’t mention ${name} certification.`);
  },

  unrecognized(condition, profile) {
    const skill = profile.skills.find((item) => normalizeSkill(item) === normalizeSkill(condition.text));
    if (skill) return answer(YES, `Your profile lists ${skill}.`, 0.8);
    // Terms the user added in their own words match only when the page uses the same words.
    const own = profile.identities.find((item) => item.custom && normalizeText(item.label) === normalizeText(condition.text));
    if (own) {
      return own.answer === 'yes' ? answer(YES, `You told us you identify as ${own.label}.`)
        : answer(NO, `You told us you don’t identify as ${own.label}.`);
    }
    return answer(UNKNOWN, `Check this part yourself: “${condition.text}”.`, 0.6);
  },
};

for (const kind of BUSINESS_KINDS) CHECKS[kind] = aboutBusiness(CHECKS[kind]);

/** "Proficiency in C++" → "c++". Keeps + and #, which tell some skills apart. */
function normalizeSkill(text) {
  return text.toLowerCase()
    .replace(/^(?:(?:strong|working|basic|solid|some|prior|proven|demonstrated)\s+)*(?:(?:proficien(?:cy|t)|experienced?|skill(?:s|ed)?|knowledge|familiar(?:ity)?|expertise|certifi(?:ed|cation))\s+)?(?:(?:in|with|of|using)\s+)?/, '')
    .replace(/\s+(?:skills?|experience|certification|certified|programming)$/, '')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();
}

function statusReason({ country, residencyStatus }) {
  const where = country ? ` in ${countryName(country)}` : '';
  return `Your saved status${where} is: ${RESIDENCY_STATUS[residencyStatus].toLowerCase()}.`;
}

/** Folds repeated reasons, such as "…identify as A." and "…identify as B.", into one sentence. */
function mergeReasons(reasons) {
  const quoted = [];
  const merged = new Map();
  for (const reason of unique(reasons)) {
    const part = /^Check this part yourself: (.+)\.$/.exec(reason);
    if (part) {
      quoted.push(...part[1].split('”, “').map((text) => text.replace(/[“”]/g, '')));
      continue;
    }
    const [, stem, name] = /^(.*(?:whether you|you don’t) identify as|^Your languages (?:don’t )?include) (.+)\.$/.exec(reason) ?? [null, reason, null];
    merged.set(stem, [...(merged.get(stem) ?? []), ...(name ? [name] : [])]);
  }
  const sentences = [...merged].map(([stem, names]) => (names.length ? `${stem} ${joinList(names, /languages include$/.test(stem) ? 'and' : 'or')}.` : stem));
  // Long lists of unknown words don't help, so name the first few.
  if (quoted.length) {
    const names = unique(quoted).slice(0, 3).map((text) => `“${text}”`).join(', ');
    sentences.push(`Check this part yourself: ${names}.`);
  }
  return sentences;
}

/** Evaluates a condition tree with three-valued logic. */
export function evaluateTree(node, profile, today = new Date()) {
  if (node.condition) {
    const outcome = CHECKS[node.condition.kind](node.condition, profile, today);
    return { result: outcome.result, reasons: [outcome.reason], confidence: outcome.confidence, matched: outcome.result === YES, missing: outcome.missing ?? [] };
  }
  const children = node.children.map((child) => evaluateTree(child, profile, today));

  if (node.op === 'not') {
    const [child] = children;
    const flip = { yes: NO, no: YES, unknown: UNKNOWN };
    return { ...child, result: flip[child.result], matched: child.result === NO };
  }
  if (node.op === 'ambiguous') {
    if (children.every((child) => child.result === children[0].result)) return children[0];
    return { result: UNKNOWN, reasons: [children.some((child) => child.result === YES)
        ? 'The wording can be read more than one way, and only one reading matches you.'
        : 'The wording can be read more than one way.'], confidence: 0.5, matched: false, missing: children.flatMap((child) => child.missing) };
  }

  // "or" is settled by one yes, "and" by one no. Anything unknown stays unknown.
  const settles = node.op === 'or' ? YES : NO;
  const otherwise = node.op === 'or' ? NO : YES;
  const result = children.some((c) => c.result === settles) ? settles
    : children.some((c) => c.result === UNKNOWN) ? UNKNOWN : otherwise;
  const relevant = children.filter((child) => child.result === result);
  return {
    result,
    reasons: mergeReasons(relevant.flatMap((child) => child.reasons)),
    confidence: Math.min(...relevant.map((child) => child.confidence)),
    missing: relevant.flatMap((child) => child.missing),
    matched: result === YES || (node.op === 'and' && result === UNKNOWN && children.some((c) => c.matched)),
  };
}

const TOLD = { yes: 'You told us you meet this.', no: 'You told us you don’t meet this.' };

/**
 * Adds status, explanation and confidence to one structured requirement.
 * A rule is Unknown when the profile lacks something it asks about, and
 * `missing` names what. It needs verification when only the page can settle it.
 */
export function matchRequirement(requirement, profile, today = new Date()) {
  const { requirementType, tree, hedged, waived, wordingConfidence } = requirement;
  const finish = (status, explanation, confidence, details = {}) => ({
    ...requirement, status, explanation, confidence: Math.round(confidence * 100) / 100, missing: [], ...details,
  });
  // The user's own yes or no to this exact rule settles it, but only where the profile can't.
  const told = specificAnswer(profile, ruleKey(requirement.requirement));

  if (requirementType === REQUIREMENT_TYPE.INFORMATIONAL) {
    return finish(STATUS.INFORMATIONAL,
      waived ? 'The page says this isn’t required.' : 'General information, not a requirement about you.', wordingConfidence);
  }
  if (!tree) {
    if (told) return finish(told === 'yes' ? STATUS.APPLIES : STATUS.DOES_NOT_APPLY, TOLD[told], 0.9);
    return finish(STATUS.NEEDS_VERIFICATION, 'This looks like a requirement, but it isn’t something your profile covers.', 0.5);
  }

  const outcome = evaluateTree(tree, profile, today);
  if (outcome.result === UNKNOWN && told) {
    Object.assign(outcome, { result: told, reasons: [TOLD[told]], confidence: 0.9, missing: [] });
  }
  const missing = unique(outcome.missing);
  const reasons = outcome.reasons.join(' ');
  const confidence = wordingConfidence * outcome.confidence;

  if (requirementType === REQUIREMENT_TYPE.PREFERRED) {
    if (outcome.result === YES) return finish(STATUS.APPLIES, `${reasons} This is a preference, not a requirement.`, confidence);
    return finish(STATUS.INFORMATIONAL, `This is a preference, not a requirement, so it shouldn’t rule you out. ${reasons}`, confidence);
  }
  if (outcome.result === YES) return finish(STATUS.APPLIES, reasons, confidence);
  if (outcome.result === NO) {
    if (hedged || requirementType === REQUIREMENT_TYPE.RECOMMENDED) {
      return finish(STATUS.NEEDS_VERIFICATION, `${reasons} This may not match, but the wording leaves room for exceptions.`, confidence * 0.7);
    }
    return finish(STATUS.DOES_NOT_APPLY, reasons, confidence);
  }
  return finish(missing.length ? STATUS.UNKNOWN : STATUS.NEEDS_VERIFICATION, outcome.matched ? `Part of this matches your profile. ${reasons}` : reasons, confidence, { missing });
}

/**
 * Works out each "one of the following" group. Alternatives in one pathway must
 * all match. A group is met when any one pathway is met.
 */
export function resolveAlternatives(requirements) {
  const groups = new Map();
  for (const { alternative, status } of requirements) {
    if (!alternative) continue;
    const pathways = groups.get(alternative.groupId) ?? groups.set(alternative.groupId, new Map()).get(alternative.groupId);
    pathways.set(alternative.pathway, [...(pathways.get(alternative.pathway) ?? []), status]);
  }
  const outcomes = {};
  for (const [groupId, pathways] of groups) {
    const results = [...pathways.values()].map((statuses) =>
      statuses.includes(STATUS.DOES_NOT_APPLY) ? STATUS.DOES_NOT_APPLY
        : statuses.includes(STATUS.UNKNOWN) ? STATUS.UNKNOWN
        : statuses.includes(STATUS.NEEDS_VERIFICATION) ? STATUS.NEEDS_VERIFICATION : STATUS.APPLIES);
    outcomes[groupId] = [STATUS.APPLIES, STATUS.NEEDS_VERIFICATION, STATUS.UNKNOWN, STATUS.DOES_NOT_APPLY].find((s) => results.includes(s));
  }
  const items = requirements.map((item) => {
    if (!item.alternative || item.status !== STATUS.DOES_NOT_APPLY) return item;
    const note = outcomes[item.alternative.groupId] === STATUS.APPLIES
      ? 'This is one of several alternatives, and you match another one.'
      : 'This is one of several alternatives, so it doesn’t rule you out by itself.';
    return outcomes[item.alternative.groupId] === STATUS.DOES_NOT_APPLY ? item : { ...item, explanation: `${item.explanation} ${note}` };
  });
  return { items, outcomes };
}
