import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { AiError, checkKey, interpretRequirements, readingToTree } from '../scripts/aiInterpreter.js';
import { assessRequirements, statementKey, structureBlocks } from '../scripts/analyzer.js';
import { STUDENT, TODAY, paragraph } from './testHelpers.js';

const condition = (kind, changes = {}) => ({
  kind, negated: false, values: [], min: null, max: null, country: null, region: null, text: 'some words', ...changes,
});
const reading = (...alternatives) => ({ id: 0, understood: true, any_of: alternatives.map((all) => ({ all_of: all })) });

const realFetch = globalThis.fetch;
let calls;
let replies;
beforeEach(() => {
  calls = [];
  replies = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, ...options });
    const { status = 200, body } = replies.shift();
    return new Response(JSON.stringify(body), { status });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const success = (readings) => ({
  body: { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({ readings }) }] },
});

const RULE = 'Applicants must be undergraduate students who are one co-op term away from finishing.';
const unclear = () => structureBlocks([{ id: 0, ...paragraph(RULE) }]);

test('sends only the sentence, its section and its lead-in', async () => {
  const [item] = unclear();
  replies = [success([reading([condition('level', { values: ['undergraduate'] })])])];
  await interpretRequirements([item], 'test-key');
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].body);
  assert.deepEqual(JSON.parse(body.messages[0].content), [{ id: 0, statement: RULE, section: '', lead_in: '' }]);
  assert.equal(calls[0].headers['x-api-key'], 'test-key');
  assert.ok(!calls[0].body.includes('test-key'));
});

test('the AI file cannot reach the profile, storage or the page address', () => {
  const source = readFileSync(new URL('../scripts/aiInterpreter.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /storage\.js|profileMatcher|chrome\.|location\.href|document\./);
  assert.deepEqual([...source.matchAll(/https:\/\/[\w.]+/g)].map((match) => match[0]), ['https://api.anthropic.com']);
});

test('an AI reading is matched on the device, capped in confidence and labelled', () => {
  const structured = unclear();
  const before = assessRequirements(structured, STUDENT, { today: TODAY });
  assert.equal(before.unclearCount, 1);
  assert.equal(before.requirements[0].status, 'needs_verification');

  const tree = readingToTree(reading([condition('level', { values: ['undergraduate'] }), condition('year', { values: ['3', '4'] })]), structured[0].tree);
  const after = assessRequirements(structured, STUDENT, { today: TODAY, readings: new Map([[statementKey(structured[0]), tree]]) });
  assert.equal(after.unclearCount, 0);
  assert.equal(after.requirements[0].status, 'applies');
  assert.equal(after.requirements[0].readByAi, true);
  assert.ok(after.requirements[0].confidence <= 0.8);
});

test('a reading never replaces a rule the built-in engine understood', () => {
  const structured = structureBlocks([{ id: 0, ...paragraph('Applicants must be high school students.') }]);
  const tree = readingToTree(reading([condition('level', { values: ['undergraduate'] })]), null);
  const { requirements } = assessRequirements(structured, STUDENT, { today: TODAY, readings: new Map([[statementKey(structured[0]), tree]]) });
  assert.equal(requirements[0].status, 'does_not_apply');
});

test('a reading that drops a condition the engine found is rejected', () => {
  const [item] = unclear();
  assert.equal(readingToTree(reading([condition('age', { min: 0 })]), item.tree), null);
});

test('invalid values are rejected', () => {
  const bad = [
    condition('age'), condition('age', { min: -4 }), condition('age', { min: 18.5 }), condition('level', { values: ['wizard'] }),
    condition('level'), condition('year', { values: ['9'] }), condition('field', { values: ['alchemy'] }), condition('identity', { values: ['anyone'] }),
    condition('location', { country: 'ZZ' }), condition('location', { country: 'CA', region: 'TX' }), condition('location'),
    condition('gpa', { min: 0 }), condition('other', { text: ' ' }), condition('nonsense'),
  ];
  for (const item of bad) assert.equal(readingToTree(reading([item]), null), null, JSON.stringify(item));
  assert.equal(readingToTree({ id: 0, understood: false, any_of: [] }, null), null);
  assert.equal(readingToTree(reading([]), null), null);
  assert.equal(readingToTree(undefined, null), null);
});

test('alternatives, negation and lists keep their logic', () => {
  const tree = readingToTree(reading(
    [condition('language', { values: ['French', 'Cree'] }), condition('level', { values: ['high_school'], negated: true })],
    [condition('location', { country: 'CA', region: 'ON' })],
  ), null);
  assert.equal(tree.op, 'or');
  assert.equal(tree.children[0].op, 'and');
  assert.equal(tree.children[0].children[0].op, 'or');
  assert.equal(tree.children[0].children[1].op, 'not');
  assert.equal(tree.children[1].condition.place.label, 'Ontario');
});

test('a schema failure is retried once, a refusal is not', async () => {
  replies = [{ body: { stop_reason: 'schema_enforcement_failed', content: [] } }, success([reading([condition('level', { values: ['undergraduate'] })])])];
  assert.ok((await interpretRequirements(unclear(), 'k'))[0]);
  assert.equal(calls.length, 2);

  replies = [{ body: { stop_reason: 'refusal', content: [] } }];
  await assert.rejects(interpretRequirements(unclear(), 'k'), AiError);
  assert.equal(calls.length, 3);
});

test('errors become plain messages that never include the key', async () => {
  for (const [status, pattern] of [[401, /key wasn’t accepted/], [429, /limit/], [500, /500/]]) {
    replies = [{ status, body: { error: { message: 'secret-key' } } }];
    await assert.rejects(checkKey('secret-key'), (error) => error instanceof AiError && pattern.test(error.message) && !error.message.includes('secret-key'));
  }
  globalThis.fetch = async () => { throw new TypeError('failed'); };
  await assert.rejects(checkKey('k'), /Couldn’t reach/);
});
