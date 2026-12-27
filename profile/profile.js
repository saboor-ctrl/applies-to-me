/** Profile page: guided setup on first run, and one full form after that. */
import {
  COMPLETED_LEVELS, EDUCATION_LEVELS, EMPTY_PROFILE, ENROLLMENT, GPA_SCALES, RESIDENCY_STATUS, STORAGE_KEYS, YEARS_OF_STUDY,
} from '../utils/constants.js';
import { element, normalizeText, toDateString } from '../utils/helpers.js';
import { EXTRA_FIELDS, describeSaved, findProblem as findAnswerProblem } from '../utils/questions.js';
import { deleteProfile, getProfile, saveProfile, tidyProfile } from '../utils/storage.js';
import { COUNTRIES, IDENTITIES, LANGUAGES, REGIONS } from '../scripts/vocabulary.js';

const LAST_STEP = 3;
const $ = (id) => document.getElementById(id);
const form = $('form');
const fields = form.elements;

let saved = (await getProfile()) ?? { ...EMPTY_PROFILE };
let identities = [];
/** Saved answers that have no field of their own on the form. */
let extras = {};
let specificAnswers = [];
let step = null; // null shows the whole form, a number shows one step of the guided setup

// ------------------------------------------------------------ Form options

const option = (value, text) => element('option', { text, attrs: { value } });

function fillSelect(name, entries, blank = 'Prefer not to say') {
  fields[name].replaceChildren(option('', blank), ...entries.map(([value, text]) => option(value, text)));
}

const countries = COUNTRIES.map(({ code, name }) => [code, name]);
const yesNo = [['yes', 'Yes'], ['no', 'No']];
fillSelect('country', countries, 'Not set');
fillSelect('institutionCountry', countries, 'Not set');
fillSelect('citizenship', countries);
fillSelect('educationLevel', Object.entries(EDUCATION_LEVELS), 'Not set');
fillSelect('completedLevel', Object.entries(COMPLETED_LEVELS), 'Not set');
fillSelect('yearOfStudy', Object.entries(YEARS_OF_STUDY), 'Not set');
fillSelect('enrollment', Object.entries(ENROLLMENT), 'Not set');
fillSelect('gpaScale', Object.entries(GPA_SCALES).sort((a, b) => a[0] - b[0]), 'Not set');
fillSelect('residencyStatus', Object.entries(RESIDENCY_STATUS));
fillSelect('workAuthorized', yesNo);
fillSelect('financialNeed', yesNo);
fillSelect('goodStanding', yesNo);
fillSelect('driversLicence', yesNo);
fillSelect('programLength', [1, 2, 3, 4, 5, 6, 7, 8].map((years) => [years, `${years} ${years === 1 ? 'year' : 'years'}`]), 'Not set');
$('language-options').append(...LANGUAGES.map((name) => option(name, name)));
$('identity-options').append(...IDENTITIES.map(({ label }) => option(label, label)));

/** Countries with a known list get a dropdown. Others get a text box. */
function updateRegion(value = '') {
  const regions = REGIONS[fields.country.value];
  if (regions) fillSelect('regionSelect', Object.entries(regions).sort((a, b) => a[1].localeCompare(b[1])), 'Not set');
  fields.regionSelect.hidden = !regions;
  fields.regionText.hidden = Boolean(regions);
  fields[regions ? 'regionSelect' : 'regionText'].value = value;
}
fields.country.addEventListener('change', () => updateRegion());

// -------------------------------------------------------------- Identities

function renderIdentities() {
  $('identities').replaceChildren(...identities.map((item, index) => {
    const answer = element('select', { attrs: { 'aria-label': `${item.label}: your answer` } }, [
      option('yes', 'I identify as this'), option('no', 'I don’t identify as this'),
    ]);
    answer.value = item.answer;
    answer.addEventListener('change', () => { item.answer = answer.value; });
    const remove = element('button', {
      className: 'button button-quiet', text: 'Remove', attrs: { type: 'button', 'aria-label': `Remove ${item.label}` },
      on: {
        click: () => {
          identities.splice(index, 1);
          renderIdentities();
          $('identity-input').focus();
        },
      },
    });
    return element('li', {}, [element('span', { className: 'name', text: item.label }), answer, remove]);
  }));
}

function addIdentity() {
  const input = $('identity-input');
  const key = normalizeText(input.value);
  if (!key) return;
  const known = IDENTITIES.find((item) => normalizeText(item.label) === key);
  const entry = known ? { id: known.id, label: known.label, answer: 'yes' }
    : { id: `custom:${key}`, label: input.value.trim(), answer: 'yes', custom: true };
  if (!identities.some((item) => item.id === entry.id)) identities.push(entry);
  input.value = '';
  renderIdentities();
  input.focus();
}
$('identity-add').addEventListener('click', addIdentity);
$('identity-input').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault(); // Enter adds the identity instead of submitting the form
  addIdentity();
});

// --------------------------------------------------- Languages and skills

