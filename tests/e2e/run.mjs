/**
 * End-to-end test in a real Chrome window, using the extension exactly as shipped.
 *
 * Chrome's debugging protocol presses the real toolbar icon, so the test relies
 * on the same one-page "activeTab" access that a user's click gives.
 *
 * Run with: npm install && npx playwright install chromium && npm run test:e2e
 * Set SCREENSHOTS=1 to refresh docs/screenshots.
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const samples = join(root, 'tests/samples');
const shots = process.env.SCREENSHOTS ? join(root, 'docs/screenshots') : null;
const DEBUG_PORT = 9333;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(check, what) {
  for (let i = 0; i < 60; i += 1) {
    const value = await check();
    if (value) return value;
    await wait(100);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const server = createServer(async (request, response) => {
  const name = new URL(request.url, 'http://x').pathname.slice(1);
  const body = /^[\w-]+\.(html|css)$/.test(name) && (await readFile(join(samples, name)).catch(() => null));
  response.writeHead(body ? 200 : 404, { 'content-type': name.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
  response.end(body || '');
}).listen(0);
const base = `http://localhost:${server.address().port}`;

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  viewport: { width: 1100, height: 820 },
  args: [
    `--disable-extensions-except=${root}`, `--load-extension=${root}`,
    `--remote-debugging-port=${DEBUG_PORT}`, '--enable-unsafe-extension-debugging',
  ],
});

/** The popup is not an ordinary tab, so it is driven over its own debugging socket. */
async function connectPopup() {
  const target = await until(async () => {
    const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return list.find((item) => item.url.endsWith('/popup/popup.html'));
  }, 'the popup');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done, { once: true }));
  let next = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message.result);
  });
  const send = (method, params = {}) => new Promise((done) => {
    pending.set((next += 1), done);
    socket.send(JSON.stringify({ id: next, method, params }));
  });
  const run = async (expression) => {
    const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception.description);
    return reply.result.value;
  };
  // The socket can connect before the popup's HTML has loaded, so a missing element reads as still loading.
  const text = (id) => run(`document.getElementById('${id}')?.textContent ?? 'Checking'`);
  const click = (id) => run(`document.getElementById('${id}').click()`);
  const close = async () => {
    // Not awaited: the popup can be gone before it replies.
    send('Runtime.evaluate', { expression: 'window.close()' });
    await until(async () => {
      const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      return !list.some((item) => item.url.endsWith('/popup/popup.html'));
    }, 'the popup to close');
    socket.close();
  };
  return { run, text, click, close, send };
}

