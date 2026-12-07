import { Component, OnInit, inject, signal, HostListener, computed } from '@angular/core';
import { ListSearch, matchesSearch } from '../list-search/list-search';
import { ActivatedRoute } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { CoursePackageLevelService } from '../../services/course-package-level';
import { PackageService, PackageData } from '../../services/package';
import { LevelService, LevelData } from '../../services/level';
import { CourseService, CourseData } from '../../services/course';
import { NotificationService } from '../../services/notification.service';

@Component({
  selector: 'app-course-package-level',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ListSearch],
  templateUrl: './course-package-level.html',
  styleUrls: ['./course-package-level.css'],
})
export class CoursePackageLevel implements OnInit {
  private route = inject(ActivatedRoute);
  private packageService = inject(PackageService);
  private levelService = inject(LevelService);
  private courseService = inject(CourseService);
  private mappingService = inject(CoursePackageLevelService);
  private notificationService = inject(NotificationService);

  packages = signal<PackageData[]>([]);
  courses = signal<CourseData[]>([]);
  allLevels = signal<LevelData[]>([]);
  selectedPackageId = signal<number | null>(null);
  selectedCourseId = signal<number | null>(null);
  mappedLevels = signal<any[]>([]);
  availableLevels = signal<LevelData[]>([]);
  sourceCourseId = signal<number | null>(null);
  selectedLevelIds = signal<number[]>([]);
  selectedCourseName = signal<string | null>(null);
  isDropdownOpen = signal(false);
  isCourseDropdownOpen = signal(false);
  isPackageDropdownOpen = signal(false);

  // Search box in the header filters every list on the page
  searchQuery = signal('');
  filteredCourses = computed(() => this.courses().filter((c) => matchesSearch(this.searchQuery(), c.name, c.code)));
  filteredPackages = computed(() => this.packages().filter((p) => matchesSearch(this.searchQuery(), p.name, p.code)));
  filteredAvailableLevels = computed(() => this.availableLevels().filter((l) => matchesSearch(this.searchQuery(), l.name, l.code)));
  filteredMappedLevels = computed(() => this.mappedLevels().filter((l) => matchesSearch(this.searchQuery(), l.name, l.code)));

  ngOnInit(): void {
    this.loadPackages();
    this.loadCourses();
  }

  loadPackages(): void {
    this.packageService.getAll().subscribe({
      next: (data) => this.packages.set(data),
      error: () => this.showFeedback('error', 'Failed to load packages'),
    });
  }

  loadCourses(): void {
    this.courseService.getAll().subscribe({
      next: (data) => {
        this.courses.set(data);
        const queryCId = this.route.snapshot.queryParamMap.get('course_id');
        if (queryCId) {
          const cId = Number(queryCId);
          this.selectedCourseId.set(cId);
          const course = data.find(c => c.id === cId);
          if (course) {
            this.selectedCourseName.set(course.name);
          }
          this.onSelectionChange();
        }
      },
      error: () => this.showFeedback('error', 'Failed to load courses'),
    });
  }

  onSelectionChange(): void {
    this.isDropdownOpen.set(false);
    const pkgId = this.selectedPackageId();
    const courseId = this.selectedCourseId();
    if (pkgId && courseId) {
      if (!this.sourceCourseId()) {
        this.sourceCourseId.set(courseId);
      }
      this.loadMappings(pkgId, courseId);
    } else {
      this.mappedLevels.set([]);
      this.availableLevels.set([]);
    }
  }

  onSourceCourseChange(): void {
    const sourceId = this.sourceCourseId();
    const pkgId = this.selectedPackageId();
    const targetCourseId = this.selectedCourseId();

    if (sourceId && pkgId && targetCourseId) {
      this.loadMappings(pkgId, targetCourseId);
    }
  }

  loadMappings(packageId: number, courseId: number): void {
    this.mappingService.getByPackage(packageId, courseId).subscribe({
      next: (mapped) => {
        this.mappedLevels.set(mapped);
        this.loadLevelsByCourse(this.sourceCourseId() || courseId, mapped);
      },
      error: () => this.showFeedback('error', 'Failed to load level mappings'),
    });
  }

