import { Component, OnInit, inject, signal, HostListener, computed, Pipe, PipeTransform } from '@angular/core';
import { ListSearch, matchesSearch } from '../list-search/list-search';
import { ReactiveFormsModule, FormsModule, FormBuilder, FormGroup, Validators, FormArray } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

@Pipe({
  name: 'safeHtml',
  standalone: true
})
export class SafeHtmlPipe implements PipeTransform {
  private sanitizer = inject(DomSanitizer);
  transform(value: any) {
    return this.sanitizer.bypassSecurityTrustHtml(value);
  }
}


import { ContentService, ContentData, Attachment } from '../../services/content';
import { ChapterService, ChapterData } from '../../services/chapter';
import EditorJS from '@editorjs/editorjs';
import ImageTool from '@editorjs/image';
import { CustomList as List } from '../../editor-plugins/custom-list';
import Table from '@editorjs/table';
import Header from '@editorjs/header';
import { ActivityBlock } from '../../editor-plugins/activity-block';
import {
  AlignmentTune,
  HighlightInlineTool,
  StrikeInlineTool,
  SubscriptInlineTool,
  SuperscriptInlineTool,
  TextColorInlineTool,
  UnderlineInlineTool,
  alignmentClass,
} from '../../editor-plugins/format-tools';
import { NotificationService } from '../../services/notification.service';
import { DocumentImportService } from '../../services/document-import.service';
import { Activity } from '../../services/activity.service';
import { WordToolbar } from './word-toolbar/word-toolbar';
import { QuestionImport } from './question-import/question-import';
import { firstValueFrom } from 'rxjs';

import {
  McvInputField,
  McvToggleField
} from 'mcv-ui-toolkit';

@Component({
  selector: 'app-content',
  standalone: true,
  imports: [
    ListSearch,
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    McvInputField,
    McvToggleField,
    TranslateModule,
    SafeHtmlPipe,
    WordToolbar,
    QuestionImport
  ],
  templateUrl: './content.html',
  styleUrls: ['./content.css'],
})
export class Content implements OnInit {
  private fb = inject(FormBuilder);
  private contentService = inject(ContentService);
  private chapterService = inject(ChapterService);
  private notificationService = inject(NotificationService);
  private documentImport = inject(DocumentImportService);

  contentForm: FormGroup;

  /** Passed to the Word toolbar so it always acts on the current editor instance. */
  readonly getEditor = () => this.editorjsInstance;
  isQuestionImportOpen = signal(false);
  isImportingWord = signal(false);
  contents = signal<ContentData[]>([]);
  searchQuery = signal('');
  filteredContents = computed(() =>
    this.contents().filter((c) => matchesSearch(this.searchQuery(), c.name, c.title))
  );
  chapters = signal<ChapterData[]>([]);

  isEditMode = signal(false);
  isFormVisible = signal(false);
  currentContentId = signal<number | null>(null);
  previewContent = signal<ContentData | null>(null);

  private editorjsInstance: EditorJS | null = null;



  chapterSearchQuery = signal('');
  isChapterDropdownOpen = signal(false);
  selectedChapterIds = signal<number[]>([]);

  filteredChapters = computed(() => {
    const query = this.chapterSearchQuery().toLowerCase().trim();
    if (!query) return this.chapters();
    return this.chapters().filter(c =>
      c.name.toLowerCase().includes(query) ||
      c.code.toLowerCase().includes(query)
    );
  });

  allChaptersSelected = computed(() => {
    const chapters = this.chapters();
    return chapters.length > 0 && this.selectedChapterIds().length === chapters.length;
  });

  @HostListener('document:click')
  onDocumentClick() {
    this.isChapterDropdownOpen.set(false);
  }

  // File states
  attachmentsToSave = signal<Attachment[]>([]);
  isUploading = signal(false);

  constructor() {
    this.contentForm = this.fb.group({
      name: ['', Validators.required],
      title: [''],
      sort_order: [0],
      is_active: [true],
      text_content: [''],
      urls: this.fb.array([this.fb.control('')])
    });
  }

  get urlControls() {
    return (this.contentForm.get('urls') as FormArray).controls;
  }