/** A short list the user can add to and remove from. */
function createChips({ list, input, button, suggestions = [] }) {
  let items = [];
  const render = () => {
    $(list).replaceChildren(...items.map((item) => element('li', {}, [
      element('span', { text: item }),
      element('button', {
        text: '×', attrs: { type: 'button', 'aria-label': `Remove ${item}` },
        on: {
          click: () => {
            items = items.filter((other) => other !== item);
            render();
            $(input).focus();
          },
        },
      }),
    ])));
  };
  const add = () => {
    // Commas separate several entries typed at once.
    for (const typed of $(input).value.split(',').map((part) => part.trim()).filter(Boolean)) {
      const item = suggestions.find((name) => name.toLowerCase() === typed.toLowerCase()) ?? typed;
      if (!items.some((other) => other.toLowerCase() === item.toLowerCase())) items.push(item);
    }
    $(input).value = '';
    render();
  };
  $(button).addEventListener('click', () => {
    add();
    $(input).focus();
  });
  $(input).addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  });
  return {
    set(values) {
      items = [...values];
      render();
    },
    /** Includes anything typed but not yet added, so saving never loses it. */
    get() {
      add();
      return [...items];
    },
  };
}
const languages = createChips({ list: 'languages', input: 'language-input', button: 'language-add', suggestions: LANGUAGES });
const skills = createChips({ list: 'skills', input: 'skill-input', button: 'skill-add' });

// ------------------------------------------------------- Saved from pages

function renderExtras() {
  const row = (label, field, remove) => element('li', {}, [
    element('span', { className: 'name', text: label }), field,
    element('button', {
      className: 'button button-quiet', text: 'Remove', attrs: { type: 'button', 'aria-label': `Remove ${label}` },
      on: {
        click: () => {
          remove();
          renderExtras();
          ($('extras').querySelector('button') ?? $('save')).focus();
        },
      },
    }),
  ]);
  const choices = (label, options, value, onChange) => {
    const field = element('select', { attrs: { 'aria-label': label } }, options.map(([id, text]) => option(id, text)));
    field.value = value;
    field.addEventListener('change', () => onChange(field.value));
    return field;
  };

  const rows = EXTRA_FIELDS.filter((id) => extras[id] != null && extras[id] !== '').map((id) => {
    const { type, label, options } = describeSaved(id, extras);
    const set = (value) => {
      extras[id] = value;
      if (id === 'businessCountry') {
        extras.businessRegion = ''; // a province belongs to its country
        renderExtras();
      }
    };
    const typed = () => element('input', {
      attrs: { type, value: extras[id], step: 'any', maxlength: 120, 'aria-label': label, 'data-extra': id },
      on: { input: (event) => set(type === 'number' ? (event.target.value === '' ? null : Number(event.target.value)) : event.target.value) },
    });
    return row(label, options?.length ? choices(label, options, extras[id], set) : typed(), () => { extras[id] = EMPTY_PROFILE[id]; });
  });
  rows.push(...specificAnswers.map((item, index) => row(
    item.label, choices(item.label, yesNo, item.answer, (value) => { item.answer = value; }), () => specificAnswers.splice(index, 1),
  )));
  $('extras').replaceChildren(...rows);
  $('extras-card').hidden = step !== null || !rows.length;
}

// ----------------------------------------------------- Reading and writing

const TEXT_FIELDS = [
  'birthDate', 'country', 'city', 'educationLevel', 'completedLevel', 'institution', 'institutionCountry', 'degree',
  'fieldOfStudy', 'enrollment', 'residencyStatus', 'citizenship', 'workAuthorized', 'financialNeed',
  'goodStanding', 'driversLicence',
];
const NUMBER_FIELDS = ['age', 'yearOfStudy', 'graduationYear', 'gpa', 'gpaScale', 'yearsExperience', 'programLength', 'householdIncome'];

function fillForm(profile) {
  for (const name of [...TEXT_FIELDS, ...NUMBER_FIELDS]) fields[name].value = profile[name] ?? '';
  updateRegion(profile.region);
  identities = profile.identities.map((item) => ({ ...item }));
  renderIdentities();
  languages.set(profile.languages);
  skills.set(profile.skills);
  extras = Object.fromEntries(EXTRA_FIELDS.map((id) => [id, profile[id]]));
  specificAnswers = profile.specificAnswers.map((item) => ({ ...item }));
  renderExtras();
}

function readForm() {
  // Copies, so later edits on the page don't change what was saved.
  const copy = (items) => items.map((item) => ({ ...item }));
  const profile = {
    ...EMPTY_PROFILE, ...extras, specificAnswers: copy(specificAnswers), identities: copy(identities), languages: languages.get(), skills: skills.get(),
  };
  for (const name of TEXT_FIELDS) profile[name] = fields[name].value.trim();
  for (const name of NUMBER_FIELDS) profile[name] = fields[name].value === '' ? null : Number(fields[name].value);
  profile.region = (fields.regionSelect.hidden ? fields.regionText : fields.regionSelect).value.trim();
  if (profile.age != null || profile.ageBand) {
    // Remember when the age was entered, so it isn't trusted forever.
    profile.ageRecordedOn = profile.age === saved.age && profile.ageBand === saved.ageBand && saved.ageRecordedOn ? saved.ageRecordedOn : toDateString(new Date());
  }
  return profile;
}

