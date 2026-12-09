<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\PackageController;
use App\Http\Controllers\TenantController;
use App\Http\Controllers\PropertyController;
use App\Http\Controllers\CourseController;
use App\Http\Controllers\LevelController;
use App\Http\Controllers\ChapterController;
use App\Http\Controllers\AssessmentController;
use App\Http\Controllers\LearningProgressController;
use App\Http\Controllers\LearningModeController;
use App\Http\Controllers\ContentController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\AnnouncementController;
use App\Http\Controllers\LiveClassController;
use App\Http\Controllers\MediaProxyController;

/*
|--------------------------------------------------------------------------
| Public Routes
|--------------------------------------------------------------------------
*/
Route::post('/register', [AuthController::class, 'register']);
Route::post('/login', [AuthController::class, 'login'])->name('login');
Route::get('/tenants/brand/{code}', [TenantController::class, 'getBranding']);
Route::get('/tenants/public-list', [TenantController::class, 'getPublicList']);

// Secure Media Proxy & Streaming Routes (Authenticates via Bearer header or ?token= parameter)
Route::get('/media/stream', [MediaProxyController::class, 'streamMedia']);
Route::get('/media/attachment/{id}', [MediaProxyController::class, 'streamAttachment']);
Route::get('/media/live-class-attachment/{id}', [MediaProxyController::class, 'streamLiveClassAttachment']);