  loadLevelsByCourse(courseId: number, mapped: any[]): void {
    this.levelService.getAll(courseId).subscribe({
      next: (data) => {
        this.filterAvailableLevels(data, mapped);
      },
      error: () => this.showFeedback('error', 'Failed to load levels for course'),
    });
  }

  filterAvailableLevels(allLevels: LevelData[], mapped: any[]): void {
    const mappedIds = mapped.map(m => m.id);
    this.availableLevels.set(
      allLevels.filter(level => !mappedIds.includes(level.id))
    );
  }

  mapLevel(levelId: number): void {
    const pkgId = this.selectedPackageId();
    const courseId = this.selectedCourseId();
    if (pkgId && courseId) {
      this.mappingService.mapLevels(pkgId, courseId, [levelId]).subscribe({
        next: () => {
          this.showFeedback('success', 'Level mapped successfully');
          this.loadMappings(pkgId, courseId);
        },
        error: () => this.showFeedback('error', 'Failed to map level'),
      });
    }
  }

  mapSelectedLevels(): void {
    const pkgId = this.selectedPackageId();
    const courseId = this.selectedCourseId();
    const levelIds = this.selectedLevelIds();
    if (pkgId && courseId && levelIds.length > 0) {
      this.mappingService.mapLevels(pkgId, courseId, levelIds).subscribe({
        next: () => {
          this.showFeedback('success', `${levelIds.length} levels mapped successfully`);
          this.selectedLevelIds.set([]);
          this.loadMappings(pkgId, courseId);
          this.isDropdownOpen.set(false);
        },
        error: () => this.showFeedback('error', 'Failed to map selected levels'),
      });
    }
  }

  unmapLevel(levelId: number): void {
    const pkgId = this.selectedPackageId();
    const courseId = this.selectedCourseId();
    if (pkgId && courseId && confirm('Are you sure you want to remove this level?')) {
      this.mappingService.unmap(pkgId, levelId).subscribe({
        next: () => {
          this.showFeedback('success', 'Level mapping removed');
          this.loadMappings(pkgId, courseId);
        },
        error: () => this.showFeedback('error', 'Failed to remove mapping'),
      });
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    this.isDropdownOpen.set(false);
  }

  toggleDropdown(event: Event): void {
    event.stopPropagation();
    this.isDropdownOpen.update(v => !v);
  }

  isLevelSelected(id: number): boolean {
    return this.selectedLevelIds().includes(id);
  }

  toggleLevelSelection(id: number): void {
    this.selectedLevelIds.update(ids => {
      if (ids.includes(id)) {
        return ids.filter(i => i !== id);
      } else {
        return [...ids, id];
      }
    });
  }

  getSelectedLevelsLabel(): string {
    const count = this.selectedLevelIds().length;
    if (count === 0) return 'Select Levels';
    if (count === 1) {
      const level = this.availableLevels().find(l => l.id === this.selectedLevelIds()[0]);
      return level ? level.name : '1 level selected';
    }
    return `${count} levels selected`;
  }

  toggleCourseDropdown(event: Event): void {
    event.stopPropagation();
    this.isCourseDropdownOpen.update(v => !v);
    this.isPackageDropdownOpen.set(false);
    this.isDropdownOpen.set(false);
  }

  togglePackageDropdown(event: Event): void {
    event.stopPropagation();
    this.isPackageDropdownOpen.update(v => !v);
    this.isCourseDropdownOpen.set(false);
    this.isDropdownOpen.set(false);
  }

  selectCourse(id: number | null): void {
    this.selectedCourseId.set(id);
    this.isCourseDropdownOpen.set(false);
    this.onSelectionChange();
  }

  selectPackage(id: number | null): void {
    this.selectedPackageId.set(id);
    this.isPackageDropdownOpen.set(false);
    this.onSelectionChange();
  }

  getSelectedCourseLabel(): string {
    const id = this.selectedCourseId();
    if (!id) return 'Select Course';
    const c = this.courses().find(item => item.id === id);
    return c ? c.name : 'Select Course';
  }

  getSelectedPackageLabel(): string {
    const id = this.selectedPackageId();
    if (!id) return 'Select Package';
    const p = this.packages().find(item => item.id === id);
    return p ? `${p.name} (${p.code})` : 'Select Package';
  }


  private showFeedback(type: 'success' | 'error', text: string): void {
    this.notificationService.show(type, text);
  }
}
