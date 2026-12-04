import { Injectable, signal } from '@angular/core';

/**
 * Shared state for the learner workspace sidebar.
 * - sidebarOpen: off-canvas sidebar on small screens
 * - collapsed:   desktop sidebar hidden (used by the lesson player so the
 *                lesson steps panel gets the room; an arrow brings it back)
 */
@Injectable({ providedIn: 'root' })
export class LearnerShellService {
  readonly sidebarOpen = signal(false);
  readonly collapsed = signal(false);
  /** True while a page (the lesson player) supports hiding the desktop sidebar. */
  readonly collapsible = signal(false);

  /** Called by the lesson player when it opens/closes. */
  enterFocusMode() {
    this.collapsible.set(true);
    this.collapsed.set(true);
  }

  exitFocusMode() {
    this.collapsible.set(false);
    this.collapsed.set(false);
  }

  open() {
    this.sidebarOpen.set(true);
  }

  close() {
    this.sidebarOpen.set(false);
  }

  toggle() {
    this.sidebarOpen.update(v => !v);
  }

  collapse() {
    this.collapsed.set(true);
  }

  expand() {
    this.collapsed.set(false);
  }
}
