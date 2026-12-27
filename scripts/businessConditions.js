/**
 * Patterns for rules about a business or organization, such as grant criteria,
 * plus employment, previous funding and certifications.
 * conditionParser.js uses these the same way as its own patterns.
 */
import { DEMONYMS, DEMONYM_SOURCE, INDUSTRY_SOURCE, countryName } from './vocabulary.js';

const NOUN = 'business(?:es)?|compan(?:y|ies)|organi[sz]ations?|corporations?|start-?ups?|enterprises?|firms?|ventures?|SMEs?';
const DIRECTION = '(?:at\\s+least|a\\s+minimum\\s+of|minimum\\s+(?:of\\s+)?|no\\s+(?:less|fewer|more)\\s+than|not\\s+exceed(?:ing)?|(?:less|fewer|more|greater)\\s+than|over|above|exceed(?:s|ing)?|below|under|up\\s+to|a\\s+maximum\\s+of|maximum\\s+(?:of\\s+)?|between|from)';
const AMOUNT = '(?:(?:CAD|USD|CA|US|C)\\s*)?\\$\\s*\\d[\\d,]*(?:\\.\\d+)?(?:\\s*(?:k|m|b|thousand|million|billion)\\b)?';
const AMOUNTS = `${AMOUNT}(?:\\s*(?:and|to|-|–)\\s*${AMOUNT})?(?:\\s+or\\s+(?:more|less|under|over|above|below))?`;
const REVENUE = '(?:(?:total|gross|net|annual|yearly)\\s+)*(?:revenues?|sales|turnover)';
const COUNT = '\\d[\\d,]*(?:\\s*(?:and|to|-|–)\\s*\\d[\\d,]*)?(?:\\s*\\+|\\s+or\\s+(?:more|less|fewer))?';
const DURATION = '(?:\\d+|one|two|three|four|five|six|ten|twelve|eighteen|twenty-four)\\s*(?:\\(\\d+\\)\\s*)?\\+?\\s*(?:or\\s+more\\s+)?(?:full\\s+|consecutive\\s+)?(?:years?|months?)';

const ABOUT_BUSINESS = new RegExp(`\\b(?:${NOUN}|entrepreneurs?|non-?profits?|charit(?:y|ies))\\b`, 'i');
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twelve: 12, eighteen: 18, 'twenty-four': 24 };
const MULTIPLIERS = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 };

/** "less than 50" → { min: null, max: 49 }. `step` is the smallest difference that matters. */
export function rangeFrom(phrase, numbers, step = 1) {
  const [first, second] = numbers;
  if (second != null) return { min: Math.min(first, second), max: Math.max(first, second) };
  if (/no\s+(?:less|fewer)\s+than/i.test(phrase)) return { min: first, max: null };
  if (/no\s+more\s+than|not\s+exceed|up\s+to|maximum|or\s+(?:less|fewer|under|below)/i.test(phrase)) return { min: null, max: first };
  if (/(?:less|fewer)\s+than|below|under/i.test(phrase)) return { min: null, max: first - step };
  if (/(?:more|greater)\s+than|over|above|exceed/i.test(phrase) && !/\bor\s+(?:more|over|above)/i.test(phrase)) return { min: first + step, max: null };
  return /least|minimum|from|\+|or\s+(?:more|over|above)/i.test(phrase) ? { min: first, max: null } : null;
}

function amountsIn(phrase) {
  const found = [...phrase.matchAll(/\$\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|b|thousand|million|billion)?\b/gi)]
    .map(([, number, unit]) => ({ value: Number(number.replace(/,/g, '')), unit: unit?.toLowerCase() }));
  // In "$1 to $5 million" the unit covers both numbers.
  if (found.length === 2 && !found[0].unit && found[0].value < 1000) found[0].unit = found[1].unit;
  return found.map(({ value, unit }) => value * (MULTIPLIERS[unit] ?? 1));
}

