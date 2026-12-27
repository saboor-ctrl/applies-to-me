# Applies To Me

**A personal filter for the internet.**

Applies To Me is a Chrome extension that compares the eligibility requirements on a webpage with a profile you save on your own device. It marks what matches you, fades what doesn't, and points out what you need to check.

![A sample internship page with matching requirements marked in green](docs/screenshots/page-internship.png)

## The problem

Scholarships, internships, jobs and programs often hide one deciding rule deep in a long page: a year of study, a province, an age limit, a community. People read the whole page, or start an application, before they find out it was never meant for them.

Applies To Me remembers the facts these rules ask about and checks each rule for you.

## Features

- **Guided profile setup.** Every field is optional, and you can edit or delete your profile at any time.
- **Requirement detection** for age, location, education level, year, field of study, graduation year, identity, citizenship, work authorization, enrollment, academic standing, financial need, income, languages, skills, certifications, driver's licence, experience, employment status and previous funding. For grants, it also reads business location, organization type, stage, industry, revenue, employees and time in business.
- **Clear results:** Applies to me, Doesn't apply to me, Needs verification, Unknown (your profile doesn't say) and Informational. Each has a short explanation and a confidence level.
- **Highlights on the page.** Matches are green, mismatches are faded, rules to check are yellow, and unknown ones are gray. Icons repeat the meaning, so it never depends on color alone.
- **A small page toolbar** to switch between your view, all requirements and the original page.
- **An eligibility breakdown** that lists every requirement. Click one to jump to it on the page.
- **Optional questions, saved only with a yes.** Missing details stay Unknown. If one specific detail could affect your result, you can answer it or skip.
- **Changing pages.** Rules that load late, open from a "show more" button or arrive with in-page navigation are picked up by themselves.
- **No account or AI service needed.**

Off until you turn them on:

- **Automatic analysis** on sites you choose.
- **History** of analyzed pages, with search.
- **AI help** for rules the built-in engine can't fully read, using your own Claude API key.

## Screenshots

| Popup | Alternative pathways |
| --- | --- |
| ![Popup with counts of requirements](docs/screenshots/popup.png) | ![Sample grant page with several ways to qualify](docs/screenshots/page-pathways.png) |

| An optional question | Asking before saving |
| --- | --- |
| ![Popup offering a question about a missing GPA](docs/screenshots/popup-offer.png) | ![Popup asking yes or no before saving a GPA](docs/screenshots/popup-consent.png) |

| Breakdown | Profile |
| --- | --- |
| ![List of requirements with explanations](docs/screenshots/breakdown.png) | ![Profile form](docs/screenshots/profile.png) |

| History | AI consent |
| --- | --- |
| ![Saved pages with their result counts](docs/screenshots/history.png) | ![Dialog that lists what is sent](docs/screenshots/ai-consent.png) |

## Install it in Chrome

1. Download this repository and unzip it, or clone it.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `applies-to-me` folder, the one that contains `manifest.json`.
5. The profile setup opens. Fill in what you like.
6. Click the puzzle piece in Chrome's toolbar and pin **Applies To Me**.

Needs Chrome 117 or later. There is nothing to build.

### Try it on the sample pages

```sh
npm run samples        # needs Python 3, serves http://localhost:8080
```

Open <http://localhost:8080>, pick a page, click the extension icon and choose **Analyze this page**. The keyboard shortcut is `Alt+Shift+A`.

## How missing information is handled

Your general profile is the main source of information, and it's reused on every page. When it doesn't cover a rule, that rule is **Unknown** and the analysis carries on.

A question is offered only when all of these are true:

- The detail is a specific one, such as a GPA, household income or annual revenue. General profile fields and identity are never asked about on a page.
- A mandatory rule depends on it.
- Nothing else on the page already conflicts with your profile, so the answer could still matter.
- You haven't already answered it since opening Chrome.

You see one question at a time, and at most three on a page. **Skip** ends the questions for that page, and Settings can turn them off completely.

An answer is used for the page you're on. Then the extension asks **Save this to your profile for future pages?**

- **Yes** saves it. You can change or remove it on the profile page.
- **No** doesn't. It's forgotten when Chrome closes, and other pages don't use it.

Closing the popup without choosing saves nothing. Questions appear only in the popup and the breakdown, never on the website, which could otherwise read what you type.

## How the classification works

```
page text → detect → classify → match → highlight
```

1. **Extract** (`scripts/pageExtractor.js`) reads the visible text as headings, paragraphs and list items.
2. **Detect** (`scripts/eligibilityDetector.js`) splits it into single statements. It notes each one's section and any lead-in, such as "You must meet one of the following:".
3. **Classify** (`scripts/eligibilityClassifier.js`) decides whether a statement is mandatory, recommended, preferred or informational. `scripts/conditionParser.js` turns the wording into a tree of conditions.
4. **Match** (`scripts/profileMatcher.js`) compares the tree with your profile.
5. **Offer** (`scripts/missingInfo.js`) decides whether one question about a missing detail is worth offering.

For example, "Applicants must be in third year and studying computer science" becomes:

```js
{ op: 'and', children: [
  { condition: { kind: 'year', years: [3] } },
  { condition: { kind: 'field', field: 'computer_science' } },
] }
```

and the finished result looks like this:

