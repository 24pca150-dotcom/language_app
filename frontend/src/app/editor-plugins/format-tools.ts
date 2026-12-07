/**
 * Word-style formatting tools for the lesson editor (Editor.js).
 *
 * Formatting is stored as CSS classes, not inline styles, because the learner
 * screens render this HTML through Angular's [innerHTML] sanitizer, which
 * strips `style` attributes but keeps `class`. The classes are defined in
 * src/styles.css so every screen (admin preview, kids player, course player)
 * shows the same colours.
 */

export const TEXT_COLORS: { name: string; label: string; hex: string }[] = [
  { name: 'red', label: 'Red', hex: '#dc2626' },
  { name: 'orange', label: 'Orange', hex: '#ea580c' },
  { name: 'green', label: 'Green', hex: '#16a34a' },
  { name: 'blue', label: 'Blue', hex: '#2563eb' },
  { name: 'purple', label: 'Purple', hex: '#7c3aed' },
  { name: 'pink', label: 'Pink', hex: '#db2777' },
  { name: 'gray', label: 'Gray', hex: '#6b7280' },
];

export const HIGHLIGHT_COLORS: { name: string; label: string; hex: string }[] = [
  { name: 'yellow', label: 'Yellow', hex: '#fef08a' },
  { name: 'green', label: 'Green', hex: '#bbf7d0' },
  { name: 'blue', label: 'Blue', hex: '#bfdbfe' },
  { name: 'pink', label: 'Pink', hex: '#fbcfe8' },
];

/** Shared state so the inline-toolbar buttons re-apply the colour last picked in the top toolbar (like Word). */
export const formatState = {
  textColor: 'red',
  highlight: 'yellow',
};

const TEXT_COLOR_CLASS_PREFIX = 'ed-color-';
const HIGHLIGHT_CLASS_PREFIX = 'ed-hl-';

function closestInEditor(node: Node | null, predicate: (el: HTMLElement) => boolean): HTMLElement | null {
  let current: Node | null = node;
  while (current) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      const el = current as HTMLElement;
      if (el.isContentEditable === false || el.classList?.contains('ce-block__content')) {
        return null;
      }
      if (predicate(el)) return el;
    }
    current = current.parentNode;
  }
  return null;
}

function unwrap(el: HTMLElement): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

/** Wraps the range in a new element, removing nested copies of the same formatting first. */
function wrapRange(range: Range, el: HTMLElement, sameKind: (el: HTMLElement) => boolean): void {
  const contents = range.extractContents();
  contents.querySelectorAll('*').forEach((child) => {
    if (sameKind(child as HTMLElement)) unwrap(child as HTMLElement);
  });
  el.appendChild(contents);
  range.insertNode(el);

  const selection = window.getSelection();
  if (selection) {
    selection.removeAllRanges();
    const newRange = document.createRange();
    newRange.selectNodeContents(el);
    selection.addRange(newRange);
  }
}

function hasClassPrefix(el: HTMLElement, prefix: string): boolean {
  return Array.from(el.classList || []).some((c) => c.startsWith(prefix));
}

function setClassWithPrefix(el: HTMLElement, prefix: string, value: string): void {
  Array.from(el.classList).filter((c) => c.startsWith(prefix)).forEach((c) => el.classList.remove(c));
  el.classList.add(prefix + value);
}

function removeClassWithPrefix(el: HTMLElement, prefix: string): void {
  Array.from(el.classList).filter((c) => c.startsWith(prefix)).forEach((c) => el.classList.remove(c));
  if (el.tagName === 'SPAN' && el.classList.length === 0) unwrap(el);
}

/**
 * Sets one kind of span formatting (colour, font, size) on the selection.
 * A span can carry several kinds at once, e.g. class="ed-color-red ed-font-times ed-size-24".
 * `value` null removes that kind.
 */
