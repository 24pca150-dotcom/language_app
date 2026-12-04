import { Component, Input, Output, EventEmitter, signal, computed, OnChanges, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';

import { CourseStructure } from '../../models/course-structure.model';

@Component({
  selector: 'app-kids-dashboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './kids-dashboard.html',
  styleUrls: ['./kids-dashboard.css']
})
export class KidsDashboard implements OnChanges {
  private router = inject(Router);

  /** Opens the Activities page for one completed chapter. */
  openChapterActivities(chapterId: number, event?: Event) {
    event?.stopPropagation();
    const courseId = this.structure?.id;
    if (courseId) this.router.navigate(['/learn/games', courseId, chapterId]);
  }

  /** Opens the Activities page for this course (chapter list). */
  openCourseActivities(event?: Event) {
    event?.stopPropagation();
    const courseId = this.structure?.id;
    if (courseId) this.router.navigate(['/learn/games', courseId]);
  }

  @Input() structure: CourseStructure | null = null;
  @Input() currentView: string = 'levels';
  @Input() activeLevelId: number | null = null;
  @Input() activeChapterId: number | null = null;
  @Input() completedLevels: number[] = [];
  @Input() completedChapters: number[] = [];

  @Output() selectLevel = new EventEmitter<number>();
  @Output() selectChapterNode = new EventEmitter<number>();
  @Output() backToLevels = new EventEmitter<void>();
  @Output() backToCourses = new EventEmitter<void>();

  structureSignal = signal<CourseStructure | null>(null);
  activeLevelIdSignal = signal<number | null>(null);
  completedChaptersSignal = signal<number[]>([]);

  ngOnChanges(changes: SimpleChanges) {
    if (changes['structure']) {
      this.structureSignal.set(this.structure);
    }
    if (changes['activeLevelId']) {
      this.activeLevelIdSignal.set(this.activeLevelId);
    }
    if (changes['completedChapters']) {
      this.completedChaptersSignal.set(this.completedChapters || []);
    }
  }

  /** Completed chapters within a level, for the level list. */
  levelCompletedCount(level: any): number {
    return (level?.chapters || []).filter((c: any) => this.isChapterCompleted(c.id)).length;
  }

  levelPercent(level: any): number {
    const total = level?.chapters?.length || 0;
    return total ? Math.round((this.levelCompletedCount(level) / total) * 100) : 0;
  }

  selectedLevel = computed(() => {
    const struct = this.structureSignal();
    const levId = this.activeLevelIdSignal();
    if (!struct || !levId) return null;
    return struct.levels.find((l: any) => l.id === levId) || null;
  });

  completedChaptersCount = computed(() => {
    const level = this.selectedLevel();
    if (!level) return 0;
    return level.chapters.filter((c: any) => this.isChapterCompleted(c.id)).length;
  });

  // Always give 3 stars for a fully completed chapter
  getChapterStars(chapterId: number): number {
    if (!this.isChapterCompleted(chapterId)) return 0;
    return 3; // Full completion = full 3 stars
  }

  isLevelUnlocked(levelId: number): boolean {
    return true;
  }

  // Calculate which chapter should be the glowing "active" one (the next to play)
  currentPlayableChapterId = computed(() => {
    const level = this.selectedLevel();
    if (!level) return null;

    // Find first uncompleted chapter
    const uncompleted = level.chapters.find((c: any) => !this.isChapterCompleted(c.id));
    if (uncompleted) return uncompleted.id;

    // If all completed, return the last chapter
    return level.chapters.length > 0 ? level.chapters[level.chapters.length - 1].id : null;
  });

  isChapterUnlocked(chapterId: number): boolean {
    return true;
  }

  isChapterCompleted(chapterId: number): boolean {
    return this.completedChaptersSignal().includes(chapterId);
  }

  onLevelClick(id: number) {
    if (this.isLevelUnlocked(id)) {
      this.selectLevel.emit(id);
    }
  }

  onChapterClick(id: number) {
    if (this.isChapterUnlocked(id)) {
      this.selectChapterNode.emit(id);
    }
  }

  onBackToLevels() {
    this.backToLevels.emit();
  }

  onBackToCourses() {
    this.backToCourses.emit();
  }

  getLevelIcon(name: string): string {
    const lower = (name || '').toLowerCase();
    if (lower.includes('writing') || lower.includes('write')) return 'bi-pencil-fill';
    if (lower.includes('listening') || lower.includes('listen')) return 'bi-headphones';
    if (lower.includes('reading') || lower.includes('read')) return 'bi-book-half';
    if (lower.includes('speaking') || lower.includes('speak')) return 'bi-mic-fill';
    if (lower.includes('grammar') || lower.includes('vocab')) return 'bi-spellcheck';
    if (lower.includes('interactive') || lower.includes('test') || lower.includes('demo')) return 'bi-controller';
    return 'bi-journal-richtext';
  }

  getLevelGradient(name: string): string {
    const lower = (name || '').toLowerCase();
    if (lower.includes('writing') || lower.includes('write')) return 'linear-gradient(to bottom, #f59e0b, #d97706) !important';
    if (lower.includes('listening') || lower.includes('listen')) return 'linear-gradient(to bottom, #06b6d4, #0891b2) !important';
    if (lower.includes('reading') || lower.includes('read')) return 'linear-gradient(to bottom, #3b82f6, #1d4ed8) !important';
    if (lower.includes('speaking') || lower.includes('speak')) return 'linear-gradient(to bottom, #8b5cf6, #6d28d9) !important';
    if (lower.includes('grammar') || lower.includes('vocab')) return 'linear-gradient(to bottom, #10b981, #059669) !important';
    if (lower.includes('interactive') || lower.includes('test') || lower.includes('demo')) return 'linear-gradient(to bottom, #ec4899, #be185d) !important';
    return 'linear-gradient(to bottom, #4caf50, #2e7d32) !important';
  }

  getLevelBorder(name: string): string {
    const lower = (name || '').toLowerCase();
    if (lower.includes('writing') || lower.includes('write')) return '#b45309 !important';
    if (lower.includes('listening') || lower.includes('listen')) return '#0e7490 !important';
    if (lower.includes('reading') || lower.includes('read')) return '#1e40af !important';
    if (lower.includes('speaking') || lower.includes('speak')) return '#5b21b6 !important';
    if (lower.includes('gerund') || lower.includes('grammar') || lower.includes('vocab')) return '#047857 !important';
    if (lower.includes('interactive') || lower.includes('test') || lower.includes('demo')) return '#9d174d !important';
    return '#1b5e20 !important';
  }

  scrollLevels(track: HTMLElement, delta: number) {
    if (track) {
      track.scrollBy({ left: delta, behavior: 'smooth' });
    }
  }
}