function yearsFrom(phrase) {
  const [, number, unit] = /(\d+|one|two|three|four|five|six|ten|twelve|eighteen|twenty-four)\s*(?:\(\d+\)\s*)?\+?\s*(?:or\s+more\s+)?(?:full\s+|consecutive\s+)?(year|month)/i.exec(phrase);
  const count = WORDS[number.toLowerCase()] ?? Number(number);
  const years = /month/i.test(unit) ? count / 12 : count;
  if (/less\s+than|under|fewer\s+than/i.test(phrase)) return { min: null, max: years, below: true };
  if (/no\s+more\s+than|up\s+to|maximum/i.test(phrase)) return { min: null, max: years };
  return { min: years, max: null };
}

const ranged = (kind, range, extra = {}) => (range ? { kind, ...range, ...extra } : null);

const ORGANIZATIONS = [
  ['charity', '(?:registered\\s+)?charit(?:y|ies)|(?:registered\\s+)?charitable\\s+organi[sz]ations?'],
  ['nonprofit', '(?:not[\\s-]for[\\s-]profit|non[\\s-]?profit)s?(?:\\s+(?:organi[sz]ations?|corporations?|entit(?:y|ies)|groups?))?'],
  ['forProfit', 'for[\\s-]profit(?:\\s+(?:organi[sz]ations?|corporations?|compan(?:y|ies)|business(?:es)?|entit(?:y|ies)))?'],
  ['sole', 'sole[\\s-]proprietor(?:ship)?s?'],
  ['socialEnterprise', 'social\\s+enterprises?'],
  ['partnership', 'partnerships?'],
  ['cooperative', 'co-?operatives?(?!\\s+(?:education|programs?|placements?|work))'],
  ['corporation', 'incorporated|corporations?'],
];
const ORGANIZATION_GROUPS = {
  charity: ['charity'], nonprofit: ['nonprofit', 'charity'], forProfit: ['sole_proprietorship', 'partnership', 'corporation'],
  sole: ['sole_proprietorship'], socialEnterprise: ['social_enterprise'], partnership: ['partnership'],
  cooperative: ['cooperative'], corporation: ['corporation'],
};

const groupName = (match) => Object.keys(match.groups).find((id) => match.groups[id] != null);
/** "Experience working at a startup" is about a past job, not about the person's own business. */
const isJobTalk = (text, match) => /\b(?:experience|work(?:ing|ed)?|job|intern\w*|employed|career|interest(?:ed)?)\s+(?:\w+\s+){0,3}$/i.test(text.slice(0, match.index));

