/**
 * Turns the wording of one requirement into a logical tree of conditions.
 *
 *   "third or fourth year and studying computer science"
 *   → { op: 'and', children: [ year in {3,4}, field in {computer science} ] }
 *
 * It works in three steps:
 *   1. Find the conditions it understands (age, year, status, and so on).
 *   2. Keep any meaningful words it does NOT understand as "unrecognized"
 *      conditions, so a half-understood rule can never look like a full match.
 *   3. Join the conditions using the and / or / not words between them.
 *
 * This file knows nothing about the user's profile.
 */
import {
  BIPOC_IDS, DEMONYMS, DEMONYM_SOURCE, FIELD_BY_ID, FIELD_SOURCE, IDENTITIES, INDUSTRY_BY_ID, LANGUAGES,
  PLACE_SOURCE, countryName, lookupPlace,
} from './vocabulary.js';
import { BUSINESS_EXTRACTORS, BUSINESS_GLUE, BUSINESS_KINDS, isAboutBusiness } from './businessConditions.js';
import { joinList } from '../utils/helpers.js';
import { BUSINESS_STAGES, EDUCATION_LEVELS, EMPLOYMENT_STATUS, ORGANIZATION_TYPES, YEARS_OF_STUDY } from '../utils/constants.js';

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUM = '\\d+|one|two|three|four|five|six|seven|eight|nine|ten';
const toNumber = (word) => NUMBER_WORDS[word.toLowerCase()] ?? Number(word);

const ORDINALS = {
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, final: 'final',
  fifth: 5, '5th': 5,
};
const LANGUAGE_SOURCE = LANGUAGES.join('|');
const ORD = 'first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|final';

// ----------------------------------------------------------------- Step 1
// Each extractor lists a pattern and a function that builds the condition.
// Order matters: earlier extractors claim their words first.

const STUDY_CONTEXT = /\b(stud(?:y|ying|ies|ents?)|major(?:s|ing)?|degree|program(?:me)?s?|enrol\w*|pursu\w+|disciplines?|field|background|diploma|bachelor\S*|master\S*|undergraduates?|graduates?)\b/i;

/** Builds a graduation condition from "in 2027", "between 2026 and 2028", and so on. */
function graduationCondition(phrase) {
  const years = [...phrase.matchAll(/\b20\d{2}\b/g)].map((m) => Number(m[0]));
  // A profile holds only a year, so a month or season makes the edge years uncertain.
  const partial = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|spring|summer|fall|autumn|winter)/i.test(phrase);
  let min = Math.min(...years);
  let max = Math.max(...years);
  if (years.length === 1) {
    if (/\b(before|prior to)\b/i.test(phrase)) [min, max] = [null, partial ? years[0] : years[0] - 1];
    else if (/\b(by|no later than)\b/i.test(phrase)) min = null;
    else if (/\bafter\b/i.test(phrase)) [min, max] = [partial ? years[0] : years[0] + 1, null];
    else if (/\b(or later|onwards?|no earlier than)\b/i.test(phrase)) max = null;
  } else if (/\bor\b|\//.test(phrase) && !/between/i.test(phrase)) {
    return { kind: 'graduationYear', years, partial };
  }
  return { kind: 'graduationYear', min, max, partial };
}

function statusFrom(text) {
  if (/citizen/i.test(text)) return ['citizen'];
  if (/permanent|landed/i.test(text)) return ['permanent_resident'];
  if (/protected|refugee/i.test(text)) return ['protected_person'];
  if (/domestic/i.test(text)) return ['citizen', 'permanent_resident', 'protected_person'];
  return ['international_student'];
}

const DATE_WORDS = '(?:(?:early|late|the|spring|summer|fall|autumn|winter|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|of)\\.?\\s+)*(?:\\d{1,2},?\\s+)?20\\d{2}';

