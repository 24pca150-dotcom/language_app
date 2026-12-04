import { Component, ElementRef, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

interface AnnouncementItem {
  id: number;
  title: string;
  message: string;
  created_at: string;
}

interface LiveClassItem {
  id: number;
  title: string;
  instructor_name?: string;
  meeting_link: string;
  start_time: string;
  status: 'scheduled' | 'live' | 'completed' | 'cancelled';
}

const SEEN_KEY = 'lx_notifications_seen_at';
const REFRESH_MS = 2 * 60 * 1000;

/**
 * Top-right bell for learners: live / upcoming classes and announcements.
 * The red count shows live classes plus announcements posted since the
 * learner last opened the panel.
 */
@Component({
  selector: 'app-notification-bell',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './notification-bell.html',
  styleUrls: ['./notification-bell.css']
})
export class NotificationBellComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private host = inject(ElementRef<HTMLElement>);
  private timer: ReturnType<typeof setInterval> | null = null;

  open = signal(false);
  loading = signal(false);
  announcements = signal<AnnouncementItem[]>([]);
  liveClasses = signal<LiveClassItem[]>([]);
  seenAt = signal<number>(Number(localStorage.getItem(SEEN_KEY)) || 0);

  isNew = (a: AnnouncementItem) => new Date(a.created_at).getTime() > this.seenAt();

  unreadCount = computed(() => {
    const live = this.liveClasses().filter(c => c.status === 'live').length;
    const fresh = this.announcements().filter(a => this.isNew(a)).length;
    return live + fresh;
  });

  ngOnInit() {
    this.load();
    this.timer = setInterval(() => this.load(), REFRESH_MS);
  }

  ngOnDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  load() {
    this.loading.set(true);
    forkJoin({
      announcements: this.http.get<AnnouncementItem[]>(`${environment.apiUrl}/announcements`).pipe(catchError(() => of([]))),
      live: this.http.get<LiveClassItem[]>(`${environment.apiUrl}/live-classes/upcoming`).pipe(catchError(() => of([]))),
    }).subscribe(({ announcements, live }) => {
      const sorted = [...(announcements || [])].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      this.announcements.set(sorted.slice(0, 8));
      this.liveClasses.set((live || []).filter(c => c.status !== 'completed' && c.status !== 'cancelled').slice(0, 5));
      this.loading.set(false);
    });
  }

  toggle() {
    const next = !this.open();
    this.open.set(next);
    if (next) {
      this.load();
    } else {
      this.markSeen();
    }
  }

  close() {
    if (this.open()) {
      this.open.set(false);
      this.markSeen();
    }
  }

  /** Announcements stay highlighted while the panel is open, then count as read. */
  private markSeen() {
    const now = Date.now();
    localStorage.setItem(SEEN_KEY, String(now));
    this.seenAt.set(now);
  }

  join(item: LiveClassItem) {
    if (item.meeting_link) window.open(item.meeting_link, '_blank', 'noopener');
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.close();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.close();
  }
}
