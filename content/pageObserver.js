/**
 * Watches an analyzed page and reports when its content may have changed, so
 * that text loaded later, "show more" sections and in-page navigation are
 * covered too. It waits for the page to settle, and waits longer on pages that
 * never stop changing.
 */
globalThis.AppliesToMe ??= {};

globalThis.AppliesToMe.PageObserver = class PageObserver {
  static QUIET_MS = 500; // no changes for this long means the page has settled
  static MAX_WAIT_MS = 3000; // but don't wait longer than this
  static MAX_PAUSE_MS = 20_000;

  /** @param {() => Promise<boolean>} onChange resolves to true when the change mattered */
  constructor(onChange) {
    this.onChange = onChange;
    this.pause = 0; // extra rest between checks, grows while checks find nothing
    this.lastCheck = 0;
    this.firstChange = 0;
    this.busy = false;
    // The overlay sits outside <body>, so drawing highlights never triggers this.
    this.observer = new MutationObserver(() => this.noticed());
    this.observer.observe(document.body, {
      childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden'],
    });
  }

  noticed() {
    const now = Date.now();
    this.firstChange ||= now;
    const settled = Math.min(now + PageObserver.QUIET_MS, this.firstChange + PageObserver.MAX_WAIT_MS);
    const due = Math.max(settled, this.lastCheck + this.pause);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(), Math.max(0, due - now));
  }

  async check() {
    // Hidden tabs wait until the user looks at them again.
    if (document.hidden) {
      document.addEventListener('visibilitychange', () => this.noticed(), { once: true });
      return;
    }
    if (this.busy) {
      this.noticed();
      return;
    }
    this.busy = true;
    this.firstChange = 0;
    try {
      const mattered = await this.onChange();
      this.pause = mattered ? 0 : Math.min(PageObserver.MAX_PAUSE_MS, (this.pause || 500) * 2);
    } finally {
      this.lastCheck = Date.now();
      this.busy = false;
    }
  }

  disconnect() {
    clearTimeout(this.timer);
    this.observer.disconnect();
  }
};