  addUrlField() {
    (this.contentForm.get('urls') as FormArray).push(this.fb.control(''));
  }

  removeUrlField(index: number) {
    const urls = this.contentForm.get('urls') as FormArray;
    if (urls.length > 1) {
      urls.removeAt(index);
    } else {
      urls.at(0).setValue('');
    }
  }

  ngOnInit(): void {
    this.loadContents();
    this.loadChapters();
  }

  loadContents(): void {
    this.contentService.getAll().subscribe({
      next: (data) => this.contents.set(data),
      error: () => this.showFeedback('error', 'Failed to load contents'),
    });
  }

  loadChapters(): void {
    this.chapterService.getAll().subscribe({
      next: (data) => this.chapters.set(data),
      error: () => this.showFeedback('error', 'Failed to load chapters'),
    });
  }



  initializeEditorJS(initialData?: any): void {
    if (this.editorjsInstance) {
      this.editorjsInstance.destroy();
      this.editorjsInstance = null;
    }

    setTimeout(() => {
      this.editorjsInstance = new EditorJS({
        holder: 'editorjs',
        data: initialData || {},
        // Word-style formatting: inline tools in the selection toolbar, alignment on every text block
        inlineToolbar: ['bold', 'italic', 'underline', 'strike', 'textColor', 'marker', 'superscript', 'subscript', 'link'],
        tunes: ['alignment'],
        tools: {
          underline: { class: UnderlineInlineTool as any, shortcut: 'CMD+U' },
          strike: { class: StrikeInlineTool as any },
          textColor: { class: TextColorInlineTool as any },
          marker: { class: HighlightInlineTool as any, shortcut: 'CMD+SHIFT+H' },
          superscript: { class: SuperscriptInlineTool as any },
          subscript: { class: SubscriptInlineTool as any },
          alignment: { class: AlignmentTune as any },
          activity: {
            class: ActivityBlock,
            inlineToolbar: true
          },
          header: {
            class: Header as any,
            inlineToolbar: true,
            config: { levels: [1, 2, 3, 4], defaultLevel: 2 }
          },
          image: {
            class: ImageTool,
            config: {
              // Upload through HttpClient so the auth token and the configured API URL are used
              uploader: {
                uploadByFile: async (file: File) => {
                  try {
                    const res: any = await firstValueFrom(this.contentService.uploadFile(file));
                    const url = res?.url || res?.file?.url;
                    return url ? { success: 1, file: { url } } : { success: 0 };
                  } catch {
                    return { success: 0 };
                  }
                },
                uploadByUrl: async (url: string) => ({ success: 1, file: { url } })
              }
            }
          },
          list: {
            class: List as any,
            inlineToolbar: true,
            config: {
              defaultStyle: 'unordered'
            }
          },
          table: {
            class: Table as any,
            inlineToolbar: true
          }
        },
        placeholder: 'Start writing your lesson content... Press Tab or type "/" for interactive activities!'
      });
    }, 100);
  }

  /** Option C: converts a Word file into blocks and adds them where the caret is (or at the end). */
  async onImportWord(file: File): Promise<void> {
    const editor = this.editorjsInstance;
    if (!editor) return;
    this.isImportingWord.set(true);
    try {
      const { blocks, warnings } = await this.documentImport.docxToBlocks(file);
      if (!blocks.length) {
        this.showFeedback('error', 'No text was found in this Word file.');
        return;
      }
      const current = editor.blocks.getCurrentBlockIndex();
      // An empty editor has one blank paragraph: replace it instead of keeping a blank line on top.
      const onlyBlank = editor.blocks.getBlocksCount() === 1 && !(editor.blocks.getBlockByIndex(0)?.holder?.textContent || '').trim();
      let index = onlyBlank ? 0 : (current >= 0 ? current + 1 : editor.blocks.getBlocksCount());
      for (const block of blocks) {
        editor.blocks.insert(block.type, block.data, undefined, index++, false);
      }
      if (onlyBlank) editor.blocks.delete(index);
      const imageNote = warnings.some((w) => /image/i.test(w)) ? ' Some pictures could not be imported.' : '';
      this.showFeedback('success', `Imported ${blocks.length} blocks from ${file.name}.${imageNote} Check the result, then save.`);
      if (!this.contentForm.value.name) {
        this.contentForm.patchValue({ name: file.name.replace(/\.docx$/i, '') });
      }
    } catch (err) {
      console.error('Word import failed', err);
      this.showFeedback('error', 'Could not read this Word file. Only .docx files are supported (save .doc files as .docx first).');
    } finally {
      this.isImportingWord.set(false);
    }
  }