let failures = 0;
async function check(name, body) {
  try {
    await body();
    console.log(`✓ ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`✗ ${name}\n  ${error.message.replaceAll('\n', '\n  ')}`);
  }
}

const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const extensionId = new URL(worker.url()).host;
const browser = await context.browser().newBrowserCDPSession();

const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const accessibilityProblems = "globalThis.axe.run().then(({ violations }) => violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`))";

const errors = [];
context.on('page', (page) => {
  page.on('pageerror', (error) => errors.push(`${page.url()}: ${error.message}`));
  page.on('console', (message) => message.type() === 'error' && !/favicon/.test(message.location().url) && errors.push(message.text()));
});

/** Presses the extension's toolbar icon while `page` is in front. */
async function openPopup(page) {
  await page.bringToFront();
  const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const { targetId } = targetInfos.find((target) => target.url === page.url());
  await browser.send('Extensions.triggerAction', { id: extensionId, targetId });
  const popup = await connectPopup();
  await until(async () => !/Checking/.test(await popup.text('status-title')), 'the popup to load');
  return popup;
}

const isAnalyzed = (popup) => async () => /found/.test(await popup.text('status-title'));

/** Runs code beside the content scripts, which can see the closed overlay. */
function inPage(page, func, args = []) {
  return worker.evaluate(async ({ url, source, args: values }) => {
    const tabs = await chrome.tabs.query({ url: undefined });
    const tab = tabs.find((item) => item.url === url);
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: PAGE_FUNCTIONS[source], args: values });
    return result;
  }, { url: page.url(), source: func, args });
}
await worker.evaluate(() => {
  globalThis.PAGE_FUNCTIONS = {
    marks: () => {
      const { shadow } = globalThis.AppliesToMe.session;
      const count = (selector) => shadow.querySelectorAll(selector).length;
      return {
        applies: count('.badge-applies'), needs_verification: count('.badge-needs_verification'),
        does_not_apply: count('.badge-does_not_apply'), unknown: count('.badge-unknown'), faded: count('.is-faded'), marks: count('.mark'), all: count('.mark-all'),
        toolbar: Boolean(shadow.querySelector('.toolbar:not([hidden])')),
      };
    },
    results: () => globalThis.AppliesToMe.session.state.requirements.map((r) => [r.requirement, r.status]),
    press: async (label) => {
      [...globalThis.AppliesToMe.session.shadow.querySelectorAll('.toolbar button')].find((b) => b.title === label).click();
      await new Promise((done) => setTimeout(done, 120));
    },
    // Does the drawn mark sit on the words it is about?
    aligned: () => {
      const { highlighter, shadow } = globalThis.AppliesToMe.session;
      const marks = [...shadow.querySelectorAll('.mark')].map((m) => m.getBoundingClientRect());
      return highlighter.items.filter((i) => i.status !== 'informational').every((item) => {
        const rect = item.range.getClientRects()[0];
        // A repeated rule can differ in capitals from its first copy.
        return item.range.toString().replace(/\s+/g, ' ').trim().toLowerCase() === item.requirement.toLowerCase() &&
          marks.some((m) => Math.abs(m.left - rect.left) < 2 && Math.abs(m.top - rect.top) < 2);
      });
    },
    hover: () => {
      const { highlighter, shadow } = globalThis.AppliesToMe.session;
      const { left, top } = highlighter.drawn[0].rects[0];
      document.dispatchEvent(new MouseEvent('mousemove', { clientX: left + 20, clientY: top + 8 }));
      return shadow.querySelector('.tip:not([hidden])')?.textContent ?? '';
    },
  };
});

// ------------------------------------------------------------ Guided setup

const setup = await until(() => context.pages().find((page) => page.url().includes('profile.html?welcome=1')), 'the welcome page');
await setup.waitForLoadState();

await check('first install opens the guided setup', async () => {
  assert.equal(await setup.locator('#progress').textContent(), 'Step 1 of 3');
  if (shots) await setup.screenshot({ path: join(shots, 'profile-setup.png') });
});

await check('a bad value is explained and not saved', async () => {
  await setup.fill('[name=age]', '300');
  await setup.click('#save');
  assert.match(await setup.locator('#error').textContent(), /between 5 and 120/);
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('profile')).profile), undefined);
});

await check('the three steps save a profile', async () => {
  await setup.fill('[name=age]', '20');
  await setup.selectOption('[name=country]', 'CA');
  await setup.selectOption('[name=regionSelect]', 'ON');
  await setup.click('#save');
  await setup.waitForFunction(() => document.querySelector('#progress').textContent === 'Step 2 of 3');
  await setup.selectOption('[name=educationLevel]', 'undergraduate');
  await setup.selectOption('[name=enrollment]', 'full_time');
  await setup.fill('[name=fieldOfStudy]', 'Computer Science');
  await setup.selectOption('[name=yearOfStudy]', '3');
  await setup.fill('[name=graduationYear]', '2028');
  await setup.click('#save');
  await setup.waitForFunction(() => document.querySelector('#progress').textContent === 'Step 3 of 3');
  await setup.click('#save');
  await setup.waitForSelector('#done:not([hidden])');
  const { profile } = await worker.evaluate(() => chrome.storage.local.get('profile'));
  assert.equal(profile.yearOfStudy, 3);
  assert.equal(profile.region, 'ON');
  assert.deepEqual(profile.identities, []);
});

// ------------------------------------- Missing details, asked with consent

const page = await context.newPage();
const savedProfile = async () => (await worker.evaluate(() => chrome.storage.local.get('profile'))).profile;