function findProblem(profile) {
  const inRange = (name, message) => (fields[name].validity.valid ? null : [name, message]);
  return (
    inRange('age', 'Enter an age between 5 and 120.') ??
    inRange('birthDate', 'Enter a full date of birth.') ??
    (profile.birthDate > toDateString(new Date()) ? ['birthDate', 'Date of birth can’t be in the future.'] : null) ??
    inRange('graduationYear', 'Enter a graduation year between 2000 and 2060.') ??
    inRange('gpa', 'Enter a GPA between 0 and 100.') ??
    (profile.gpa != null && !profile.gpaScale ? ['gpaScale', 'Choose the scale your GPA is on.'] : null) ??
    (profile.gpa > profile.gpaScale && profile.gpaScale ? ['gpa', 'Your GPA is higher than its scale.'] : null) ??
    inRange('yearsExperience', 'Enter years of experience between 0 and 70.') ??
    inRange('householdIncome', 'Enter household income as a number, without a currency sign.')
  );
}

// ------------------------------------------------------------------- Steps

const STEP_TITLES = { 1: 'Welcome. Let’s start with the basics', 2: 'What are you studying?', 3: 'Anything else worth checking?' };

function showStep(next, { focus = true } = {}) {
  step = next;
  for (const section of form.querySelectorAll('[data-step]')) {
    section.hidden = step !== null && Number(section.dataset.step) !== step;
  }
  renderExtras();
  form.hidden = false;
  $('done').hidden = true;
  $('back').hidden = step === null || step === 1;
  $('progress').hidden = step === null;
  $('progress').textContent = `Step ${step} of ${LAST_STEP}`;
  $('title').textContent = step === null ? 'Your profile' : STEP_TITLES[step];
  $('save').textContent = step === null ? 'Save profile' : step < LAST_STEP ? 'Continue' : 'Finish';
  $('delete').hidden = step !== null;
  $('saved').textContent = '';
  if (focus) $('title').focus();
  scrollTo(0, 0);
}

function showDone() {
  form.hidden = true;
  $('done').hidden = false;
  $('progress').hidden = true;
  $('subtitle').hidden = true;
  $('title').textContent = 'You’re all set';
  $('title').focus();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  form.querySelectorAll('[aria-invalid]').forEach((field) => field.removeAttribute('aria-invalid'));
  const profile = readForm();
  const problem = findProblem(profile);
  $('error').textContent = problem?.[1] ?? '';
  const badExtra = [...$('extras').querySelectorAll('[data-extra]')].find((field) => field.value !== '' && findAnswerProblem(describeSaved(field.dataset.extra, extras), extras[field.dataset.extra]));
  if (!problem && badExtra) {
    $('error').textContent = `${describeSaved(badExtra.dataset.extra, extras).label}: ${findAnswerProblem(describeSaved(badExtra.dataset.extra, extras), extras[badExtra.dataset.extra])}`;
    badExtra.focus();
    return;
  }
  if (problem) {
    fields[problem[0]].setAttribute('aria-invalid', 'true');
    fields[problem[0]].focus();
    return;
  }
  saved = profile;
  await saveProfile(profile);
  if (step === null) {
    $('saved').textContent = 'Saved on this device';
    setTimeout(() => { $('saved').textContent = ''; }, 3000);
  } else if (step < LAST_STEP) {
    showStep(step + 1);
  } else {
    showDone();
  }
});

$('back').addEventListener('click', () => showStep(step - 1));
$('edit-again').addEventListener('click', () => {
  $('subtitle').hidden = false;
  showStep(null);
});
$('delete').addEventListener('click', () => $('delete-dialog').showModal());
$('delete-dialog').addEventListener('close', async () => {
  if ($('delete-dialog').returnValue !== 'delete') return;
  $('delete-dialog').returnValue = '';
  saved = { ...EMPTY_PROFILE };
  fillForm(saved);
  await deleteProfile();
  $('saved').textContent = 'Profile deleted';
  $('title').focus();
});

/** An answer saved from a page while this form is open is added without losing unsaved edits. */
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(STORAGE_KEYS.PROFILE in changes)) return;
  const latest = tidyProfile(changes[STORAGE_KEYS.PROFILE].newValue) ?? { ...EMPTY_PROFILE };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (Object.keys(EMPTY_PROFILE).every((key) => same(latest[key], saved[key]))) return;
  const typed = readForm();
  const merged = Object.fromEntries(Object.keys(EMPTY_PROFILE).map((key) => [key, same(typed[key], saved[key]) ? latest[key] : typed[key]]));
  saved = latest;
  fillForm(merged);
});

fillForm(saved);
showStep((await getProfile()) ? null : 1, { focus: false });
