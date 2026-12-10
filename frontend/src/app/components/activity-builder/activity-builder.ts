import { Component, signal, computed, inject, ViewChild, ElementRef, effect, untracked } from '@angular/core';
import { isEmptyGame } from '../activity-engine/shared/game-data';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Observable, of, map, switchMap } from 'rxjs';
import { DragDropModule, CdkDragDrop, moveItemInArray, transferArrayItem } from '@angular/cdk/drag-drop';
import { environment } from '../../../environments/environment';
import { ActivityService, Activity } from '../../services/activity.service';
import { NotificationService } from '../../services/notification.service';
import { CourseService, CourseData } from '../../services/course';
import { ContentService, ContentData } from '../../services/content';
import { LevelService, LevelData } from '../../services/level';
import { ActivityBlock } from '../../editor-plugins/activity-block';
import { ActivityRenderer } from '../activity-engine/activity-renderer/activity-renderer';

interface BlockContent {
  id: string;
  type: 'text' | 'audio' | 'image' | 'video' | 'link' | 'button' | 'input';
  content?: string;
  url?: string;
  imageUrl?: string;
  audioUrl?: string;
  isCorrect?: boolean;
}

interface ContainerNode {
  id: string;
  type: 'container';
  display: string;
  contents: BlockContent[];
}

/**
 * Default mobile game cover per activity type (served by the backend from storage/app/public/game-covers).
 * Keep in sync with Activity::defaultCoverFor() in the backend.
 */
const GAME_COVER_FILES: Record<string, string> = {
  car_racer: 'car_racer.jpg',
  word_ninja: 'word_ninja.jpg',
  flappy_word: 'flappy_word.jpg',
  space_defender: 'space_defender.jpg',
  balloon_pop: 'balloon_pop.svg',
  crossword: 'crossword.svg',
  mcq: 'mcq.jpg',
  fill_blanks: 'fill_blanks.svg',
  match: 'match.jpg',
  flashcard: 'flashcard.svg',
  word_arrange: 'word_arrange.jpg',
  speaking: 'speaking.jpg',
  role_play: 'role_play.svg',
  sequencing: 'sequencing.svg',
  parts_of_speech: 'parts_of_speech.jpg',
  mind_map: 'mind_map.svg',
  writing: 'writing.svg',
  custom: 'custom.svg',
};

export function defaultGameCover(type: string): string {
  let key = (type || '').toLowerCase().replace(/-/g, '_');
  // Same aliases as Activity::defaultCoverFor()
  if (key === 'multiple_choice') key = 'mcq';
  if (key === 'cloud_match') key = 'match';
  if (key === 'canvas' || key === 'custom_canvas') key = 'custom';
  const file = GAME_COVER_FILES[key];
  return file ? `${environment.baseUrl}/storage/game-covers/${file}` : '';
}

const isDefaultGameCover = (url: string) => !url || url.includes('/game-covers/');

@Component({
  selector: 'app-activity-builder',
  standalone: true,
  imports: [CommonModule, FormsModule, ActivityRenderer, DragDropModule],
  templateUrl: './activity-builder.html',
  styleUrls: ['./activity-builder.css']
})
export class ActivityBuilder {
  private activityService = inject(ActivityService);
  private notificationService = inject(NotificationService);
  private courseService = inject(CourseService);
  private contentService = inject(ContentService);
  private levelService = inject(LevelService);
  private http = inject(HttpClient);

  // Mapping State
  linkingActivity = signal<Activity | null>(null);
  mappingContents = signal<any[]>([]);
  selectedLinkContentId = signal<number | null>(null);
  
  selectedContentDetail = signal<any | null>(null);
  isLoadingContentDetails = signal(false);
  isLinkingInProgress = signal(false);
  mappedLessonActivities = signal<any[]>([]);

  @ViewChild('standardFormContainer', { static: false }) standardFormContainer!: ElementRef;

  // View State
  isFormVisible = signal(false);
  isSaving = signal(false);
  isPreviewMode = signal(false);
  isTitleManuallyEdited = signal(false);
  viewMode = signal<'grid' | 'list'>('grid');

  // Multi-select / bulk delete
  isSelectMode = signal(false);
  selectedIds = signal<Set<number>>(new Set());
  isBulkDeleting = signal(false);
  isTemplatePickerVisible = signal(false);
  testingActivity = signal<Activity | null>(null);

  // Activity Picker Modal State
  templateFilter = signal<'all' | 'games' | 'core'>('all');
  templateSearch = signal<string>('');

