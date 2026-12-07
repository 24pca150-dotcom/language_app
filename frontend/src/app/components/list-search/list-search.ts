import { Component, input, model } from '@angular/core';

/**
 * Search box used above the admin list pages (Courses, Levels, Mapping, Chapters, Contents).
 * Bind with [(query)]; the page filters its own list.
 */
@Component({
  selector: 'app-list-search',
  standalone: true,
  template: `
    <div class="list-search">
      <i class="bi bi-search list-search-icon"></i>
      <input type="search" class="form-control list-search-input" [placeholder]="placeholder()"
        [value]="query()" (input)="query.set($any($event.target).value)" (keydown.escape)="query.set('')"
        [attr.aria-label]="placeholder()">
      @if (query()) {
        <button type="button" class="list-search-clear" (click)="query.set('')" title="Clear search" aria-label="Clear search">
          <i class="bi bi-x-circle-fill"></i>
        </button>
      }
      @if (query() && total() !== null) {
        <span class="list-search-count">{{ shown() }} / {{ total() }}</span>
      }
    </div>
  `,
  styles: [`
    :host { display: block; flex: 1 1 320px; max-width: 460px; }
    .list-search { position: relative; display: flex; align-items: center; }
    .list-search-icon { position: absolute; left: 14px; color: #94a3b8; pointer-events: none; }
    .list-search-input {
      height: 44px; padding-left: 40px; padding-right: 92px;
      border: 1px solid #e2e8f0; border-radius: 12px; background: #fff;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .list-search-input:focus { border-color: #93c5fd; box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15); }
    .list-search-input::-webkit-search-cancel-button { display: none; }
    .list-search-clear {
      position: absolute; right: 10px; border: none; background: transparent; color: #94a3b8; padding: 2px 4px;
    }
    .list-search-clear:hover { color: #475569; }
    .list-search-count {
      position: absolute; right: 36px; font-size: 0.75rem; font-weight: 600; color: #64748b;
      background: #f1f5f9; border-radius: 999px; padding: 2px 8px;
    }
  `],
})
export class ListSearch {
  query = model('');
  placeholder = input('Search...');
  /** Optional counts shown while searching, e.g. "3 / 12". */
  shown = input<number>(0);
  total = input<number | null>(null);
}

/** Case-insensitive match of the query against any of the given fields. */
export function matchesSearch(query: string, ...fields: (string | number | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => f !== null && f !== undefined && String(f).toLowerCase().includes(q));
}
