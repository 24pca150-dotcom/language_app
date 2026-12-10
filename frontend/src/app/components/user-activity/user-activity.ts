import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { forkJoin, of, Observable } from 'rxjs';
import { switchMap, map, catchError } from 'rxjs/operators';

import { environment } from '../../../environments/environment';
import { ActivityRenderer } from '../activity-engine/activity-renderer/activity-renderer';
import { isEmptyGame } from '../activity-engine/shared/game-data';
import { AudioService } from '../../services/audio.service';
import { AuthService } from '../../services/auth';

export interface ExtractedActivityItem {
  id: string | number;
  contentId: number;
  contentTitle: string;
  chapterId: number;
  chapterName: string;
  courseId: number;
  courseName: string;
  title: string;
  type: string;
  typeName: string;
  data: any;
  difficulty?: string;
  groupKey: string; // the activity this question or card belongs to
  groupTitle: string;
}

@Component({
  selector: 'app-user-activity',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, ActivityRenderer],
  templateUrl: './user-activity.html',
  styleUrls: ['./user-activity.css']
})
export class UserActivity implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private location = inject(Location);
  private audioService = inject(AudioService);
  private authService = inject(AuthService);

  // User state
  userId = signal<number>(1);
  userName = signal<string>('Learner');

  // 3-Stage Navigation State: courses -> chapters -> player (User Request: Like Practice)
  stage = signal<'courses' | 'chapters' | 'activities' | 'player'>('courses');
  isLoadingStructure = signal<boolean>(false);

  // Courses & Hierarchy state
  courses = signal<any[]>([]);
  selectedCourseId = signal<number | null>(null);
  courseStructure = signal<any | null>(null);
  selectedChapterId = signal<number | null>(null);

  selectedCourse = computed(() => {
    const cid = this.selectedCourseId();
    return this.courses().find(c => c.id === cid) || null;
  });

  selectedChapter = computed(() => {
    const chid = this.selectedChapterId();
    return this.availableChapters().find(ch => ch.id === chid) || null;
  });

  // Activities state
  allActivities = signal<ExtractedActivityItem[]>([]);
  isLoading = signal<boolean>(true);
  searchQuery = signal<string>('');
  selectedTypeFilter = signal<string>('all');
  selectedGroupKey = signal<string | null>(null);
  viewMode = signal<'play' | 'catalog'>('play');

  // Play Mode State
  currentPlayIndex = signal<number>(0);
  hearts = signal<number>(5);
  /** XP awarded by the server for the finished set (null while saving) */
  xpEarned = signal<number | null>(null);
  /** Indexes of questions answered correctly in the current set */
  correctAnswers = signal<Set<number>>(new Set());
  isAnswered = signal<boolean>(false);
  feedbackState = signal<'correct' | 'incorrect' | null>(null);
  showSuccessSplash = signal<boolean>(false);
  showFailureSplash = signal<boolean>(false);
  isSessionFinished = signal<boolean>(false);
  activityRenderKey = signal<number>(1);

  // Navigation sidebar sliding state
  isNavSidebarOpen = signal<boolean>(false);

  // Available chapters in currently selected course
  availableChapters = computed(() => {
    const structure = this.courseStructure();
    if (!structure || !structure.levels) return [];
    const chaps: Array<{ id: number; name: string; levelName: string; count: number }> = [];
    structure.levels.forEach((lvl: any) => {
      (lvl.chapters || []).forEach((ch: any) => {
        chaps.push({
          id: ch.id,
          name: ch.name,
          levelName: lvl.name,
          count: (ch.contents || []).length
        });
      });
    });

    return chaps;
  });

  // Filtered activities based on search and type filter
  filteredActivities = computed(() => {
    let list = this.allActivities();
    const filter = this.selectedTypeFilter();
    const query = this.searchQuery().toLowerCase().trim();

    if (filter !== 'all') {
      list = list.filter(a => a.type === filter);
    }

    const groupKey = this.selectedGroupKey();
    if (groupKey) {
      list = list.filter(a => a.groupKey === groupKey);
    }

    if (query) {
      list = list.filter(a =>
        a.title.toLowerCase().includes(query) ||
        a.chapterName.toLowerCase().includes(query) ||
        a.contentTitle.toLowerCase().includes(query) ||
        a.typeName.toLowerCase().includes(query)
      );
    }

    return list;
  });

  // Current active activity in Play mode
  currentActivity = computed<ExtractedActivityItem | null>(() => {
    const list = this.filteredActivities();
    const idx = this.currentPlayIndex();
    if (list.length > 0 && idx >= 0 && idx < list.length) {
      return list[idx];
    }
    return null;
  });

  // Arcade games (Fish Catcher, Frog Jump, ...) get the full-height player with only a corner back button
  private static readonly ARCADE_TYPES = new Set([
    'carracer', 'wordninja', 'flappyword', 'spacedefender', 'balloonpop',
    'fishcatcher', 'fishing', 'frogjump', 'whackword',
  ]);
  isGameMode = computed(() => {
    if (this.stage() !== 'player' || this.isSessionFinished()) return false;
    const act = this.currentActivity();
    const type = String(act?.data?.type || act?.type || '').toLowerCase().replace(/[^a-z]/g, '');
    return UserActivity.ARCADE_TYPES.has(type);
  });

  // Distinct activity types present in current set
  availableActivityTypes = computed(() => {
    const types = new Set<string>();
    this.allActivities().forEach(a => types.add(a.type));
    return Array.from(types);
  });

  // One card per activity added to the chapter, however many questions it holds
  chapterActivityGroups = computed(() => {
    const groups = new Map<string, { key: string; title: string; type: string; typeName: string; count: number }>();
    this.allActivities().forEach(activity => {
      const group = groups.get(activity.groupKey);
      if (group) {
        group.count++;
      } else {
        groups.set(activity.groupKey, {
          key: activity.groupKey,
          title: activity.groupTitle,
          type: activity.type,
          typeName: activity.typeName,
          count: 1
        });
      }
    });
    return Array.from(groups.values());
  });

  ngOnInit(): void {
    const user = this.authService.getUser();
    if (user) {
      this.userId.set(user.id);
      this.userName.set(user.name || user.username || 'Learner');
    }

    // Subscribe to route parameters
    this.route.params.subscribe(params => {
      const cid = params['courseId'] ? +params['courseId'] : null;
      const chid = params['chapterId'] ? +params['chapterId'] : null;

      this.loadCourses(cid, chid);
    });
  }

  ngOnDestroy(): void {
    this.audioService.stopAll();
  }

  toggleNavSidebar(): void {
    this.isNavSidebarOpen.update(v => !v);
  }

  closeNavSidebar(): void {
    this.isNavSidebarOpen.set(false);
  }

  goBack(): void {
    if (this.stage() === 'player') {
      this.selectedGroupKey.set(null);
      this.currentPlayIndex.set(0);
      this.isAnswered.set(false);
      this.feedbackState.set(null);
      this.isSessionFinished.set(false);
      this.stage.set('activities');
    } else if (this.stage() === 'activities') {
      this.stage.set('chapters');
      if (this.selectedCourseId()) {
        this.location.replaceState(`/learn/games/${this.selectedCourseId()}`);
      }
    } else if (this.stage() === 'chapters') {
      this.stage.set('courses');
      this.location.replaceState('/learn/games');
    } else {
      this.router.navigate(['/learn/dashboard']);
    }
  }

  // ⚡ Static in-memory cache for instant zero-latency loading
  private static cachedCourses: any[] = [];
  private static cachedPlayerStructures = new Map<number, any>();

  loadCourses(targetCourseId: number | null, targetChapterId: number | null): void {
    if (UserActivity.cachedCourses.length > 0) {
      this.courses.set(UserActivity.cachedCourses);
      this.isLoading.set(false);
      if (targetCourseId && targetChapterId) {
        this.pickCourse(targetCourseId, false, targetChapterId);
      } else if (targetCourseId) {
        this.pickCourse(targetCourseId, false);
      } else {
        this.stage.set('courses');
      }
    } else {
      this.isLoading.set(true);
    }

    this.http.get<any[]>(`${environment.apiUrl}/courses`).subscribe({
      next: (courses) => {
        const activeCourses = (courses || []).filter(c => c.is_active !== false);
        UserActivity.cachedCourses = activeCourses;
        this.courses.set(activeCourses);
        this.isLoading.set(false);

        if (UserActivity.cachedCourses.length === activeCourses.length) {
          if (targetCourseId && targetChapterId) {
            this.pickCourse(targetCourseId, false, targetChapterId);
          } else if (targetCourseId) {
            this.pickCourse(targetCourseId, false);
          } else {
            this.stage.set('courses');
          }
        }
      },
      error: (err) => {
        console.error('Failed to load courses:', err);
        this.isLoading.set(false);
      }
    });
  }

  pickCourse(courseId: number, updateUrl: boolean = true, targetChapterId: number | null = null): void {
    const doPick = () => {
      this.selectedCourseId.set(courseId);

      if (targetChapterId) {
        this.stage.set('activities');
      } else {
        this.stage.set('chapters');
        if (updateUrl) {
          this.location.replaceState(`/learn/games/${courseId}`);
        }
      }

      if (UserActivity.cachedPlayerStructures.has(courseId)) {
        const cached = UserActivity.cachedPlayerStructures.get(courseId);
        this.courseStructure.set(cached);
        this.isLoadingStructure.set(false);
        if (targetChapterId) {
          this.pickChapter(targetChapterId, false);
        }
      } else {
        this.isLoadingStructure.set(true);
      }

      this.http.get<any>(`${environment.apiUrl}/courses/${courseId}/player-structure`).subscribe({
        next: (structure) => {
          UserActivity.cachedPlayerStructures.set(courseId, structure);
          this.courseStructure.set(structure);
          this.isLoadingStructure.set(false);

          if (targetChapterId && !this.selectedChapterId()) {
            this.pickChapter(targetChapterId, false);
          }
        },
        error: (err) => {
          console.error('Failed to load course player structure:', err);
          this.isLoadingStructure.set(false);
        }
      });
    };

    doPick();
  }

  pickChapter(chapterId: number, updateUrl: boolean = true): void {
    const doPick = () => {
      this.selectedChapterId.set(chapterId);
      this.stage.set('activities');
      if (updateUrl && this.selectedCourseId()) {
        this.location.replaceState(`/learn/games/${this.selectedCourseId()}/${chapterId}`);
      }
      this.selectChapter(chapterId);
    };

    doPick();
  }

  pickActivity(groupKey: string): void {
    this.selectedGroupKey.set(groupKey);
    this.currentPlayIndex.set(0);
    this.isAnswered.set(false);
    this.feedbackState.set(null);
    this.activityRenderKey.update(k => k + 1);
    this.isSessionFinished.set(false);
    this.hearts.set(5);
    this.resetSessionScore();
    this.stage.set('player');
  }

  selectChapter(chapterId: number, keepSelectedActivity: boolean = false): void {
    this.selectedChapterId.set(chapterId);
    if (!keepSelectedActivity) {
      this.selectedGroupKey.set(null);
    }
    this.isLoading.set(true);
    this.currentPlayIndex.set(0);
    this.isAnswered.set(false);
    this.feedbackState.set(null);
    this.isSessionFinished.set(false);
    this.resetSessionScore();

    // Fetch full chapter details including contents and their text_content
    this.http.get<any>(`${environment.apiUrl}/chapters/${chapterId}`).pipe(
      switchMap(chapterData => {
        const contents = (chapterData.contents || [])
          .filter((c: any) => c.is_active !== false)
          .sort((a: any, b: any) => (a.sort_order || 0) - (b.sort_order || 0));

        return this.resolveActivityReferences(contents).pipe(
          map(resolvedContents => ({
            chapter: chapterData,
            contents: resolvedContents
          }))
        );
      })
    ).subscribe({
      next: (result) => {
        const course = this.courses().find(c => c.id === this.selectedCourseId());
        const extracted = this.extractActivitiesFromContents(
          result.contents,
          { id: result.chapter.id, name: result.chapter.name },
          { id: course?.id || 1, name: course?.name || 'Course' }
        );

        this.allActivities.set(extracted);
        this.isLoading.set(false);
      },
      error: (err) => {
        console.error('Failed to load chapter contents for activities:', err);
        this.isLoading.set(false);
      }
    });
  }

  resolveActivityReferences(contents: any[]): Observable<any[]> {
    const referencePositions: Array<{ contentIdx: number, blockIdx: number, refId: number }> = [];
    const uniqueIds = new Set<number>();

    contents.forEach((content, contentIdx) => {
      if (content.text_content) {
        const trimmed = content.text_content.trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            const parsed = JSON.parse(trimmed);
            const blocks = parsed.blocks || [];
            blocks.forEach((block: any, blockIdx: number) => {
              if (block.type === 'activity' && block.data && block.data.type === 'activity_reference') {
                const refId = block.data.activityReferenceId;
                if (refId) {
                  referencePositions.push({ contentIdx, blockIdx, refId });
                  uniqueIds.add(refId);
                }
              }
            });
          } catch (e) { }
        }
      }
    });

    if (uniqueIds.size === 0) {
      return of(contents);
    }

    const idsArray = Array.from(uniqueIds);
    return this.http.get<any[]>(`${environment.apiUrl}/activities`, { params: { ids: idsArray.join(',') } }).pipe(
      map(activities => {
        const activityMap = new Map<number, any>();
        activities.forEach(act => {
          activityMap.set(act.id, act);
        });

        referencePositions.forEach(pos => {
          const act = activityMap.get(pos.refId);
          if (!act) return;
          const content = contents[pos.contentIdx];
          if (!content.text_content) return;
          try {
            const parsed = JSON.parse(content.text_content);
            const block = parsed.blocks[pos.blockIdx];
            const realData = typeof act.data_json === 'string' ? JSON.parse(act.data_json) : act.data_json;

            block.data = {
              ...realData,
              type: act.type,
              title: act.title,
              activityReferenceId: pos.refId
            };
            content.text_content = JSON.stringify(parsed);
          } catch (e) { }
        });
        return contents;
      }),
      catchError(err => {
        console.error('Failed to resolve activity references', err);
        return of(contents);
      })
    );
  }

  extractActivitiesFromContents(
    contents: any[],
    chapterInfo: { id: number; name: string },
    courseInfo: { id: number; name: string }
  ): ExtractedActivityItem[] {
    const list: ExtractedActivityItem[] = [];
    const addedActivityIds = new Set<number>();

    contents.forEach(content => {
      if (!content.text_content) return;
      const trimmed = content.text_content.trim();
      if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return;

      try {
        const data = JSON.parse(trimmed);
        const blocks = data.blocks || [];

        blocks.forEach((block: any, idx: number) => {
          if (block.type === 'activity' && block.data) {
            let actType = block.data.type || 'mcq';
            if (actType === 'cloud_match') actType = 'match';

            // Still a reference here means the activity no longer exists
            if (actType === 'activity_reference') return;
            // Nor is there anything to play in a game without questions
            if (isEmptyGame(actType.replace(/-/g, '_'), block.data)) return;

            // The same activity linked twice in a chapter is one game
            const activityId: number | undefined = block.data.activityReferenceId;
            if (activityId && addedActivityIds.has(activityId)) return;
            if (activityId) addedActivityIds.add(activityId);

            let humanType = actType.split('-').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
            if (actType === 'mcq') humanType = 'Multiple Choice';
            if (actType === 'fill-blanks') humanType = 'Fill in the Blanks';
            if (actType === 'match') humanType = 'Match It';

            const stepTitle = block.data.title || `${content.title || content.name} - ${humanType} ${idx + 1}`;
            // One card per activity TYPE (Multiple Choice, Match It, Fill in the Blanks...):
            // opening a card plays every question of that type in the chapter with Next/Next.
            let typeKey = actType.replace(/-/g, '_');
            if (typeKey === 'multiple_choice') typeKey = 'mcq';
            if (typeKey === 'cloud_match') typeKey = 'match';
            if (typeKey === 'mcq') humanType = 'Multiple Choice';
            else if (typeKey === 'match') humanType = 'Match It';
            else if (typeKey === 'fill_blanks') humanType = 'Fill in the Blanks';
            else {
              humanType = typeKey.split('_').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
            }
            const groupKey = `type_${typeKey}`;
            const blockData = (block.data && typeof block.data === 'object') ? { ...block.data } : {};

            // 🎯 Handle question pools: if MCQ has a questions pool of > 1 item, pick 5 random questions and create 5 separate steps
            if ((actType === 'mcq' || actType === 'multiple_choice') && Array.isArray(blockData.questions) && blockData.questions.length > 1) {
              const selectedQs = this.pickRandom(blockData.questions, 5);
              selectedQs.forEach((q: any, qIdx: number) => {
                list.push({
                  id: `${content.id}_${idx}_q${qIdx}_${Date.now()}`,
                  groupKey,
                  groupTitle: humanType,
                  contentId: content.id,
                  contentTitle: content.title || content.name,
                  chapterId: chapterInfo.id,
                  chapterName: chapterInfo.name,
                  courseId: courseInfo.id,
                  courseName: courseInfo.name,
                  title: `${stepTitle} (Q${qIdx + 1}/${selectedQs.length})`,
                  type: 'mcq',
                  typeName: humanType,
                  data: {
                    ...blockData,
                    ...q,
                    type: 'mcq',
                    title: `${stepTitle} (Q${qIdx + 1}/${selectedQs.length})`
                  },
                  difficulty: blockData.difficulty || 'Normal'
                });
              });
              return;
            }

            // 🎯 Handle Fill in the blanks sentences pool
            if ((actType === 'fill-blanks' || actType === 'fill_blanks') && Array.isArray(blockData.sentences) && blockData.sentences.length > 1) {
              const selectedSentences = this.pickRandom(blockData.sentences, 5);
              selectedSentences.forEach((s: any, sIdx: number) => {
                list.push({
                  id: `${content.id}_${idx}_fb${sIdx}_${Date.now()}`,
                  groupKey,
                  groupTitle: humanType,
                  contentId: content.id,
                  contentTitle: content.title || content.name,
                  chapterId: chapterInfo.id,
                  chapterName: chapterInfo.name,
                  courseId: courseInfo.id,
                  courseName: courseInfo.name,
                  title: `${stepTitle} (Q${sIdx + 1}/${selectedSentences.length})`,
                  type: 'fill-blanks',
                  typeName: humanType,
                  data: {
                    ...blockData,
                    ...s,
                    type: 'fill-blanks',
                    title: `${stepTitle} (Q${sIdx + 1}/${selectedSentences.length})`
                  },
                  difficulty: blockData.difficulty || 'Normal'
                });
              });
              return;
            }

            // 🎯 Handle Flashcard pool
            if (actType === 'flashcard' && Array.isArray(blockData.cards) && blockData.cards.length > 1) {
              const selectedCards = this.pickRandom(blockData.cards, 5);
              selectedCards.forEach((c: any, cIdx: number) => {
                list.push({
                  id: `${content.id}_${idx}_fc${cIdx}_${Date.now()}`,
                  groupKey,
                  groupTitle: humanType,
                  contentId: content.id,
                  contentTitle: content.title || content.name,
                  chapterId: chapterInfo.id,
                  chapterName: chapterInfo.name,
                  courseId: courseInfo.id,
                  courseName: courseInfo.name,
                  title: `${stepTitle} (Card ${cIdx + 1}/${selectedCards.length})`,
                  type: 'flashcard',
                  typeName: humanType,
                  data: {
                    ...blockData,
                    ...c,
                    type: 'flashcard',
                    title: `${stepTitle} (Card ${cIdx + 1}/${selectedCards.length})`
                  },
                  difficulty: blockData.difficulty || 'Normal'
                });
              });
              return;
            }

            // Randomize and slice sub-items for single-instance activities
            const activityPayload = { ...blockData, type: blockData.type || actType, title: stepTitle };
            if (Array.isArray(activityPayload.pairs) && activityPayload.pairs.length > 5) {
              activityPayload.pairs = this.pickRandom(activityPayload.pairs, 5);
            }
            if (Array.isArray(activityPayload.rounds) && activityPayload.rounds.length > 5) {
              activityPayload.rounds = this.pickRandom(activityPayload.rounds, 5);
            }
            if (Array.isArray(activityPayload.gates) && activityPayload.gates.length > 5) {
              activityPayload.gates = this.pickRandom(activityPayload.gates, 5);
            }
            if (Array.isArray(activityPayload.correctWords) && activityPayload.correctWords.length > 10) {
              activityPayload.correctWords = this.pickRandom(activityPayload.correctWords, 10);
            }
            if (Array.isArray(activityPayload.wrongWords) && activityPayload.wrongWords.length > 10) {
              activityPayload.wrongWords = this.pickRandom(activityPayload.wrongWords, 10);
            }

            list.push({
              id: `${content.id}_${idx}_${Date.now()}`,
              groupKey,
              groupTitle: humanType,
              contentId: content.id,
              contentTitle: content.title || content.name,
              chapterId: chapterInfo.id,
              chapterName: chapterInfo.name,
              courseId: courseInfo.id,
              courseName: courseInfo.name,
              title: stepTitle,
              type: actType,
              typeName: humanType,
              data: activityPayload,
              difficulty: block.data.difficulty || 'Normal'
            });
          }
        });
      } catch (e) {
        console.error('Error parsing text_content blocks for activities:', e);
      }
    });

    return list;
  }

  shuffleArray<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  pickRandom<T>(arr: T[], count: number): T[] {
    if (!arr || arr.length === 0) return [];
    return this.shuffleArray(arr).slice(0, count);
  }

  setTypeFilter(type: string): void {
    this.selectedTypeFilter.set(type);
    this.currentPlayIndex.set(0);
    this.isAnswered.set(false);
    this.feedbackState.set(null);
    this.activityRenderKey.update(k => k + 1);
  }

  startActivityAt(index: number): void {
    this.currentPlayIndex.set(index);
    this.viewMode.set('play');
    this.isAnswered.set(false);
    this.feedbackState.set(null);
    this.activityRenderKey.update(k => k + 1);
  }

  onActivityAnswered(event: any): void {
    // A lost game can still carry points, so the score only counts when isCorrect is absent
    const isCorrect = !!(event?.isCorrect ?? (event?.score > 0));
    this.isAnswered.set(true);

    if (isCorrect) {
      this.feedbackState.set('correct');
      const answeredIndex = this.currentPlayIndex();
      this.correctAnswers.update(set => new Set(set).add(answeredIndex));

      const isLastQuestion = (this.currentPlayIndex() + 1 >= this.filteredActivities().length);

      if (isLastQuestion) {
        // 🌟 Only at the very last when finished correctly: Cartoon says "Super!"
        this.showSuccessSplash.set(true);
        this.audioService.playSuccess("Super!");
        setTimeout(() => {
          this.showSuccessSplash.set(false);
        }, 1800);
      } else {
        // Intermediate question: cheerful success chime without interrupting popup speech
        this.audioService.playSuccessSoundOnly();
      }

    } else {
      this.feedbackState.set('incorrect');
      this.showFailureSplash.set(true);
      this.audioService.playError("Wrong!");
      this.hearts.update(h => Math.max(0, h - 1));

      setTimeout(() => {
        this.showFailureSplash.set(false);
      }, 1600);
    }
  }

  nextActivity(): void {
    const total = this.filteredActivities().length;
    if (this.currentPlayIndex() + 1 < total) {
      this.currentPlayIndex.update(i => i + 1);
      this.isAnswered.set(false);
      this.feedbackState.set(null);
      this.activityRenderKey.update(k => k + 1);
    } else {
      this.finishSession();
    }
  }

  prevActivity(): void {
    if (this.currentPlayIndex() > 0) {
      this.currentPlayIndex.update(i => i - 1);
      this.isAnswered.set(false);
      this.feedbackState.set(null);
      this.activityRenderKey.update(k => k + 1);
    }
  }

  retryCurrentActivity(): void {
    this.isAnswered.set(false);
    this.feedbackState.set(null);
    this.activityRenderKey.update(k => k + 1);
    if (this.hearts() === 0) {
      this.hearts.set(5);
    }
  }

  finishSession(): void {
    this.isSessionFinished.set(true);
    this.audioService.playSuccess();
    this.recordSessionResult();
  }

  /** Saves the real result of this set (correct answers out of total) to the learner's progress. */
  private recordSessionResult(): void {
    const total = this.filteredActivities().length;
    const correct = this.correctAnswers().size;
    const first = this.filteredActivities()[0];
    this.xpEarned.set(null);
    if (!first || total === 0) return;

    this.http.post<any>(`${environment.apiUrl}/dashboard/record-activity`, {
      activity_type: this.toActivityType(first.type),
      score: Math.round((correct / total) * 100),
      total: 100,
      count: Math.max(1, correct)
    }).subscribe({
      next: (res) => this.xpEarned.set(res?.xp_earned ?? 0),
      error: (err) => {
        console.warn('Could not record activity progress:', err);
        this.xpEarned.set(0);
      }
    });
  }

  /** Normalises an activity type (e.g. 'fill-blanks', 'cloud_match') to the server's slug. */
  private toActivityType(type: string | undefined): string {
    let t = (type || 'custom').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    if (t === 'multiple_choice') t = 'mcq';
    if (t === 'cloud_match') t = 'match';
    return t;
  }

  private resetSessionScore(): void {
    this.correctAnswers.set(new Set());
    this.xpEarned.set(null);
  }

  restartSession(): void {
    const cid = this.selectedChapterId();
    if (cid) {
      this.selectChapter(cid, true);
    } else {
      this.currentPlayIndex.set(0);
      this.isSessionFinished.set(false);
      this.isAnswered.set(false);
      this.feedbackState.set(null);
      this.hearts.set(5);
      this.resetSessionScore();
      this.activityRenderKey.update(k => k + 1);
    }
  }

  goToReadingLesson(): void {
    const cid = this.selectedCourseId();
    if (cid) {
      this.router.navigate(['/learn', cid]);
    } else {
      this.router.navigate(['/learn/courses']);
    }
  }

  getTypeIcon(type: string): string {
    switch (type) {
      case 'mcq': return 'bi-check2-circle';
      case 'fill-blanks': return 'bi-pencil-square';
      case 'match': return 'bi-puzzle-fill';
      case 'flashcard': return 'bi-card-text';
      case 'speaking': return 'bi-mic-fill';
      case 'role-play': return 'bi-chat-dots-fill';
      case 'writing': return 'bi-pen-fill';
      case 'crossword': return 'bi-grid-3x3';
      case 'word-arrange': return 'bi-sort-alpha-down';
      case 'car_racer': return 'bi-speedometer2';
      case 'word_ninja': return 'bi-scissors';
      case 'flappy_word': return 'bi-feather';
      case 'space_defender': return 'bi-rocket-takeoff';
      case 'balloon_pop': return 'bi-balloon-fill';
      case 'fish_catcher': return 'bi-water';
      case 'frog_jump': return 'bi-flower1';
      case 'whack_word': return 'bi-hammer';
      default: return 'bi-lightning-charge-fill';
    }
  }

  getTypeBadgeClass(type: string): string {
    switch (type) {
      case 'mcq': return 'badge-type-mcq';
      case 'fill-blanks': return 'badge-type-blanks';
      case 'match': return 'badge-type-match';
      case 'flashcard': return 'badge-type-flashcard';
      case 'speaking': return 'badge-type-speaking';
      case 'writing': return 'badge-type-writing';
      default: return 'badge-type-default';
    }
  }
}
