/**
 * Draws the personalized view on top of the page.
 *
 * Nothing in the page itself is edited. Highlights are shapes in a separate
 * layer inside a closed shadow root, for two reasons:
 *   - Restoring the original page is just hiding the layer, so it cannot fail.
 *   - The website can't read the results. A green mark on "must identify as …"
 *     would otherwise reveal the user's answer to the site.
 */
globalThis.AppliesToMe ??= {};

globalThis.AppliesToMe.Highlighter = class Highlighter {
  static MARKS = {
    applies: { icon: '✓', label: 'Applies to me' },
    does_not_apply: { icon: '–', label: 'Doesn’t apply to me' },
    needs_verification: { icon: '?', label: 'Needs verification' },
    unknown: { icon: '?', label: 'Unknown' },
  };

  /** @param {{host: Element, shadow: ShadowRoot}} surface */
  constructor({ host, shadow }) {
    this.host = host;
    this.layer = document.createElement('div');
    this.layer.className = 'layer';
    this.tip = document.createElement('div');
    this.tip.className = 'tip';
    this.tip.setAttribute('role', 'tooltip');
    this.tip.id = 'tip';
    this.tip.hidden = true;
    shadow.append(this.layer, this.tip);

    this.items = [];
    this.view = 'original';
    this.fade = true;
    this.drawn = [];
    this.frame = 0;

    const options = { passive: true, signal: (this.abort = new AbortController()).signal };
    addEventListener('resize', () => this.schedule(), options);
    // Capture also hears scrolling inside panels, not only the window.
    addEventListener('scroll', () => this.schedule(), { ...options, capture: true });
    addEventListener('transitionend', () => this.schedule(), options);
    document.addEventListener('mousemove', (event) => this.onPointer(event), options);
    this.observer = new ResizeObserver(() => this.schedule());
    this.observer.observe(document.body);
    document.fonts?.ready.then(() => this.schedule());
  }

  /** The same requirement can come up more than once, with a range for each place. @param {{range: Range, status: string, explanation: string}[]} items */
  setItems(items) {
    this.items = items;
    this.schedule();
  }

  /** @param {'personalized'|'all'|'original'} view */
  setView(view, fade) {
    this.view = view;
    this.fade = fade;
    this.schedule();
  }

  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw() {
    const focused = [...this.layer.querySelectorAll('.badge')].indexOf(this.layer.getRootNode().activeElement);
    this.layer.replaceChildren();
    this.drawn = [];
    if (this.view === 'original') {
      this.hideTip();
      return;
    }
    const origin = this.host.getBoundingClientRect();
    for (const item of this.items) {
      if (item.status === 'informational') continue;
      const rects = this.visibleRects(item);
      if (!rects.length) continue;
      const faded = this.view === 'personalized' && item.status === 'does_not_apply' && this.fade;
      const style = this.view === 'all' ? 'all' : item.status;
      for (const rect of rects) {
        const mark = document.createElement('div');
        mark.className = `mark mark-${style}${faded ? ' is-faded' : ''}`;
        if (faded) mark.style.background = this.backdrop(item);
        this.place(mark, rect, origin);
        this.layer.append(mark);
      }
      this.drawn.push({ item, rects });
      if (this.view === 'personalized') this.layer.append(this.badge(item, rects[rects.length - 1], origin));
    }
    if (focused !== -1) this.layer.querySelectorAll('.badge')[focused]?.focus({ preventScroll: true });
    if (!this.layer.querySelector('.badge:focus')) this.hideTip();
  }

  place(node, rect, origin) {
    node.style.left = `${rect.left - origin.left}px`;
    node.style.top = `${rect.top - origin.top}px`;
    node.style.width = `${rect.width}px`;
    node.style.height = `${rect.height}px`;
  }

  /** Line boxes of the text, trimmed to what scrolling panels show and minus covered parts. */
  visibleRects({ range }) {
    if (!range?.startContainer.isConnected) return [];
    const parent = range.commonAncestorContainer;
    const element = parent.nodeType === Node.ELEMENT_NODE ? parent : parent.parentElement;

    let clip = null;
    for (let box = element; box && box !== document.body && box !== document.documentElement; box = box.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(box);
      if (overflowX === 'visible' && overflowY === 'visible') continue;
      const edge = box.getBoundingClientRect();
      clip = clip
        ? { left: Math.max(clip.left, edge.left), top: Math.max(clip.top, edge.top), right: Math.min(clip.right, edge.right), bottom: Math.min(clip.bottom, edge.bottom) }
        : edge;
    }

    const lines = [];
    for (const rect of range.getClientRects()) {
      let { left, top, right, bottom } = rect;
      if (clip) {
        left = Math.max(left, clip.left);
        top = Math.max(top, clip.top);
        right = Math.min(right, clip.right);
        bottom = Math.min(bottom, clip.bottom);
      }
      if (right - left < 1 || bottom - top < 1) continue;
      // Join pieces of one line, such as a link in the middle of a sentence.
      const line = lines[lines.length - 1];
      if (line && Math.min(line.bottom, bottom) - Math.max(line.top, top) > (bottom - top) / 2 && left <= line.right + 6) {
        line.right = Math.max(line.right, right);
        line.top = Math.min(line.top, top);
        line.bottom = Math.max(line.bottom, bottom);
      } else {
        lines.push({ left, top, right, bottom });
      }
    }
    return lines
      .filter((line) => !this.isCovered(line, element))
      .map((line) => ({ ...line, width: line.right - line.left, height: line.bottom - line.top }));
  }

  /** True when something on the page, such as a sticky header, sits over this line. */
  isCovered(line, element) {
    const top = document.elementFromPoint((line.left + line.right) / 2, (line.top + line.bottom) / 2);
    if (!top || top === this.host) return false;
    return !element.contains(top) && !top.contains(element);
  }

  /** The page's own background color, used to fade text without touching it. */
  backdrop({ range }) {
    let node = range.startContainer.parentElement;
    for (; node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      if (color && !/^rgba\(.*, 0\)$|^transparent$/.test(color)) return color;
    }
    return '#fff';
  }

  badge(item, rect, origin) {
    const { icon, label } = Highlighter.MARKS[item.status];
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = `badge badge-${item.status}`;
    badge.textContent = icon;
    badge.setAttribute('aria-label', `${label}. ${item.requirement} ${item.explanation}`);
    // When more text follows on the line, sit above the last word so nothing is covered.
    const { endContainer, endOffset } = item.range;
    const textFollows = /\S/.test(endContainer.data.slice(endOffset)) || Boolean(endContainer.nextSibling?.textContent.trim());
    const left = Math.min(rect.right + (textFollows ? -15 : 3), document.documentElement.clientWidth - 20);
    badge.style.left = `${left - origin.left}px`;
    badge.style.top = `${rect.top - origin.top - (textFollows ? 13 : 5)}px`;
    badge.addEventListener('focus', () => this.showTip(item, rect));
    badge.addEventListener('blur', () => this.hideTip());
    badge.addEventListener('mouseenter', () => this.showTip(item, rect));
    badge.addEventListener('keydown', (event) => event.key === 'Escape' && this.hideTip());
    return badge;
  }

  onPointer({ clientX: x, clientY: y, target }) {
    if (this.view !== 'personalized') return;
    if (target === this.host) return; // over a badge or the toolbar, which handle themselves
    const hit = this.drawn.find(({ rects }) =>
      rects.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom));
    if (hit) this.showTip(hit.item, hit.rects[hit.rects.length - 1]);
    else if (!this.layer.querySelector('.badge:focus')) this.hideTip();
  }

  showTip(item, rect) {
    if (this.tipItem === item && !this.tip.hidden) return;
    this.tipItem = item;
    const title = document.createElement('strong');
    title.textContent = Highlighter.MARKS[item.status].label;
    const text = document.createElement('span');
    text.textContent = item.explanation;
    this.tip.replaceChildren(title, text);
    this.tip.className = `tip tip-${item.status}`;
    this.tip.hidden = false;
    const { width, height } = this.tip.getBoundingClientRect();
    const below = rect.bottom + 8 + height < innerHeight;
    this.tip.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - width - 8))}px`;
    this.tip.style.top = `${below ? rect.bottom + 8 : Math.max(8, rect.top - height - 8)}px`;
  }

  hideTip() {
    this.tip.hidden = true;
    this.tipItem = null;
  }

  /** Scrolls to a requirement and outlines it for a moment, in any view. */
  jumpTo(id) {
    // A rule can appear in several places. Prefer one that isn't inside a closed tab.
    const copies = this.items.filter((entry) => entry.id === id);
    const item = copies.find(({ range }) => range?.getClientRects().length) ?? copies[0];
    const element = item?.range?.startContainer.parentElement;
    if (!element?.isConnected) return false;
    element.closest('details:not([open])')?.setAttribute('open', '');
    element.scrollIntoView({ block: 'center', behavior: 'instant' });
    requestAnimationFrame(() => {
      const origin = this.host.getBoundingClientRect();
      const box = item.range.getBoundingClientRect();
      const flash = document.createElement('div');
      flash.className = 'flash';
      this.place(flash, { left: box.left - 6, top: box.top - 4, width: box.width + 12, height: box.height + 8 }, origin);
      this.layer.parentNode.append(flash);
      setTimeout(() => flash.remove(), 2200);
    });
    return true;
  }

  destroy() {
    this.abort.abort();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.layer.remove();
    this.tip.remove();
  }
};
