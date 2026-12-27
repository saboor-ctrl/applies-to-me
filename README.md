# Applies To Me

**A personal filter for the internet.**

**Find out what applies to you, wherever you browse.**

The internet is full of information, opportunities, services and programs, but figuring out whether something actually applies to you can take time. Every website has different requirements, conditions and restrictions. You often have to read through an entire page just to find out whether you meet the criteria.

**Applies To Me helps you figure that out.**

Create your profile once, then visit a webpage. The extension identifies relevant requirements and checks them against the information you've shared in your profile.

It shows you what you appear to qualify for, what doesn't match, and what needs a closer look. If information is missing, it marks it as Unknown rather than making assumptions.

It's not a job-search tool or a scholarship finder. It works on the webpages you're already visiting, helping you understand how their information applies to you.

**One profile. Any webpage. A clearer picture of what applies to you.**

![A sample internship page with matching requirements marked in green](docs/screenshots/page-internship.png)

## The problem

A requirement can be hidden anywhere in a webpage. It might be your age, location, education level, citizenship, experience, income, business stage or something else entirely.

This happens across all kinds of websites, from scholarships, internships and jobs to grants, business programs, memberships, services and other opportunities.

You shouldn't have to read every requirement, compare it against your own circumstances and figure out what matters every single time.

Applies To Me does that comparison for you, right on the page you're viewing.

## Features

- **One profile, used across websites.** Set up your profile once. Every field is optional, and you can edit or delete your information at any time.
- **Requirement detection.** Identifies requirements such as age, location, education level, year of study, field of study, graduation year, identity, citizenship, work authorization, enrollment, academic standing, financial need, income, languages, skills, certifications, driver's licence, experience, employment status and previous funding. For grants, it also checks business location, organization type, stage, industry, revenue, number of employees and time in business.
- **Clear results.** Each requirement is marked as Applies to me, Doesn't apply to me, Needs verification, Unknown (your profile doesn't include this information) or Informational. Each result includes a short explanation and a confidence level.
- **Highlights on the page.** Matches are green, mismatches are faded, requirements to check are yellow, and unknown results are gray. Icons also show what each result means, so colour isn't the only way to tell them apart.
- **A page toolbar.** Switch between your filtered view, all requirements and the original webpage.
- **An eligibility breakdown.** See all the requirements in one place. Click any requirement to jump to it on the page.
- **Optional questions, saved only with your permission.** Missing information stays Unknown. If a specific detail could change your result, the extension can offer you a question. You can answer it or skip it.
- **Works with changing pages.** Picks up requirements that load later, appear after clicking "Show more" or show up through in-page navigation.
- **No account or AI service needed.** The main features work without signing up or connecting to an AI service.

### Optional features (off by default)

- **Automatic analysis** on websites you choose.
- **History** of analyzed pages, with search.
- **AI help** for requirements the built-in engine can't fully understand, using your own Claude API key.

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

1. Download this repository and unzip it, or clone it using Git.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the `applies-to-me` folder (the folder containing `manifest.json`).
5. The profile setup will open. Fill in whichever details you want.
6. Click the puzzle-piece icon in Chrome's toolbar and pin **Applies To Me** for easy access.

Requires Chrome 117 or later. There's nothing to build or install separately.

## How missing information is handled

Your general profile is the main source of information, and the extension reuses it on every page. If a requirement asks for something that's missing from your profile, it's marked **Unknown** and the rest of the page is still analyzed.

The extension only offers a question when all of these conditions are met:

- The missing detail is something specific, such as GPA, household income or annual revenue. General profile fields and identity are never asked about on a page.
- The detail is part of a mandatory requirement.
- Nothing else on the page already conflicts with your profile, so your answer could still make a difference.
- You haven't already answered the question since opening Chrome.

You see one question at a time, with a maximum of three questions per page. Clicking **Skip** ends the questions for that page. You can also turn them off completely in Settings.

If you answer a question, the extension uses your answer for the page you're on. It then asks **Save this to your profile for future pages?**

- **Yes** saves the answer to your profile. You can change or remove it later.
- **No** doesn't save it. The answer stays in memory until Chrome closes and isn't used on other pages.

If you close the popup without choosing, nothing is saved. Questions only appear in the popup and breakdown, never on the webpage itself. This helps prevent websites from reading the answers you enter.

## How the classification works

The extension follows a set of rules to decide what applies to you:

- Each check returns yes, no or **unknown**. If a profile field is blank, the result is always unknown.
- **Unknown** means your profile doesn't have enough information. **Needs verification** means the requirement needs to be checked against the webpage or clarified.
- If the extension doesn't fully understand part of a requirement, that part counts as unknown. This prevents a partly understood requirement from being marked as a match.
- "Third **or** fourth year" means either year is enough. "Third year **and** computer science" means both conditions are needed. "Black **and** Indigenous students" is read as an invitation to both groups.
- Phrases like "Graduate students may also apply", or a separate line that says only "OR", can make nearby requirements alternative ways to qualify.
- "Exceptions may be considered" changes a conflict to Needs verification instead of treating it as a definite mismatch.
- If "A and B or C" could have more than one meaning, and those meanings lead to different results, the extension marks it Needs verification.
- A preference you don't meet is marked Informational because it doesn't rule you out.
- Identity information only comes from your own answers. The extension never guesses it from your name, location, school or citizenship.

## Privacy and security

- Your profile is stored in `chrome.storage.local` on your device. The extension doesn't contact an external server unless you turn on AI help and press its button.
- Content scripts can't read your profile. They send webpage text to the extension's background worker and receive only the analysis results.
- Answers you give while viewing a page are added to your profile only if you agree to save them. Otherwise, Chrome keeps them in memory until it closes.
- Webpage text is never saved. If you turn on History, the extension saves only page titles, addresses, dates and result counts on your device. Incognito pages are never saved.
- AI help sends only unclear sentences, along with their section heading and list introduction. It never sends your profile, results or page address. Your API key is stored unencrypted in Chrome's local storage, where websites and content scripts can't access it.
- Highlights appear in a closed layer above the webpage without changing the original page. This helps prevent websites from reading your results, which could otherwise reveal personal information such as your identity. You can always switch back to the original page.
- **Delete my profile** removes everything you've entered.

## Technology

Manifest V3, JavaScript modules, HTML, CSS, the Chrome Extensions API and the Chrome Storage API.

Optional: Claude API.

No runtime dependencies.

## Known limits

- Currently reads English text only. PDFs, images and embedded frames aren't read.
- Your list of languages or skills may be incomplete. If something isn't listed, it's marked Unknown, not as a mismatch, unless you've explicitly said you don't have it.
- Amounts are compared as numbers. Currencies aren't converted.
- Unusual wording may not be recognized. If the extension doesn't detect any requirements on a page, read it yourself.

## Future improvements

- Read PDFs and embedded application forms.
- Support French and other languages.
- Remind you about deadlines on saved pages.
- Let you correct a result and remember the correction.

## License

[MIT](LICENSE)