const EXTRACTORS = [
  {
    source: `(?:valid\\s+|full\\s+|current\\s+)*(?:(?<cls>class\\s+["“]?\\w{1,2}["”]?|G2?|\\w+\\s+class)\\s+)?driver(?:['’]?s|s['’])?\\s+licen[cs]e`,
    build: ({ groups }) => ({ kind: 'driversLicence', specific: Boolean(groups.cls) }),
  },
  {
    source: '(?:good\\s+(?:academic\\s+)?standing|satisfactory\\s+academic\\s+(?:standing|progress))',
    build: () => ({ kind: 'goodStanding' }),
  },
  {
    // "household income below $60,000"
    source: `(?<who>(?:household|family)\\s+)?(?:annual\\s+|total\\s+|combined\\s+|net\\s+|gross\\s+)*(?<who2>(?:household|family)\\s+)?income\\s+(?:of\\s+|is\\s+|that\\s+is\\s+|must\\s+be\\s+)?(?<dir>less\\s+than|below|under|no\\s+more\\s+than|not\\s+exceed(?:ing)?|up\\s+to|at\\s+or\\s+below)\\s+(?:(?:CAD|USD|CA|US|C)\\s*)?\\$\\s*(?<amount>\\d[\\d,]*)(?<k>k)?`,
    build: ({ groups: g }) => ({
      kind: 'income',
      household: Boolean(g.who ?? g.who2),
      max: Number(g.amount.replace(/,/g, '')) * (g.k ? 1000 : 1) - (/less|below|under/i.test(g.dir) && !/at or/i.test(g.dir) ? 1 : 0),
    }),
  },
  {
    // "family income (for all members over 18) below the Low-Income Measure": the limit is on the page or elsewhere, not a number here.
    source: '(?:(?:total|combined|annual|net|gross|after[\\s-]tax|before[\\s-]tax)\\s+)*(?:(?:family|household)\\s+)?income\\s*(?:\\([^)]*\\)\\s*)?(?:(?:is|that\\s+is|must\\s+be)\\s+)?(?:at\\s+or\\s+)?(?:below|under|less\\s+than|within)\\s+(?:the\\s+)?[^,;.$]*?(?:low[\\s-]income\\s+(?:measure|cut-?\\s?offs?)|LIM|LICO|poverty\\s+line|threshold|limits?|cut-?offs?|guidelines?)\\b(?:[\\s(]*(?:\\(?LIM(?:-AT)?\\)?|LICO|after[\\s-]tax|thresholds?|limits?)\\)?(?![\\w]))*',
    build: () => ({ kind: 'incomeMeasure' }),
  },
  ...BUSINESS_EXTRACTORS,
  { source: '(?:the\\s+)?(?:legal\\s+)?age\\s+of\\s+majority', build: () => ({ kind: 'ageOfMajority' }) },
  {
    // "fluent in English and French", "Spanish-speaking"
    source: `(?:(?:fluent|fluency|proficient|proficiency|literate|bilingual|conversational|native)\\s+(?:in\\s+)?(?:both\\s+)?(?:(?:written|spoken|verbal|oral)\\s+(?:and\\s+(?:written|spoken|verbal|oral)\\s+)?)?|speak(?:s|ing)?\\s+(?:both\\s+)?(?:fluent\\s+)?|(?<=(?:${LANGUAGE_SOURCE})\\s*(?:,|and|or|\\/|&)\\s*(?:or\\s+|and\\s+)?))(?<language>${LANGUAGE_SOURCE})\\b|(?<language2>${LANGUAGE_SOURCE})[\\s-]+(?:speak(?:er|ing)s?|proficiency|fluency|language\\s+skills)`,
    build: ({ groups: g }) => ({ kind: 'language', language: LANGUAGES.find((l) => l.toLowerCase() === (g.language ?? g.language2).toLowerCase()) }),
  },
  {
    // "entering their third year" can describe someone in second year now.
    source: `(?:entering|going\\s+into|starting|incoming|rising)\\s+(?:(?:their|your|the|a)\\s+)?(?<ord>${ORD})[\\s-]+year`,
    build: ({ groups }) => {
      const year = ORDINALS[groups.ord.toLowerCase()];
      return year === 'final' ? { kind: 'finalYear', years: [], entering: true } : { kind: 'enteringYear', year };
    },
  },
  {
    source: '(?:penultimate|second[\\s-]to[\\s-]last)[\\s-]+year',
    build: () => ({ kind: 'finalYear', years: [], before: 1 }),
  },
  {
    // "legally authorized to work in Canada", "Canadian work authorization"
    source: `(?:(?<demonym>${DEMONYM_SOURCE})\\s+)?(?:(?:legally\\s+)?(?:authori[sz]ed|entitled|eligible|permitted)\\s+to\\s+(?:legally\\s+)?work|legally\\s+able\\s+to\\s+work|(?:legal\\s+)?(?:right|authori[sz]ation|eligibility)\\s+to\\s+work|work\\s+(?:authori[sz]ation|eligibility)|(?:valid\\s+)?work\\s+permit)(?:\\s+(?:in|for)\\s+(?:the\\s+)?(?<place>${PLACE_SOURCE}))?`,
    flags: 'g',
    build: ({ groups }) => ({
      kind: 'workAuthorization',
      country: DEMONYMS[groups.demonym] ?? lookupPlace(groups.place)?.country ?? null,
    }),
  },
  {
    // "Canadian citizens", "permanent residents of Canada", "international students"
    source: `(?:(?<demonym>${DEMONYM_SOURCE})\\s+)?(?:[Cc]itizens(?:hip)?(?:\\s+status)?|[Cc]itizen|(?:[Ll]awful\\s+)?[Pp]ermanent\\s+[Rr]esiden(?:ts?|cy)(?:\\s+status)?|[Ll]anded\\s+[Ii]mmigrants?|[Pp]rotected\\s+[Pp]ersons?|(?:[Cc]onvention\\s+)?[Rr]efugees?|[Ii]nternational\\s+(?:students?|applicants?)|[Dd]omestic\\s+(?:students?|applicants?)|(?:[Dd]omestic|[Ii]nternational)(?=\\s+(?:\\w+\\s+){1,2}students?))(?:\\s+(?:of|in)\\s+(?:the\\s+)?(?<place>${PLACE_SOURCE}))?`,
    flags: 'g',
    build: ({ 0: text, groups }) => ({
      kind: 'status',
      statuses: statusFrom(text),
      country: DEMONYMS[groups.demonym] ?? lookupPlace(groups.place)?.country ?? null,
    }),
  },
  {
    // "at a Canadian university", "a university in Ontario"
    source: `(?:(?<demonym>${DEMONYM_SOURCE})\\s+(?:(?:accredited|recogni[sz]ed|public|post-?secondary)\\s+)*(?:universit(?:y|ies)|colleges?|(?:post-?secondary\\s+)?institutions?|schools?)(?:\\s+(?:or|and)\\s+(?:universit(?:y|ies)|colleges?))?|(?:universit(?:y|ies)|colleges?|institutions?|schools?|programs?)\\s+(?:located\\s+)?(?:in|within)\\s+(?:the\\s+)?(?<place>${PLACE_SOURCE}))`,
    flags: 'g',
    build: ({ groups }) => {
      const place = lookupPlace(groups.place);
      return {
        kind: 'institutionCountry',
        country: DEMONYMS[groups.demonym] ?? place.country,
        exact: !place?.region,
        label: place?.label ?? countryName(DEMONYMS[groups.demonym]),
      };
    },
  },
  {
    // "York University", "University of Toronto"
    source: "\\b(?:University of (?:[A-Z][\\w'’-]+)(?: [A-Z][\\w'’-]+)*|(?!The |An? |Any |Your |Our )[A-Z][\\w.'’-]+(?: [A-Z][\\w.'’-]+){0,3} (?:University|College|Polytechnic))\\b",
    flags: 'g',
    build: ({ 0: text }) => ({ kind: 'institution', name: text }),
  },
  // Before age, so "a GPA above 3.5" is never read as "above 3".
  {
    source: `(?:(?:minimum|cumulative|overall|at\\s+least|a)\\s+)*(?:GPA|grade\\s+point\\s+average|(?:academic\\s+|grade\\s+)?average)\\s*(?:\\(GPA\\)\\s*)?(?:of|is|:)?\\s*(?<above>above|over|higher\\s+than|greater\\s+than)?\\s*(?:at\\s+least\\s+|a\\s+minimum\\s+of\\s+)?(?<gpa>\\d{1,3}(?:\\.\\d+)?)\\s*(?<pct>%|percent)?(?:\\s*(?:\\/|out\\s+of|on\\s+an?)\\s*(?<scale>\\d{1,3}(?:\\.\\d+)?)(?:[\\s-]*(?:point\\s+)?scale)?)?(?:\\s+or\\s+(?:higher|above|better|greater))?|(?<gpa2>\\d{1,3}(?:\\.\\d+)?)\\s*(?<pct2>%|percent)?\\s*(?:\\/\\s*(?<scale2>\\d{1,2}(?:\\.\\d+)?)\\s*)?(?:or\\s+(?:higher|above|better)\\s+)?(?:(?:minimum|cumulative|overall)\\s+)*(?:GPA|average)`,
    build: ({ groups: g }) => ({
      kind: 'gpa',
      min: +(g.gpa ?? g.gpa2),
      above: Boolean(g.above),
      scale: g.pct || g.pct2 ? 100 : Number(g.scale ?? g.scale2) || null,
    }),
  },
  {
    source: `(?:between\\s+)?(?:the\\s+)?(?:ages?\\s+(?:of\\s+)?|aged\\s+)?(?:between\\s+)?(?<min>\\d{1,2})\\s*(?:-|–|to|and)\\s*(?<max>\\d{1,2})\\s*(?:years?\\s+(?:old|of\\s+age)|years?\\s*,?\\s*inclusive)`,
    build: ({ groups }) => ({ kind: 'age', min: +groups.min, max: +groups.max }),
  },
  {
    source: `(?:\\bages?|\\baged)\\s*(?:of\\s+)?(?:between\\s+)?(?<min>\\d{1,2})\\s*(?:-|–|to|and)\\s*(?<max>\\d{1,2})\\b`,
    build: ({ groups }) => ({ kind: 'age', min: +groups.min, max: +groups.max }),
  },
  {
    source: `(?:at\\s+least\\s+|minimum\\s+age\\s+(?:is\\s+|of\\s+)?|be\\s+|aged?\\s+)?(?<min>\\d{1,2})\\s*(?:years?\\s*(?:old|of\\s+age)?\\s*)?(?:or|and)\\s+(?:older|over|above|up)\\b|(?:at\\s+least|a\\s+minimum\\s+of|minimum)\\s+(?<min2>\\d{1,2})\\s*years?\\s*(?:old|of\\s+age)|minimum\\s+age\\s*(?:is|of|:)?\\s*(?<min3>\\d{1,2})|\\b(?<min4>\\d{1,2})\\+(?!\\s*(?:years?|yrs?)\\s+(?:of\\s+)?(?:\\w+\\s+)?experience)(?:\\s*years?\\s*(?:old|of\\s+age))?`,
    build: ({ groups: g }) => ({ kind: 'age', min: +(g.min ?? g.min2 ?? g.min3 ?? g.min4), max: null }),
  },
  {
    // "over 18" could mean 18 or 19 and up, so the edge is marked as unclear.
    source: `(?:over|older\\s+than|above)\\s+(?:the\\s+age\\s+of\\s+)?(?<min>\\d{1,2})\\b(?!\\s*(?:%|percent|hours|minutes|days|weeks|people|credits|students|countries|years?\\s+of\\s+(?!age)))(?:\\s*years?(?:\\s*(?:old|of\\s+age))?)?`,
    build: ({ groups }) => ({ kind: 'age', min: +groups.min, max: null, unclearMin: true }),
  },
  {
    source: `(?:under|younger\\s+than|below)\\s+(?:the\\s+age\\s+of\\s+)?(?<max>\\d{1,2})\\b(?!\\s*(?:%|percent|hours|minutes|days|weeks|people|words|credits|pages|employees))(?:\\s*years?(?:\\s*(?:old|of\\s+age))?)?`,
    build: ({ groups }) => ({ kind: 'age', min: null, max: +groups.max - 1 }),
  },
  {
    source: `(?:no\\s+older\\s+than|not\\s+be\\s+older\\s+than|at\\s+most|up\\s+to\\s+age|maximum\\s+age\\s*(?:is|of|:)?)\\s*(?<max>\\d{1,2})(?:\\s*years?\\s*(?:old|of\\s+age))?|(?<max2>\\d{1,2})\\s*(?:years?\\s*(?:old|of\\s+age)\\s*)?(?:or|and)\\s+(?:younger|under)\\b`,
    build: ({ groups: g }) => ({ kind: 'age', min: null, max: +(g.max ?? g.max2) }),
  },
  {
    source: `(?<age>\\d{1,2})\\s*years?\\s*(?:old|of\\s+age)`,
    build: ({ groups }) => ({ kind: 'age', min: +groups.age, max: +groups.age }),
  },
  {
    // "at least 2 years of marketing experience"
    source: `(?:at\\s+least\\s+|a\\s+minimum\\s+of\\s+|minimum\\s+(?:of\\s+)?)?(?<min>${NUM})\\s*\\+?\\s*(?:(?:-|–|to)\\s*\\d+\\s*)?(?:or\\s+more\\s+)?years?['’]?\\s+(?:of\\s+)?(?<type>(?:[\\w/-]+\\s+){0,4}?)experience(?<detail>\\s+(?:in|with|as|working)\\s+[^,;.]+)?`,
    build: ({ groups }) => {
      const type = groups.type.replace(/\b(relevant|related|prior|previous|professional|work(?:ing)?|full-time|paid|of|the|hands-on)\b/gi, '').trim();
      return { kind: 'experience', min: toNumber(groups.min), specific: `${type} ${groups.detail ?? ''}`.trim() };
    },
  },
  {
    // "graduating between December 2026 and June 2027", "class of 2027"
    source: `(?:(?:expected\\s+|anticipated\\s+)?(?:to\\s+)?graduat(?:e|es|ing|ion)(?:\\s+(?:date|year))?|class)\\s*(?:of|is|in|by|before|after|between|from|on|:|no\\s+later\\s+than|no\\s+earlier\\s+than|prior\\s+to|\\s)*\\s*${DATE_WORDS}(?:\\s*(?:,|or|and|to|-|–|\\/|through)+\\s*(?:or\\s+)?${DATE_WORDS})*(?:\\s+or\\s+later|\\s+onwards?)?`,
    build: ({ 0: text }) => graduationCondition(text),
  },
  {
    // A finished qualification. "Pursuing a bachelor's degree" is handled below.
    source: `(?<!(?:pursuing|enrol+ed\\s+in|registered\\s+in|working\\s+towards?|completing|studying\\s+for|undertaking)\\s+(?:an?\\s+|their\\s+|your\\s+)?(?:[\\w-]+\\s+)?)(?:(?:completed|hold|have|earned|possess)\\s+(?:an?\\s+)?)?(?:(?<hs>high\\s+school\\s+(?:diploma|graduates?)(?:\\s+or\\s+equivalent)?|graduat(?:es?|ed)\\s+(?:of|from)\\s+(?:an?\\s+)?(?:[\\w-]+\\s+)?high\\s+school|(?:completed|finished)\\s+high\\s+school|GED)|(?<college>college\\s+(?:diploma|certificate))|(?<ba>(?:bachelor(?:['’]?s)?|undergraduate|university)\\s+degrees?(?!\\s+(?:programs?|students?)))|(?<ma>master(?:['’]?s)?\\s+degrees?(?!\\s+(?:programs?|students?)))|(?<phd>(?:doctoral\\s+degrees?|doctorates?)(?!\\s+(?:programs?|students?))))`,
    build: ({ groups: g }) => ({
      kind: 'completedLevel',
      level: g.hs ? 'high_school' : g.college ? 'college' : g.ba ? 'bachelor' : g.ma ? 'master' : 'doctorate',
    }),
  },
  {
    // "completed at least two years of university"
    source: `completed\\s+(?:at\\s+least\\s+|a\\s+minimum\\s+of\\s+)?(?:(?<count>${NUM})\\s+(?:full\\s+)?years?\\s+(?:of|in)\\s+(?:an?\\s+|their\\s+|your\\s+)?(?:full-time\\s+)?(?:university|college|post-?secondary|undergraduate)(?:\\s+(?:study|studies|education|degree|program))*|(?:their\\s+|your\\s+)?(?<ord>${ORD})[\\s-]+year)`,
    build: ({ groups: g }) => {
      const done = g.count ? toNumber(g.count) : ORDINALS[g.ord.toLowerCase()];
      if (done === 'final' || done > 4) return null;
      return { kind: 'year', years: [1, 2, 3, 4, 5].filter((y) => y > done), completed: done };
    },
  },
  {
    // "third or fourth year", "first- to third-year", "2nd, 3rd or 4th year"
    source: `\\b(?<list>(?:${ORD})(?:[\\s-]*years?)?-?(?:\\s*(?:,\\s*(?:or|and)?|or|and|to|through|-|–|\\/)\\s*(?:${ORD})(?:[\\s-]*years?)?-?)*)(?<=years?-?)(?:\\s+or\\s+(?<above>above|higher|later|beyond))?`,
    build: ({ groups }) => {
      const values = [...groups.list.matchAll(new RegExp(`\\b(?:${ORD})(?=\\b|-)`, 'gi'))].map((m) => ORDINALS[m[0].toLowerCase()]);
      if (values.includes('final')) return { kind: 'finalYear', years: values.filter((v) => v !== 'final') };
      return yearCondition(values, /\b(to|through)\b|–/i.test(groups.list), groups.above);
    },
  },
  {
    source: `\\byears?\\s+(?<list>[1-5](?:\\s*(?:,\\s*(?:or|and)?|or|and|to|through|-|–|\\/)\\s*[1-5])*)\\b(?!\\s*(?:years?|months?|weeks?))(?:\\s+(?:or|and)\\s+(?<above>above|higher|up))?`,
    build: ({ groups }) =>
      yearCondition([...groups.list.matchAll(/\d/g)].map((m) => +m[0]), /to|through|-|–/i.test(groups.list), groups.above),
  },
  { source: '\\bupper[\\s-]year', build: () => ({ kind: 'year', years: [3, 4, 5] }) },
  {
    source: '\\b(?<name>freshm[ae]n|sophomores?|(?:college|university)\\s+(?:juniors?|seniors?)|juniors|seniors)\\b(?!\\s+(?:citizens?|staff|role|level))',
    when: /\b(college|university|undergraduate|sophomores?|freshm[ae]n|juniors)\b/i,
    build: ({ groups }) => {
      const name = groups.name.toLowerCase();
      return { kind: 'year', years: [/fresh/.test(name) ? 1 : /soph/.test(name) ? 2 : /junior/.test(name) ? 3 : 4] };
    },
  },
  {
    // Education levels. "Graduate" must describe a student or a program, not the verb.
    source: `(?:(?<hs>(?:(?:senior\\s+)?high[\\s-]school|secondary[\\s-]school)(?:\\s+(?:students?|seniors?|juniors?|learners?|pupils?))?|grades?\\s+(?:9|10|11|12)(?:\\s*(?:,|or|and|to|-|–)+\\s*(?:9|10|11|12))*)|(?<ug>undergraduates?(?=\\W|$)|bachelor(?:['’]?s)?(?:\\s+degree)?)|(?<phd>ph\\.?\\s?d\\.?|doctoral)|(?<ma>master(?:['’]?s)?(?:\\s+degree)?)|(?<grad>(?:post)?graduate(?=[\\s-]+(?:students?|programs?|programmes?|stud(?:y|ies)|level|degrees?|school|or\\b|and\\b|&))|postgraduates?)|(?<post>post-?\\s?secondary|(?:universit(?:y|ies)|colleges?)\\s*(?:,|or|and|\\/)\\s*(?:universit(?:y|ies)|colleges?))|(?<uni>university(?=\\s+(?:students?|programs?|degrees?|level))|(?<=(?:enrol+ed|registered|studying|attending)\\s+(?:in\\s+|at\\s+)?(?:an?\\s+)?(?:accredited\\s+|recogni[sz]ed\\s+)?)university)|(?<col>college(?=\\s+(?:students?|programs?|level))|(?<=(?:enrol+ed|registered|studying|attending)\\s+(?:in\\s+|at\\s+)?(?:an?\\s+)?)college))`,
    build: ({ groups: g }) => {
      const levels = g.hs ? ['high_school']
        : g.ug ? ['undergraduate']
        : g.phd ? ['phd']
        : g.ma ? ['graduate']
        : g.grad ? ['graduate', 'phd']
        : g.uni ? ['undergraduate', 'graduate', 'phd']
        : g.col ? ['college', 'undergraduate']
        : ['college', 'undergraduate', 'graduate', 'phd'];
      return { kind: 'level', levels };
    },
  },
  {
    source: `\\b(?<ft>full|part)[\\s-]?time(?=\\s+(?:\\w+\\s+){0,3}(?:students?|stud(?:y|ies)|enrol\\w*|basis|course|program|learners?))|(?<=(?:enrol+ed|registered|studying|stud(?:y|ies)|students?)\\s+(?:\\w+\\s+){0,5})\\b(?<ft2>full|part)[\\s-]?time`,
    build: ({ groups: g }) => ({ kind: 'enrollment', value: /full/i.test(g.ft ?? g.ft2) ? 'full_time' : 'part_time' }),
  },
  {
    source: `\\b(?:related|similar|relevant|comparable|equivalent)\\s+(?:technical\\s+|quantitative\\s+)?(?:fields?|disciplines?|programs?|majors?|areas?(?:\\s+of\\s+study)?)`,
    build: () => ({ kind: 'relatedField' }),
  },
  {
    source: `\\b(?:${FIELD_SOURCE})\\b`,
    // Skips skills ("experience in marketing") and everyday uses ("post-secondary education").
    accept: (match, text) => {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      if (/\b(?:experience|interest(?:ed)?|passion|skills?|knowledge|career)\s+(?:\w+\s+)?(?:in|with|of|for)\s+(?:\w+\s+)?$/i.test(before)) return false;
      const id = fieldId(match);
      if (id !== 'stem' && !STUDY_CONTEXT.test(text)) return false;
      if (!FIELD_BY_ID.get(id).common) return true;
      return (
        /(?:\bin|\bstudying|\bof|\bor|\band|\bmajoring in|,|\/)\s*(?:an?\s+)?$/i.test(before) ||
        /^\s+(?:students?|majors?|programs?|degrees?|field|undergraduates?)/i.test(after)
      );
    },
    build: (match) => ({ kind: 'field', field: fieldId(match) }),
  },
  {
    source: `(?:demonstrat\\w+\\s+|proven\\s+|have\\s+|with\\s+)?(?:a\\s+)?financial\\s+(?:need|hardship)|low[\\s-]income(?:\\s+(?:famil(?:y|ies)|households?|backgrounds?))?`,
    build: () => ({ kind: 'financialNeed' }),
  },
  {
    source: '\\bBIPOC\\b',
    build: () => ({ kind: 'identity', ids: BIPOC_IDS, label: 'Black, Indigenous or racialized' }),
  },
  ...IDENTITIES.map((identity) => ({
    source: `(?<![\\w-])(?:${identity.pattern})(?![\\w])`,
    // "black" only names an identity when capitalized or placed before a group of people.
    accept: (match, text) =>
      identity.id !== 'black' || /^[BA]/.test(match[0]) ||
      /^\s+(?:students?|people|persons?|youth|women|men|applicants?|communit)/i.test(text.slice(match.index + match[0].length)),
    build: () => ({ kind: 'identity', ids: [identity.id], label: identity.phrase ?? identity.label }),
  })),
  {
    // "living in Ontario", "Canadian residents", "outside Canada"
    source: `(?:(?<demonym>${DEMONYM_SOURCE})\\s+residents?|(?<out>[Oo]utside(?:\\s+of)?\\s+)?(?:the\\s+)?(?:(?:[Gg]reater\\s+)?(?:[Cc]ity|[Tt]own|[Mm]unicipality|[Pp]rovince|[Ss]tate)\\s+of\\s+)?(?<place>${PLACE_SOURCE})(?=\\W|$))`,
    flags: 'g',
    accept: (match, text) => {
      if (match.groups.demonym || match.groups.out) return true;
      const before = text.slice(0, match.index);
      if (/\bwork(?:ing)?\s+(?:in|from)\s*$/i.test(before)) return false;
      return (
        /(?:\b(?:in|of|from|within|across|or|and|anywhere in|either)|,|\/|:|^)\s*$/i.test(before) ||
        /^[\s-]+(?:residents?|based|students?|applicants?|only)/i.test(text.slice(match.index + match[0].length))
      );
    },
    build: ({ groups: g }) => {
      const place = g.demonym
        ? { country: DEMONYMS[g.demonym], label: countryName(DEMONYMS[g.demonym]) }
        : lookupPlace(g.place);
      return { kind: 'location', place, outside: Boolean(g.out) };
    },
  },
].map((extractor) => ({
  ...extractor,
  regex: new RegExp(extractor.source, extractor.flags ?? 'gi'),
}));