/*
|--------------------------------------------------------------------------
| Protected & Tenant-Scoped Routes
|--------------------------------------------------------------------------
*/
Route::middleware(['auth:sanctum', 'identify.tenant'])->group(function () {
    
    // Auth profile endpoints
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::get('/me', [AuthController::class, 'me']);
    
    // Common Routes
    Route::get('dashboard/tenant-stats', [DashboardController::class, 'getTenantStats']);
    Route::get('announcements', [AnnouncementController::class, 'index']);
    Route::post('media/generate-view-url', [MediaProxyController::class, 'generateViewUrl']);

    // Admin/Staff Routes for Announcements
    Route::middleware(['role:super_admin,admin,staff'])->group(function () {
        Route::post('announcements', [AnnouncementController::class, 'store']);
        Route::delete('announcements/{announcement}', [AnnouncementController::class, 'destroy']);
    });

    // Live Classes Routes
    Route::get('live-classes', [LiveClassController::class, 'index']);
    Route::get('live-classes/upcoming', [LiveClassController::class, 'upcoming']);

    Route::middleware(['role:super_admin,admin,staff'])->group(function () {
        Route::post('live-classes', [LiveClassController::class, 'store']);
        Route::put('live-classes/{liveClass}', [LiveClassController::class, 'update']);
        Route::delete('live-classes/{liveClass}', [LiveClassController::class, 'destroy']);
        Route::post('live-classes/{liveClass}/attachments', [LiveClassController::class, 'uploadAttachments']);
        Route::delete('live-classes/attachments/{attachment}', [LiveClassController::class, 'deleteAttachment']);
    });

    /*
     * 👑 Super Admin Only Modifiers
     */
    Route::middleware(['role:super_admin'])->group(function () {
        Route::post('tenants', [TenantController::class, 'store']);
        Route::put('tenants/{tenant}', [TenantController::class, 'update']);
        Route::delete('tenants/{tenant}', [TenantController::class, 'destroy']);

        Route::post('packages', [PackageController::class, 'store']);
        Route::put('packages/{package}', [PackageController::class, 'update']);
        Route::delete('packages/{package}', [PackageController::class, 'destroy']);
    });

    /*
     * 🏢 Tenant Admin and Super Admin Resources
     */
    Route::middleware(['role:super_admin,admin,tenant_admin'])->group(function () {
        Route::get('tenants', [TenantController::class, 'index']);
        Route::get('tenants/{tenant}', [TenantController::class, 'show']);
        Route::put('tenants/{tenant}/branding', [TenantController::class, 'updateBranding']);
        Route::post('tenants/{tenant}/upload-logo', [TenantController::class, 'uploadLogo']);

        Route::get('packages', [PackageController::class, 'index']);
        Route::get('packages/{package}', [PackageController::class, 'show']);

        Route::apiResource('properties', PropertyController::class);
        
        // Course-Package-Level mapping (Consolidated in PackageController)
        Route::post('packages/{packageId}/levels', [PackageController::class, 'mapLevels']);
        Route::delete('packages/{packageId}/levels/{levelId}', [PackageController::class, 'unmapLevel']);
    });

    /*
     * 🏫 Staff (Super Admin, Admin, Staff) Resources
     */
    Route::middleware(['role:super_admin,admin,staff'])->group(function () {
        Route::post('courses', [CourseController::class, 'store']);
        Route::put('courses/{course}', [CourseController::class, 'update']);
        Route::delete('courses/{course}', [CourseController::class, 'destroy']);
        Route::post('users/import', [AuthController::class, 'batchImport']);
        Route::get('users', [AuthController::class, 'getUsers']);
        Route::put('users/{user}', [AuthController::class, 'updateUser']);
        Route::delete('users/{user}', [AuthController::class, 'destroyUser']);
        Route::get('users/{userId}/progress-stats', [DashboardController::class, 'getStudentStatsForStaff']);
        Route::get('dashboard/tenant-stats', [DashboardController::class, 'getTenantStats']);
        
        Route::post('levels', [LevelController::class, 'store']);
        Route::put('levels/{level}', [LevelController::class, 'update']);
        Route::delete('levels/{level}', [LevelController::class, 'destroy']);

        Route::post('chapters', [ChapterController::class, 'store']);
        Route::put('chapters/{chapter}', [ChapterController::class, 'update']);
        Route::delete('chapters/{chapter}', [ChapterController::class, 'destroy']);

        Route::post('contents', [ContentController::class, 'store']);
        Route::put('contents/{content}', [ContentController::class, 'update']);
        Route::delete('contents/{content}', [ContentController::class, 'destroy']);
        Route::post('contents/upload', [ContentController::class, 'upload']);
        Route::post('question-import/smart', [App\Http\Controllers\QuestionImportController::class, 'smartExtract']);

        Route::post('assessments', [AssessmentController::class, 'store']);
        Route::put('assessments/{assessment}', [AssessmentController::class, 'update']);
        Route::delete('assessments/{assessment}', [AssessmentController::class, 'destroy']);
        Route::get('assessments/{assessmentId}/student-scores', [AssessmentController::class, 'getStudentScores']);

        Route::post('learning-modes', [LearningModeController::class, 'store']);
        Route::put('learning-modes/{learning_mode}', [LearningModeController::class, 'update']);
        Route::delete('learning-modes/{learning_mode}', [LearningModeController::class, 'destroy']);

        Route::post('activities', [App\Http\Controllers\ActivityController::class, 'store']);
        Route::post('activities/bulk-delete', [App\Http\Controllers\ActivityController::class, 'bulkDestroy']);
        Route::put('activities/{activity}', [App\Http\Controllers\ActivityController::class, 'update']);
        Route::delete('activities/{activity}', [App\Http\Controllers\ActivityController::class, 'destroy']);

        // Level-Chapter mapping (Consolidated in LevelController)
        Route::post('levels/{levelId}/chapters', [LevelController::class, 'mapChapters']);
        Route::delete('levels/{levelId}/chapters/{chapterId}', [LevelController::class, 'unmapChapter']);
        Route::post('levels/{levelId}/chapters/reorder', [LevelController::class, 'reorderChapters']);

        // Chapter-Level mapping (Consolidated in ChapterController)
        Route::post('chapters/{chapterId}/levels', [ChapterController::class, 'mapLevels']);
    });

    /*
     * 🎓 Shared/Student Access Resources
     */
    // Course player structure is read-only for players
    Route::get('courses', [CourseController::class, 'index']);
    Route::get('courses/{course}', [CourseController::class, 'show']);
    Route::get('courses/{course}/player-structure', [CourseController::class, 'getPlayerStructure']);

    Route::get('levels', [LevelController::class, 'index']);
    Route::get('levels/{level}', [LevelController::class, 'show']);
    Route::get('levels/{levelId}/chapters', [LevelController::class, 'getChapters']);

    Route::get('chapters', [ChapterController::class, 'index']);
    Route::get('chapters/{chapter}', [ChapterController::class, 'show']);
    Route::get('chapters/{chapterId}/levels', [ChapterController::class, 'getLevels']);

    Route::get('contents', [ContentController::class, 'index']);
    Route::get('contents/{content}', [ContentController::class, 'show']);

    Route::get('assessments', [AssessmentController::class, 'index']);
    Route::get('assessments/{assessment}', [AssessmentController::class, 'show']);

    Route::get('learning-modes', [LearningModeController::class, 'index']);
    Route::get('learning-modes/{learning_mode}', [LearningModeController::class, 'show']);

    Route::get('activities', [App\Http\Controllers\ActivityController::class, 'index']);
    Route::get('activities/{activity}', [App\Http\Controllers\ActivityController::class, 'show']);

    // ElevenLabs child voice (audio is cached per sentence)
    Route::post('tts', [App\Http\Controllers\TtsController::class, 'speak'])->middleware('throttle:120,1');

    Route::get('packages/{packageId}/levels', [PackageController::class, 'getLevels']);

    // Assessment submission
    Route::post('assessments/{assessmentId}/submit', [AssessmentController::class, 'submitAttempt']);

    // Student Dashboard stats
    Route::get('student/dashboard', [DashboardController::class, 'getStudentStats']);

    // Learning progress tracking
    Route::get('users/{userId}/courses/{courseId}/progress', [LearningProgressController::class, 'getUserProgress']);
    Route::get('users/{userId}/levels/{levelId}/access', [LearningProgressController::class, 'getLevelAccess']);
    Route::get('users/{userId}/levels/{levelId}/chapters/progress', [LearningProgressController::class, 'getChapterProgress']);
    Route::get('chapters/{chapterId}/progress', [LearningProgressController::class, 'getContentProgress']);
    Route::post('chapters/{chapterId}/complete', [LearningProgressController::class, 'completeChapter']);
    Route::post('chapters/{chapterId}/contents/{contentId}/complete', [LearningProgressController::class, 'completeContent']);

    // Profile Settings & dynamic updates
    Route::put('/profile', [AuthController::class, 'updateProfile']);
    Route::put('/profile/settings', [AuthController::class, 'updateSettings']);

    // Record student activity for XP & streak tracking
    Route::post('student/record-activity', [DashboardController::class, 'recordActivity']);
    Route::post('dashboard/record-activity', [DashboardController::class, 'recordActivity']);
});