  openQuestionImport(): void {
    this.isQuestionImportOpen.set(true);
  }

  /** Phase 1/2: links the activities created by the import dialog into the lesson. */
  onQuestionsImported(activities: Activity[]): void {
    this.isQuestionImportOpen.set(false);
    const editor = this.editorjsInstance;
    if (!editor) return;
    const current = editor.blocks.getCurrentBlockIndex();
    let index = current >= 0 ? current + 1 : editor.blocks.getBlocksCount();
    for (const act of activities) {
      editor.blocks.insert('activity', {
        type: 'activity_reference',
        activityReferenceId: act.id,
        activityReferenceTitle: act.title,
        activityReferenceType: act.type,
      }, undefined, index++, false);
    }
  }

  showCreateForm(): void {
    this.resetForm();
    this.isFormVisible.set(true);
    this.initializeEditorJS({});
  }

  onMultipleFileChange(event: any): void {
    const files = event.target.files as FileList;
    if (files && files.length > 0) {
      this.isUploading.set(true);
      const uploadObservables = Array.from(files).map(file => 
        this.contentService.uploadFile(file).pipe(
          catchError(err => {
            console.error('Upload failed for', file.name, err);
            this.showFeedback('error', `Failed to upload ${file.name}`);
            return of(null);
          })
        )
      );

      forkJoin(uploadObservables).subscribe(results => {
        const successfulUploads = results.filter(res => res !== null) as Attachment[];
        this.attachmentsToSave.update(curr => [...curr, ...successfulUploads]);
        this.isUploading.set(false);
        this.showFeedback('success', 'Files uploaded successfully. You can now set alias names.');
      });
    }
    event.target.value = '';
  }

  removeAttachment(index: number): void {
    this.attachmentsToSave.update(curr => {
      const updated = [...curr];
      updated.splice(index, 1);
      return updated;
    });
  }

  viewFile(url: string): void {
    window.open(url, '_blank');
  }

  onSubmit(): void {
    if (this.contentForm.invalid) {
      this.contentForm.markAllAsTouched();
      this.showFeedback('error', 'Please fill all required fields correctly.');
      return;
    }

    if (this.editorjsInstance) {
      this.editorjsInstance.save().then((outputData) => {
        const jsonStr = JSON.stringify(outputData);
        this.contentForm.patchValue({ text_content: jsonStr });
        this.submitPayload();
      }).catch((error) => {
        console.error('Saving failed: ', error);
        this.showFeedback('error', 'Failed to save block editor content.');
      });
    } else {
      this.submitPayload();
    }
  }

  submitPayload(): void {
    const contentData = {
      ...this.contentForm.value,
      attachments: this.attachmentsToSave(),
      chapter_ids: this.selectedChapterIds()
    };

    if (this.isEditMode()) {
      const id = this.currentContentId();
      if (id) {
        this.contentService.update(id, contentData).subscribe({
          next: () => {
            this.showFeedback('success', 'Content updated successfully');
            this.isFormVisible.set(false);
            this.loadContents();
            this.resetForm();
          },
          error: (err) => this.showFeedback('error', err.error?.message || 'Failed to update content'),
        });
      }
    } else {
      this.contentService.create(contentData).subscribe({
        next: () => {
          this.showFeedback('success', 'Content created successfully');
          this.isFormVisible.set(false);
          this.loadContents();
          this.resetForm();
        },
        error: (err) => this.showFeedback('error', err.error?.message || 'Failed to create content'),
      });
    }
  }



