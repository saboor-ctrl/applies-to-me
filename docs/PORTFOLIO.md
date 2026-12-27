# Portfolio description

## Short

**Applies To Me** is a Chrome extension that checks the eligibility rules on scholarship, internship and job pages against a profile stored on your device. It highlights what matches, fades what doesn't and flags what to verify.

## Full

**Applies To Me: a personal filter for the internet**

People often read a long application page only to find one rule that excludes them. Applies To Me finds those rules, compares them with a private profile and shows the result directly on the page.

- Built a rule engine that turns natural-language requirements into and/or/not condition trees and tells requirements from preferences.
- Used yes/no/unknown logic, so missing information or half-understood wording is never shown as a match.
- Kept interruptions low: missing information is marked Unknown, at most one optional question is offered at a time, and no answer is saved without a clear yes.
- Designed for privacy: the profile never leaves the device, and highlights are drawn in a closed layer that websites can't read.
- Added an optional AI step that reads only unclear sentences, after explicit consent, and checks every reply before using it.
- Tested with over 150 unit tests, an end-to-end browser test across twelve sample pages, and automated accessibility checks.

**Built with:** JavaScript, HTML, CSS, Chrome Extensions API (Manifest V3), Claude API, Node test runner, Playwright, axe-core.
