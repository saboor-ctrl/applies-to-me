/**
 * Runs on a page only after the user asks for an analysis (or has switched on
 * automatic analysis for the site). Connects the extractor, the background
 * worker, the highlighter and the toolbar.
 */
(() => {
  const { extractPage, Highlighter, PageObserver, Toolbar } = globalThis.AppliesToMe;

  // Same names as MESSAGES in utils/constants.js.
  const EVALUATE_BLOCKS = 'atm:evaluate-blocks';
  const OPEN_BREAKDOWN = 'atm:open-breakdown';
  const GET_STATE = 'atm:get-state';
  const JUMP_TO = 'atm:jump-to';
  const REFRESH = 'atm:refresh';
  const USE_AI = 'atm:use-ai';
  const INTERPRET_BLOCKS = 'atm:interpret-blocks';

  // The files are injected again for every new analysis, so remove the previous one first.
  globalThis.AppliesToMe.session?.destroy();

  class Session {
    constructor() {
      this.state = { status: 'analyzing', requirements: [], alternatives: {} };
      this.view = 'personalized';
      this.fade = true;
      this.closed = false;

      this.host = document.createElement('div');
      this.host.style.cssText =
        'all: initial !important; position: absolute !important; top: 0 !important; left: 0 !important; z-index: 2147483647 !important;';
      // Closed, so scripts on the website can't look inside.
      this.shadow = this.host.attachShadow({ mode: 'closed' });
      document.documentElement.append(this.host);

      this.highlighter = new Highlighter({ host: this.host, shadow: this.shadow });
      this.toolbar = new Toolbar(this.shadow, {
        onView: (view) => this.show(view),
        onFade: () => {
          this.fade = !this.fade;
          this.render();
        },
        onBreakdown: () => chrome.runtime.sendMessage({ type: OPEN_BREAKDOWN }),
        onClose: () => {
          this.closed = true;
          this.show('original');
        },
      });
      this.toolbar.hidden = true;
      this.announcer = document.createElement('div');
      this.announcer.className = 'announcer';
      this.announcer.setAttribute('role', 'status');
      this.shadow.append(this.announcer);

      this.onMessage = this.onMessage.bind(this);
      chrome.runtime.onMessage.addListener(this.onMessage);
      this.observer = new PageObserver(() => this.onPageChange());
    }

    /**
     * @param {{isNew?: boolean}} options `isNew` is false when only the profile or settings changed
     * @returns {Promise<void>} settles once the newest analysis is done, even if it started later
     */
    analyze(options) {
      this.latest = this.runAnalysis(options);
      return this.latest;
    }

    async runAnalysis({ isNew = true } = {}) {
      const page = extractPage();
      this.signature = signatureOf(page);
      const run = (this.run = (this.run ?? 0) + 1);
      const response = await chrome.runtime.sendMessage({
        type: EVALUATE_BLOCKS, blocks: page.blocks, page: { url: location.href, title: document.title }, isNew,
      });
      if (run !== this.run) return this.latest; // a newer analysis has started
      if (!response?.ok) {
        this.state = { ...this.state, status: 'error' };
        return undefined;
      }
      const { filteringEnabled, styles, ...results } = response.result;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(styles);
      this.shadow.adoptedStyleSheets = [sheet];

      this.enabled = filteringEnabled;
      this.state = { status: 'done', ...results };
      this.place(page);
      this.announce();
      this.render();
      return undefined;
    }

    /** Tells screen reader users about results, but only when the counts change. */
    announce() {
      const count = (status) => this.state.requirements.filter((item) => item.status === status).length;
      const text = `Applies To Me: ${count('applies')} match, ${count('needs_verification')} to verify, ${count('unknown')} unknown, ${count('does_not_apply')} don’t match.`;
      if (this.enabled && this.announcer.textContent !== text) this.announcer.textContent = text;
    }

    /** Connects each requirement to its text on the page, everywhere it appears. */
    place(page) {
      this.highlighter.setItems(
        this.state.requirements.flatMap((item) =>
          item.places.map(({ blockId, start, end }) => ({ ...item, range: page.rangeFor(blockId, start, end) }))),
      );
    }

    /** @returns {Promise<boolean>} whether the text of the page had changed */
    async onPageChange() {
      if (!chrome.runtime?.id) {
        this.destroy(); // the extension was updated or removed while this page was open
        return false;
      }
      const page = extractPage();
      if (signatureOf(page) === this.signature) {
        // Same words, but the page may have rebuilt the elements that hold them.
        if (this.state.status === 'done') this.place(page);
        return false;
      }
      await this.analyze();
      return true;
    }

    async useAi() {
      const response = await chrome.runtime.sendMessage({ type: INTERPRET_BLOCKS, blocks: extractPage().blocks });
      if (response.ok) await this.analyze({ isNew: false });
      return response;
    }

    show(view) {
      this.view = view;
      this.render();
    }

    render() {
      const active = this.enabled && this.state.requirements.some((item) => item.status !== 'informational');
      this.toolbar.hidden = !active || this.closed;
      this.toolbar.update({ view: this.view, fade: this.fade });
      this.highlighter.setView(active ? this.view : 'original', this.fade);
    }

    onMessage(message, sender, sendResponse) {
      if (sender.id !== chrome.runtime.id) return;
      if (message.type === GET_STATE) sendResponse({ ...this.state, title: document.title, url: location.href });
      if (message.type === JUMP_TO) sendResponse({ found: this.highlighter.jumpTo(message.id) });
      if (message.type === REFRESH) {
        this.analyze({ isNew: false }).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
        return true; // the response is sent later
      }
      if (message.type === USE_AI) {
        this.useAi().then(sendResponse, () => sendResponse({ ok: false, error: 'Something went wrong. Try again.' }));
        return true; // the response is sent later
      }
      return undefined;
    }

    destroy() {
      chrome.runtime.onMessage.removeListener(this.onMessage);
      this.observer.disconnect();
      this.highlighter.destroy();
      this.host.remove();
    }
  }

  /** The page's text as one string, to tell real changes from cosmetic ones. */
  function signatureOf(page) {
    return `${location.href.split('#')[0]}\n${page.blocks.map((block) => block.text).join('\n')}`;
  }

  const session = new Session();
  globalThis.AppliesToMe.session = session;
  // Returned to executeScript, so the worker's call resolves once the analysis is done.
  return session.analyze();
})();