export const BUSINESS_EXTRACTORS = [
  {
    // "annual revenue between $30,000 and $5 million", "at least $1M in annual sales"
    source: `${REVENUE}\\s*(?:that\\s+|is\\s+|are\\s+|of\\s+|was\\s+|must\\s+|be\\s+|does\\s+|do\\s+)*(?:${DIRECTION}\\s*)?${AMOUNTS}|(?:${DIRECTION}\\s*)?${AMOUNTS}\\s+(?:in|of)\\s+${REVENUE}`,
    accept: (match, text) => !isJobTalk(text, match),
    build: ({ 0: phrase }) => ranged('revenue', rangeFrom(phrase, amountsIn(phrase))),
  },
  {
    // "fewer than 50 employees", "1 to 99 full-time employees", "500 or fewer employees"
    source: `(?:${DIRECTION}\\s*)?${COUNT}\\s+(?<basis>(?:full|part)[\\s-]time\\s+|paid\\s+|permanent\\s+|FTE\\s+)*(?:(?:or\\s+(?:more|less|fewer))\\s+)?(?:employees|staff(?:\\s+members)?|FTEs)`,
    build: ({ 0: phrase, groups }) => {
      const numbers = [...phrase.matchAll(/\d[\d,]*/g)].map(([number]) => Number(number.replace(/,/g, '')));
      return ranged('employees', rangeFrom(phrase, numbers), { specific: Boolean(groups.basis) });
    },
  },
  {
    // "in operation for at least 2 years", "at least 12 months in business"
    source: `(?:in\\s+(?:business|operation)|operat(?:ing|ed|ional)|established|incorporated|running)\\s+(?:continuously\\s+)?for\\s+(?:${DIRECTION}\\s+)?${DURATION}|(?:${DIRECTION}\\s+)?${DURATION}\\s+(?:in\\s+(?:business|operation)|of\\s+(?:operations?|operating\\s+history))|less\\s+than\\s+${DURATION}\\s+old`,
    accept: (match, text) => ABOUT_BUSINESS.test(text) || /business|operati|incorporated/i.test(match[0]),
    build: ({ 0: phrase }) => ({ kind: 'businessAge', ...yearsFrom(phrase) }),
  },
  ...ORGANIZATIONS.map(([id, source]) => ({
    source: `\\b(?:${source})(?![\\w-])`,
    accept: (match, text) => {
      if (isJobTalk(text, match) || /\b(?:with|by|at|in|from|our)\s+(?:an?\s+|the\s+)?(?:\w+\s+)?$/i.test(text.slice(0, match.index))) return false;
      // "in partnership with" and "our corporation" describe someone else.
      return id !== 'partnership' || (ABOUT_BUSINESS.test(text) || /proprietor/i.test(text)) && !/^\s+(?:with|between)\b/i.test(text.slice(match.index + match[0].length));
    },
    build: () => ({ kind: 'organizationType', types: ORGANIZATION_GROUPS[id] }),
  })),
  {
    source: '\\b(?:(?<idea>(?:idea|concept|planning)[\\s-]stage|pre-?launch)|(?<early>(?:early|seed|pre-?seed)[\\s-]stage|pre-?revenue)|(?<growth>(?:growth|expansion)[\\s-]stage|scale-?ups?)|(?<established>(?:well[\\s-])?established(?=\\s+(?:\\w+\\s+)?(?:business|compan|organi)))|(?<startup>start-?ups?(?:\\s+stage)?))(?![\\w-])',
    accept: (match, text) => !isJobTalk(text, match) && !/^\s+(?:experience|environment|culture)/i.test(text.slice(match.index + match[0].length)),
    build: (match) => {
      const id = groupName(match);
      return { kind: 'businessStage', stages: id === 'early' ? ['idea', 'startup'] : [id] };
    },
  },
  {
    source: `\\b(?:${INDUSTRY_SOURCE})(?![\\w])`,
    // Read only when the sentence says it means a line of business, as in "technology companies" or "the retail sector".
    accept: (match, text) => {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      if (isJobTalk(text, match) || /\b(?:using|use|adopt\w*|new)\s+(?:\w+\s+)?$/i.test(before)) return false;
      return new RegExp(`^(?:\\s*(?:,|and|or|&|\\/)\\s*[\\w -]+?){0,5}\\s*-?(?:sectors?|industr(?:y|ies)|${NOUN})\\b`, 'i').test(after) ||
        /\b(?:sectors?|industr(?:y|ies))\s*(?::|include|includes|such\s+as|of|are|is)[^.]*$/i.test(before) ||
        (ABOUT_BUSINESS.test(text) && /\boperat(?:e|es|ing)\s+in\s+(?:the\s+)?(?:[\w-]+\s*(?:,|and|or)\s*)*$/i.test(before));
    },
    build: (match) => ({ kind: 'industry', industry: groupName(match) }),
  },
  {
    source: '\\b(?:(?:small\\s+)?business\\s+owners?|entrepreneurs?|(?:own(?:s|ing)?|operat(?:e|es|ing)|run(?:s|ning)?)(?:\\s+(?:and|or)\\s+(?:own|operate|run))?\\s+(?:an?\\s+|their\\s+own\\s+|your\\s+own\\s+)?(?:small\\s+)?(?:business|company)(?:es)?)\\b',
    build: () => ({ kind: 'ownsBusiness' }),
  },
  {
    source: '\\b(?:(?<self>self-?employed)|(?<none>unemployed)|(?<hours>(?:full|part)[\\s-]?time\\s+)?(?:currently\\s+)?employed(?:\\s+(?<hours2>full|part)[\\s-]?time)?)\\b',
    build: ({ groups: g, 0: text, index, input }) => {
      if (g.self) return { kind: 'employmentStatus', statuses: ['self_employed'] };
      if (g.none) return { kind: 'employmentStatus', statuses: ['seeking', 'not_working'] };
      const hours = g.hours ?? g.hours2;
      const statuses = !hours ? ['full_time', 'part_time', 'self_employed'] : /full/i.test(hours) ? ['full_time'] : ['part_time'];
      return { kind: 'employmentStatus', statuses, specific: /^\s+(?:by|at|with|in|as)\b/i.test(input.slice(index + text.length)) };
    },
  },
  {
    // "have previously received funding", "past recipients", "previous grant funding"
    source: '\\b(?:(?:previous(?:ly)?|already|prior|past)\\s+)(?:been\\s+)?(?:(?:received?|awarded|funded|recipients?|winners?|grant\\s+funding|funding|grants?)\\b)(?:\\s+(?:an?\\s+|any\\s+|the\\s+|this\\s+|our\\s+)*(?:grants?|funding|scholarships?|awards?|bursar(?:y|ies)))?(?<source>\\s+(?:from|through|of|under)\\s+[^,;.]+?(?=\\s+(?:are|is|may|can|cannot|must|will)\\b|[,;.]|$))?',
    build: ({ 0: text, groups }) => ({ kind: 'previousFunding', specific: Boolean(groups.source) || /recipient|winner|scholarship|award|bursar|\bthis\b|\bour\b/i.test(text) }),
  },
  {
    // "First Aid certification", "a Smart Serve certificate"
    source: '\\b(?:(?:[Cc]urrent|[Vv]alid)\\s+)?(?<name>[A-Z][\\w+/&-]*(?:\\s+[A-Z][\\w+/&-]*){0,3}(?:\\s+[A-Z])?)\\s+(?:[Cc]ertification|[Cc]ertificate|[Cc]ertified|[Dd]esignation)\\b|\\b[Cc]ertified\\s+in\\s+(?<name2>[A-Z][\\w+/&-]*(?:\\s+[A-Z][\\w+/&-]*){0,3})',
    flags: 'g',
    accept: ({ groups: g }) => !/^(?:Applicants?|Candidates?|Must|A|An|The|High|College|University|Valid|Current|Have|Birth)\b/.test(g.name ?? g.name2),
    build: ({ groups: g }) => ({ kind: 'certification', name: g.name ?? g.name2 }),
  },
  {
    // "Canadian small businesses" says where the business is. "Canadian-owned" says something else.
    source: `\\b(?<demonym>${DEMONYM_SOURCE})(?=\\s+(?:[\\w-]+\\s+){0,3}(?:businesses|companies|organi[sz]ations|corporations|start-?ups|enterprises|firms)\\b)`,
    flags: 'g',
    accept: (match, text) => !isJobTalk(text, match),
    build: ({ groups }) => ({
      kind: 'businessLocation', outside: false,
      place: { country: DEMONYMS[groups.demonym], label: countryName(DEMONYMS[groups.demonym]) },
    }),
  },
];