async function analyzePage(file) {
  await page.goto(`${base}/${file}`);
  const popup = await openPopup(page);
  await popup.click('analyze');
  await until(isAnalyzed(popup), 'the analysis');
  return popup;
}
/** Which step the optional question is at: offer, question, consent, or none. */
const step = (popup) => popup.run("(() => { const box = document.getElementById('question-box'); return box.hidden ? 'none' : box.dataset.step; })()");
const press = (popup, action) => popup.run(`document.querySelector('#question-box [data-action=${action}]').click()`);
const reach = (popup, wanted) => until(async () => (await step(popup)) === wanted, `the ${wanted} step`);
const capturePopup = async (popup, name) => {
  if (!shots) return;
  await wait(400); // the popup resizes to fit its content
  const { data } = await popup.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(shots, name), Buffer.from(data, 'base64'));
};

await check('a missing GPA is Unknown, and one question is offered but not forced', async () => {
  const popup = await analyzePage('11-gpa-scholarship.html');
  assert.deepEqual([await popup.text('count-applies'), await popup.text('count-unknown'), await popup.text('count-verify')], ['2', '3', '1']);
  assert.equal(await step(popup), 'offer');
  assert.match(await popup.text('question-box'), /GPA: unknown.*GPA above 3\.5/);
  assert.equal(await popup.run("document.querySelectorAll('#question-box input, #question-box select').length"), 0);
  await popup.run(axe);
  assert.deepEqual(await popup.run(accessibilityProblems), []);
  await capturePopup(popup, 'popup-offer.png');
  assert.equal((await inPage(page, 'marks')).unknown, 3);
  await popup.close();
});

const answerGpa = async (popup) => {
  await press(popup, 'answer');
  await popup.run("document.querySelector('#question-box form').requestSubmit()");
  assert.match(await popup.text('question-box'), /Enter your GPA as a number/);
  await popup.run("document.querySelector('#question-box input').value = '3.7'; document.querySelector('#question-box select').value = '4'; document.querySelector('#question-box form').requestSubmit()");
  await reach(popup, 'consent');
};

await check('an answer is used at once but saved only after a yes', async () => {
  let popup = await openPopup(page);
  await answerGpa(popup);
  assert.equal(await popup.text('count-applies'), '3');
  assert.match(await popup.text('question-box'), /Save this to your profile.*GPA: 3\.7 out of 4\.0/);
  assert.deepEqual(await popup.run("[...document.querySelectorAll('#question-box button')].map((button) => button.textContent)"), ['Yes', 'No']);
  assert.equal((await savedProfile()).gpa, null, 'nothing is saved while the choice is open');
  await capturePopup(popup, 'popup-consent.png');
  await popup.close();
  popup = await openPopup(page); // closing the popup is not a yes
  assert.equal(await step(popup), 'consent');
  assert.equal((await savedProfile()).gpa, null);
  await press(popup, 'no');
  await reach(popup, 'offer');
  assert.equal(await popup.text('answer-status'), 'Not saved.');
  assert.equal((await savedProfile()).gpa, null);
  assert.equal(await popup.text('count-applies'), '3', 'still used for this page');
  assert.match(await popup.text('question-box'), /Household income/);
  await press(popup, 'skip');
  await reach(popup, 'none');
  await popup.close();
});

await check('a declined answer stays on its page, and is not asked for again', async () => {
  const popup = await analyzePage('1-undergraduate-internship.html');
  assert.equal(await popup.text('count-unknown'), '1');
  assert.equal(await step(popup), 'none');
  await popup.close();
});

await check('a yes saves the answer for other pages', async () => {
  await worker.evaluate(() => chrome.storage.session.clear());
  let popup = await analyzePage('1-undergraduate-internship.html');
  await answerGpa(popup);
  await press(popup, 'yes');
  await reach(popup, 'none');
  await popup.close();
  const profile = await savedProfile();
  assert.deepEqual([profile.gpa, profile.gpaScale], [3.7, 4]);
  popup = await analyzePage('11-gpa-scholarship.html');
  assert.equal(await popup.text('count-applies'), '3');
  assert.doesNotMatch(await popup.text('question-box'), /GPA/);
  await popup.close();
});

