/**
 * Finds the sentences on a page that may state an eligibility rule, and records
 * the context each one sits in: its section, its list, and any lead-in such as
 * "You must meet one of the following:".
 *
 * Input:  blocks from scripts/pageExtractor.js, in page order
 *         { id, text, kind: 'heading'|'listItem'|'cell'|'paragraph', level, listId, bold, columnLabel }
 * Output: candidates { blockId, start, end, text, section, context }
 */

const SECTION_PATTERNS = [
  ['preferred', /\b(preferred|nice[- ]to[- ]haves?|bonus|assets?|desirable|desired|recommended|ideal candidates?|good to have|pluses)\b/i],
  ['process', /\b(how to apply|application (process|materials|checklist|package|steps|instructions)|(required|supporting) (documents|materials)|documents|deadlines?|important dates|timeline|next steps|selection process|to apply)\b/i],
  ['general', /\b(about|overview|benefits?|perks|what (you.ll|you will|we offer|to expect)|responsibilit\w+|duties|compensation|salary|contact|faqs?|questions|our (team|mission|story)|description|why join)\b/i],
  ['eligibility', /\b(eligib\w+|requirements?|qualifications?|criteria|who (can|should|may|is it for|we.re looking for|is this for)|must[- ]haves?|prerequisites?|what you.?(ll)? need|what we.re looking for|about you|restrictions?)\b|^(?:education|academics?)$/i],
];

function sectionType(heading) {
  if (/\babout you\b/i.test(heading)) return 'eligibility';
  // "Eligibility and benefits" is mostly read for its rules.
  if (/\beligib/i.test(heading) && !/\bpreferred\b/i.test(heading)) return 'eligibility';
  return SECTION_PATTERNS.find(([, pattern]) => pattern.test(heading))?.[0] ?? null;
}

const PATHWAY_HEADING = /^(?:option|pathway|path|stream|track|route|category)\s*(?:\d+|[A-Z]|one|two|three|four)\b/i;
const ONE_OF = /\b(?:one|any)(?:\s+or\s+more)?\s+of\s+(?:the\s+)?(?:following|these|below)|\bat\s+least\s+one\b|\beither\b.*:$|\bone\s+(?:pathway|option|category|stream)\b/i;

/** Lists of papers to send in, such as "Provide one of the following as proof of income:". */
const PAPERWORK = /(?:^(?:please\s+)?|\b(?:must|should|please|(?:need|have|required)\s+to)\s+)(?:also\s+)?(?:provide|submit|upload|attach|bring)\b|\b(?:proof\s+of|(?:acceptable|required|supporting)\s+(?:\w+\s+)?(?:documents?|documentation|proof))\b/i;
const STATES_RULE = /\b(?:that|eligib\w+|qualif\w+|must\s+(?:also\s+)?(?:be|have|live))\b/i;

const NOT_A_SENTENCE_END = /(?:\b(?:e\.g|i\.e|etc|vs|no|dr|mr|ms|mrs|st|approx|min|max|incl|ph\.d|b\.sc|b\.a|m\.sc|m\.a|b\.eng|u\.s|u\.k|u\.s\.a)|\b[A-Z])\.$/i;

/** Splits text into sentences and clauses, keeping character offsets into the block. */
export function splitSentences(text) {
  const parts = [];
  let start = 0;
  const push = (end) => {
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed && !/^(?:and\/)?(?:or|and)[\s;,:]*$/i.test(trimmed)) parts.push({ start: start + lead, end: start + lead + trimmed.length, text: trimmed });
    start = end;
  };
  const boundary = /[.!?]+["”’)]*(?=\s+["“(]?[A-Z0-9])|\n|;(?=\s)|•|,?\s+and\s+(?=(?:they\s+|you\s+)?(?:must|should|cannot|may\s+not)\b)/g;
  for (const match of text.matchAll(boundary)) {
    if (match.index < start) continue;
    if (match[0][0] === '.' && NOT_A_SENTENCE_END.test(text.slice(start, match.index + 1))) continue;
    if (/\band\b/.test(match[0])) {
      push(match.index);
      start = match.index + match[0].length; // the joining word belongs to neither rule
    } else {
      push(match.index + match[0].length);
    }
  }
  push(text.length);
  return parts;
}

const ALSO = /\b(?:may|can|are|is)\s+also\s+(?:be\s+)?(?:apply|eligible|considered|qualify|accepted)\b|\balso\s+(?:eligible|open\s+to)\b/i;
const EXCEPTION = /^(?:exceptions?\b|however\b|unless\b|except\b|in\s+(?:some|rare|exceptional)\s+cases)/i;
const OR_LINE = /^[-–—\s]*(?:and\/)?or[-–—:\s]*$/i;
const TRAILING_OR = /[,;]?\s+or\s*[;,]?$/i;

