<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Text-to-speech with ElevenLabs.
 *
 * POST /api/tts  { text: "Hello", lang?: "en-US" }  ->  { url: "https://.../storage/tts/<hash>.mp3" }
 *
 * Each sentence is generated once and kept in storage/app/public/tts, so repeated
 * sentences cost nothing. The API key never leaves the server. When ElevenLabs is not
 * configured or fails, it answers 503 and the apps fall back to the device voice.
 */
class TtsController extends Controller
{
    public function speak(Request $request)
    {
        $validated = $request->validate([
            'text' => 'required|string|max:2500',
            'lang' => 'nullable|string|max:10',
        ]);

        $config = config('services.elevenlabs');
        if (empty($config['key']) || empty($config['voice_id'])) {
            return response()->json(['error' => 'Text-to-speech is not configured'], 503);
        }

        $text = trim(preg_replace('/\s+/u', ' ', $validated['text']));
        if ($text === '') {
            return response()->json(['error' => 'Empty text'], 422);
        }

        // Same text + voice settings -> same file
        $hash = sha1(implode('|', [$config['voice_id'], $config['model'], $config['speed'], $text]));
        $path = 'tts/' . substr($hash, 0, 2) . '/' . $hash . '.mp3';
        $disk = Storage::disk('public');

        if (!$disk->exists($path)) {
            $response = Http::withHeaders([
                'xi-api-key' => $config['key'],
                'Accept' => 'audio/mpeg',
            ])
                ->timeout(30)
                ->post("https://api.elevenlabs.io/v1/text-to-speech/{$config['voice_id']}?output_format=mp3_44100_128", [
                    'text' => $text,
                    'model_id' => $config['model'],
                    'voice_settings' => [
                        'stability' => 0.5,
                        'similarity_boost' => 0.75,
                        'speed' => $config['speed'],
                    ],
                ]);

            if (!$response->successful() || $response->body() === '') {
                Log::warning('ElevenLabs TTS failed', ['status' => $response->status(), 'body' => mb_substr($response->body(), 0, 500)]);
                return response()->json(['error' => 'Text-to-speech failed'], 503);
            }

            $disk->put($path, $response->body());
        }

        return response()->json(['url' => asset('storage/' . $path)]);
    }
}