function fieldId(match) {
  return Object.keys(match.groups).find((id) => match.groups[id] != null);
}

function yearCondition(values, isRange, above) {
  if (!values.length) return null;
  let years = [...new Set(values)].sort();
  const low = years[0];
  const high = years[years.length - 1];
  if (isRange || above) years = [1, 2, 3, 4, 5].filter((y) => y >= low && (above ? true : y <= high));
  return { kind: 'year', years };
}

function extractMentions(text, businessContext) {
  const mentions = [];
  for (const { regex, when, accept, build } of EXTRACTORS) {
    if (when && !when.test(text)) continue;
    for (const match of text.matchAll(regex)) {
      const start = match.index + match[0].search(/\S/);
      const end = match.index + match[0].trimEnd().length;
      if (mentions.some((m) => start < m.end && end > m.start)) continue;
      if (accept && !accept(match, text)) continue;
      const condition = build(match);
      if (condition) mentions.push({ start, end, condition });
    }
  }
  mentions.sort((a, b) => a.start - b.start);

  // "enrolled" is a condition of its own only when nothing says what the person is enrolled in.
  const studies = ['level', 'year', 'finalYear', 'field', 'enrollment', 'institution', 'institutionCountry'];
  const enrolled = /\b(?:currently\s+|actively\s+)?(?:enrol+ed|registered)\b(?!\s+(?:nurse|charity|trademark))|(?<=\bbe\s+(?:an?\s+)?(?:current\s+)?)students?\b/i.exec(text);
  const aboutBusiness = mentions.some((m) => BUSINESS_KINDS.has(m.condition.kind));
  if (enrolled && !aboutBusiness && !mentions.some((m) => studies.includes(m.condition.kind) || (enrolled.index >= m.start && enrolled.index < m.end))) {
    mentions.push({ start: enrolled.index, end: enrolled.index + enrolled[0].length, condition: { kind: 'enrollment', value: 'any' } });
    mentions.sort((a, b) => a.start - b.start);
  }

  // In "citizens or permanent residents of Canada" the country covers the whole list.
  const statuses = mentions.filter((m) => m.condition.kind === 'status').map((m) => m.condition);
  const country = statuses.find((c) => c.country)?.country;
  for (const status of statuses) status.country ??= country ?? null;

  // "Businesses must be located in Ontario" is about the business, not about where its owner lives.
  for (const { condition, start } of mentions) {
    if (condition.kind === 'location' && isAboutBusiness(text, start, businessContext)) condition.kind = 'businessLocation';
  }
  return mentions;
}