export function applySpanClass(range: Range, prefix: string, value: string | null): void {
  if (range.collapsed) return;
  const isFormatSpan = (el: HTMLElement) => el.tagName === 'SPAN' && hasClassPrefix(el, 'ed-');
  const selected = range.toString();

  // Selection is exactly one existing formatted span: change it in place.
  const exact = closestInEditor(range.commonAncestorContainer, (el) => isFormatSpan(el) && el.textContent === selected);
  if (exact) {
    if (value === null) removeClassWithPrefix(exact, prefix);
    else setClassWithPrefix(exact, prefix, value);
    return;
  }

  const ancestor = closestInEditor(range.commonAncestorContainer, (el) => el.tagName === 'SPAN' && hasClassPrefix(el, prefix));
  if (value === null) {
    if (ancestor) removeClassWithPrefix(ancestor, prefix);
    const contents = range.extractContents();
    contents.querySelectorAll('span').forEach((s) => removeClassWithPrefix(s as HTMLElement, prefix));
    range.insertNode(contents);
    return;
  }

  const contents = range.extractContents();
  contents.querySelectorAll('span').forEach((s) => removeClassWithPrefix(s as HTMLElement, prefix));
  const span = document.createElement('span');
  span.classList.add(prefix + value);
  span.appendChild(contents);
  range.insertNode(span);
  const selection = window.getSelection();
  if (selection) {
    selection.removeAllRanges();
    const newRange = document.createRange();
    newRange.selectNodeContents(span);
    selection.addRange(newRange);
  }
}

/** Value of one kind of span formatting at the caret, e.g. 'times' for the font prefix. */
export function currentSpanValue(node: Node | null, prefix: string): string | null {
  const el = closestInEditor(node, (e) => e.tagName === 'SPAN' && hasClassPrefix(e, prefix));
  const cls = el ? Array.from(el.classList).find((c) => c.startsWith(prefix)) : null;
  return cls ? cls.slice(prefix.length) : null;
}

/** Applies text colour to the current selection (used by the top toolbar and the inline tool). */
export function applyTextColor(range: Range, color: string): void {
  applySpanClass(range, TEXT_COLOR_CLASS_PREFIX, color === 'default' ? null : color);
}

export const FONT_CLASS_PREFIX = 'ed-font-';
export const SIZE_CLASS_PREFIX = 'ed-size-';

export const FONT_FAMILIES: { name: string; label: string; css: string }[] = [
  { name: 'times', label: 'Times New Roman', css: "'Times New Roman', Times, serif" },
  { name: 'arial', label: 'Arial', css: 'Arial, Helvetica, sans-serif' },
  { name: 'calibri', label: 'Calibri', css: 'Calibri, Carlito, sans-serif' },
  { name: 'georgia', label: 'Georgia', css: 'Georgia, serif' },
  { name: 'verdana', label: 'Verdana', css: 'Verdana, Geneva, sans-serif' },
  { name: 'tahoma', label: 'Tahoma', css: 'Tahoma, Geneva, sans-serif' },
  { name: 'trebuchet', label: 'Trebuchet MS', css: "'Trebuchet MS', sans-serif" },
  { name: 'comic', label: 'Comic Sans MS', css: "'Comic Sans MS', 'Comic Neue', cursive" },
  { name: 'courier', label: 'Courier New', css: "'Courier New', Courier, monospace" },
  { name: 'tamil', label: 'Nirmala UI (Tamil)', css: "'Nirmala UI', 'Latha', 'Noto Sans Tamil', sans-serif" },
];

export const FONT_SIZES: number[] = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];

/** Changes the case of the selected text without touching its formatting. */
export function changeCase(range: Range, mode: 'upper' | 'lower' | 'title' | 'sentence'): void {
  if (range.collapsed) return;
  const root = range.commonAncestorContainer;
  const nodes: Text[] = [];
  if (root.nodeType === Node.TEXT_NODE) {
    nodes.push(root as Text);
  } else {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = walker.nextNode())) if (range.intersectsNode(n)) nodes.push(n as Text);
  }
  let first = true;
  for (const node of nodes) {
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    const part = node.data.slice(start, end);
    let changed: string;
    switch (mode) {
      case 'upper': changed = part.toUpperCase(); break;
      case 'lower': changed = part.toLowerCase(); break;
      case 'title': changed = part.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_m, s, c) => s + c.toUpperCase()); break;
      default: changed = part.toLowerCase(); if (first) changed = changed.replace(/\p{L}/u, (c) => c.toUpperCase());
    }
    if (part.trim()) first = false;
    node.data = node.data.slice(0, start) + changed + node.data.slice(end);
  }
}

/** Toggles superscript / subscript on the selection. */
export function toggleScript(range: Range, tag: 'SUP' | 'SUB'): void {
  if (range.collapsed) return;
  const existing = closestInEditor(range.commonAncestorContainer, (el) => el.tagName === tag);
  if (existing) {
    unwrap(existing);
    return;
  }
  const other = tag === 'SUP' ? 'SUB' : 'SUP';
  wrapRange(range, document.createElement(tag.toLowerCase()), (el) => el.tagName === tag || el.tagName === other);
}