/** Short bold lines such as "Eligibility:" often act as headings without a heading tag. */
function isPseudoHeading(block) {
  if (block.kind !== 'paragraph') return false;
  const text = block.text.trim();
  return text.length <= 60 && text.split(/\s+/).length <= 6 && !/[.!?]$/.test(text) &&
    !/\b(must|following|are|is)\b/i.test(text) && (block.bold || text.endsWith(':')) &&
    (sectionType(text) !== null || PATHWAY_HEADING.test(text));
}

export function detectCandidates(blocks) {
  const candidates = [];
  const headings = []; // open headings, outermost first: { level, text, type, pathway }
  let lead = null; // the latest "…:" line, waiting for its list
  let leadListId = null;
  let groupCount = 0;
  let orLinePending = false;
  // A list whose items end in "or" is a set of alternatives, like "one of the following".
  const orLists = new Map();
  for (const block of blocks) {
    if (block.listId != null && !orLists.has(block.listId) && TRAILING_OR.test(block.text.trim())) orLists.set(block.listId, `list-${block.listId}`);
  }
  let pathwaySet = null; // { groupId, level } while inside "Option 1 / Option 2" headings

  blocks.forEach((block, index) => {
    const heading = block.kind === 'heading' || isPseudoHeading(block);
    if (heading) {
      const level = block.kind === 'heading' ? block.level : 7;
      while (headings.length && headings[headings.length - 1].level >= level) headings.pop();
      const pathway = PATHWAY_HEADING.test(block.text.trim());
      if (pathway && pathwaySet?.level !== level) {
        groupCount += 1;
        pathwaySet = { groupId: `group-${groupCount}`, level };
      } else if (!pathway && pathwaySet && level <= pathwaySet.level) {
        pathwaySet = null;
      }
      headings.push({ level, text: block.text.trim().replace(/:$/, ''), type: sectionType(block.text), pathway });
      lead = null;
      leadListId = null;
    }

    // A lead-in covers the list right after it and nothing else.
    if (lead && !heading) {
      if (block.listId != null && leadListId == null) leadListId = block.listId;
      const inList = block.listId != null && block.listId === leadListId;
      if (!inList) {
        lead = null;
        leadListId = null;
      }
    }

    // A lone "OR" between two rules makes them alternatives.
    if (OR_LINE.test(block.text)) {
      orLinePending = candidates.length > 0;
      return;
    }

    const typed = [...headings].reverse().find((h) => h.type);
    const pathwayHeading = pathwaySet && headings.find((h) => h.pathway);
    const section = headings.length ? headings[headings.length - 1].text : '';

    for (const sentence of splitSentences(block.text)) {
      const previous = candidates[candidates.length - 1];
      const adjacent = previous && previous.section === section && !heading && previous.context.kind !== 'heading';
      // "Exceptions may be made…" softens the rule before it.
      if (adjacent && EXCEPTION.test(sentence.text)) previous.context.softened = true;
      let alternative = null;
      if (lead?.oneOf) alternative = { groupId: lead.groupId, pathway: `item-${index}` };
      else if (pathwayHeading && !heading) alternative = { groupId: pathwaySet.groupId, pathway: pathwayHeading.text };
      else if (orLists.has(block.listId)) alternative = { groupId: orLists.get(block.listId), pathway: `item-${index}` };
      else if (adjacent && (orLinePending || ALSO.test(sentence.text)) && (!previous.context.alternative || previous.context.joined)) {
        // "Graduate students may also apply" widens the rule before it.
        if (!previous.context.alternative) {
          groupCount += 1;
          previous.context.alternative = { groupId: `group-${groupCount}`, pathway: `item-${candidates.length - 1}-joined` };
          previous.context.joined = true;
        }
        alternative = { groupId: previous.context.alternative.groupId, pathway: `item-${candidates.length}-joined` };
      }
      orLinePending = false;
      candidates.push({
        blockId: block.id,
        start: sentence.start,
        end: sentence.end,
        text: sentence.text,
        section,
        context: {
          kind: heading ? 'heading' : block.kind,
          sectionType: typed?.type ?? (pathwayHeading ? 'eligibility' : null),
          leadIn: lead?.text ?? null,
          introducesList: false,
          softened: false,
          paperwork: Boolean(lead?.paperwork),
          columnLabel: Boolean(block.columnLabel),
          footnote: /^[*†‡]/.test(block.text),
          joined: Boolean(alternative?.pathway.endsWith('-joined')),
          alternative,
        },
      });
    }

    if (!heading && /:\s*$/.test(block.text)) {
      const last = candidates[candidates.length - 1];
      last.context.introducesList = true;
      const oneOf = ONE_OF.test(last.text);
      if (oneOf) groupCount += 1;
      // A list inside a list of papers is about papers too.
      const paperwork = (PAPERWORK.test(last.text) && !STATES_RULE.test(last.text)) || Boolean(lead?.paperwork && block.listId != null);
      lead = { text: last.text, paperwork, oneOf, groupId: oneOf ? `group-${groupCount}` : null };
      leadListId = null;
    }
  });
  return candidates;
}