// ----------------------------------------------------------------- Step 2

/** Words that add no condition of their own once the known conditions are removed. */
const GLUE = new Set(
  (
    'a an the this that these those there it its they them their theirs you your yours we our us i who whom whose which ' +
    'is are be been being was were am do does did has have had having hold holds holding possess can cannot could may might must shall should will would ' +
    'to of in on at by for with from as into within through about than then so if when while also and or either both any all each every one more least ' +
    'other following only exclusively specifically strictly solely not no non never except excluding but without nor neither ' +
    'applicant applicants candidate candidates student students participant participants individual individuals people person persons youth ' +
    'nominee nominees recipient recipients learner learners member members someone anyone those adult adults peoples community communities ' +
    'scholar scholars entrant entrants resident residents residency residence reside resides residing live lives living located based ' +
    'open eligible eligibility ineligible restricted limited reserved available intended designed exclusive aimed dedicated ' +
    'apply applying applications application considered considering awarded up qualify qualified qualifies accepted accept consideration selected ' +
    'required require requires requirement requirements need needs needed mandatory minimum order preferred preference asset ideal ideally ' +
    'program programs programme internship internships scholarship scholarships award awards bursary bursaries grant grants fellowship ' +
    'fellowships opportunity opportunities position positions role roles job competition contest event initiative ' +
    'current currently presently enrolled enroled enrolment enrollment registered attending attend pursuing study studying studies student ' +
    'degree degrees diploma year years level university universities college colleges school schools institution institutions accredited ' +
    'recognized recognised academic post secondary post-secondary field fields major majors majoring majored discipline disciplines ' +
    'identify identifies identifying self self-identify self-identifies self-identified identity background backgrounds heritage descent ' +
    'given priority advantage ideally accepted welcome also note fluency fluent speak language languages income strong status valid legally legal age aged old older ages time expected date graduating course courses basis please note proof ' +
    'received able demonstrate demonstrated ancestry origin come belong member part take working toward towards completing leading s re entering undergraduate'
  ).split(/\s+/),
);