/** Applies (or removes) a highlight on the current selection. */
export function applyHighlight(range: Range, color: string): void {
  if (range.collapsed) return;
  const isMark = (el: HTMLElement) => el.tagName === 'MARK';
  const existing = closestInEditor(range.commonAncestorContainer, isMark);
  if (existing) {
    if (color === 'none' || hasClassPrefix(existing, HIGHLIGHT_CLASS_PREFIX + color)) unwrap(existing);
    else setClassWithPrefix(existing, HIGHLIGHT_CLASS_PREFIX, color);
    return;
  }
  if (color === 'none') return;
  const mark = document.createElement('mark');
  mark.classList.add('cdx-marker', HIGHLIGHT_CLASS_PREFIX + color);
  wrapRange(range, mark, isMark);
}

/** Toggles underline on the current selection. */
export function toggleUnderline(range: Range): void {
  if (range.collapsed) return;
  const isU = (el: HTMLElement) => el.tagName === 'U';
  const existing = closestInEditor(range.commonAncestorContainer, isU);
  if (existing) {
    unwrap(existing);
    return;
  }
  wrapRange(range, document.createElement('u'), isU);
}

/** Toggles strikethrough on the current selection. */
export function toggleStrike(range: Range): void {
  if (range.collapsed) return;
  const isS = (el: HTMLElement) => el.tagName === 'S';
  const existing = closestInEditor(range.commonAncestorContainer, isS);
  if (existing) {
    unwrap(existing);
    return;
  }
  wrapRange(range, document.createElement('s'), isS);
}

function makeButton(html: string, title: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('ce-inline-tool');
  button.innerHTML = html;
  button.title = title;
  return button;
}

abstract class BaseInlineTool {
  static get isInline() { return true; }
  protected button: HTMLButtonElement | null = null;
  protected abstract icon: string;
  protected abstract label: string;
  protected abstract activeSelector: (el: HTMLElement) => boolean;

  render(): HTMLElement {
    this.button = makeButton(this.icon, this.label);
    return this.button;
  }

  abstract surround(range: Range | null): void;

  checkState(selection: Selection): boolean {
    const node = selection.anchorNode;
    const active = !!closestInEditor(node, this.activeSelector);
    this.button?.classList.toggle('ce-inline-tool--active', active);
    return active;
  }
}

export class UnderlineInlineTool extends BaseInlineTool {
  static get title() { return 'Underline'; }
  static get sanitize() { return { u: {} }; }
  protected icon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M7 4v7a5 5 0 0 0 10 0V4"/><line x1="5" y1="20" x2="19" y2="20"/></svg>';
  protected label = 'Underline (Ctrl+U)';
  protected activeSelector = (el: HTMLElement) => el.tagName === 'U';
  surround(range: Range | null): void { if (range) toggleUnderline(range); }
}

export class StrikeInlineTool extends BaseInlineTool {
  static get title() { return 'Strikethrough'; }
  static get sanitize() { return { s: {} }; }
  protected icon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M16 6a4 4 0 0 0-4-2c-2.5 0-4 1.4-4 3.2 0 1.3.8 2.2 2.2 2.8"/><path d="M8 18a4 4 0 0 0 4 2c2.5 0 4-1.4 4-3.3 0-.6-.1-1.1-.4-1.7"/><line x1="4" y1="12" x2="20" y2="12"/></svg>';
  protected label = 'Strikethrough';
  protected activeSelector = (el: HTMLElement) => el.tagName === 'S';
  surround(range: Range | null): void { if (range) toggleStrike(range); }
}

export class HighlightInlineTool extends BaseInlineTool {
  static get title() { return 'Highlight'; }
  static get sanitize() { return { mark: { class: true } }; }
  protected icon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>';
  protected label = 'Highlight';
  protected activeSelector = (el: HTMLElement) => el.tagName === 'MARK';
  surround(range: Range | null): void { if (range) applyHighlight(range, formatState.highlight); }
}

export class TextColorInlineTool extends BaseInlineTool {
  static get title() { return 'Text colour'; }
  static get sanitize() { return { span: { class: true } }; }
  protected icon = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16 12 4l6 12"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="4" y1="21" x2="20" y2="21" stroke="#dc2626" stroke-width="3"/></svg>';
  protected label = 'Text colour (pick colours in the top toolbar)';
  protected activeSelector = (el: HTMLElement) => el.tagName === 'SPAN' && hasClassPrefix(el, TEXT_COLOR_CLASS_PREFIX);
  surround(range: Range | null): void { if (range) applyTextColor(range, formatState.textColor); }
}