export const BUSINESS_KINDS = new Set(['ownsBusiness', 'organizationType', 'businessStage', 'businessAge', 'industry', 'revenue', 'employees', 'businessLocation']);

/** Words that add nothing once a sentence is known to be about a business. */
export const BUSINESS_GLUE = new Set(
  ('business businesses company companies organization organizations organisation organisations enterprise enterprises firm firms ' +
    'venture ventures start-up startup corporation owner owners sector sectors industry industries operate operates operating operation operations ' +
    'headquartered employ employs employees annual annually revenue revenues generate generates generating').split(' '),
);

const PERSON = /\b(?:applicants?|candidates?|students?|you|participants?|individuals?|people|persons?|youth|residents?|owners?|entrepreneurs?|who)\b/gi;
const BUSINESS = new RegExp(`(?<!\\b(?:our|this|the)\\s+)\\b(?:${NOUN}|non-?profits?|charit(?:y|ies))\\b|\\b(?:the|your|the applicant['’]s)\\s+(?:business|organi[sz]ation)\\b`, 'gi');

/** Is the place at `index` about a business? The nearest noun before it decides. */
export function isAboutBusiness(text, index, byDefault) {
  const last = (pattern) => [...text.slice(0, index).matchAll(pattern)].at(-1)?.index ?? -1;
  const person = last(PERSON);
  const business = last(BUSINESS);
  if (person === -1 && business === -1) return byDefault;
  return business > person;
}
