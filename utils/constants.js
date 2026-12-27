/**
 * Shared constants: statuses, message names, storage keys and profile options.
 * No logic lives here.
 */

export const STATUS = Object.freeze({
  APPLIES: 'applies',
  DOES_NOT_APPLY: 'does_not_apply',
  NEEDS_VERIFICATION: 'needs_verification',
  /** The rule is clear, but the profile doesn't have what it asks about. */
  UNKNOWN: 'unknown',
  INFORMATIONAL: 'informational',
});

export const STATUS_LABELS = Object.freeze({
  applies: 'Applies to me',
  does_not_apply: 'Doesn’t apply to me',
  needs_verification: 'Needs verification',
  unknown: 'Unknown',
  informational: 'Informational',
});

export const REQUIREMENT_TYPE = Object.freeze({
  MANDATORY: 'mandatory',
  RECOMMENDED: 'recommended',
  PREFERRED: 'preferred',
  INFORMATIONAL: 'informational',
});

/**
 * Message names. Content scripts are classic scripts and cannot import this
 * module, so content/content.js repeats the strings it needs.
 * tests/manifest.test.js checks that the two stay in step.
 */
export const MESSAGES = Object.freeze({
  ANALYZE_TAB: 'atm:analyze-tab',
  EVALUATE_BLOCKS: 'atm:evaluate-blocks',
  OPEN_BREAKDOWN: 'atm:open-breakdown',
  GET_STATE: 'atm:get-state',
  JUMP_TO: 'atm:jump-to',
  REFRESH: 'atm:refresh',
  USE_AI: 'atm:use-ai',
  INTERPRET_BLOCKS: 'atm:interpret-blocks',
});

export const STORAGE_KEYS = Object.freeze({
  PROFILE: 'profile',
  SETTINGS: 'settings',
  HISTORY: 'history',
  AI_KEY: 'aiKey',
  /** Session storage only: answers used on one page, and pages where the user skipped questions. */
  PAGE_ANSWERS: 'pageAnswers',
});

export const DEFAULT_SETTINGS = Object.freeze({
  filteringEnabled: true,
  historyEnabled: false,
  aiEnabled: false,
  askQuestions: true,
});

export const DISCLAIMER =
  'This is an initial assessment based only on your saved profile, not a decision about your eligibility. The original application page is always the authority.';

/** Each band is [label, youngest, oldest]. */
export const AGE_BANDS = Object.freeze({
  under_18: ['Under 18', 0, 17],
  '18_24': ['18 to 24', 18, 24],
  '25_29': ['25 to 29', 25, 29],
  '30_34': ['30 to 34', 30, 34],
  '35_49': ['35 to 49', 35, 49],
  '50_64': ['50 to 64', 50, 64],
  '65_plus': ['65 or older', 65, 120],
});

export const EMPLOYMENT_STATUS = Object.freeze({
  full_time: 'Employed full-time',
  part_time: 'Employed part-time',
  self_employed: 'Self-employed',
  seeking: 'Looking for work',
  not_working: 'Not working right now',
  retired: 'Retired',
});

export const ORGANIZATION_TYPES = Object.freeze({
  sole_proprietorship: 'Sole proprietorship',
  partnership: 'Partnership',
  corporation: 'Corporation',
  nonprofit: 'Non-profit organization',
  charity: 'Registered charity',
  cooperative: 'Co-operative',
  social_enterprise: 'Social enterprise',
  other: 'Other',
});

export const BUSINESS_STAGES = Object.freeze({
  idea: 'Idea or planning',
  startup: 'Startup',
  growth: 'Growing',
  established: 'Established',
});

export const EDUCATION_LEVELS = Object.freeze({
  high_school: 'High school',
  college: 'College',
  undergraduate: 'Undergraduate',
  graduate: 'Graduate (master’s)',
  phd: 'PhD',
  other: 'Other',
});

export const COMPLETED_LEVELS = Object.freeze({
  none: 'None yet',
  high_school: 'High school diploma',
  college: 'College diploma or certificate',
  bachelor: 'Bachelor’s degree',
  master: 'Master’s degree',
  doctorate: 'Doctorate',
});

export const YEARS_OF_STUDY = Object.freeze({
  1: 'First year',
  2: 'Second year',
  3: 'Third year',
  4: 'Fourth year',
  5: 'Fifth year or above',
});

export const ENROLLMENT = Object.freeze({
  full_time: 'Full-time student',
  part_time: 'Part-time student',
  not_enrolled: 'Not currently enrolled',
});

export const RESIDENCY_STATUS = Object.freeze({
  citizen: 'Citizen',
  permanent_resident: 'Permanent resident',
  protected_person: 'Protected person or refugee',
  international_student: 'International student (study permit or visa)',
  temporary_worker: 'Temporary worker (work permit or visa)',
  other: 'Other',
});

export const GPA_SCALES = Object.freeze({
  4: 'out of 4.0',
  4.3: 'out of 4.3',
  5: 'out of 5.0',
  9: 'out of 9.0',
  10: 'out of 10',
  12: 'out of 12',
  100: 'percent',
});

export const EMPTY_PROFILE = Object.freeze({
  birthDate: '',
  age: null,
  ageBand: '',
  ageRecordedOn: '',
  country: '',
  region: '',
  city: '',
  educationLevel: '',
  completedLevel: '',
  institution: '',
  institutionCountry: '',
  degree: '',
  fieldOfStudy: '',
  yearOfStudy: null,
  graduationYear: null,
  programLength: null,
  goodStanding: '',
  enrollment: '',
  gpa: null,
  gpaScale: null,
  residencyStatus: '',
  citizenship: '',
  workAuthorized: '',
  yearsExperience: null,
  financialNeed: '',
  householdIncome: null,
  driversLicence: '',
  employmentStatus: '',
  ownsBusiness: '',
  organizationType: '',
  businessStage: '',
  businessStartYear: null,
  industry: '',
  annualRevenue: null,
  employees: null,
  businessCountry: '',
  businessRegion: '',
  previousFunding: '',
  languages: [],
  skills: [],
  identities: [],
  /** Yes or no answers that fit no field: { key, label, answer }. */
  specificAnswers: [],
});