  availableActivityTypes = [
    { type: 'car_racer', title: '3-Lane Highway Racer', category: 'games', icon: 'bi-speedometer2', color: '#d97706', bg: '#fef3c7', tag: '🏎️ Car Game', desc: 'Drive across 3 lanes, steer left/right to pass checkpoint words.' },
    { type: 'word_ninja', title: 'Word Ninja', category: 'games', icon: 'bi-scissors', color: '#059669', bg: '#d1fae5', tag: '⚔️ Slicer Game', desc: 'Slice floating words with blade swipes while dodging distractors.' },
    { type: 'flappy_word', title: 'Flappy Word', category: 'games', icon: 'bi-feather', color: '#0891b2', bg: '#cffafe', tag: '🕊️ Flight Game', desc: 'Flap through skies and glide through correct cloud gates.' },
    { type: 'space_defender', title: 'Space Word Defender', category: 'games', icon: 'bi-rocket-takeoff', color: '#7c3aed', bg: '#ede9fe', tag: '🚀 Galaxy Shooter', desc: 'Shoot target enemy alien ships with laser cannons.' },
    { type: 'balloon_pop', title: 'Balloon Word Pop', category: 'games', icon: 'bi-balloon-fill', color: '#db2777', bg: '#fce7f3', tag: '🎈 Sky Tap Game', desc: 'Tap rising balloons to pop correct vocabulary before they float away.' },
    { type: 'fish_catcher', title: 'Fish Catcher', category: 'games', icon: 'bi-water', color: '#0891b2', bg: '#cffafe', tag: '🎣 Fishing Game', desc: 'Move the boat and cast the hook to catch the fish carrying the correct answer.' },
    { type: 'frog_jump', title: 'Frog Jump', category: 'games', icon: 'bi-flower1', color: '#16a34a', bg: '#dcfce7', tag: '🐸 Lily Pad Game', desc: 'Hop the frog onto the lily pad with the right answer before time runs out.' },
    { type: 'whack_word', title: 'Whack-a-Word', category: 'games', icon: 'bi-hammer', color: '#d97706', bg: '#fef3c7', tag: '🔨 Mole Tap Game', desc: 'Moles pop up holding words — whack the correct one, skip the wrong ones.' },
    { type: 'crossword', title: 'Dynamic Crossword', category: 'games', icon: 'bi-grid-3x3', color: '#dc2626', bg: '#fee2e2', tag: '🧩 Word Puzzle', desc: 'Auto-generating crossword puzzle grid with word clues.' },
    { type: 'mcq', title: 'Multiple Choice (MCQ)', category: 'core', icon: 'bi-question-circle-fill', color: '#2563eb', bg: '#dbeafe', tag: 'Quiz & Audio', desc: 'Audio clip or question with multiple choice options and instant feedback.' },
    { type: 'fill_blanks', title: 'Fill in the Blanks', category: 'core', icon: 'bi-input-cursor-text', color: '#0284c7', bg: '#e0f2fe', tag: 'Dictation & Gap', desc: 'Sentences with missing word blanks for typing or selection.' },
    { type: 'match', title: 'Match It', category: 'core', icon: 'bi-puzzle-fill', color: '#4f46e5', bg: '#e0e7ff', tag: 'Matching Pair', desc: 'Pair words, audio sounds, translations, or pictures.' },
    { type: 'flashcard', title: '3D Vocabulary Flashcard', category: 'core', icon: 'bi-card-text', color: '#059669', bg: '#d1fae5', tag: 'Memory Drill', desc: 'Interactive double-sided flipping cards with pronunciation.' },
    { type: 'word_arrange', title: 'Word Arrangement', category: 'core', icon: 'bi-sort-alpha-down', color: '#d97706', bg: '#fef3c7', tag: 'Syntax & Order', desc: 'Rearrange jumbled words into grammatically correct sentences.' },
    { type: 'speaking', title: 'Speaking (Voice Record)', category: 'core', icon: 'bi-mic-fill', color: '#059669', bg: '#d1fae5', tag: 'Pronunciation', desc: 'Students read sentence into mic; AI analyzes accuracy.' },
    { type: 'role_play', title: 'Role Play Dialogue', category: 'core', icon: 'bi-chat-dots-fill', color: '#0d9488', bg: '#ccfbf1', tag: 'Conversation', desc: 'Turn-based real-world conversation dialogue between 2 characters.' },
    { type: 'sequencing', title: 'Sequencing', category: 'core', icon: 'bi-arrow-down-up', color: '#7c3aed', bg: '#ede9fe', tag: 'Story Order', desc: 'Order paragraphs, events, or steps chronologically.' },
    { type: 'parts_of_speech', title: 'Parts of Speech Tagger', category: 'core', icon: 'bi-tags-fill', color: '#0284c7', bg: '#e0f2fe', tag: 'Grammar', desc: 'Highlight and classify nouns, verbs, adjectives, and adverbs.' },
    { type: 'mind_map', title: 'Mind Mapping Diagram', category: 'core', icon: 'bi-diagram-3-fill', color: '#d97706', bg: '#fef3c7', tag: 'Concept Map', desc: 'Interactive tree/branch graph diagram to organize thoughts.' },
    { type: 'writing', title: 'Story / Essay Writing', category: 'core', icon: 'bi-pencil-square', color: '#e11d48', bg: '#ffe4e6', tag: 'Composition', desc: 'Paragraph writing with sample model answer & word counter.' },
    { type: 'custom', title: 'Custom Canvas Builder', category: 'core', icon: 'bi-palette-fill', color: '#475569', bg: '#f1f5f9', tag: 'Drag & Drop', desc: 'Free-form visual layout builder for containers, media, and text.' }
  ];

  filteredTemplates = computed(() => {
    const query = this.templateSearch().toLowerCase().trim();
    const filter = this.templateFilter();
    return this.availableActivityTypes.filter(act => {
      const matchesFilter = filter === 'all' || act.category === filter;
      const matchesQuery = !query || 
        act.title.toLowerCase().includes(query) || 
        act.tag.toLowerCase().includes(query) || 
        act.desc.toLowerCase().includes(query);
      return matchesFilter && matchesQuery;
    });
  });

  // Search & Filter State
  searchQuery = signal('');
  filterType = signal('all');
  selectedSkillTab = signal<'all' | 'listening' | 'speaking' | 'reading' | 'writing' | 'games'>('all');
  selectedCourseFilter = signal<number | 'all' | null>('all');
  selectedLevelFilter = signal<number | 'all' | null>('all'); // null = not used in any level
  levelsList = signal<LevelData[]>([]);
  selectedStatusFilter = signal<'all' | 'linked' | 'unassigned'>('all');

  // Custom Dropdown Menus State
  isCourseFilterOpen = signal(false);
  isLevelFilterOpen = signal(false);
  isTypeFilterOpen = signal(false);
  isPageSizeOpen = signal(false);

  // Pagination State
  currentPage = signal<number>(1);
  pageSize = signal<number>(12);

  // Data State
  savedActivities = signal<Activity[]>([]);

  /**
   * Skill tab of an activity. Games stay under Games. Otherwise the level the activity is
   * placed in decides (e.g. level "Listening skill" -> Listening); only when it is in no
   * level, or the level name names no skill, the activity type decides.
   */
  getSkillFor(activity: Activity): 'listening' | 'speaking' | 'reading' | 'writing' | 'games' {
    const byType = this.getActivitySkill(activity.type);
    if (byType === 'games') return byType;

    const levels = this.levelsList();
    for (const levelId of activity.level_ids || []) {
      const name = (levels.find(l => l.id === levelId)?.name || '').toLowerCase();
      if (name.includes('listen')) return 'listening';
      if (name.includes('speak')) return 'speaking';
      if (name.includes('read')) return 'reading';
      if (name.includes('writ')) return 'writing';
    }
    return byType;
  }

  // Skill categorization by activity type (fallback)
  getActivitySkill(type: string): 'listening' | 'speaking' | 'reading' | 'writing' | 'games' {
    switch (type) {
      case 'mcq':
      case 'match':
        return 'listening';
      case 'speaking':
      case 'role_play':
        return 'speaking';
      case 'flashcard':
      case 'sequencing':
      case 'mind_map':
        return 'reading';
      case 'writing':
      case 'parts_of_speech':
      case 'word_arrange':
      case 'fill_blanks':
        return 'writing';
      case 'crossword':
      case 'custom':
      case 'car_racer':
      case 'word_ninja':
      case 'flappy_word':
      case 'space_defender':
      case 'balloon_pop':
      case 'fish_catcher':
      case 'frog_jump':
      case 'whack_word':
        return 'games';
      default:
        return 'listening';
    }
  }

  // Dynamic Skill Counts
  skillCounts = computed(() => {
    const all = this.savedActivities();
    const counts = {
      all: all.length,
      listening: 0,
      speaking: 0,
      reading: 0,
      writing: 0,
      games: 0
    };
    for (const act of all) {
      const skill = this.getSkillFor(act);
      if (counts[skill] !== undefined) {
        counts[skill]++;
      }
    }
    return counts;
  });

  // Filtered Activities
  filteredActivities = computed(() => {
    const query = this.searchQuery().toLowerCase().trim();
    const skill = this.selectedSkillTab();
    const type = this.filterType();
    const courseId = this.selectedCourseFilter();
    
    let list = this.savedActivities();
    
    // 1. Skill Tab Filter
    if (skill !== 'all') {
      list = list.filter(act => this.getSkillFor(act) === skill);
    }

    // 2. Type Dropdown Filter
    if (type !== 'all') {
      list = list.filter(act => act.type === type);
    }
    
    // 3. Course Filter
    if (courseId !== 'all') {
      if (courseId === null) {
        list = list.filter(act => !act.course_id);
      } else {
        list = list.filter(act => act.course_id === courseId);
      }
    }

    // 3b. Level Filter
    const levelId = this.selectedLevelFilter();
    if (levelId !== 'all') {
      list = list.filter(act => levelId === null
        ? !(act.level_ids && act.level_ids.length)
        : !!act.level_ids?.includes(levelId));
    }

    // 4. Search Query Filter
    if (query) {
      list = list.filter(act => 
        act.title.toLowerCase().includes(query) ||
        (act.id && act.id.toString().includes(query)) ||
        (act.type && act.type.toLowerCase().includes(query)) ||
        (act.course?.name && act.course.name.toLowerCase().includes(query))
      );
    }
    
    return list;
  });