  editContent(content: ContentData): void {
    this.isEditMode.set(true);
    this.currentContentId.set(content.id!);
    this.contentForm.patchValue({
      name: content.name,
      title: content.title,
      sort_order: content.sort_order,
      is_active: content.is_active,
      text_content: content.text_content,
    });

    // Detect if content is EditorJS block JSON
    let parsedJson: any = {};
    try {
      if (content.text_content && content.text_content.trim().startsWith('{')) {
        parsedJson = JSON.parse(content.text_content);
      }
    } catch(e) {}

    this.initializeEditorJS(parsedJson);
    
    // Patch URLs
    const urlArray = this.contentForm.get('urls') as FormArray;
    urlArray.clear();
    const urls = content.urls || (content.external_url ? (Array.isArray(content.external_url) ? content.external_url : [content.external_url]) : ['']);
    urls.forEach((url: string) => urlArray.push(this.fb.control(url)));

    // Load existing attachments
    if (content.attachments) {
      this.attachmentsToSave.set([...content.attachments]);
    } else {
      this.attachmentsToSave.set([]);
    }

    this.selectedChapterIds.set((content as any).chapters ? (content as any).chapters.map((c: any) => c.id) : []);
    this.isFormVisible.set(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  deleteContent(id: number): void {
    if (confirm('Are you sure you want to delete this content?')) {
      this.contentService.delete(id).subscribe({
        next: () => {
          this.showFeedback('error', 'Content deleted successfully');
          this.loadContents();
        },
        error: () => this.showFeedback('error', 'Failed to delete content'),
      });
    }
  }

  resetForm(): void {
    if (this.editorjsInstance) {
      this.editorjsInstance.destroy();
      this.editorjsInstance = null;
    }

    this.contentForm.reset({ is_active: true, sort_order: 0 });
    const urlArray = this.contentForm.get('urls') as FormArray;
    urlArray.clear();
    urlArray.push(this.fb.control(''));
    
    this.selectedChapterIds.set([]);
    this.attachmentsToSave.set([]);
    
    this.isEditMode.set(false);
    this.currentContentId.set(null);
  }

  isPreviewJsonContent(text?: string): boolean {
    if (!text) return false;
    const trimmed = text.trim();
    return trimmed.startsWith('{') && trimmed.endsWith('}');
  }

  getParsedPreviewBlocks(text?: string): any[] {
    if (!text) return [];
    try {
      const data = JSON.parse(text);
      return data.blocks || [];
    } catch (e) {
      return [];
    }
  }

  /** Number of activity blocks in a content (shown once as a note instead of the activities). */
  countActivityBlocks(text?: string): number {
    return this.getParsedPreviewBlocks(text).filter((b: any) => b?.type === 'activity').length;
  }

  alignClass(block: any): string {
    return alignmentClass(block);
  }

  getItemText(item: any): string {
    if (typeof item === 'object' && item !== null) {
      return item.content || '';
    }
    return item || '';
  }

  showPreview(content: ContentData): void {
    this.previewContent.set(content);
  }

  closePreview(): void {
    this.previewContent.set(null);
  }


  cancelForm(): void {
    this.resetForm();
    this.isFormVisible.set(false);
  }

  toggleChapterDropdown(event: Event): void {
    event.stopPropagation();
    this.isChapterDropdownOpen.update(v => !v);
  }

  onChapterSearch(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.chapterSearchQuery.set(target.value);
  }

  toggleChapterSelection(id: number): void {
    this.selectedChapterIds.update(ids => {
      if (ids.includes(id)) {
        return ids.filter(i => i !== id);
      } else {
        return [...ids, id];
      }
    });
  }

  toggleAllChapters(): void {
    if (this.allChaptersSelected()) {
      this.selectedChapterIds.set([]);
    } else {
      this.selectedChapterIds.set(this.chapters().map(c => c.id!));
    }
  }

  isChapterSelected(id: number): boolean {
    return this.selectedChapterIds().includes(id);
  }

  getSelectedChaptersLabel(): string {
    const count = this.selectedChapterIds().length;
    if (count === 0) return 'Select Chapters';
    if (count === 1) {
      const chapter = this.getChapterById(this.selectedChapterIds()[0]);
      return chapter ? chapter.name : '1 chapter selected';
    }
    return `${count} chapters selected`;
  }

  getChapterById(id: number): ChapterData | undefined {
    return this.chapters().find(c => c.id === id);
  }

  private showFeedback(type: 'success' | 'error', text: string): void {
    this.notificationService.show(type, text);
  }
}
