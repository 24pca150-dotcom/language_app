<?php

namespace App\Http\Controllers;

use App\Services\QuestionExtractionService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class QuestionImportController extends Controller
{
    /**
     * Smart Import: reads questions from a PDF, a photo, or text extracted from a Word file.
     */
    public function smartExtract(Request $request, QuestionExtractionService $service)
    {
        $request->validate([
            'file' => 'required_without:text|file|mimetypes:application/pdf,image/png,image/jpeg,image/webp,image/gif|max:20480',
            'text' => 'required_without:file|nullable|string|max:300000',
        ]);

        $file = $request->file('file');

        try {
            $result = $service->extract(
                $file?->getRealPath(),
                $file?->getMimeType(),
                $request->input('text'),
            );
        } catch (RuntimeException $e) {
            Log::warning('Smart question import failed', [
                'user_id' => $request->user()?->id,
                'error' => $e->getMessage(),
                'cause' => $e->getPrevious()?->getMessage(),
            ]);

            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json($result);
    }
}
