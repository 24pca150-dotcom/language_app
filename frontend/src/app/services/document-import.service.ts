import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ContentService } from './content';

/** Editor.js block as stored in contents.text_content. */
export interface EditorBlock {
  type: string;
  data: any;
  tunes?: any;
}

/** One logical line of an uploaded document, used by the question parser. */
export interface DocLine {
  text: string;
  /** True when the run was bold/underlined/highlighted in Word (used to spot marked answers). */
  marked?: boolean;
}

/** A document flattened for question parsing: paragraphs as lines, tables as rows of cell text. */
export interface DocSegment {
  kind: 'line' | 'table';
  line?: DocLine;
  rows?: string[][];
}

const INLINE_TAGS_KEPT = ['B', 'STRONG', 'I', 'EM', 'U', 'S', 'A', 'MARK', 'BR'];

/**
 * Reads Word, PDF, Excel and CSV files in the browser.
 * The heavy libraries (mammoth, pdf.js, read-excel-file) load on first use only.
 */
@Injectable({ providedIn: 'root' })
export class DocumentImportService {
  private contentService = inject(ContentService);

  // ---------- Word -> lesson blocks (Option C) ----------

  /** Converts a .docx file into Editor.js blocks. Embedded images are uploaded to the server. */
  async docxToBlocks(file: File): Promise<{ blocks: EditorBlock[]; warnings: string[] }> {
    const html = await this.docxToHtml(file);
    const container = document.createElement('div');
    container.innerHTML = html.html;

    const blocks: EditorBlock[] = [];
    for (const node of Array.from(container.children) as HTMLElement[]) {
      await this.nodeToBlocks(node, blocks);
    }
    return { blocks, warnings: html.warnings };
  }

  private async docxToHtml(file: File): Promise<{ html: string; warnings: string[] }> {
    const mammoth: any = await import('mammoth');
    const lib = mammoth.default ?? mammoth;
    const arrayBuffer = await file.arrayBuffer();
    const result = await lib.convertToHtml(
      { arrayBuffer },
      {
        styleMap: [
          "p[style-name='Title'] => h1:fresh",
          "p[style-name='Subtitle'] => h2:fresh",
          'u => u',
          'strike => s',
          'highlight => mark',
        ],
      }
    );
    const warnings = (result.messages || [])
      .filter((m: any) => m.type === 'warning')
      .map((m: any) => m.message as string);
    return { html: result.value as string, warnings };
  }

  private async nodeToBlocks(node: HTMLElement, blocks: EditorBlock[]): Promise<void> {
    const tag = node.tagName;

    if (/^H[1-6]$/.test(tag)) {
      const text = this.cleanInline(node);
      if (text) blocks.push({ type: 'header', data: { text, level: Math.min(Number(tag[1]), 4) } });
      return;
    }

    if (tag === 'UL' || tag === 'OL') {
      const items = this.listItems(node);
      if (items.length) {
        blocks.push({
          type: 'list',
          data: { style: tag === 'OL' ? 'ordered' : 'unordered', meta: {}, items },
        });
      }
      return;
    }

    if (tag === 'TABLE') {
      const rows = Array.from(node.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.querySelectorAll('th,td')).map((cell) => this.cleanInline(cell as HTMLElement))
      ).filter((row) => row.some((c) => c.trim() !== ''));
      if (rows.length) {
        const withHeadings = !!node.querySelector('thead, th');
        const width = Math.max(...rows.map((r) => r.length));
        const content = rows.map((r) => [...r, ...Array(width - r.length).fill('')]);
        blocks.push({ type: 'table', data: { withHeadings, content } });
      }
      return;
    }

    // Paragraph: images inside become their own blocks, in order.
    const images = Array.from(node.querySelectorAll('img'));
    for (const img of images) {
      const url = await this.uploadDataUriImage(img.getAttribute('src') || '');
      if (url) blocks.push({ type: 'image', data: { file: { url }, caption: img.getAttribute('alt') || '', withBorder: false, stretched: false, withBackground: false } });
      img.remove();
    }