await check('the breakdown offers one question at a time, three at most, and the website sees none', async () => {
  await (await analyzePage('10-business-grant.html')).close();
  const opened = context.waitForEvent('page');
  await inPage(page, 'press', ['Open eligibility breakdown']);
  const dashboard = await opened;
  const box = dashboard.locator('#question-box');
  const at = (name) => dashboard.waitForSelector(`#question-box[data-step=${name}]:visible`);
  await at('offer');
  await dashboard.evaluate(axe);
  assert.deepEqual(await dashboard.evaluate(accessibilityProblems), []);
  for (const [value, save] of [['CA', 'yes'], ['ON', 'yes'], ['startup', 'no']]) {
    await at('offer');
    await box.locator('[data-action=answer]').click();
    await box.locator('select').selectOption(value);
    await box.locator('[data-action=use]').click();
    await at('consent');
    if (shots && value === 'startup') await dashboard.screenshot({ path: join(shots, 'breakdown-question.png') });
    await box.locator(`[data-action=${save}]`).click();
    await dashboard.waitForFunction(() => document.querySelector('#question-box').dataset.step !== 'consent' || document.querySelector('#question-box').hidden);
  }
  assert.equal(await box.isVisible(), false);
  assert.ok((await dashboard.locator('.tag-unknown').count()) > 0, 'the rest simply stays Unknown');
  const profile = await savedProfile();
  assert.deepEqual([profile.businessRegion, profile.ownsBusiness, profile.businessStage], ['ON', 'yes', '']);
  assert.doesNotMatch(await page.evaluate(() => document.documentElement.outerHTML), /question-box|Save this/);
  await dashboard.close();
});

await check('saved answers can be changed or removed on the profile page', async () => {
  await setup.bringToFront();
  await setup.click('#edit-again');
  assert.equal(await setup.inputValue('[name=gpa]'), '3.7');
  assert.deepEqual(await setup.locator('#extras .name').allTextContents(), ['Runs a business or organization', 'Country of your business', 'Province or state of your business']);
  if (shots) await setup.locator('#extras-card').screenshot({ path: join(shots, 'profile-saved-answers.png') });
  while (await setup.locator('#extras button').count()) await setup.locator('#extras button').first().click();
  await setup.click('#save');
  await until(async () => (await savedProfile()).businessRegion === '', 'the removal');
  assert.equal(await setup.locator('#extras-card').isVisible(), false);
});

// ------------------------------------------------------ The sample scenarios

const A = 'applies';
const N = 'does_not_apply';
const V = 'needs_verification';
const U = 'unknown';
const I = 'informational';
const SCENARIOS = {
  '1-undergraduate-internship.html': [A, A, A, A, A, I, I, I],
  '2-indigenous-scholarship.html': [U, U, A, A],
  '3-black-student-leadership.html': [U, A, A, I],
  '4-high-school-program.html': [N, N, N],
  '5-upper-year-scholarship.html': [A, A, U, U],
  '6-work-authorization-job.html': [U, A, U, I, I],
  '7-graduation-year-program.html': [A, A, V],
  '12-city-fee-subsidy.html': [A, A, V, I],
  '8-multiple-pathways.html': [A, A, N, U, U, U, A, N, A],
};

for (const [file, expected] of Object.entries(SCENARIOS)) {
  await check(`scenario ${file}`, async () => {
    await page.goto(`${base}/${file}`);
    const before = await page.evaluate(() => document.body.outerHTML);
    const popup = await openPopup(page);
    assert.equal(await popup.text('status-title'), 'Not analyzed yet');
    await popup.click('analyze');
    await until(isAnalyzed(popup), 'the analysis');
    const count = (status) => expected.filter((value) => value === status).length;
    const shown = [await popup.text('count-applies'), await popup.text('count-mismatch'), await popup.text('count-verify'), await popup.text('count-unknown')].map(Number);
    if (file.startsWith('5')) await capturePopup(popup, 'popup.png');
    await popup.close();

    const results = await inPage(page, 'results');
    assert.deepEqual(results.map(([, status]) => status), expected, JSON.stringify(results, null, 1));
    assert.deepEqual(shown, [count(A), count(N), count(V), count(U)]);

    const marks = await inPage(page, 'marks');
    // The subsidy page states its two matching rules twice: counted once, marked in both places.
    const marked = file.startsWith('12') ? [4, 0, 1, 0] : shown;
    assert.deepEqual([marks.applies, marks.does_not_apply, marks.needs_verification, marks.unknown], marked);
    assert.equal(marks.faded >= count(N) && (count(N) > 0 || marks.faded === 0), true);
    assert.equal(await inPage(page, 'aligned'), true, 'marks sit on their text');
    assert.equal(await page.evaluate(() => document.body.outerHTML), before, 'the page itself is unchanged');
    if (shots && /^[18]/.test(file)) await page.screenshot({ path: join(shots, file.startsWith('1') ? 'page-internship.png' : 'page-pathways.png') });
  });
}