```js
{
  requirement: 'Applicants must be enrolled in an undergraduate program.',
  category: 'education',
  condition: 'undergraduate',
  requirementType: 'mandatory',
  status: 'applies',
  explanation: 'Your current education level is undergraduate.',
  confidence: 0.95,
}
```

Rules the engine follows:

- Each check answers yes, no or **unknown**. A blank profile field is always unknown.
- A rule is Unknown when your profile lacks the information. It is Needs verification when only the page can settle it.
- If part of a rule isn't understood, that part counts as unknown, so a half-understood rule can't show up as a match.
- "Third **or** fourth year" needs one. "Third year **and** computer science" needs both. "Black **and** Indigenous students" is read as an invitation to both groups.
- "Graduate students may also apply", or a line that says only "OR", makes the rules around it alternatives.
- "Exceptions may be considered" turns a conflict into Needs verification.
- If "A and B or C" gives different answers depending on how it's read, the result is Needs verification.
- A preference you don't meet is Informational, because it doesn't rule you out.
- Identity comes only from your own answers. It is never guessed from a name, place, school or citizenship.

### AI help (optional)

If you set it up, a **Read with AI** button appears when a page has unclear rules. Claude turns those sentences into the same conditions the engine uses, and your profile is still compared on your device. AI readings are checked, labelled and never shown with more than 80% confidence. [docs/AI_LAYER.md](docs/AI_LAYER.md) has the details.

**This is an initial assessment, not a decision about eligibility. The original application page is always the authority.**

## Privacy and security

- Your profile is kept in `chrome.storage.local` on your device. The extension contacts no server unless you turn on AI help and press its button.
- Content scripts can't read the profile. They send page text to the extension's background worker and get only results back.
- An answer you give while on a page is added to your profile only if you say yes. Otherwise Chrome keeps it in memory until it closes.
- Page text is never saved. If you turn on history, it keeps only titles, addresses, dates and result counts, on your device. Incognito pages are never saved.
- AI help sends only unclear sentences with their section heading and list introduction. It never sends your profile, results or the page address. Your API key is saved unencrypted in Chrome's local storage, where websites and content scripts can't read it.
- Highlights are drawn in a closed layer above the page, and the page itself isn't edited. That keeps the website from reading your results, which could otherwise reveal something like your identity. It also means the original page can always be restored.
- **Delete my profile** removes everything you entered.

| Permission | Why |
| --- | --- |
| `activeTab` | Read the current page, only after you click the extension |
| `scripting` | Run the analysis on that page |
| `storage` | Save your profile and settings on this device |
| Site access (optional) | Asked for only if you turn on automatic analysis for a site, or AI help (`api.anthropic.com` only) |

## Project structure

```
applies-to-me/
├── manifest.json
├── assets/               icons and shared styles
├── background/           service worker: runs the analysis
├── components/           the optional question box, shared by the popup and breakdown
├── content/              page session, change observer, floating toolbar, overlay styles
├── dashboard/            eligibility breakdown page
├── history/              saved analyses (opt-in)
├── popup/                toolbar popup
├── profile/              guided setup and profile editor
├── settings/             filtering, optional questions, automatic sites, history, AI consent
├── scripts/
│   ├── pageExtractor.js          page → text blocks
│   ├── eligibilityDetector.js    blocks → candidate statements
│   ├── eligibilityClassifier.js  statements → structured requirements
│   ├── conditionParser.js        wording → and / or / not tree
│   ├── businessConditions.js     wording about businesses, work and funding
│   ├── vocabulary.js             places, identities, fields of study, industries
│   ├── profileMatcher.js         requirements + profile → results
│   ├── missingInfo.js            decides whether to offer a question
│   ├── aiInterpreter.js          optional AI reading, the only file that contacts a server
│   ├── analyzer.js               the pipeline that joins these steps
│   └── highlighter.js            draws results over the page
├── utils/                constants, helpers, storage, questions
├── docs/                 AI layer notes, portfolio text, screenshots
└── tests/                unit tests, browser test, sample pages
```

## Tests

```sh
npm test                            # unit tests, Node 22 or later, nothing to install

npm install                         # for the browser test
npx playwright install chromium
npm run test:e2e                    # loads the extension in Chrome and runs every sample page
```

The sample pages cover undergraduate enrollment, an Indigenous scholarship, a Black student leadership program, a high school program, upper-year students, Canadian work authorization, graduation year, alternative pathways, a page that changes after loading, a business grant and a scholarship with a GPA rule. The browser test also runs [axe](https://github.com/dequelabs/axe-core) accessibility checks on every extension page. The AI tests use a stand-in for the API, so they cost nothing.

## Technology

Manifest V3, JavaScript modules, HTML, CSS, the Chrome Extensions API and the Chrome Storage API. Optional: the Claude API. No runtime dependencies.

## Known limits

- It reads English only, and text only. PDFs, images and embedded frames are not read.
- A user's list of languages or skills may be incomplete, so a missing one is Unknown, never a conflict, unless you said no to it.
- Amounts are compared as numbers. Currencies aren't converted.
- Unusual wording can be missed. If the page has no recognized rules, read it yourself.

## Future improvements

- Read PDFs and embedded application forms.
- Support French and other languages.
- Remind you about deadlines on saved pages.
- Let you correct a result and remember the correction.

## License

[MIT](LICENSE)