  // Total Pages
  totalPages = computed(() => {
    const total = this.filteredActivities().length;
    const size = this.pageSize();
    if (size === 0) return 1;
    return Math.ceil(total / size) || 1;
  });

  // Paginated Activities
  paginatedActivities = computed(() => {
    const list = this.filteredActivities();
    const size = this.pageSize();
    if (size === 0) return list;
    const page = this.currentPage();
    const start = (page - 1) * size;
    return list.slice(start, start + size);
  });

  // Display indices
  startIndex = computed(() => {
    if (this.filteredActivities().length === 0) return 0;
    return (this.currentPage() - 1) * this.pageSize() + 1;
  });

  endIndex = computed(() => {
    const total = this.filteredActivities().length;
    const size = this.pageSize();
    if (size === 0) return total;
    return Math.min(this.currentPage() * size, total);
  });

  // Smart Page Numbers for Pagination Bar
  pageNumbers = computed(() => {
    const total = this.totalPages();
    const current = this.currentPage();
    const pages: number[] = [];
    
    if (total <= 7) {
      for (let i = 1; i <= total; i++) pages.push(i);
    } else {
      if (current <= 4) {
        pages.push(1, 2, 3, 4, 5, -1, total);
      } else if (current >= total - 3) {
        pages.push(1, -1, total - 4, total - 3, total - 2, total - 1, total);
      } else {
        pages.push(1, -1, current - 1, current, current + 1, -1, total);
      }
    }
    return pages;
  });

  // Current Activity State
  activityId = signal<number | null>(null);
  activityTitle = signal<string>('');
  activityType = signal<string>('mcq');
  activityCourseId = signal<number | null>(null);

  // Where learners see the activity: Level -> Chapter -> Content of the chosen course
  placementStructure = signal<any | null>(null);
  placementLevelId = signal<number | null>(null);
  placementChapterId = signal<number | null>(null);
  isLoadingPlacement = signal(false);
  placementLevels = computed<any[]>(() => this.placementStructure()?.levels ?? []);
  placementChapters = computed<any[]>(() =>
    this.placementLevels().find(l => l.id === this.placementLevelId())?.chapters ?? []);
  placementContents = computed<any[]>(() =>
    this.placementChapters().find(c => c.id === this.placementChapterId())?.contents ?? []);
  // Learners only see activities inside a lesson, so a chapter's activity goes into its
  // last lesson (contents come sorted by sort_order; the last one is usually the exercises).
  private placementContent = computed<any | null>(() => {
    const contents = this.placementContents();
    return contents.length ? contents[contents.length - 1] : null;
  });
  placementContentId = computed<number | null>(() => this.placementContent()?.id ?? null);
  placementContentName = computed<string>(() => this.placementContent()?.title || this.placementContent()?.name || '');

  activityCoverImage = signal<string>(''); // Background picture of the mobile game card
  isCoverUploading = signal<boolean>(false);
  coursesList = signal<CourseData[]>([]);

  // Custom Builder State
  nodes = signal<ContainerNode[]>([]);
  selectedContainerId = signal<string | null>(null);
  customQuestion = signal<string>('');

  // Standard Engine State
  engineData: any = {};
  activityBlockInstance: any = null;
  
  mockApi = { 
    styles: { block: '', inlineToolButton: '', input: 'form-control', settingsButton: '' },
    blocks: { getCurrentBlockIndex: () => Math.floor(Math.random() * 1000) }
  };

  constructor() {
    effect(() => {
      const type = this.activityType();
      // Reset preview mode when type changes
      this.isPreviewMode.set(false);
      if (this.isFormVisible() && type !== 'custom') {
        setTimeout(() => this.renderEngineForm(), 0);
      }
      
      // Automatically set next title if not manually edited and in creation mode
      if (this.isFormVisible() && !this.activityId() && !this.isTitleManuallyEdited()) {
        this.activityTitle.set(this.generateNextTitle(type));
      }

      // Pick the game type's picture automatically, unless the admin uploaded their own
      if (this.isFormVisible() && isDefaultGameCover(untracked(() => this.activityCoverImage()))) {
        this.activityCoverImage.set(defaultGameCover(type));
      }
    });
  }

  ngOnInit() {
    this.loadActivities();
    this.loadCourses();
    this.loadLevels();
  }

  loadLevels() {
    this.levelService.getAll().subscribe({
      next: (levels) => this.levelsList.set(levels || []),
      error: () => {}
    });
  }

  toggleLevelDropdown(): void {
    this.isLevelFilterOpen.update(v => !v);
    this.isCourseFilterOpen.set(false);
    this.isTypeFilterOpen.set(false);
    this.isPageSizeOpen.set(false);
  }

  setLevelFilterValue(val: number | 'all' | null | undefined): void {
    this.selectedLevelFilter.set(val === undefined ? 'all' : val);
    this.isLevelFilterOpen.set(false);
    this.onFilterChange();
  }

  getLevelFilterLabel(): string {
    const lId = this.selectedLevelFilter();
    if (lId === 'all') return 'All Levels';
    if (lId === null) return 'Not in any Level';
    return this.levelsList().find(l => l.id === lId)?.name || 'All Levels';
  }

  setSkillTab(tab: 'all' | 'listening' | 'speaking' | 'reading' | 'writing' | 'games') {
    this.selectedSkillTab.set(tab);
    this.currentPage.set(1);
  }

  onFilterChange() {
    this.currentPage.set(1);
  }

