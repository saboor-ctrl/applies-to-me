/**
 * The one place where the extension asks for something, used by the popup and
 * the breakdown. It has three steps:
 *   1. an offer to answer one question, which the user can skip
 *   2. the question
 *   3. a yes or no to saving the answer. Nothing is saved without a yes.
 *
 * It is never drawn on the website, where the page could see what is typed.
 */
import { element } from '../utils/helpers.js';
import { describeAnswer, describeQuestion, findProblem } from '../utils/questions.js';
import { answerForPage, decideSaving, skipQuestions } from '../utils/storage.js';

const option = ([value, text]) => element('option', { text, attrs: { value } });
const select = (options, label) => element('select', { className: 'input', attrs: { 'aria-label': label } }, [option(['', 'Choose']), ...options.map(option)]);
const toNumber = (field) => (field.value === '' ? null : Number(field.value));

/** The field for a question. @returns {{node: Element, read: function(): *}} */
export function createField({ type, label, prompt, options, scales, min }) {
  if (type === 'yesNo') {
    const name = `answer-${crypto.randomUUID()}`;
    const inputs = options.map(([value]) => element('input', { attrs: { type: 'radio', name, value } }));
    return {
      node: element('div', { className: 'yes-no', attrs: { role: 'radiogroup', 'aria-label': prompt } },
        options.map(([, text], index) => element('label', {}, [inputs[index], text]))),
      read: () => inputs.find((input) => input.checked)?.value ?? '',
    };
  }
  const input = (inputType) => element('input', { className: 'input', attrs: { type: inputType, min, step: 'any', maxlength: 120, autocomplete: 'off', 'aria-label': label } });
  if (type === 'gpa') {
    const gpa = input('number');
    const scale = select(scales, 'Scale');
    return { node: element('div', { className: 'pair' }, [gpa, scale]), read: () => ({ gpa: toNumber(gpa), gpaScale: toNumber(scale) }) };
  }
  const node = type === 'choice' ? select(options, label) : input(type);
  return { node, read: () => (type === 'number' ? toNumber(node) : node.value) };
}

/**
 * Fills `box` with the next step, or hides it when there is nothing to ask.
 * @param {HTMLElement} box
 * @param {{offer: object|null, undecided: object|null, url: string}} state from the analyzed page
 * @param {{profile: object, onChange: function(string)}} options `onChange` gets a message to announce
 */
export function showQuestionBox(box, { offer, undecided, url }, { profile, onChange }) {
  const button = (text, action, onClick, primary = false) =>
    element('button', { text, className: `button${primary ? ' button-primary' : ''}`, attrs: { type: 'button', 'data-action': action }, on: { click: onClick } });
  const act = async (work, message) => {
    for (const item of box.querySelectorAll('button')) item.disabled = true;
    await work;
    onChange(message);
  };
  const skip = () => button('Skip', 'skip', () => act(skipQuestions(url), 'Skipped. You won’t be asked anything else on this page.'));
  const show = (step, ...children) => {
    box.dataset.step = step;
    box.replaceChildren(...children);
  };
  box.hidden = !offer && !undecided;

  if (undecided) {
    const question = describeQuestion(undecided.id, profile);
    const decide = (save, message) => act(decideSaving(url, undecided, save), message);
    show('consent',
      element('h2', { text: 'Save this to your profile for future pages?' }),
      element('p', { text: `${question.label}: ${describeAnswer(question, undecided.value)}` }),
      element('p', { className: 'muted small', text: 'It’s being used for this page. If you choose No, it isn’t saved, and it’s forgotten when Chrome closes.' }),
      element('div', { className: 'answers' }, [
        button('Yes', 'yes', () => decide(true, 'Saved to your profile.')),
        button('No', 'no', () => decide(false, 'Not saved.')),
      ]));
    return;
  }
  if (!offer) {
    box.replaceChildren();
    return;
  }

  const question = describeQuestion(offer.id, profile);
  const ask = () => {
    const field = createField(question);
    const error = element('p', { className: 'error', attrs: { role: 'alert' } });
    const form = element('form', { attrs: { novalidate: true } }, [
      element('h2', { text: question.prompt }),
      field.node,
      error,
      element('p', { className: 'muted small', text: 'This won’t be saved unless you say yes in the next step.' }),
      element('div', { className: 'answers' }, [
        element('button', { text: 'Use for this page', className: 'button button-primary', attrs: { type: 'submit', 'data-action': 'use' } }), skip(),
      ]),
    ]);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = field.read();
      error.textContent = findProblem(question, value) ?? '';
      if (error.textContent) form.querySelector('input, select').focus();
      else act(answerForPage(url, offer.id, value), 'Results updated for this page.');
    });
    show('question', form);
    form.querySelector('input, select').focus();
  };
  show('offer',
    element('h2', { text: `${question.label}: unknown` }),
    element('p', { className: 'rule', text: `“${offer.rule}”` }),
    element('p', { className: 'muted small', text: 'This isn’t in your profile and could affect your result. You can answer a question about it, or leave it as Unknown.' }),
    element('div', { className: 'answers' }, [button('Answer', 'answer', ask), skip()]));
}
