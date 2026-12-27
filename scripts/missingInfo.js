/**
 * Decides whether to offer the user one question about a missing detail.
 *
 * Missing information normally just stays Unknown. A question is offered only
 * when all of these hold:
 *   - the detail is a specific one, such as a GPA or annual revenue, and not
 *     something from the general profile or anything about identity
 *   - a mandatory rule depends on it
 *   - the answer could still matter, because nothing else on the page already
 *     conflicts with the profile
 */
import { REQUIREMENT_TYPE, STATUS } from '../utils/constants.js';
import { describeQuestion } from '../utils/questions.js';

/** Rules the result still depends on, leaving out alternatives the user doesn't need. */
function openRules(requirements, alternatives) {
  const mandatory = requirements.filter((item) => item.requirementType === REQUIREMENT_TYPE.MANDATORY);
  const pathway = ({ alternative }) => `${alternative.groupId}|${alternative.pathway}`;
  const conflicts = mandatory.filter((item) => item.status === STATUS.DOES_NOT_APPLY);
  const outcome = ({ alternative }) => alternative && alternatives[alternative.groupId];
  if (conflicts.some((item) => !item.alternative || outcome(item) === STATUS.DOES_NOT_APPLY)) return [];

  const closedPathways = new Set(conflicts.map(pathway));
  return mandatory.filter((item) => item.status === STATUS.UNKNOWN &&
    (!item.alternative || (outcome(item) !== STATUS.APPLIES && !closedPathways.has(pathway(item)))));
}

/**
 * @param {string[]} answered ids the user has already answered, so they aren't asked twice
 * @returns {{id: string, rule: string}|null} the detail that would settle the most rules
 */
export function findOffer(requirements, alternatives, profile, answered = []) {
  const offers = new Map();
  for (const { requirement, missing } of openRules(requirements, alternatives)) {
    for (const id of missing) {
      if (answered.includes(id) || !describeQuestion(id, profile)) continue;
      const offer = offers.get(id) ?? offers.set(id, { id, rule: requirement, count: 0 }).get(id);
      offer.count += 1;
    }
  }
  const [best] = [...offers.values()].sort((a, b) => b.count - a.count);
  return best ? { id: best.id, rule: best.rule } : null;
}