    const text = this.cleanInline(node);
    if (text.replace(/<br\s*\/?>/g, '').trim()) {
      blocks.push({ type: 'paragraph', data: { text } });
    }
  }

  private listItems(list: HTMLElement): any[] {
    return (Array.from(list.children) as HTMLElement[])
      .filter((li) => li.tagName === 'LI')
      .map((li) => {
        const nested = li.querySelector(':scope > ul, :scope > ol') as HTMLElement | null;
        const copy = li.cloneNode(true) as HTMLElement;
        copy.querySelectorAll(':scope > ul, :scope > ol').forEach((n) => n.remove());
        return {
          content: this.cleanInline(copy),
          meta: {},
          items: nested ? this.listItems(nested) : [],
        };
      });
  }

  /** Keeps only the inline formatting the editor supports; everything else becomes plain text. */
  private cleanInline(el: HTMLElement): string {
    const walk = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        return this.escape(node.textContent || '');
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const e = node as HTMLElement;
      const inner = Array.from(e.childNodes).map(walk).join('');
      if (!INLINE_TAGS_KEPT.includes(e.tagName)) return inner;
      switch (e.tagName) {
        case 'BR': return '<br>';
        case 'STRONG': case 'B': return inner ? `<b>${inner}</b>` : '';
        case 'EM': case 'I': return inner ? `<i>${inner}</i>` : '';
        case 'U': return inner ? `<u>${inner}</u>` : '';
        case 'S': return inner ? `<s>${inner}</s>` : '';
        case 'MARK': return inner ? `<mark class="cdx-marker ed-hl-yellow">${inner}</mark>` : '';
        case 'A': {
          const href = e.getAttribute('href') || '';
          return /^https?:\/\//i.test(href) ? `<a href="${this.escape(href)}">${inner}</a>` : inner;
        }
        default: return inner;
      }
    };
    return walk(el).trim();
  }

  private escape(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  private async uploadDataUriImage(src: string): Promise<string | null> {
    const match = /^data:(image\/[\w.+-]+);base64,(.*)$/.exec(src);
    if (!match) return /^https?:\/\//.test(src) ? src : null;
    try {
      const mime = match[1];
      const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
      const ext = (mime.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*$/, '');
      const file = new File([bytes], `word-image-${Date.now()}.${ext}`, { type: mime });
      const res: any = await firstValueFrom(this.contentService.uploadFile(file));
      return res?.url || res?.file?.url || null;
    } catch {
      return null;
    }
  }

  // ---------- Files -> segments for the question parser (Phase 1 & 2) ----------

  /** Word file as lines + tables. Bold/underlined/highlighted runs are flagged so marked answers survive. */
  async docxToSegments(file: File): Promise<DocSegment[]> {
    const { html } = await this.docxToHtml(file);
    const container = document.createElement('div');
    container.innerHTML = html;
    const segments: DocSegment[] = [];

    const pushLine = (el: HTMLElement) => {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      const markedText = Array.from(el.querySelectorAll('strong,b,u,mark'))
        .map((m) => (m.textContent || '').trim()).join(' ').trim();
      const marked = !!markedText && this.normalise(markedText).length >= this.normalise(text).replace(/^[a-d1-4][).:-]\s*/i, '').length * 0.6;
      segments.push({ kind: 'line', line: { text, marked } });
    };

    const visit = (el: HTMLElement) => {
      if (el.tagName === 'TABLE') {
        const rows = Array.from(el.querySelectorAll('tr')).map((tr) =>
          Array.from(tr.querySelectorAll('th,td')).map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim())
        ).filter((r) => r.some((c) => c));
        if (rows.length) segments.push({ kind: 'table', rows });
      } else if (el.tagName === 'UL' || el.tagName === 'OL') {
        let n = 0;
        (Array.from(el.children) as HTMLElement[]).forEach((li) => {
          n++;
          const copy = li.cloneNode(true) as HTMLElement;
          // Keep the numbering Word showed, so "1. ..." style questions still parse.
          if (el.tagName === 'OL' && !/^\s*(\d+|[a-d])[).]/i.test(copy.textContent || '')) {
            copy.insertBefore(document.createTextNode(`${n}. `), copy.firstChild);
          }
          pushLine(copy);
        });
      } else {
        pushLine(el);
      }
    };
    (Array.from(container.children) as HTMLElement[]).forEach(visit);
    return segments;
  }

  /** Plain text of a Word file, tables written as "a | b" rows (sent to the AI importer). */
  async docxToPlainText(file: File): Promise<string> {
    const segments = await this.docxToSegments(file);
    return this.segmentsToText(segments);
  }

  segmentsToText(segments: DocSegment[]): string {
    return segments.map((s) => {
      if (s.kind === 'table') return (s.rows || []).map((r) => `| ${r.join(' | ')} |`).join('\n');
      return s.line!.marked ? `${s.line!.text} (marked)` : s.line!.text;
    }).join('\n');
  }

  /** Text of a text-based PDF, one segment per line. Scanned PDFs return no text (use AI import). */
  async pdfToSegments(file: File): Promise<DocSegment[]> {
    const pdfjs: any = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const segments: DocSegment[] = [];

    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      // Group text items into lines by their y position.
      const lines = new Map<number, { x: number; str: string }[]>();
      for (const item of content.items as any[]) {
        if (!item.str || !item.str.trim()) continue;
        const y = Math.round(item.transform[5] / 3) * 3;
        if (!lines.has(y)) lines.set(y, []);
        lines.get(y)!.push({ x: item.transform[4], str: item.str });
      }
      Array.from(lines.entries())
        .sort((a, b) => b[0] - a[0])
        .forEach(([, parts]) => {
          const sorted = parts.sort((a, b) => a.x - b.x);
          // Wide horizontal gaps usually mean table columns: keep them as " | ".
          let text = '';
          let lastEnd = -1;
          for (const part of sorted) {
            if (lastEnd >= 0 && part.x - lastEnd > 40) text += ' | ';
            else if (text && !text.endsWith(' ')) text += ' ';
            text += part.str.trim();
            lastEnd = part.x + part.str.length * 5;
          }
          const clean = text.replace(/\s+/g, ' ').trim();
          if (clean) segments.push({ kind: 'line', line: { text: clean } });
        });
    }
    return segments;
  }

  /** First sheet of an .xlsx file as rows of strings. */
  async xlsxToRows(file: File): Promise<string[][]> {
    const { readSheet } = await import('read-excel-file/browser');
    const rows = await readSheet(file);
    return (rows as any[][]).map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c).trim())));
  }

  /** CSV text as rows of strings (quoted fields supported). */
  csvToRows(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === ',') { row.push(cell.trim()); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell.trim()); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows.filter((r) => r.some((c) => c));
  }

  private normalise(text: string): string {
    return text.toLowerCase().replace(/\s+/g, ' ').trim();
  }
}