// ------------------------------------------------- Views, privacy, breakdown

await check('hovering a requirement shows its explanation', async () => {
  assert.match(await inPage(page, 'hover'), /Applies to me.*You.*20/);
});

await check('the toolbar switches views and restores the original page', async () => {
  await inPage(page, 'press', ['Show all requirements']);
  let marks = await inPage(page, 'marks');
  assert.ok(marks.all > 0 && marks.faded === 0);
  await inPage(page, 'press', ['Restore original webpage']);
  marks = await inPage(page, 'marks');
  assert.equal(marks.marks, 0);
  assert.ok(marks.toolbar, 'the toolbar stays so the view can come back');
  await inPage(page, 'press', ['Show personalized view']);
  assert.ok((await inPage(page, 'marks')).faded > 0);
  await inPage(page, 'press', ['Fade requirements that don’t apply to you']);
  assert.equal((await inPage(page, 'marks')).faded, 0);
  await inPage(page, 'press', ['Fade requirements that don’t apply to you']);
});

await check('the website cannot see results, profile or overlay contents', async () => {
  const seen = await page.evaluate(() => {
    const host = [...document.documentElement.children].at(-1);
    return { shadow: host.shadowRoot, html: host.outerHTML, namespace: typeof globalThis.AppliesToMe, chromeStorage: typeof globalThis.chrome?.storage };
  });
  assert.equal(seen.shadow, null);
  assert.equal(seen.namespace, 'undefined');
  assert.equal(seen.chromeStorage, 'undefined');
  assert.doesNotMatch(seen.html, /applies|verif|undergrad|profile/i);
});

await check('the breakdown lists every requirement and jumps to the page', async () => {
  const opened = context.waitForEvent('page');
  await inPage(page, 'press', ['Open eligibility breakdown']);
  const dashboard = await opened;
  await dashboard.waitForSelector('.item');
  assert.equal(await dashboard.locator('.item').count(), SCENARIOS['8-multiple-pathways.html'].length);
  assert.equal(await dashboard.locator('.group').count(), 2);
  assert.match(await dashboard.locator('.meta').first().textContent(), /High confidence \(\d+%\) · Section: Eligibility/);
  if (shots) await dashboard.screenshot({ path: join(shots, 'breakdown.png') });
  await page.evaluate(() => scrollTo(0, 0));
  await page.setViewportSize({ width: 1100, height: 400 });
  await dashboard.bringToFront();
  await dashboard.locator('.item').last().click();
  await until(() => page.evaluate(() => scrollY > 100), 'the page to scroll');
  await page.setViewportSize({ width: 1100, height: 820 });
  await dashboard.close();
});

const statuses = async () => Object.fromEntries(await inPage(page, 'results'));

await check('content that loads later, opens later or replaces the page is picked up', async () => {
  await page.goto(`${base}/9-live-updates.html`);
  const popup = await openPopup(page);
  await popup.click('analyze');
  await until(isAnalyzed(popup), 'the analysis');
  await popup.close();
  assert.equal((await inPage(page, 'results')).length, 2);
  await until(async () => (await statuses())['Applicants must live in British Columbia.'] === N, 'the late rule');
  await page.click('#more');
  await until(async () => (await statuses())['Applicants must be high school students or live in Ontario.'] === A, 'the opened section');
  await page.click('#next');
  await until(async () => (await statuses())['Applicants must be graduate students.'] === N, 'the next posting');
  assert.equal((await statuses())['Applicants must live in British Columbia.'], undefined);
  await until(() => inPage(page, 'aligned'), 'marks to sit on the new text');
});

