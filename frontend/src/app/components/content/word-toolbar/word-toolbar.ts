import { Component, ElementRef, HostListener, OnDestroy, OnInit, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type EditorJS from '@editorjs/editorjs';
import { firstValueFrom } from 'rxjs';
import {
  ALIGN_WRAPPER_ATTR,
  Alignment,
  FONT_CLASS_PREFIX,
  FONT_FAMILIES,
  FONT_SIZES,
  HIGHLIGHT_COLORS,
  SIZE_CLASS_PREFIX,
  TEXT_COLORS,
  applyHighlight,
  applySpanClass,
  changeCase,
  currentSpanValue,
  toggleScript,
  applyTextColor,
  formatState,
  setWrapperAlignment,
  toggleStrike,
  toggleUnderline,
} from '../../../editor-plugins/format-tools';
import { ContentService } from '../../../services/content';
import { NotificationService } from '../../../services/notification.service';

type Menu = 'style' | 'font' | 'size' | 'case' | 'color' | 'highlight' | 'insert' | null;

/**
 * Word-style ribbon above the lesson editor. Every button keeps the text
 * selection (mousedown is cancelled) and acts on the block the caret is in.
 */
@Component({
  selector: 'app-word-toolbar',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './word-toolbar.html',
  styleUrls: ['./word-toolbar.css'],
})
export class WordToolbar implements OnInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private contentService = inject(ContentService);
  private notificationService = inject(NotificationService);

  /** Returns the live Editor.js instance (it is re-created when the form opens). */
  editor = input.required<() => EditorJS | null>();
  /** CSS selector of the editor holder, used to make sure a selection is inside the editor. */
  holderId = input<string>('editorjs');

  importWord = output<File>();
  importQuestions = output<void>();

  readonly textColors = TEXT_COLORS;
  readonly highlightColors = HIGHLIGHT_COLORS;
  readonly styles = [
    { level: 0, label: 'Normal text' },
    { level: 1, label: 'Heading 1' },
    { level: 2, label: 'Heading 2' },
    { level: 3, label: 'Heading 3' },
    { level: 4, label: 'Heading 4' },
  ];
  readonly fonts = FONT_FAMILIES;
  readonly sizes = FONT_SIZES;
  readonly cases: { mode: 'upper' | 'lower' | 'title' | 'sentence'; label: string }[] = [
    { mode: 'sentence', label: 'Sentence case.' },
    { mode: 'lower', label: 'lowercase' },
    { mode: 'upper', label: 'UPPERCASE' },
    { mode: 'title', label: 'Capitalize Each Word' },
  ];
  /** Size the editor shows text at when no size is set (matches the editor paragraph style). */
  private readonly defaultSize = 16;

  openMenu = signal<Menu>(null);
  currentFont = signal<string | null>(null);
  currentSize = signal<number | null>(null);
  sizeInput = signal('');
  currentStyle = signal('Normal text');
  lastColor = signal(TEXT_COLORS.find((c) => c.name === formatState.textColor)!);
  lastHighlight = signal(HIGHLIGHT_COLORS.find((c) => c.name === formatState.highlight)!);
  isBold = signal(false);
  isItalic = signal(false);
  isUnderline = signal(false);
  isUploadingImage = signal(false);

  private onSelectionChange = () => this.refreshState();

  ngOnInit(): void {
    document.addEventListener('selectionchange', this.onSelectionChange);
  }

  ngOnDestroy(): void {
    document.removeEventListener('selectionchange', this.onSelectionChange);
  }

  @HostListener('document:mousedown', ['$event'])
  onDocumentMouseDown(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.openMenu.set(null);
  }

  toggleMenu(menu: Menu): void {
    this.openMenu.update((m) => (m === menu ? null : menu));
  }

  /** Keeps the caret/selection in the editor when a toolbar button is pressed. */
  keepSelection(event: MouseEvent): void {
    event.preventDefault();
  }

  // ---------- inline formatting ----------

  private editorRange(): Range | null {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    const holder = document.getElementById(this.holderId());
    if (!holder || !holder.contains(range.commonAncestorContainer)) return null;
    return range;
  }

  private requireSelection(): Range | null {
    const range = this.editorRange();
    if (!range || range.collapsed) {
      this.notificationService.show('error', 'Select some text in the editor first.');
      return null;
    }
    return range;
  }

  exec(command: 'bold' | 'italic'): void {
    if (!this.requireSelection()) return;
    document.execCommand(command);
    this.refreshState();
  }

  underline(): void {
    const range = this.requireSelection();
    if (range) toggleUnderline(range);
    this.refreshState();
  }

  strike(): void {
    const range = this.requireSelection();
    if (range) toggleStrike(range);
  }

  applyColor(name: string): void {
    const range = this.requireSelection();
    this.openMenu.set(null);
    if (!range) return;
    applyTextColor(range, name);
    if (name !== 'default') {
      formatState.textColor = name;
      this.lastColor.set(TEXT_COLORS.find((c) => c.name === name)!);
    }
  }

  applyHighlight(name: string): void {
    const range = this.requireSelection();
    this.openMenu.set(null);
    if (!range) return;
    applyHighlight(range, name);
    if (name !== 'none') {
      formatState.highlight = name;
      this.lastHighlight.set(HIGHLIGHT_COLORS.find((c) => c.name === name)!);
    }
  }

  /**
   * Range for font/size changes: the selection, or the whole current block when
   * nothing is selected (so "click in a paragraph, pick Times New Roman" works).
   */
  private rangeOrBlock(): Range | null {
    const range = this.editorRange();
    if (range && !range.collapsed) return range;
    const block = this.currentBlock()?.block;
    const editable = block?.holder?.querySelector('[contenteditable="true"]') as HTMLElement | null;
    if (!editable || !editable.textContent?.trim()) {
      this.notificationService.show('error', 'Select some text (or click inside a paragraph) first.');
      return null;
    }
    const whole = document.createRange();
    whole.selectNodeContents(editable);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(whole);
    return whole;
  }

  fontLabel(): string {
    const name = this.currentFont();
    return this.fonts.find((f) => f.name === name)?.label || 'Default font';
  }

  fontCss(name: string): string {
    return this.fonts.find((f) => f.name === name)?.css || 'inherit';
  }

  applyFont(name: string | null): void {
    this.openMenu.set(null);
    const range = this.rangeOrBlock();
    if (!range) return;
    applySpanClass(range, FONT_CLASS_PREFIX, name);
    this.currentFont.set(name);
  }

  applySize(size: number | null): void {
    this.openMenu.set(null);
    const range = this.rangeOrBlock();
    if (!range) return;
    applySpanClass(range, SIZE_CLASS_PREFIX, size === null ? null : String(size));
    this.currentSize.set(size);
    this.sizeInput.set(size ? String(size) : '');
  }

  private savedRange: Range | null = null;

  /** Typing in the size box moves focus out of the editor, so remember the selection first. */
  rememberSelection(): void {
    this.savedRange = this.editorRange()?.cloneRange() ?? null;
  }

  /** Size typed in the box: snapped to the nearest size the lesson styles support. */
  applyTypedSize(value: string): void {
    const n = parseInt(value, 10);
    if (isNaN(n)) return;
    if (this.savedRange) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(this.savedRange);
      this.savedRange = null;
    }
    const nearest = this.sizes.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
    this.applySize(nearest);
  }

  stepSize(direction: 1 | -1): void {
    const current = this.currentSize() ?? this.defaultSize;
    const next = direction > 0
      ? this.sizes.find((s) => s > current) ?? this.sizes[this.sizes.length - 1]
      : [...this.sizes].reverse().find((s) => s < current) ?? this.sizes[0];
    this.applySize(next);
  }

  changeCase(mode: 'upper' | 'lower' | 'title' | 'sentence'): void {
    this.openMenu.set(null);
    const range = this.requireSelection();
    if (range) changeCase(range, mode);
  }

  script(tag: 'SUP' | 'SUB'): void {
    const range = this.requireSelection();
    if (range) toggleScript(range, tag);
  }

  insertLink(): void {
    const range = this.requireSelection();
    if (!range) return;
    const saved = range.cloneRange();
    const url = window.prompt('Link address (https://...)', 'https://');
    if (!url || !/^https?:\/\/\S+$/i.test(url.trim())) return;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(saved);
    document.execCommand('createLink', false, url.trim());
  }

  removeLink(): void {
    if (!this.requireSelection()) return;
    document.execCommand('unlink');
  }

  clearFormatting(): void {
    const range = this.requireSelection();
    if (!range) return;
    const text = range.toString();
    range.deleteContents();
    range.insertNode(document.createTextNode(text));
  }

  // ---------- block-level actions ----------

  private currentBlock(): { editor: EditorJS; index: number; block: any } | null {
    const editor = this.editor()();
    if (!editor) return null;
    const index = editor.blocks.getCurrentBlockIndex();
    const block = index >= 0 ? editor.blocks.getBlockByIndex(index) : undefined;
    return { editor, index, block };
  }

  async setStyle(level: number): Promise<void> {
    this.openMenu.set(null);
    const ctx = this.currentBlock();
    if (!ctx) return;
    const { editor, index, block } = ctx;
    try {
      if (!block) {
        editor.blocks.insert(level ? 'header' : 'paragraph', level ? { text: '', level } : { text: '' }, undefined, editor.blocks.getBlocksCount(), true);
      } else if (level === 0) {
        if (block.name === 'header') await editor.blocks.convert(block.id, 'paragraph');
      } else if (block.name === 'header') {
        const saved: any = await block.save();
        await editor.blocks.update(block.id, { ...(saved?.data || {}), level });
      } else if (block.name === 'paragraph') {
        await editor.blocks.convert(block.id, 'header', { level });
      } else {
        editor.blocks.insert('header', { text: '', level }, undefined, index + 1, true);
      }
      editor.caret.setToBlock(index, 'end');
    } catch {
      this.notificationService.show('error', 'This block cannot be changed to a heading.');
    }
    this.refreshState();
  }

  async makeList(style: 'ordered' | 'unordered'): Promise<void> {
    const ctx = this.currentBlock();
    if (!ctx) return;
    const { editor, index, block } = ctx;
    try {
      if (block?.name === 'list') {
        const saved: any = await block.save();
        await editor.blocks.update(block.id, { ...(saved?.data || {}), style });
      } else if (block && (block.name === 'paragraph' || block.name === 'header')) {
        await editor.blocks.convert(block.id, 'list', { style });
      } else {
        editor.blocks.insert('list', { style, meta: {}, items: [{ content: '', meta: {}, items: [] }] }, undefined, index + 1, true);
      }
    } catch {
      editor.blocks.insert('list', { style, meta: {}, items: [{ content: '', meta: {}, items: [] }] }, undefined, index + 1, true);
    }
    this.currentStyle.set('List');
  }

  align(value: Alignment): void {
    const ctx = this.currentBlock();
    const holder: HTMLElement | undefined = ctx?.block?.holder;
    const wrapper = holder?.querySelector(`[${ALIGN_WRAPPER_ATTR}]`) as HTMLElement | null;
    if (!wrapper || !['paragraph', 'header', 'list'].includes(ctx!.block.name)) {
      this.notificationService.show('error', 'Click inside a paragraph, heading or list to align it.');
      return;
    }
    setWrapperAlignment(wrapper, value);
  }

  private insertIndex(): number {
    const editor = this.editor()();
    if (!editor) return 0;
    const index = editor.blocks.getCurrentBlockIndex();
    return index >= 0 ? index + 1 : editor.blocks.getBlocksCount();
  }

  insertTable(): void {
    this.openMenu.set(null);
    const editor = this.editor()();
    editor?.blocks.insert('table', { withHeadings: true, content: [['', ''], ['', ''], ['', '']] }, undefined, this.insertIndex(), true);
  }

  insertActivity(): void {
    this.openMenu.set(null);
    const editor = this.editor()();
    editor?.blocks.insert('activity', {}, undefined, this.insertIndex(), true);
  }

  async onImageChosen(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    this.openMenu.set(null);
    if (!file) return;
    const editor = this.editor()();
    if (!editor) return;
    const index = this.insertIndex();
    this.isUploadingImage.set(true);
    try {
      const res: any = await firstValueFrom(this.contentService.uploadFile(file));
      const url = res?.url || res?.file?.url;
      if (!url) throw new Error('no url');
      editor.blocks.insert('image', { file: { url }, caption: '', withBorder: false, stretched: false, withBackground: false }, undefined, index, true);
    } catch {
      this.notificationService.show('error', 'Image upload failed.');
    } finally {
      this.isUploadingImage.set(false);
    }
  }

  onWordChosen(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (file) this.importWord.emit(file);
  }

  // ---------- state of the buttons ----------

  private refreshState(): void {
    if (!this.editorRange()) return;
    try {
      this.isBold.set(document.queryCommandState('bold'));
      this.isItalic.set(document.queryCommandState('italic'));
    } catch { /* queryCommandState can throw in some browsers */ }
    const node = window.getSelection()?.anchorNode;
    let el: Node | null | undefined = node;
    let underline = false;
    while (el && el.nodeType !== Node.DOCUMENT_NODE) {
      if ((el as HTMLElement).tagName === 'U') { underline = true; break; }
      if ((el as HTMLElement).classList?.contains('ce-block')) break;
      el = el.parentNode;
    }
    this.isUnderline.set(underline);
    this.currentFont.set(currentSpanValue(node ?? null, FONT_CLASS_PREFIX));
    const size = currentSpanValue(node ?? null, SIZE_CLASS_PREFIX);
    this.currentSize.set(size ? Number(size) : null);
    this.sizeInput.set(size ?? '');

    const ctx = this.currentBlock();
    const block = ctx?.block;
    if (block?.name === 'header') {
      const level = Number(block.holder?.querySelector('h1,h2,h3,h4,h5,h6')?.tagName?.[1] || 2);
      this.currentStyle.set(`Heading ${level}`);
    } else if (block?.name === 'list') {
      this.currentStyle.set('List');
    } else if (block?.name === 'paragraph') {
      this.currentStyle.set('Normal text');
    }
  }
}
