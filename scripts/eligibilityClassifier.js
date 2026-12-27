/**
 * Decides what kind of statement each candidate is (mandatory, recommended,
 * preferred or informational) and turns it into structured data.
 * It judges the wording only and never sees the user's profile.
 */
import { REQUIREMENT_TYPE } from '../utils/constants.js';
import { categoryOf, describeCondition, parseConditions } from './conditionParser.js';

const { MANDATORY, RECOMMENDED, PREFERRED, INFORMATIONAL } = REQUIREMENT_TYPE;

const WAIVED = /\b(?:not|never)\s+(?:\w+\s+)?(?:required|necessary|needed|mandatory|a\s+requirement)\b|\bno\b[^.]*\b(?:required|necessary|needed)\b|\b(?:do|does|need)\s*(?:not|n['’]t)\s+(?:need|have\s+to|require|be)\b|\boptional\b/i;
const REGARDLESS = /\b(?:regardless|irrespective)\s+of\b/i;
const WELCOME = /\b(?:encourag\w+|welcom\w+|committed\s+to|equal\s+opportunit\w+|invites?)\b/i;
const PREFERENCE = /\b(?:prefer(?:red|ence|ably|s)?|(?:an?|strong|considered|definite)\s+(?:an\s+)?asset|assets?$|a\s+plus|bonus|nice\s+to\s+have|ideal(?:ly)?|advantage(?:ous)?|desirable|(?:we['’]d|would)\s+(?:love|be\s+(?:great|nice))|strong\s+candidates|stand\s+out|set\s+you\s+apart|priority\s+(?:will\s+be|is|may\s+be)\s+given|given\s+priority)\b/i;
const FIRM = /\b(?:must|shall|required|requires?|(?:need|needs|has|have)\s+to|mandatory|cannot|may\s+not)\b/i;
const RESTRICTION = /\b(?:only(?!\s+\d)|exclusively|(?:restricted|limited)\s+to|reserved\s+for|open\s+to|(?:is|are|be)\s+(?:not\s+)?eligible|ineligible|(?:may|can)\s+also\s+(?:apply|qualify|be\s+(?:eligible|considered|accepted))|also\s+(?:eligible|open\s+to)|eligible\s+(?:applicants|candidates|students|participants|businesses|companies|organi[sz]ations)|to\s+(?:qualify|be\s+eligible)|available\s+to)\b/i;
const SOFT_RESTRICTION = /\b(?:(?:designed|intended|created)\s+(?:specifically\s+)?(?:for|to\s+support)|(?:program(?:me)?|scholarship|internship|award|bursary|opportunity|grant|fellowship|competition)\s+(?:is|are)\s+for|supports|to\s+be\s+awarded\s+to|(?:looking\s+for|seeking))\b/i;
const ADVICE = /\b(?:should|recommended|expected\s+to\s+be)\b/i;
const HEDGED = /\b(?:unless|case[- ]by[- ]case|may\s+be\s+(?:waived|considered)|exceptions?|typically|generally|normally|usually|in\s+most\s+cases|some|certain)\b/i;
const APPLICANT = /\b(?:applicants?|candidates?|students?|you|participants?|nominees?|recipients?|individuals?|undergraduates?|people|persons?|youth|business(?:es)?|companies|organi[sz]ations?|open\s+to|eligib\w+|who)\b/i;
const HAVE_OR_BE = /\b(?:must|shall|required\s+to|(?:need|needs|has|have)\s+to|cannot|may\s+not|should)\s+(?:not\s+)?(?:also\s+|currently\s+|either\s+)*(?:be\b|have|hold|possess|maintain|demonstrate|reside|live|identify|meet|own|operate|employ|generate)/i;

const PROCESS_VERBS = 'submit|apply|complete\\s+(?:the|an?|this|all)\\s+(?:\\w+\\s+)?(?:application|form|survey|steps?)|provide|include|upload|attach|send|email|click|register\\s+(?:for|by|online)|create|sign|agree|write|prepare|answer|attend\\s+(?:the|an?|all)|arrive|bring|notify|confirm|be\\s+(?:submitted|received|completed|uploaded|sent|postmarked)';
const PROCESS = new RegExp(`(?:\\b(?:must|shall|should|required\\s+to|(?:need|needs|has|have)\\s+to|please)\\s+(?:also\\s+)?|^(?:please\\s+)?)(?:${PROCESS_VERBS})\\b`, 'i');
const RULE_AFTER_PROCESS = /\band\s+(?=(?:be|have|hold|reside|live|identify)\b)/i;

const PROCESS_TAIL = new RegExp(`,?\\s+and\\s+(?:(?:are|is|be)\\s+)?(?:required\\s+to\\s+)?(?:${PROCESS_VERBS})\\b.*$`, 'i');

/** "Go to the next tab for more details" and table labels such as "2 people" say nothing about who can apply. */
const POINTER = /^(?:please\s+)?(?:go\s+to|see|refer\s+to|visit|click|check)\b.*\b(?:tab|page|section|below|above|details|information|here|link|website)\b/i;
const ROW_LABEL = /^\d+\+?\s+(?:people|persons?|members?)$/i;

const type = (value, confidence, extra = {}) => ({ type: value, confidence, ...extra });

/** Kinds that say something about a person even without words such as "must". */
function judgeWording(text, context, parsed) {
  if (/\?["”’)]*$/.test(text)) return type(INFORMATIONAL, 0.9);
  if (WAIVED.test(text) || (REGARDLESS.test(text) && !parsed.recognized)) return type(INFORMATIONAL, 0.9, { waived: true });
  if (WELCOME.test(text) && !/\b(?:must|required|only)\b/i.test(text)) return type(INFORMATIONAL, 0.85, { welcome: true });

  const firm = FIRM.test(text);
  if (PREFERENCE.test(text)) return type(PREFERRED, 0.9);
  if (PROCESS.test(text)) return type(INFORMATIONAL, 0.85);
  // A footnote explains a rule more often than it adds one.
  if (context.footnote && !firm && !(RESTRICTION.test(text) && APPLICANT.test(text))) return type(INFORMATIONAL, 0.8);
  if (context.sectionType === 'preferred' && !firm) return type(PREFERRED, 0.85);

  const listed = context.kind === 'listItem' || context.kind === 'cell';
  if (firm && (parsed.recognized || HAVE_OR_BE.test(text))) {
    if (APPLICANT.test(text) || parsed.recognized || listed || context.sectionType === 'eligibility') return type(MANDATORY, 0.95);
  }
  if (ADVICE.test(text) && (parsed.recognized || HAVE_OR_BE.test(text))) return type(RECOMMENDED, 0.7);
  if (RESTRICTION.test(text) && parsed.recognized) return type(MANDATORY, 0.92);
  if (SOFT_RESTRICTION.test(text) && parsed.recognized) return type(MANDATORY, 0.8);

  // No signal in the wording itself, so look at where the sentence sits.
  const leadIn = context.leadIn ?? '';
  if (listed && leadIn) {
    if (PREFERENCE.test(leadIn)) return type(PREFERRED, 0.85);
    const about = FIRM.test(leadIn) || RESTRICTION.test(leadIn) || context.alternative;
    if (about && (APPLICANT.test(leadIn) || parsed.recognized) && !PROCESS.test(leadIn)) return type(MANDATORY, 0.9);
  }
  // A bare line such as "Canadian citizens" under "Who can apply" works like a list item.
  const bareLine = parsed.recognized && !/[.!?:]$/.test(text) && text.split(/\s+/).length <= 8;
  if (context.sectionType === 'eligibility' && (listed || bareLine)) return type(MANDATORY, 0.88);
  if (context.sectionType === 'eligibility' && context.alternative) return type(MANDATORY, 0.85);
  if (context.sectionType === 'eligibility' && parsed.recognized && /^(?:minimum|at\s+least|currently|enrolled|aged?)\b/i.test(text)) return type(MANDATORY, 0.8);
  return type(INFORMATIONAL, 0.8);
}

/** Informational sentences are listed only when they are about eligibility. */
function worthListing(judgement, parsed, context) {
  if (judgement.type !== INFORMATIONAL) return true;
  if (context.introducesList) return false;
  if (context.kind === 'heading') return false;
  return (judgement.waived || judgement.welcome) ? parsed.recognized || context.sectionType === 'eligibility'
    : context.sectionType === 'eligibility';
}

/**
 * @param {object} candidate from eligibilityDetector.js
 * @returns {object|null} structured requirement, or null when the sentence is not about eligibility
 */
export function classifyCandidate(candidate) {
  const { context } = candidate;
  if (context.paperwork) return null; // which papers to send, not who can apply
  let { text, start } = candidate;

  // "Complete the form and be enrolled full-time": keep only the part that is a rule.
  if (PROCESS.test(text)) {
    const split = RULE_AFTER_PROCESS.exec(text);
    if (split) {
      const offset = split.index + split[0].length;
      text = `Applicants must ${text.slice(offset)}`;
      start += offset;
    }
  }

  // "Must identify as Black and submit a statement": the paperwork is not a condition.
  const rule = text.replace(PROCESS_TAIL, '');
  // "Your business must:" or a section called "Eligible businesses" covers the lines under it.
  const businessContext = /\b(?:business(?:es)?|companies|organi[sz]ations?|start-?ups?)\b/i.test(`${context.leadIn ?? ''} ${candidate.section}`);
  if (rule !== text && parseConditions(rule, { businessContext }).recognized) text = rule;

  const parsed = parseConditions(text, { businessContext });
  if (!parsed.recognized && (POINTER.test(text) || (context.kind === 'cell' && (context.columnLabel || ROW_LABEL.test(text))))) return null;
  const judgement = judgeWording(text, context, parsed);
  if (!worthListing(judgement, parsed, context)) return null;
  // A heading or a list's opening line counts only when it states a rule itself.
  if ((context.kind === 'heading' || context.introducesList) && !parsed.recognized) return null;
  if (context.kind === 'heading' && judgement.type !== MANDATORY) return null;

  let { tree } = parsed;
  // "The following are not eligible:" reverses every item under it.
  const reversed = context.leadIn && /\b(?:not\s+eligible|ineligible|cannot\s+apply|may\s+not\s+apply|must\s+not(?:\s+be)?:)/i.test(context.leadIn);
  if (reversed && tree) tree = { op: 'not', children: [tree] };

  const known = parsed.conditions.filter((condition) => condition.kind !== 'unrecognized');
  const categories = [...new Set(known.map(categoryOf))];
  return {
    blockId: candidate.blockId,
    start,
    end: candidate.end,
    requirement: candidate.text,
    category: categories[0] ?? 'other',
    categories: categories.length ? categories : ['other'],
    condition: parsed.conditions.map(describeCondition).join('; '),
    requirementType: judgement.type,
    waived: Boolean(judgement.waived),
    hedged: HEDGED.test(text) || context.softened,
    wordingConfidence: judgement.confidence,
    tree,
    unclear: judgement.type !== INFORMATIONAL && (!tree || parsed.conditions.some((condition) => condition.kind === 'unrecognized')),
    leadIn: context.leadIn,
    section: candidate.section,
    alternative: judgement.type === MANDATORY ? context.alternative : null,
  };
}