// ---------------------------------------------------- Settings, history, AI

const settingsPage = await context.newPage();
await settingsPage.goto(`chrome-extension://${extensionId}/settings/settings.html`);
const stored = (key) => worker.evaluate(async (name) => (await chrome.storage.local.get(name))[name], key);

await check('history is off until the user turns it on, and then keeps no page text', async () => {
  assert.equal(await stored('history'), undefined);
  await settingsPage.bringToFront();
  await settingsPage.click('#history-switch');
  await until(async () => (await stored('settings'))?.historyEnabled, 'the setting');
  await page.goto(`${base}/8-multiple-pathways.html`);
  const popup = await openPopup(page);
  await popup.click('analyze');
  await until(isAnalyzed(popup), 'the analysis');
  await popup.close();
  const entries = await until(() => stored('history'), 'the history entry');
  assert.deepEqual(Object.keys(entries[0]).sort(), ['counts', 'date', 'title', 'url']);
  assert.deepEqual(entries[0].counts, { applies: 4, does_not_apply: 2, needs_verification: 0, unknown: 3 });

  const list = await context.newPage();
  await list.goto(`chrome-extension://${extensionId}/history/history.html`);
  assert.match(await list.locator('#list li').textContent(), /Community Futures Grant.*4 matches.*0 to verify.*3 unknown.*2 don’t match/);
  if (shots) await list.screenshot({ path: join(shots, 'history.png') });
  await list.click('#clear');
  await list.click('dialog button[value=clear]');
  await until(async () => !(await stored('history')), 'the history to clear');
  await list.close();
});

await check('AI help needs a key and a clear yes, and shows a rejected key', async () => {
  await settingsPage.bringToFront();
  // Stands in for Chrome's own permission prompt and for the API, which a test can't use.
  await settingsPage.evaluate(() => {
    globalThis.keyStatus = 401;
    chrome.permissions.request = async () => true;
    globalThis.fetch = async () => new Response('{}', { status: globalThis.keyStatus });
  });
  await settingsPage.click('#ai-setup');
  if (shots) await settingsPage.screenshot({ path: join(shots, 'ai-consent.png') });
  await settingsPage.fill('#ai-key', 'test-key');
  await settingsPage.click('#ai-enable');
  assert.match(await settingsPage.textContent('#ai-error'), /agree/);
  await settingsPage.check('#ai-agree');
  await settingsPage.click('#ai-enable');
  await until(async () => /wasn’t accepted/.test(await settingsPage.textContent('#ai-error')), 'the error');
  assert.equal(await stored('aiKey'), undefined);
  await settingsPage.evaluate(() => { globalThis.keyStatus = 200; });
  await settingsPage.click('#ai-enable');
  await until(() => stored('aiKey'), 'the key to save');
});

await check('AI reads only unclear sentences, only when asked, and results are labelled', async () => {
  await worker.evaluate(() => {
    globalThis.apiCalls = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://api.anthropic.com')) return original(url, options);
      globalThis.apiCalls.push(options.body);
      const statements = JSON.parse(JSON.parse(options.body).messages[0].content);
      const readings = statements.map(({ id }) => ({ id, understood: true, any_of: [{ all_of: [{
        kind: 'experience', negated: false, values: [], min: 2, max: null, country: null, region: null, text: 'steering a small committee',
      }] }] }));
      return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ readings }) }] }));
    };
  });
  await page.goto(`${base}/9-live-updates.html`);
  const popup = await openPopup(page);
  await popup.click('analyze');
  await until(isAnalyzed(popup), 'the analysis');
  assert.equal(await worker.evaluate(() => globalThis.apiCalls.length), 0);
  await popup.click('ai');
  await until(async () => /made sense of 1 of 1/.test(await popup.text('ai-text')), 'the AI reading');
  await popup.close();
  const sent = await worker.evaluate(() => globalThis.apiCalls);
  assert.equal(sent.length, 1);
  assert.deepEqual(JSON.parse(JSON.parse(sent[0]).messages[0].content),
    [{ id: 0, statement: 'Must be comfortable steering a small committee to consensus', section: 'Working style', lead_in: '' }]);
  assert.doesNotMatch(sent[0], /localhost|Civic Technology|test-key|"yearOfStudy"/);
  // A page that updates by itself must not send anything again.
  await until(async () => (await statuses())['Applicants must live in British Columbia.'] === N, 'the late rule');
  assert.equal(await worker.evaluate(() => globalThis.apiCalls.length), 1);

  const opened = context.waitForEvent('page');
  await inPage(page, 'press', ['Open eligibility breakdown']);
  const dashboard = await opened;
  await dashboard.waitForSelector('.tag-ai');
  assert.equal(await dashboard.locator('.tag-ai').count(), 1);
  await dashboard.close();
});