export class SuperscriptInlineTool extends BaseInlineTool {
  static get title() { return 'Superscript'; }
  static get sanitize() { return { sup: {} }; }
  protected icon = '<b style="font-size:13px">x<sup style="font-size:9px">2</sup></b>';
  protected label = 'Superscript';
  protected activeSelector = (el: HTMLElement) => el.tagName === 'SUP';
  surround(range: Range | null): void { if (range) toggleScript(range, 'SUP'); }
}

export class SubscriptInlineTool extends BaseInlineTool {
  static get title() { return 'Subscript'; }
  static get sanitize() { return { sub: {} }; }
  protected icon = '<b style="font-size:13px">x<sub style="font-size:9px">2</sub></b>';
  protected label = 'Subscript';
  protected activeSelector = (el: HTMLElement) => el.tagName === 'SUB';
  surround(range: Range | null): void { if (range) toggleScript(range, 'SUB'); }
}

export type Alignment = 'left' | 'center' | 'right' | 'justify';
const ALIGNABLE_TOOLS = ['paragraph', 'header', 'list'];
export const ALIGN_WRAPPER_ATTR = 'data-ed-align';

/**
 * Block tune that stores text alignment as `tunes.alignment.alignment`.
 * The value lives on the wrapper element so the top toolbar can change it
 * directly without re-rendering the block.
 */
export class AlignmentTune {
  static get isTune() { return true; }

  private api: any;
  private block: any;
  private wrapper: HTMLElement | null = null;
  private alignment: Alignment;

  constructor({ api, data, block }: any) {
    this.api = api;
    this.block = block;
    this.alignment = (data?.alignment as Alignment) || 'left';
  }

  private get isAlignable(): boolean {
    return ALIGNABLE_TOOLS.includes(this.block?.name);
  }

  wrap(blockContent: HTMLElement): HTMLElement {
    this.wrapper = document.createElement('div');
    this.wrapper.setAttribute(ALIGN_WRAPPER_ATTR, this.alignment);
    this.wrapper.appendChild(blockContent);
    setWrapperAlignment(this.wrapper, this.alignment);
    return this.wrapper;
  }

  render(): any {
    if (!this.isAlignable) return [];
    const items: { value: Alignment; title: string; icon: string }[] = [
      { value: 'left', title: 'Align left', icon: alignIcon('left') },
      { value: 'center', title: 'Align centre', icon: alignIcon('center') },
      { value: 'right', title: 'Align right', icon: alignIcon('right') },
      { value: 'justify', title: 'Justify', icon: alignIcon('justify') },
    ];
    return items.map((item) => ({
      icon: item.icon,
      title: item.title,
      isActive: () => this.currentAlignment() === item.value,
      closeOnActivate: true,
      onActivate: () => {
        if (this.wrapper) setWrapperAlignment(this.wrapper, item.value);
      },
    }));
  }

  private currentAlignment(): Alignment {
    return (this.wrapper?.getAttribute(ALIGN_WRAPPER_ATTR) as Alignment) || this.alignment;
  }

  save(): { alignment: Alignment } {
    return { alignment: this.currentAlignment() };
  }
}

export function setWrapperAlignment(wrapper: HTMLElement, alignment: Alignment): void {
  wrapper.setAttribute(ALIGN_WRAPPER_ATTR, alignment);
  wrapper.style.textAlign = alignment;
}

export function alignIcon(kind: Alignment): string {
  const lines: Record<Alignment, string> = {
    left: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="18" y2="18"/>',
    center: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="7" y1="12" x2="17" y2="12"/><line x1="5" y1="18" x2="19" y2="18"/>',
    right: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="10" y1="12" x2="20" y2="12"/><line x1="6" y1="18" x2="20" y2="18"/>',
    justify: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>',
  };
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">${lines[kind]}</svg>`;
}

/** Bootstrap class for a saved block's alignment, for the renderers that build HTML from blocks. */
export function alignmentClass(block: any): string {
  const value = block?.tunes?.alignment?.alignment;
  switch (value) {
    case 'center': return 'text-center';
    case 'right': return 'text-end';
    case 'justify': return 'ed-text-justify';
    default: return '';
  }
}
