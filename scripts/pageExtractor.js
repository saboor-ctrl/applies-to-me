/**
 * Reads the visible text of the page as an ordered list of blocks (headings,
 * paragraphs, list items, table cells) without changing the page.
 *
 * Runs as a content script. Content scripts can't use ES modules, so the files
 * that run on pages share one namespace object instead.
 */
globalThis.AppliesToMe ??= {};

globalThis.AppliesToMe.extractPage = function extractPage(root = document.body) {
  const MAX_CHARACTERS = 300_000;
  const SKIP = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO', 'IFRAME', 'OBJECT', 'SELECT',
    'TEXTAREA', 'INPUT', 'BUTTON', 'NAV', 'CODE', 'PRE', 'MATH',
  ]);

  /** Collapsible sections often put their title in a button inside a heading. That text is a heading, not a control. */
  const isSkipped = (element) => SKIP.has(element.tagName.toUpperCase()) &&
    !(element.tagName === 'BUTTON' && element.closest('h1,h2,h3,h4,h5,h6,[role="heading"]'));

  const blocks = []; // plain data, sent for analysis
  const sources = []; // where each character came from, kept on the page side
  const listIds = new Map();
  let current = null;
  let total = 0;

  const closeBlock = () => {
    if (current) {
      const text = current.chars.join('').trimEnd();
      if (/[A-Za-z]{2}/.test(text)) {
        const { element, nodes, offsets } = current;
        blocks.push({ id: sources.length, text, ...describe(element), bold: current.bold });
        sources.push({ element, nodes, offsets });
        total += text.length;
      }
    }
    current = null;
  };

  /** What kind of block the text sits in, judged by its nearest meaningful ancestor. */
  function describe(element) {
    const host = element.closest('h1,h2,h3,h4,h5,h6,[role="heading"],li,[role="listitem"],td,th,dd,dt');
    if (!host || !root.contains(host)) return { kind: 'paragraph', level: null, listId: null };
    const tag = host.tagName;
    if (/^H[1-6]$/.test(tag)) return { kind: 'heading', level: Number(tag[1]), listId: null };
    if (host.getAttribute('role') === 'heading') {
      return { kind: 'heading', level: Number(host.getAttribute('aria-level')) || 2, listId: null };
    }
    if (tag === 'DT') return { kind: 'heading', level: 7, listId: null };
    if (tag === 'TH' && host.closest('tr')?.querySelector('td') == null) return { kind: 'cell', level: null, listId: null, columnLabel: true };
    if (tag === 'TD' || tag === 'TH' || tag === 'DD') return { kind: 'cell', level: null, listId: null };
    const list = host.parentElement;
    if (!listIds.has(list)) listIds.set(list, listIds.size + 1);
    return { kind: 'listItem', level: null, listId: listIds.get(list) };
  }

  function addText(node, element, bold) {
    if (!current) current = { element, chars: [], nodes: [], offsets: [], bold: true };
    const { chars, nodes, offsets } = current;
    const { data } = node;
    for (let i = 0; i < data.length; i += 1) {
      const isSpace = /\s/.test(data[i]);
      // Collapse runs of white space the way the browser displays them.
      if (isSpace && (chars.length === 0 || /\s/.test(chars[chars.length - 1]))) continue;
      chars.push(isSpace ? ' ' : data[i]);
      nodes.push(node);
      offsets.push(i);
    }
    if (data.trim() && !bold) current.bold = false;
  }

  function walk(element, blockElement, bold) {
    for (const child of element.childNodes) {
      if (total > MAX_CHARACTERS) return;
      if (child.nodeType === Node.TEXT_NODE) {
        if (current || child.data.trim()) addText(child, blockElement, bold);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE || isSkipped(child)) continue;
      if (child.tagName === 'BR') {
        if (current?.chars.length) {
          current.chars.push('\n');
          current.nodes.push(null);
          current.offsets.push(0);
        }
        continue;
      }
      if (child.getAttribute('aria-hidden') === 'true') continue;
      const style = getComputedStyle(child);
      if (style.display === 'none' || style.visibility === 'hidden') continue;

      const isBold = Number(style.fontWeight) >= 600;
      if (/^inline|^contents$/.test(style.display)) {
        walk(child, blockElement, isBold);
      } else {
        closeBlock();
        walk(child, child, isBold);
        closeBlock();
      }
    }
  }

  walk(root, root, false);
  closeBlock();

  /** Turns character positions in a block back into a DOM range. */
  function rangeFor(blockId, start, end) {
    const { nodes, offsets } = sources[blockId];
    let first = start;
    let last = Math.min(end, nodes.length) - 1;
    while (first < last && !nodes[first]) first += 1;
    while (last > first && !nodes[last]) last -= 1;
    if (!nodes[first] || !nodes[last]) return null;
    try {
      const range = document.createRange();
      range.setStart(nodes[first], offsets[first]);
      range.setEnd(nodes[last], offsets[last] + 1);
      return range;
    } catch {
      return null; // the page changed this text after it was read
    }
  }

  return { blocks, rangeFor };
};