  setPage(page: number) {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
    }
  }

  clearFilters() {
    this.searchQuery.set('');
    this.filterType.set('all');
    this.selectedSkillTab.set('all');
    this.selectedCourseFilter.set('all');
    this.selectedLevelFilter.set('all');
    this.currentPage.set(1);
  }

  openTemplatePicker() {
    this.templateSearch.set('');
    this.templateFilter.set('all');
    this.isTemplatePickerVisible.set(true);
  }

  closeTemplatePicker() {
    this.isTemplatePickerVisible.set(false);
  }

  selectTemplate(type: string) {
    this.isTemplatePickerVisible.set(false);
    this.showCreateForm(type);
  }

  openTestModal(activity: Activity) {
    this.testingActivity.set(activity);
  }

  closeTestModal() {
    this.testingActivity.set(null);
  }

  getSkillBadgeClass(skill: string): string {
    switch (skill) {
      case 'listening': return 'badge-listening';
      case 'speaking': return 'badge-speaking';
      case 'reading': return 'badge-reading';
      case 'writing': return 'badge-writing';
      case 'games': return 'badge-games';
      default: return 'bg-secondary';
    }
  }

  getSkillIcon(skill: string): string {
    switch (skill) {
      case 'listening': return 'bi-headphones';
      case 'speaking': return 'bi-mic-fill';
      case 'reading': return 'bi-book-half';
      case 'writing': return 'bi-pencil-fill';
      case 'games': return 'bi-controller';
      default: return 'bi-collection';
    }
  }

  loadCourses() {
    this.courseService.getAll().subscribe({
      next: (courses) => this.coursesList.set(courses || []),
      error: () => {}
    });
  }

  toggleCourseDropdown(): void {
    this.isCourseFilterOpen.update(v => !v);
    this.isLevelFilterOpen.set(false);
    this.isTypeFilterOpen.set(false);
    this.isPageSizeOpen.set(false);
  }

  toggleTypeDropdown(): void {
    this.isTypeFilterOpen.update(v => !v);
    this.isLevelFilterOpen.set(false);
    this.isCourseFilterOpen.set(false);
    this.isPageSizeOpen.set(false);
  }

  togglePageSizeDropdown(): void {
    this.isPageSizeOpen.update(v => !v);
    this.isLevelFilterOpen.set(false);
    this.isCourseFilterOpen.set(false);
    this.isTypeFilterOpen.set(false);
  }

  setCourseFilterValue(val: number | 'all' | null | undefined): void {
    this.selectedCourseFilter.set(val === undefined ? 'all' : val);
    this.isCourseFilterOpen.set(false);
    this.onFilterChange();
  }

  setTypeFilterValue(val: string): void {
    this.filterType.set(val);
    this.isTypeFilterOpen.set(false);
    this.onFilterChange();
  }

  setPageSizeValue(val: number): void {
    this.pageSize.set(val);
    this.currentPage.set(1);
    this.isPageSizeOpen.set(false);
  }

  getCourseFilterLabel(): string {
    const cId = this.selectedCourseFilter();
    if (cId === 'all') return 'All Courses';
    if (cId === null) return 'Global / Practice';
    const c = this.coursesList().find(course => course.id === cId);
    return c ? c.name : 'All Courses';
  }

  getTypeFilterLabel(): string {
    const t = this.filterType();
    switch (t) {
      case 'all': return 'All Exercise Types';
      case 'mcq': return 'MCQ / Audio';
      case 'match': return 'Match It';
      case 'speaking': return 'Speaking Test';
      case 'role_play': return 'Role Play';
      case 'flashcard': return '3D Flashcard';
      case 'sequencing': return 'Sequencing';
      case 'mind_map': return 'Mind Map';
      case 'fill_blanks': return 'Fill in the Blanks';
      case 'word_arrange': return 'Word Arrangement';
      case 'parts_of_speech': return 'Parts of Speech';
      case 'writing': return 'Paragraph Writing';
      case 'crossword': return 'Crossword';
      case 'custom': return 'Custom Canvas';
      case 'car_racer': return 'Highway Racer';
      case 'word_ninja': return 'Word Ninja';
      case 'flappy_word': return 'Flappy Word';
      case 'space_defender': return 'Space Defender';
      case 'balloon_pop': return 'Balloon Pop';
      case 'fish_catcher': return 'Fish Catcher';
      case 'frog_jump': return 'Frog Jump';
      case 'whack_word': return 'Whack-a-Word';
      default: return 'All Exercise Types';
    }
  }

  getPageSizeLabel(): string {
    const s = this.pageSize();
    return s === 0 ? 'All' : `${s}`;
  }

  generateNextTitle(type: string): string {
    const list = this.savedActivities();
    const countOfType = list.filter(act => act.type === type).length;
    const nextNum = countOfType + 1;

    const names: { [key: string]: string } = {
      mcq: 'MCQ Question',
      fill_blanks: 'Fill in Blanks',
      flashcard: 'Flashcard',
      match: 'Match It',
      crossword: 'Crossword Puzzle',
      word_arrange: 'Word Arrangement',
      speaking: 'Speaking Test',
      role_play: 'Role Play Dialog',
      sequencing: 'Sequencing Event',
      parts_of_speech: 'Parts of Speech',
      mind_map: 'Mind Map',
      writing: 'Paragraph Writing',
      custom: 'Custom Activity',
      car_racer: 'Highway Racer Challenge',
      word_ninja: 'Word Ninja Mission',
      flappy_word: 'Flappy Word Flight',
      space_defender: 'Space Defender Mission',
      balloon_pop: 'Balloon Word Pop',
      fish_catcher: 'Fish Catcher Challenge',
      frog_jump: 'Frog Jump Challenge',
      whack_word: 'Whack-a-Word Challenge'
    };

    const prefix = names[type] || 'Activity';
    return `${prefix} ${nextNum}`;
  }

  loadActivities() {
    this.activityService.getActivities(undefined, undefined, true).subscribe({
      next: (activities) => this.savedActivities.set(activities),
      error: (err) => console.error('Failed to load activities', err)
    });
  }

  showCreateForm(type: string = 'mcq') {
    this.activityId.set(null);
    this.isTitleManuallyEdited.set(false);
    this.activityType.set(type);
    this.activityCourseId.set(null);
    this.resetPlacement();
    this.activityCoverImage.set('');
    this.activityTitle.set(this.generateNextTitle(type));
    this.nodes.set([]);
    this.customQuestion.set('');
    this.selectedContainerId.set(null);
    this.engineData = { type: type };
    this.activityBlockInstance = null;
    this.isFormVisible.set(true);
  }

  editActivity(activity: Activity) {
    this.activityId.set(activity.id || null);
    this.activityTitle.set(activity.title);
    // Also loads that course's levels, so the activity can be added to another lesson
    this.onActivityCourseChange(activity.course_id || null);
    this.activityCoverImage.set(activity.cover_image || '');
    this.isTitleManuallyEdited.set(true);
    
    const type = activity.type;
    
    if (type === 'custom') {
      if (activity.data_json && activity.data_json.nodes) {
        this.nodes.set(activity.data_json.nodes);
      } else {
        this.nodes.set([]);
      }
      this.customQuestion.set(activity.data_json?.question || '');
      this.activityType.set('custom');
    } else {
      this.engineData = JSON.parse(JSON.stringify(activity.data_json || {}));
      this.engineData.type = type;
      this.activityType.set(type);
    }
    
    this.isFormVisible.set(true);
  }

  cancelForm() {
    this.isFormVisible.set(false);
  }

  deleteActivity(id: number) {
    if (confirm('Are you sure you want to delete this activity?')) {
      this.activityService.deleteActivity(id).subscribe({
        next: () => {
          this.notificationService.show('success', 'Activity deleted');
          this.loadActivities();
        },
        error: () => this.notificationService.show('error', 'Failed to delete activity')
      });
    }
  }

  // ---------- Multi-select / bulk delete ----------
  toggleSelectMode() {
    this.isSelectMode.update(v => !v);
    this.selectedIds.set(new Set());
  }

  isSelected(id: number | undefined): boolean {
    return id != null && this.selectedIds().has(id);
  }

  toggleSelected(id: number | undefined) {
    if (id == null) return;
    const next = new Set(this.selectedIds());
    next.has(id) ? next.delete(id) : next.add(id);
    this.selectedIds.set(next);
  }

  /** True when every activity on the current page is selected. */
  isPageSelected(): boolean {
    const page = this.paginatedActivities();
    return page.length > 0 && page.every(a => this.isSelected(a.id));
  }

  togglePageSelection() {
    const next = new Set(this.selectedIds());
    const ids = this.paginatedActivities().map(a => a.id!).filter(id => id != null);
    if (this.isPageSelected()) ids.forEach(id => next.delete(id));
    else ids.forEach(id => next.add(id));
    this.selectedIds.set(next);
  }

  clearSelection() {
    this.selectedIds.set(new Set());
  }

  selectAllFiltered() {
    this.selectedIds.set(new Set(this.filteredActivities().map(a => a.id!).filter(id => id != null)));
  }

  deleteSelectedActivities() {
    const ids = Array.from(this.selectedIds());
    if (ids.length === 0) return;
    if (!confirm(`Delete ${ids.length} selected ${ids.length === 1 ? 'activity' : 'activities'}? This cannot be undone.`)) return;
    this.runBulkDelete(ids);
  }

  /** Deletes every activity matching the current filters (all activities when no filter is set). */
  deleteAllActivities() {
    const ids = this.filteredActivities().map(a => a.id!).filter(id => id != null);
    if (ids.length === 0) return;
    const isFiltered = ids.length !== this.savedActivities().length;
    const what = isFiltered ? `all ${ids.length} activities matching the current filters` : `ALL ${ids.length} activities`;
    const typed = prompt(`This will permanently delete ${what}.\n\nType DELETE to confirm.`);
    if (typed?.trim().toUpperCase() !== 'DELETE') return;
    this.runBulkDelete(ids);
  }

  private runBulkDelete(ids: number[]) {
    this.isBulkDeleting.set(true);
    this.activityService.bulkDeleteActivities(ids).subscribe({
      next: (res) => {
        this.isBulkDeleting.set(false);
        this.notificationService.show('success', `${res?.deleted ?? ids.length} activities deleted`);
        this.selectedIds.set(new Set());
        this.isSelectMode.set(false);
        this.currentPage.set(1);
        this.loadActivities();
      },
      error: () => {
        this.isBulkDeleting.set(false);
        this.notificationService.show('error', 'Failed to delete activities');
      }
    });
  }

  renderEngineForm() {
    if (!this.standardFormContainer) return;
    const container = this.standardFormContainer.nativeElement;
    container.innerHTML = '';
    
    const type = this.activityType();
    
    if (this.engineData.type !== type) {
      this.engineData = { type };
    }

    this.activityBlockInstance = new ActivityBlock({
      data: this.engineData,
      api: this.mockApi,
      readOnly: false,
      inlineEdit: true
    });

    const element = this.activityBlockInstance.render();
    container.appendChild(element);
  }

  saveActivity() {
    if (!this.activityTitle().trim()) {
      this.notificationService.show('error', 'Please enter a title for this activity');
      return;
    }

    let type = this.activityType();
    let data_json: any = {};

    if (type === 'custom') {
      if (this.nodes().length === 0) {
        this.notificationService.show('error', 'Please add at least one container to the custom activity');
        return;
      }
      data_json = { 
        nodes: this.nodes(),
        question: this.customQuestion()
      };
    } else {
      if (this.activityBlockInstance) {
        data_json = this.activityBlockInstance.save();
        type = data_json.type; 
        this.activityType.set(type); 
      } else {
        data_json = this.engineData;
      }
    }

    if (isEmptyGame(type, data_json)) {
      this.notificationService.show('error', 'Please add at least one question with its answers to this game');
      return;
    }

    this.isSaving.set(true);

    const payload: Partial<Activity> = {
      title: this.activityTitle(),
      type: type,
      course_id: this.activityCourseId(),
      cover_image: this.activityCoverImage() || null,
      data_json: data_json
    };

    if (this.activityId()) {
      this.activityService.updateActivity(this.activityId()!, payload).subscribe({
        next: (res) => this.afterActivitySaved(res, 'Activity updated successfully!'),
        error: (err) => {
          this.isSaving.set(false);
          this.notificationService.show('error', 'Failed to update activity');
        }
      });
    } else {
      this.activityService.createActivity(payload).subscribe({
        next: (res) => this.afterActivitySaved(res, 'Activity saved successfully!'),
        error: (err) => {
          this.isSaving.set(false);
          this.notificationService.show('error', 'Failed to save activity');
        }
      });
    }
  }

  /** After create/update: place the activity in the chosen lesson content (if any), then close the form. */
  private afterActivitySaved(saved: any, message: string) {
    const contentId = this.placementContentId();
    const id = saved?.id ?? this.activityId();
    const finish = (msg: string, kind: 'success' | 'error' = 'success') => {
      this.isSaving.set(false);
      this.notificationService.show(kind, msg);
      this.loadActivities();
      this.isFormVisible.set(false);
    };

    if (!contentId || !id) {
      finish(message);
      return;
    }

    const activity = { id, title: saved?.title ?? this.activityTitle(), type: saved?.type ?? this.activityType() } as Activity;
    this.addActivityReferenceToContent(contentId, activity).subscribe({
      next: (added) => finish(added ? `${message} Added to the chapter.` : `${message} (It was already in that chapter.)`),
      error: () => finish('Activity saved, but adding it to the chapter failed. Use the link button to add it.', 'error')
    });
  }

  /** Appends an activity_reference block to a content, unless it is already there. Emits true when added. */
  private addActivityReferenceToContent(contentId: number, activity: Activity): Observable<boolean> {
    return this.contentService.getById(contentId).pipe(
      switchMap((content: ContentData) => {
        let doc: any = { blocks: [] };
        if (content.text_content) {
          try {
            doc = typeof content.text_content === 'string' ? JSON.parse(content.text_content) : content.text_content;
          } catch {
            doc = { blocks: [] };
          }
        }
        if (!Array.isArray(doc.blocks)) doc.blocks = [];

        const exists = doc.blocks.some((b: any) =>
          b?.type === 'activity' && b?.data?.type === 'activity_reference' && Number(b?.data?.activityReferenceId) === Number(activity.id));
        if (exists) return of(false);

        doc.blocks.push({
          type: 'activity',
          data: {
            type: 'activity_reference',
            activityReferenceId: activity.id,
            activityReferenceTitle: activity.title,
            activityReferenceType: activity.type
          }
        });
        return this.contentService.update(contentId, { ...content, text_content: JSON.stringify(doc) }).pipe(map(() => true));
      })
    );
  }

  // ---------- Placement pickers: Course -> Level -> Chapter -> Content ----------
  onActivityCourseChange(courseId: number | null) {
    this.activityCourseId.set(courseId);
    this.resetPlacement();
    if (!courseId) return;

    this.isLoadingPlacement.set(true);
    this.http.get<any>(`${environment.apiUrl}/courses/${courseId}/player-structure`).subscribe({
      next: (structure) => {
        // Ignore a late response for a course that is no longer selected
        if (this.activityCourseId() === courseId) this.placementStructure.set(structure);
        this.isLoadingPlacement.set(false);
      },
      error: () => {
        this.isLoadingPlacement.set(false);
        this.notificationService.show('error', 'Failed to load levels for this course');
      }
    });
  }

  onPlacementLevelChange(levelId: number | null) {
    this.placementLevelId.set(levelId);
    this.placementChapterId.set(null);
  }

  onPlacementChapterChange(chapterId: number | null) {
    this.placementChapterId.set(chapterId);
  }

  private resetPlacement() {
    this.placementStructure.set(null);
    this.placementLevelId.set(null);
    this.placementChapterId.set(null);
  }

  private generateId(): string {
    return Math.random().toString(36).substring(2, 9);
  }

  addContainer() {
    const newContainer: ContainerNode = {
      id: 'container_' + this.generateId(),
      type: 'container',
      display: 'block',
      contents: []
    };
    this.nodes.update(current => [...current, newContainer]);
    this.selectedContainerId.set(newContainer.id);
  }

  addBlock(type: 'text' | 'audio' | 'image' | 'video' | 'link' | 'button' | 'input') {
    const activeId = this.selectedContainerId();
    if (!activeId) {
      alert('Please select or create a container first!');
      return;
    }

    const newBlock: BlockContent = {
      id: 'block_' + this.generateId(),
      type: type,
      content: type === 'text' ? 'Enter text here...' : (type === 'button' ? 'Option Text' : (type === 'input' ? 'Type your answer...' : undefined)),
      url: type === 'input' ? 'expected answer' : (type !== 'text' && type !== 'button' ? 'assets/placeholder' : undefined),
      isCorrect: type === 'button' ? false : undefined
    };

    this.nodes.update(current => {
      return current.map(container => {
        if (container.id === activeId) {
          return { ...container, contents: [...container.contents, newBlock] };
        }
        return container;
      });
    });
  }

  selectContainer(id: string) {
    this.selectedContainerId.set(id);
  }

  removeContainer(id: string, event: Event) {
    event.stopPropagation();
    this.nodes.update(current => current.filter(c => c.id !== id));
    if (this.selectedContainerId() === id) {
      this.selectedContainerId.set(null);
    }
  }

  removeBlock(containerId: string, blockId: string, event: Event) {
    event.stopPropagation();
    this.nodes.update(current => {
      return current.map(container => {
        if (container.id === containerId) {
          return { ...container, contents: container.contents.filter(b => b.id !== blockId) };
        }
        return container;
      });
    });
  }

  onBlockDropped(event: CdkDragDrop<BlockContent[]>) {
    if (event.previousContainer === event.container) {
      moveItemInArray(event.container.data, event.previousIndex, event.currentIndex);
    } else {
      transferArrayItem(
        event.previousContainer.data,
        event.container.data,
        event.previousIndex,
        event.currentIndex
      );
    }
    this.nodes.update(current => [...current]);
  }

  setContainerDisplay(id: string, display: string) {
    this.nodes.update(current => {
      return current.map(container => {
        if (container.id === id) {
          return { ...container, display };
        }
        return container;
      });
    });
  }

  onBlockFileSelected(block: BlockContent, event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    const formData = new FormData();
    formData.append('file', file);

    const uploadUrl = `${environment.apiUrl}/contents/upload`;
    this.http.post<any>(uploadUrl, formData).subscribe({
      next: (res) => {
        if (res && res.url) {
          block.url = res.url;
          this.notificationService.show('success', 'File uploaded successfully!');
        } else {
          this.notificationService.show('error', 'Upload failed: Invalid response');
        }
      },
      error: (err) => {
        console.error('Upload error', err);
        this.notificationService.show('error', 'File upload failed');
      }
    });
  }

  onCoverImageSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const formData = new FormData();
    formData.append('file', input.files[0]);
    this.isCoverUploading.set(true);

    this.http.post<any>(`${environment.apiUrl}/contents/upload`, formData).subscribe({
      next: (res) => {
        this.isCoverUploading.set(false);
        if (res && res.url) {
          this.activityCoverImage.set(res.url);
          this.notificationService.show('success', 'Cover image uploaded!');
        } else {
          this.notificationService.show('error', 'Upload failed: Invalid response');
        }
        input.value = '';
      },
      error: () => {
        this.isCoverUploading.set(false);
        this.notificationService.show('error', 'Cover image upload failed');
        input.value = '';
      }
    });
  }

  onBlockImageSelected(block: BlockContent, event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    const formData = new FormData();
    formData.append('file', file);

    const uploadUrl = `${environment.apiUrl}/contents/upload`;
    this.http.post<any>(uploadUrl, formData).subscribe({
      next: (res) => {
        if (res && res.url) {
          block.imageUrl = res.url;
          this.notificationService.show('success', 'Image uploaded successfully!');
        } else {
          this.notificationService.show('error', 'Upload failed: Invalid response');
        }
      },
      error: (err) => {
        console.error('Upload error', err);
        this.notificationService.show('error', 'Image upload failed');
      }
    });
  }

  onBlockAudioSelected(block: BlockContent, event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    const formData = new FormData();
    formData.append('file', file);

    const uploadUrl = `${environment.apiUrl}/contents/upload`;
    this.http.post<any>(uploadUrl, formData).subscribe({
      next: (res) => {
        if (res && res.url) {
          block.audioUrl = res.url;
          if (block.type !== 'input') {
            block.url = res.url;
          }
          this.notificationService.show('success', 'Audio uploaded successfully!');
        } else {
          this.notificationService.show('error', 'Upload failed: Invalid response');
        }
      },
      error: (err) => {
        console.error('Upload error', err);
        this.notificationService.show('error', 'Audio upload failed');
      }
    });
  }

  togglePreview() {
    if (!this.isPreviewMode() && this.activityType() !== 'custom') {
      if (this.activityBlockInstance) {
        this.engineData = this.activityBlockInstance.save();
      }
    }
    this.isPreviewMode.set(!this.isPreviewMode());
    if (this.isPreviewMode()) {
      this.selectedContainerId.set(null);
    } else {
      if (this.activityType() !== 'custom') {
        setTimeout(() => this.renderEngineForm(), 0);
      }
    }
  }

  getPreviewActivityData() {
    if (this.activityType() === 'custom') {
      return {
        type: 'custom',
        nodes: this.nodes()
      };
    }
    if (this.activityBlockInstance) {
      const data = this.activityBlockInstance.save();
      return {
        type: this.activityType(),
        ...data
      };
    }
    return {
      type: this.activityType(),
      ...this.engineData
    };
  }

  duplicateActivity(activity: Activity) {
    if (!activity.id) return;
    const payload = {
      title: `${activity.title} (Copy)`,
      type: activity.type,
      cover_image: activity.cover_image || null,
      data_json: activity.data_json
    };
    this.isSaving.set(true);
    this.activityService.createActivity(payload).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.notificationService.show('success', 'Activity duplicated successfully!');
        this.loadActivities();
      },
      error: (err) => {
        this.isSaving.set(false);
        this.notificationService.show('error', 'Failed to duplicate activity');
      }
    });
  }

  getActivityIcon(type: string): string {
    switch (type) {
      case 'mcq': return 'bi-question-circle';
      case 'fill_blanks': return 'bi-file-earmark-text';
      case 'flashcard': return 'bi-card-text';
      case 'match': return 'bi-columns-gap';
      case 'crossword': return 'bi-grid-3x3';
      case 'word_arrange': return 'bi-arrow-left-right';
      case 'speaking': return 'bi-mic';
      case 'role_play': return 'bi-chat-quote';
      case 'sequencing': return 'bi-list-ol';
      case 'parts_of_speech': return 'bi-tags';
      case 'mind_map': return 'bi-diagram-3';
      case 'writing': return 'bi-pencil';
      case 'custom': return 'bi-palette';
      case 'car_racer': return 'bi-speedometer2';
      case 'word_ninja': return 'bi-scissors';
      case 'flappy_word': return 'bi-feather';
      case 'space_defender': return 'bi-rocket-takeoff';
      case 'balloon_pop': return 'bi-balloon';
      case 'fish_catcher': return 'bi-water';
      case 'frog_jump': return 'bi-flower1';
      case 'whack_word': return 'bi-hammer';
      default: return 'bi-gear';
    }
  }

  getActivityTypeName(type: string): string {
    switch (type) {
      case 'mcq': return 'MCQ';
      case 'fill_blanks': return 'Fill Blanks';
      case 'flashcard': return 'Flashcard';
      case 'match': return 'Match It';
      case 'crossword': return 'Crossword';
      case 'word_arrange': return 'Word Arrange';
      case 'speaking': return 'Speaking';
      case 'role_play': return 'Role Play';
      case 'sequencing': return 'Sequencing';
      case 'parts_of_speech': return 'Parts of Speech';
      case 'mind_map': return 'Mind Map';
      case 'writing': return 'Writing';
      case 'custom': return 'Custom Canvas';
      case 'car_racer': return 'Highway Racer';
      case 'word_ninja': return 'Word Ninja';
      case 'flappy_word': return 'Flappy Word';
      case 'space_defender': return 'Space Defender';
      case 'balloon_pop': return 'Balloon Pop';
      case 'fish_catcher': return 'Fish Catcher';
      case 'frog_jump': return 'Frog Jump';
      case 'whack_word': return 'Whack-a-Word';
      default: return type;
    }
  }

  getActivityDetailsSummary(activity: Activity): string {
    const data = activity.data_json || {};
    switch (activity.type) {
      case 'mcq':
        return `Question: "${data.question || ''}" | Options: ${data.options?.length || 0}`;
      case 'fill_blanks':
        return `Sentence: "${data.text || ''}"`;
      case 'flashcard':
        return `Front: "${data.front || ''}" | Back: "${data.back || ''}"`;
      case 'match':
        return `Pairs to match: ${data.pairs?.length || 0}`;
      case 'crossword':
        return `Grid: ${data.gridSize || 10}x${data.gridSize || 10} | Words: ${data.words?.length || 0}`;
      case 'word_arrange':
        return `Sentence: "${data.text || ''}"`;
      case 'speaking':
        return `Target Speech: "${data.targetText || data.text || ''}"`;
      case 'role_play':
        return `Role play with ${data.dialogue?.length || 0} lines of dialogue`;
      case 'sequencing':
        return `Steps to order: ${data.events?.length || 0}`;
      case 'parts_of_speech':
        return `Sentence: "${data.text || ''}"`;
      case 'mind_map':
        return `Concept nodes: ${data.nodes?.length || 0}`;
      case 'writing':
        return `Topic: "${data.question || ''}"`;
      case 'custom':
        return `Custom nodes layout containing ${data.nodes?.length || 0} items`;
      case 'car_racer':
        return `Waves: ${data.rounds?.length || 1} | Speed: ${data.speed || 'normal'}`;
      case 'word_ninja':
        return `Mission: "${data.question || ''}" | Targets: ${data.correctWords?.length || 0}`;
      case 'flappy_word':
        return `Gates: ${data.waves?.length || 1} | Pace: ${data.speed || 'normal'}`;
      case 'space_defender':
        return `Sectors: ${data.challenges?.length || 1} | Pace: ${data.speed || 'normal'}`;
      case 'balloon_pop':
        return `Mission: "${data.question || ''}" | Words: ${data.correctWords?.length || 0}`;
      case 'fish_catcher':
      case 'frog_jump':
      case 'whack_word':
        return `Questions: ${data.rounds?.length || 1} | Pace: ${data.speed || 'normal'}`;
      default:
        return 'No details available';
    }
  }

  onCsvFileSelected(event: any) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e: any) => {
      const text = e.target.result;
      this.importActivitiesFromCsvText(text);
    };
    reader.readAsText(file);
    event.target.value = ''; // Reset file input
  }

  private importActivitiesFromCsvText(text: string) {
    const lines = text.split(/\r?\n/);
    if (lines.length <= 1) {
      this.notificationService.show('error', 'CSV file is empty or only has headers');
      return;
    }

    const parseCsvLine = (line: string): string[] => {
      const result = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current.trim());
      return result.map(val => val.replace(/^"|"$/g, '').replace(/""/g, '"').trim());
    };

    const headers = parseCsvLine(lines[0]);
    const titleIdx = headers.findIndex(h => h.toLowerCase() === 'title');
    const typeIdx = headers.findIndex(h => h.toLowerCase() === 'type');
    const questionIdx = headers.findIndex(h => h.toLowerCase() === 'question');
    const optionsIdx = headers.findIndex(h => h.toLowerCase() === 'options');
    const explanationIdx = headers.findIndex(h => h.toLowerCase() === 'explanation');

    if (titleIdx === -1 || typeIdx === -1 || questionIdx === -1 || optionsIdx === -1) {
      this.notificationService.show('error', 'CSV must contain columns: Title, Type, Question, Options');
      return;
    }

    this.isSaving.set(true);
    let successCount = 0;
    let failCount = 0;
    const createPromises = [];

    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const cols = parseCsvLine(lines[i]);
      if (cols.length < 3) continue;

      const title = cols[titleIdx];
      const type = cols[typeIdx]?.toLowerCase();
      const question = cols[questionIdx] || '';
      const rawOptions = cols[optionsIdx] || '';
      const explanation = (explanationIdx !== -1 && cols[explanationIdx]) ? cols[explanationIdx] : '';

      if (!title || !type) continue;
      const questionRequiredTypes = ['mcq', 'fill_blanks', 'flashcard', 'word_arrange', 'speaking', 'parts_of_speech', 'writing'];
      if (questionRequiredTypes.includes(type) && !question) continue;

      let data_json: any = {};
      if (type === 'mcq') {
        const optionParts = rawOptions.split(';');
        const options = optionParts.map(opt => {
          const isCorrect = opt.endsWith('*');
          const text = isCorrect ? opt.slice(0, -1) : opt;
          return { text, isCorrect };
        });
        data_json = {
          type: 'mcq',
          question,
          options,
          explanation
        };
      } else if (type === 'fill_blanks') {
        data_json = {
          type: 'fill_blanks',
          text: question,
          explanation
        };
      } else if (type === 'flashcard') {
        data_json = {
          type: 'flashcard',
          front: question,
          back: rawOptions,
          explanation
        };
      } else if (type === 'match') {
        const pairParts = rawOptions.split(';');
        const pairs = pairParts.map(pair => {
          const [left, right] = pair.split('=');
          return { left: (left || '').trim(), right: (right || '').trim() };
        });
        data_json = {
          type: 'match',
          pairs,
          explanation
        };
      } else if (type === 'crossword') {
        const wordParts = rawOptions.split(';');
        const words = wordParts.map(w => {
          const [word, clue] = w.split('=');
          return { word: (word || '').trim(), clue: (clue || '').trim() };
        });
        data_json = {
          type: 'crossword',
          gridSize: 10,
          words,
          explanation
        };
      } else if (type === 'word_arrange') {
        data_json = {
          type: 'word_arrange',
          text: question,
          explanation
        };
      } else if (type === 'speaking') {
        data_json = {
          type: 'speaking',
          targetText: question,
          explanation
        };
      } else if (type === 'role_play') {
        const lineParts = rawOptions.split(';');
        const dialogue = lineParts.map(line => {
          const [role, text] = line.split('=');
          return { role: (role || '').trim(), text: (text || '').trim() };
        });
        data_json = {
          type: 'role_play',
          dialogue,
          explanation
        };
      } else if (type === 'sequencing') {
        const stepParts = rawOptions.split(';');
        const events = stepParts.map(text => ({ text: text.trim() }));
        data_json = {
          type: 'sequencing',
          events,
          explanation
        };
      } else if (type === 'parts_of_speech') {
        data_json = {
          type: 'parts_of_speech',
          text: question,
          explanation
        };
      } else if (type === 'mind_map') {
        const nodeParts = rawOptions.split(';');
        const nodes = nodeParts.map(text => ({ text: text.trim() }));
        data_json = {
          type: 'mind_map',
          nodes,
          explanation
        };
      } else if (type === 'writing') {
        data_json = {
          type: 'writing',
          question,
          explanation
        };
      } else {
        data_json = {
          type,
          question,
          explanation
        };
      }

      const payload = {
        title,
        type,
        data_json
      };

      createPromises.push(new Promise<void>((resolve) => {
        this.activityService.createActivity(payload).subscribe({
          next: () => {
            successCount++;
            resolve();
          },
          error: () => {
            failCount++;
            resolve();
          }
        });
      }));
    }

    Promise.all(createPromises).then(() => {
      this.isSaving.set(false);
      this.notificationService.show('success', `Import complete: ${successCount} imported, ${failCount} failed.`);
      this.loadActivities();
    });
  }

  // --- Linking & Mapping Methods ---

  openLinkingModal(activity: Activity) {
    this.linkingActivity.set(activity);
    this.contentService.getAll().subscribe({
      next: (contents) => {
        this.mappingContents.set(contents);
      },
      error: () => {
        this.notificationService.show('error', 'Failed to load lesson content pages');
      }
    });
  }

  closeLinkingModal() {
    this.linkingActivity.set(null);
    this.mappingContents.set([]);
    this.selectedLinkContentId.set(null);
    this.selectedContentDetail.set(null);
    this.mappedLessonActivities.set([]);
  }

  onLinkContentSelected(event: any) {
    const contentIdVal = event.target.value;
    if (!contentIdVal) {
      this.selectedLinkContentId.set(null);
      this.selectedContentDetail.set(null);
      this.mappedLessonActivities.set([]);
      return;
    }

    const contentId = Number(contentIdVal);
    this.selectedLinkContentId.set(contentId);
    this.loadContentDetails(contentId);
  }

  loadContentDetails(contentId: number) {
    this.isLoadingContentDetails.set(true);
    this.contentService.getById(contentId).subscribe({
      next: (content) => {
        this.selectedContentDetail.set(content);
        this.parseContentActivities(content);
        this.isLoadingContentDetails.set(false);
      },
      error: () => {
        this.isLoadingContentDetails.set(false);
        this.notificationService.show('error', 'Failed to load content details');
      }
    });
  }

  parseContentActivities(content: ContentData) {
    const list: any[] = [];
    if (!content.text_content) {
      this.mappedLessonActivities.set([]);
      return;
    }
    
    try {
      const data = typeof content.text_content === 'string' ? JSON.parse(content.text_content) : content.text_content;
      if (data && Array.isArray(data.blocks)) {
        data.blocks.forEach((block: any, index: number) => {
          if (block.type === 'activity') {
            const actData = block.data || {};
            if (actData.type === 'activity_reference') {
              list.push({
                blockIndex: index,
                id: actData.activityReferenceId,
                title: actData.activityReferenceTitle || `Activity Reference #${actData.activityReferenceId}`,
                type: actData.activityReferenceType || 'Unknown'
              });
            } else {
              list.push({
                blockIndex: index,
                id: null,
                title: `Manual Inline Activity`,
                type: actData.type || 'Unknown'
              });
            }
          }
        });
      }
    } catch (e) {
      console.error('Error parsing text_content json', e);
    }
    
    this.mappedLessonActivities.set(list);
  }

  isActivityAlreadyMapped(): boolean {
    const act = this.linkingActivity();
    if (!act) return false;
    return this.mappedLessonActivities().some(item => item.id === act.id);
  }

  linkActivityToContent() {
    const content = this.selectedContentDetail();
    const act = this.linkingActivity();
    if (!content || !act || this.isLinkingInProgress()) return;

    this.isLinkingInProgress.set(true);

    let textContentObj: any = { blocks: [] };
    if (content.text_content) {
      try {
        textContentObj = typeof content.text_content === 'string' ? JSON.parse(content.text_content) : content.text_content;
      } catch (e) {
        textContentObj = { blocks: [] };
      }
    }

    if (!textContentObj.blocks) {
      textContentObj.blocks = [];
    }

    // Append new activity reference block
    textContentObj.blocks.push({
      type: 'activity',
      data: {
        type: 'activity_reference',
        activityReferenceId: act.id,
        activityReferenceTitle: act.title,
        activityReferenceType: act.type
      }
    });

    const updatedData = {
      ...content,
      text_content: JSON.stringify(textContentObj)
    };

    this.contentService.update(content.id!, updatedData).subscribe({
      next: (newContent) => {
        this.selectedContentDetail.set(newContent);
        this.parseContentActivities(newContent);
        this.isLinkingInProgress.set(false);
        this.notificationService.show('success', 'Activity mapped successfully');
      },
      error: () => {
        this.isLinkingInProgress.set(false);
        this.notificationService.show('error', 'Failed to map activity');
      }
    });
  }

  unmapActivityFromContent(blockIndex: number) {
    const content = this.selectedContentDetail();
    if (!content || blockIndex === undefined) return;
    
    if (!confirm('Are you sure you want to remove this activity from the lesson?')) {
      return;
    }

    let textContentObj: any = { blocks: [] };
    if (content.text_content) {
      try {
        textContentObj = typeof content.text_content === 'string' ? JSON.parse(content.text_content) : content.text_content;
      } catch (e) {
        textContentObj = { blocks: [] };
      }
    }

    if (textContentObj.blocks && Array.isArray(textContentObj.blocks)) {
      // Remove the block at blockIndex
      textContentObj.blocks.splice(blockIndex, 1);
    }

    const updatedData = {
      ...content,
      text_content: JSON.stringify(textContentObj)
    };

    this.contentService.update(content.id!, updatedData).subscribe({
      next: (newContent) => {
        this.selectedContentDetail.set(newContent);
        this.parseContentActivities(newContent);
        this.notificationService.show('success', 'Activity unmapped successfully');
      },
      error: () => {
        this.notificationService.show('error', 'Failed to unmap activity');
      }
    });
  }
}