await check('turning AI help off deletes the key', async () => {
  await settingsPage.bringToFront();
  await settingsPage.click('#ai-disable');
  await until(async () => (await stored('aiKey')) === undefined, 'the key to go');
  assert.equal((await stored('settings')).aiEnabled, false);
  if (shots) await settingsPage.screenshot({ path: join(shots, 'settings.png') });
  await settingsPage.close();
});

await check('extension pages pass automated accessibility checks', async () => {
  const tab = await context.newPage();
  for (const path of ['profile/profile.html', 'profile/profile.html?welcome=1', 'history/history.html', 'settings/settings.html', 'dashboard/dashboard.html', 'popup/popup.html']) {
    await tab.goto(`chrome-extension://${extensionId}/${path}`);
    await tab.evaluate(axe);
    assert.deepEqual(await tab.evaluate(accessibilityProblems), [], path);
  }
  await tab.close();
});

await page.goto(`${base}/8-multiple-pathways.html`);
{
  const popup = await openPopup(page);
  await popup.click('analyze');
  await until(isAnalyzed(popup), 'the analysis');
  await popup.close();
}

await check('changing the profile updates an open page', async () => {
  await setup.bringToFront();
  await setup.fill('#language-input', 'english, French');
  await setup.press('#language-input', 'Enter');
  assert.equal(await setup.locator('#languages li').count(), 2);
  await setup.fill('#skill-input', 'Python');
  await setup.fill('#identity-input', 'Black');
  await setup.click('#identity-add');
  await setup.selectOption('[name=yearsExperience], [name=workAuthorized]', 'yes');
  await setup.click('#save');
  await until(async () => (await inPage(page, 'results')).find(([text]) => /Black or Indigenous/.test(text))[1] === A, 'the new result');
  const { profile } = await worker.evaluate(() => chrome.storage.local.get('profile'));
  assert.deepEqual([profile.languages, profile.skills], [['English', 'French'], ['Python']]);
  if (shots) await setup.screenshot({ path: join(shots, 'profile.png'), fullPage: true });
});

await check('turning filtering off clears the page, and on brings it back', async () => {
  const popup = await openPopup(page);
  await popup.click('filtering');
  await until(async () => (await inPage(page, 'marks')).marks === 0, 'the marks to go');
  assert.equal((await inPage(page, 'marks')).toolbar, false);
  await popup.click('filtering');
  await until(async () => (await inPage(page, 'marks')).marks > 0, 'the marks to return');
  await popup.close();
});

await check('without a click the extension cannot read a page', async () => {
  const other = await context.newPage();
  await other.goto(`http://127.0.0.1:${server.address().port}/1-undergraduate-internship.html`);
  const message = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => 1 }).then(() => 'allowed', (error) => error.message);
  });
  assert.match(message, /Cannot access/);
  await other.close();
});

await check('deleting the profile removes it from storage', async () => {
  await setup.bringToFront();
  await setup.click('#delete');
  await setup.click('dialog button[value=delete]');
  await until(async () => !(await worker.evaluate(async () => (await chrome.storage.local.get('profile')).profile)), 'the profile to go');
  await until(async () => (await setup.inputValue('[name=age]')) === '', 'the form to clear');
});

await check('no page or extension errors were logged', () => assert.deepEqual(errors, []));

await context.close();
server.close();
console.log(failures ? `\n${failures} failed` : '\nAll end-to-end checks passed');
process.exit(failures ? 1 : 0);