/** Trailing or leading phrases about purpose or timing, not about the person. */
const FILLER = /\b(?:in order\s+)?to\s+(?:participate|apply|qualify|be\s+(?:eligible|considered)|receive|join|enter)\b.*$|\b(?:by|as\s+of|at\s+the\s+time\s+of|on|before|prior\s+to|during|throughout|for)\s+(?:the\s+)?(?:time|start|end|date|duration|deadline|application|program|summer|fall|winter|spring|academic|upcoming|january|february|march|april|may|june|july|august|september|october|november|december|20\d{2})\b[^,;]*/gi;

/** Everything before one of these introduces the rule rather than stating it. */
const CUE = /^.*\b(?:must|shall|should|required\s+to|need(?:s)?\s+to|ha(?:ve|s)\s+to|open\s+(?:only\s+|exclusively\s+)?to|restricted\s+to|limited\s+to|reserved\s+for|available\s+(?:only\s+)?to|(?:is|are)\s+(?:only\s+)?for|designed\s+for|intended\s+for|looking\s+for|seeking|(?:we['’]d|would)\s+love|exclusively\s+for|eligible\s+(?:applicants|candidates|students)\s+(?:are|include))\b/i;

/** Text after the last condition such as "may apply for the Maple Award". */
const TAIL = /\b(?:(?:is|are|may|can|will|cannot|not)\s+)*(?:be\s+)?(?:eligible|ineligible|apply|considered|accepted|encouraged|welcome|required|mandatory|preferred|participate)\b.*$/i;

const LIST_BREAK = /\b(?:and|or|but)\b|[,;:()/]/gi;

function residualItems(text, from, to, { isLast, aboutBusiness }) {
  let gap = text.slice(from, to);
  const blank = (match) => ' '.repeat(match.length);
  gap = gap.replace(CUE, blank).replace(FILLER, blank);
  if (isLast) gap = gap.replace(TAIL, blank);

  const items = [];
  let cursor = 0;
  const breaks = [...gap.matchAll(LIST_BREAK), { index: gap.length, 0: '' }];
  for (const stop of breaks) {
    const chunk = gap.slice(cursor, stop.index);
    const words = [...chunk.matchAll(/[A-Za-z0-9$%][\w$%.'’+#-]*/g)].filter(
      (match) => {
        const word = match[0].toLowerCase().replace(/['’]s?$|\.$/g, '');
        return !GLUE.has(word) && !(aboutBusiness && BUSINESS_GLUE.has(word));
      },
    );
    if (words.length) {
      const last = words[words.length - 1];
      items.push({
        start: from + cursor + words[0].index,
        end: from + cursor + last.index + last[0].replace(/[.'’-]+$/, '').length,
        condition: { kind: 'unrecognized', words: words.length, hasVerb: /\b(?:be|have|hold|possess|reside|live|identify|demonstrate)\b/i.test(chunk) },
      });
    }
    cursor = stop.index + stop[0].length;
  }
  return items;
}

function buildItems(text, businessContext) {
  const mentions = extractMentions(text, businessContext);
  const aboutBusiness = mentions.some(({ condition }) => BUSINESS_KINDS.has(condition.kind));
  const items = [];
  let cursor = 0;
  mentions.forEach((mention) => {
    items.push(...residualItems(text, cursor, mention.start, { isLast: false, aboutBusiness }), mention);
    cursor = mention.end;
  });
  items.push(...residualItems(text, cursor, text.length, { isLast: true, aboutBusiness }));
  for (const item of items) {
    item.condition.text = text.slice(item.start, item.end);
    item.family = FAMILY[item.condition.kind] ?? item.condition.kind;
  }
  return items;
}

// ----------------------------------------------------------------- Step 3

/** Conditions of one family can form a list, such as "citizens or permanent residents". */
const FAMILY = { finalYear: 'year', enteringYear: 'year', ageOfMajority: 'age', relatedField: 'field', completedLevel: 'completedLevel' };

/** A person holds one of these at a time, so "third and fourth year students" means either. */
const ONE_AT_A_TIME = new Set([
  'level', 'year', 'graduationYear', 'location', 'status', 'institution',
  'organizationType', 'businessStage', 'industry', 'businessLocation', 'employmentStatus',
]);

const NEGATION = /\b(?:not|never|neither|except(?:ing)?|excluding|other\s+than|cannot|nor|without)\b|\bnon-?\s*$|n['’]t\b/i;
const GROUP_NOUN = /^\W*(?:\w+\W+){0,2}?(?:students?|applicants?|candidates?|people|peoples|persons?|youth|individuals|women|men|scholars|learners|communit\w+|entrepreneurs|undergraduates|businesses|companies|organi[sz]ations)\b/i;
const EXCLUDED_AFTER = /\b(?:not\s+(?:be\s+)?(?:eligible|considered|accepted|permitted|able\s+to\s+apply)|ineligible|(?:cannot|can\s*not|may\s+not)\s+(?:apply|participate|enter|be\s+considered)|excluded)\b/i;

function connectorBetween(gap) {
  // "Indigenous (First Nations, Inuit or Métis)" spells out one group, so any of them counts.
  if (/^\s*(?:peoples?|persons?|students?)?\s*\($/.test(gap.trimEnd())) return 'explains';
  if (/\bor\b|\/|\bnor\b/i.test(gap)) return 'or';
  if (/\b(?:and|but|as\s+well\s+as)\b|&/i.test(gap)) return 'and';
  if (/[,;]/.test(gap)) return 'comma';
  return 'with';
}

/** In "A, B or C" the comma means whatever the next connecting word says. */
function resolveCommas(connectors) {
  for (let i = connectors.length - 1; i >= 0; i -= 1) {
    if (connectors[i] === 'comma') {
      const next = connectors[i + 1];
      connectors[i] = next === 'or' || next === 'and' ? next : 'and';
    }
  }
}

function combine(op, children) {
  return children.length === 1 ? children[0] : { op, children };
}

function sameList(group, item, connector, gap) {
  if (connector === 'explains') return item.family === group.family && item.family === 'identity';
  if (connector === 'with') return false;
  if (item.negated && !group.negated) return false;
  if (item.family === group.family) return true;
  const short = ({ condition }) => condition.kind === 'unrecognized' && condition.words <= 3 && !condition.hasVerb;
  // "computer science, mechatronics or physics": keep the unknown word inside the list.
  return connector === 'or' && ['field', 'identity', 'status', 'location', 'language', 'industry', 'organizationType'].includes(group.family) && short(item) && !/\b(?:be|have)\b/i.test(gap);
}

function listOperator(group, text) {
  if (group.connectors.includes('or') || group.connectors.includes('explains')) return 'or';
  if (ONE_AT_A_TIME.has(group.family)) return 'or';
  // "Black and Indigenous students" invites both groups. "A woman and have a disability" asks for both.
  const first = group.items[0];
  const last = group.items[group.items.length - 1];
  const inside = text.slice(first.start, last.end);
  if (/\bboth\b/i.test(text.slice(0, first.start)) || /\b(?:be|have|identify|is|are|who)\b/i.test(inside)) return 'and';
  const plural = /s$|people|women|men$/i.test(last.condition.text) || GROUP_NOUN.test(text.slice(last.end));
  return plural ? 'or' : 'and';
}

/**
 * @param {string} rawText one requirement
 * @param {{businessContext?: boolean}} options whether the section or list is about businesses
 * @returns {{tree: object|null, conditions: object[], recognized: boolean}}
 */
export function parseConditions(rawText, { businessContext = false } = {}) {
  // "Regardless of citizenship" lifts a condition, and "(main applicant)" adds none, so each is blanked out (same length, same offsets).
  const text = rawText.replace(/\(?\b(?:main|primary|principal)\s+applicants?\b\)?|\b(?:regardless|irrespective)\s+of\b[^,;.]*/gi, (match) => ' '.repeat(match.length));
  const items = buildItems(text, businessContext);
  if (!items.length) return { tree: null, conditions: [], recognized: false };

  items.forEach((item, i) => {
    const before = text.slice(i ? items[i - 1].end : 0, item.start).replace(/\bnot\s+only\b/gi, '');
    item.negated = NEGATION.test(before);
    // "must not previously have been X": the unknown word in between must not swallow the "not".
    const previous = items[i - 1];
    if (previous?.negated && previous.condition.kind === 'unrecognized' && connectorBetween(before) === 'with') item.negated = true;
  });
  const gaps = items.slice(1).map((item, i) => text.slice(items[i].end, item.start));
  const connectors = gaps.map(connectorBetween);
  resolveCommas(connectors);

  // Neighbours of one family become a single list first: (3rd or 4th year).
  const groups = [];
  items.forEach((item, i) => {
    const group = groups[groups.length - 1];
    const connector = connectors[i - 1];
    if (group && sameList(group, item, connector, gaps[i - 1])) {
      group.items.push(item);
      group.connectors.push(connector);
    } else {
      groups.push({ family: item.family, negated: item.negated, items: [item], connectors: [], joinedBy: connector });
    }
  });

  const nodes = groups.map((group) => {
    const leaves = group.items.map((item) => ({ condition: item.condition }));
    const op = group.negated ? 'or' : listOperator(group, text);
    const list = combine(op, leaves);
    return group.negated ? { op: 'not', children: [list] } : list;
  });

  // Then the lists are joined. "And" normally binds tighter than "or".
  const joiners = groups.slice(1).map((group) => (group.joinedBy === 'or' ? 'or' : 'and'));
  const join = (splitOn, outer, inner) => {
    const parts = [[nodes[0]]];
    joiners.forEach((joiner, i) => {
      if (joiner === splitOn) parts.push([]);
      parts[parts.length - 1].push(nodes[i + 1]);
    });
    return combine(outer, parts.map((part) => combine(inner, part)));
  };
  let tree = join('or', 'or', 'and');
  const mixed = joiners.includes('or') && groups.slice(1).some((g) => g.joinedBy === 'and');
  // "A and B or C" can be read two ways. Keep both, and only trust them when they agree.
  if (mixed) tree = { op: 'ambiguous', children: [tree, join('and', 'and', 'or')] };

  const recognizedItems = items.filter((item) => item.condition.kind !== 'unrecognized');
  const lastKnown = recognizedItems[recognizedItems.length - 1];
  if (lastKnown && EXCLUDED_AFTER.test(text.slice(lastKnown.end))) tree = { op: 'not', children: [tree] };

  return { tree, conditions: items.map((item) => item.condition), recognized: recognizedItems.length > 0 };
}

// ------------------------------------------------------------ Descriptions

const CATEGORY = {
  age: 'age', location: 'location', level: 'education', completedLevel: 'education', year: 'university year',
  finalYear: 'university year', field: 'field of study', relatedField: 'field of study', graduationYear: 'graduation year',
  identity: 'identity', status: 'citizenship', workAuthorization: 'work authorization', enrollment: 'enrollment',
  institution: 'institution', institutionCountry: 'institution', financialNeed: 'financial', experience: 'experience',
  gpa: 'academic standing', goodStanding: 'academic standing', enteringYear: 'university year', ageOfMajority: 'age',
  language: 'language', driversLicence: 'licence', income: 'financial', incomeMeasure: 'financial', unrecognized: 'other',
  ownsBusiness: 'business', organizationType: 'business', businessStage: 'business', businessAge: 'business', industry: 'business',
  revenue: 'business', employees: 'business', businessLocation: 'business', employmentStatus: 'employment',
  previousFunding: 'funding', certification: 'certification',
};

export function categoryOf(condition) {
  return CATEGORY[condition.kind];
}

/** A short plain description of one condition, such as "third year or fourth year". */
export function describeCondition(condition) {
  switch (condition.kind) {
    case 'age':
      if (condition.min != null && condition.max != null) {
        return condition.min === condition.max ? `age ${condition.min}` : `ages ${condition.min} to ${condition.max}`;
      }
      return condition.min != null ? `age ${condition.min} or older` : `age ${condition.max} or younger`;
    case 'level':
      return joinList(condition.levels.map((level) => EDUCATION_LEVELS[level].toLowerCase().replace('phd', 'PhD')));
    case 'year':
      return joinList(condition.years.map((year) => YEARS_OF_STUDY[year].toLowerCase()));
    case 'field':
      return FIELD_BY_ID.get(condition.field).label;
    case 'language':
      return condition.language;
    case 'identity':
      return condition.label;
    case 'organizationType':
      return joinList(condition.types.map((type) => ORGANIZATION_TYPES[type].toLowerCase()));
    case 'businessStage':
      return joinList(condition.stages.map((stage) => BUSINESS_STAGES[stage].toLowerCase()));
    case 'employmentStatus':
      return joinList(condition.statuses.map((status) => EMPLOYMENT_STATUS[status].toLowerCase()));
    case 'industry':
      return INDUSTRY_BY_ID.get(condition.industry).label;
    case 'certification':
      return `${condition.name} certification`;
    case 'businessLocation':
    case 'location':
      return `${condition.outside ? 'outside ' : ''}${condition.place.label}`;
    default:
      return condition.text;
  }
}
