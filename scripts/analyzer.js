/**
 * The analysis pipeline: page blocks + profile → list of assessed requirements.
 *
 *   structure: detect (find sentences) → classify (turn them into conditions)
 *   assess:    match (compare the conditions with the profile) → see if one question is worth offering
 *
 * Structuring never sees the profile. The optional AI step sits between the
 * two and can only replace the conditions of a rule that wasn't understood.
 */
import { REQUIREMENT_TYPE } from '../utils/constants.js';
import { normalizeText } from '../utils/helpers.js';
import { classifyCandidate } from './eligibilityClassifier.js';
import { detectCandidates } from './eligibilityDetector.js';
import { findOffer } from './missingInfo.js';
import { matchRequirement, resolveAlternatives } from './profileMatcher.js';

/** AI readings are never shown as more certain than this. */
const AI_CONFIDENCE = 0.8;

/** Identifies a statement by its words and context, so the same rule is only ever read once. */
export function statementKey({ requirement, section, leadIn }) {
  return JSON.stringify([requirement, section, leadIn ?? '']);
}

export function structureBlocks(blocks) {
  const found = new Map();
  for (const item of detectCandidates(blocks).map(classifyCandidate)) {
    if (!item) continue;
    const key = `${item.alternative?.pathway ?? ''}|${normalizeText(item.requirement)}`;
    const place = { blockId: item.blockId, start: item.start, end: item.end };
    const first = found.get(key);
    if (!first) {
      found.set(key, { ...item, places: [place] });
      continue;
    }
    // Pages often state a rule twice, such as in a summary and again in a tab. It counts once and is marked everywhere.
    const places = [...first.places, place];
    const firstIsWeaker = first.requirementType === REQUIREMENT_TYPE.INFORMATIONAL && item.requirementType !== REQUIREMENT_TYPE.INFORMATIONAL;
    found.set(key, { ...(firstIsWeaker ? item : first), places });
  }
  return [...found.values()];
}

/**
 * @param {object[]} structured from structureBlocks
 * @param {object} profile
 * @param {{today?: Date, readings?: Map<string, object|null>, answered?: string[]}} options
 *   `readings` holds AI-read condition trees, `answered` the ids of questions the user has already answered
 */
export function assessRequirements(structured, profile, { today = new Date(), readings = new Map(), answered = [] } = {}) {
  const matched = structured.map((item) => {
    const tree = item.unclear ? readings.get(statementKey(item)) : null;
    if (!tree) return matchRequirement(item, profile, today);
    const read = { ...item, tree, wordingConfidence: Math.min(item.wordingConfidence, AI_CONFIDENCE) };
    return { ...matchRequirement(read, profile, today), readByAi: true };
  });
  const { items, outcomes } = resolveAlternatives(matched);
  const requirements = items.map((item, index) => ({
    id: `req-${index + 1}`,
    places: item.places,
    requirement: item.requirement,
    category: item.category,
    categories: item.categories,
    condition: item.condition,
    requirementType: item.requirementType,
    status: item.status,
    explanation: item.explanation,
    confidence: item.confidence,
    section: item.section,
    alternative: item.alternative,
    readByAi: Boolean(item.readByAi),
  }));
  return {
    requirements,
    alternatives: outcomes,
    offer: findOffer(items, outcomes, profile, answered),
    unclearCount: structured.filter((item) => item.unclear && !readings.has(statementKey(item))).length,
  };
}

export function analyzeBlocks(blocks, profile, today = new Date()) {
  return assessRequirements(structureBlocks(blocks), profile, { today });
}
