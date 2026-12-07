<?php

namespace App\Services;

use Anthropic\Client;
use Anthropic\Core\Exceptions\APIConnectionException;
use Anthropic\Core\Exceptions\APIStatusException;
use GuzzleHttp\Client as GuzzleClient;
use RuntimeException;

/**
 * "Smart Import" (Phase 2): reads a question paper with Claude and returns the
 * questions in the shape the content editor's import preview expects.
 *
 * Accepts a PDF (text or scanned), a photo of a page, or plain text already
 * extracted from a Word file in the browser.
 */
class QuestionExtractionService
{
    private const SYSTEM_PROMPT = <<<'PROMPT'
You extract practice questions from school worksheets and question papers so a teacher can import them into a language-learning app for children.

Return every question in the document, in the order it appears. Do not invent questions that are not in the document. Keep the original wording and language (English, Tamil or any other language); fix only obvious typing mistakes and drop question numbers, marks like "(2 marks)" and option letters.

Map each question to one type:
- mcq: one correct option out of several. Put the options in `options` and mark the right one with is_correct.
- true_false: a statement that is true or false. Use options [{"text":"True"},{"text":"False"}] with the right one marked.
- fill_blanks: a sentence with gaps. Put it in `text` with each answer in square brackets, e.g. "The sun [rises] in the east." If the paper gives choices for a gap, write them inside the brackets separated by |, correct one first: "I [am|is|are] a student."
- match: "match the following". One item per exercise with every pair in `pairs`, left column in `left` and its correct partner in `right`.
- sequencing: "arrange in order". Put the steps in `items` in the correct order.
- flashcard: a word with its meaning or translation (vocabulary lists). Word in `front`, meaning in `back`.

Answers: use the answer given in the document (ticked or circled options, bold or underlined text, an "Answer:" line, or an answer key at the end matched by question number) and set answer_source to "document". If the document gives no answer, work out the correct one yourself and set answer_source to "suggested" so the teacher checks it. If an item cannot be answered from the text (for example it depends on a picture you cannot see), still include it with your best answer and answer_source "suggested".

Leave fields that do not apply to a type empty ("" or []). Use `explanation` only when the document gives a reason or explanation. Use `notes` for anything the teacher should know, such as unreadable parts or questions you skipped because they need drawing or long writing; otherwise leave it empty.
PROMPT;

    /** HTTP client used for the API call; replaceable in tests. */
    public ?GuzzleClient $transporter = null;

    public function extract(?string $filePath, ?string $mimeType, ?string $text): array
    {
        $apiKey = config('services.anthropic.key');
        if (empty($apiKey)) {
            throw new RuntimeException('Smart Import is not set up: add ANTHROPIC_API_KEY to the backend .env file.');
        }

        $client = new Client(
            apiKey: $apiKey,
            requestOptions: [
                'transporter' => $this->transporter ?? new GuzzleClient(['timeout' => 240]),
                'maxRetries' => 2,
            ],
        );

        $content = [];
        if ($filePath) {
            $data = base64_encode(file_get_contents($filePath));
            if ($mimeType === 'application/pdf') {
                $content[] = [
                    'type' => 'document',
                    'source' => ['type' => 'base64', 'mediaType' => 'application/pdf', 'data' => $data],
                ];
            } else {
                $content[] = [
                    'type' => 'image',
                    'source' => ['type' => 'base64', 'mediaType' => $mimeType, 'data' => $data],
                ];
            }
            $content[] = ['type' => 'text', 'text' => 'Extract the questions from this document.'];
        } else {
            $content[] = [
                'type' => 'text',
                'text' => "Extract the questions from this document. Tables are written as | cell | cell | rows, and text that was bold, underlined or highlighted in the original ends with \"(marked)\".\n\n<document>\n{$text}\n</document>",
            ];
        }

        try {
            $message = $client->beta->messages->create(
                model: config('services.anthropic.model', 'claude-opus-5-5'),
                maxTokens: 16000,
                system: self::SYSTEM_PROMPT,
                messages: [['role' => 'user', 'content' => $content]],
                outputConfig: [
                    'effort' => 'medium',
                    'format' => ['type' => 'json_schema', 'schema' => self::schema()],
                ],
                // Retry on another model if the main one declines a request for policy reasons.
                fallbacks: 'default',
                betas: ['server-side-fallback-2026-07-01'],
            );
        } catch (APIConnectionException $e) {
            throw new RuntimeException('Could not reach the AI service. Please try again.', 0, $e);
        } catch (APIStatusException $e) {
            $type = method_exists($e, 'getType') ? $e->getType() : null;
            $message = match ($type) {
                'rate_limit_error', 'overloaded_error' => 'The AI service is busy right now. Please try again in a minute.',
                'authentication_error', 'permission_error' => 'The AI service key is not valid. Check ANTHROPIC_API_KEY.',
                'request_too_large' => 'This file is too large for Smart Import. Split it into smaller files.',
                default => 'The AI service could not read this file.',
            };
            throw new RuntimeException($message, 0, $e);
        }

        $stopReason = is_string($message->stopReason) ? $message->stopReason : ($message->stopReason->value ?? null);
        if ($stopReason === 'refusal') {
            throw new RuntimeException('The AI service declined to read this file.');
        }
        if ($stopReason === 'max_tokens') {
            throw new RuntimeException('This file has too many questions to read at once. Split it into smaller files (about 50 questions each).');
        }

        foreach ($message->content as $block) {
            if ($block->type === 'text') {
                $decoded = json_decode($block->text, true);
                if (is_array($decoded) && isset($decoded['questions'])) {
                    return [
                        'questions' => $decoded['questions'],
                        'notes' => $decoded['notes'] ?? '',
                    ];
                }
            }
        }

        throw new RuntimeException('The AI service returned an unexpected answer. Please try again.');
    }

    private static function schema(): array
    {
        $string = ['type' => 'string'];

        return [
            'type' => 'object',
            'properties' => [
                'questions' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'properties' => [
                            'type' => ['type' => 'string', 'enum' => ['mcq', 'true_false', 'fill_blanks', 'match', 'sequencing', 'flashcard']],
                            'question' => $string,
                            'options' => [
                                'type' => 'array',
                                'items' => [
                                    'type' => 'object',
                                    'properties' => ['text' => $string, 'is_correct' => ['type' => 'boolean']],
                                    'required' => ['text', 'is_correct'],
                                    'additionalProperties' => false,
                                ],
                            ],
                            'text' => $string,
                            'pairs' => [
                                'type' => 'array',
                                'items' => [
                                    'type' => 'object',
                                    'properties' => ['left' => $string, 'right' => $string],
                                    'required' => ['left', 'right'],
                                    'additionalProperties' => false,
                                ],
                            ],
                            'items' => ['type' => 'array', 'items' => $string],
                            'front' => $string,
                            'back' => $string,
                            'explanation' => $string,
                            'answer_source' => ['type' => 'string', 'enum' => ['document', 'suggested']],
                        ],
                        'required' => ['type', 'question', 'options', 'text', 'pairs', 'items', 'front', 'back', 'explanation', 'answer_source'],
                        'additionalProperties' => false,
                    ],
                ],
                'notes' => $string,
            ],
            'required' => ['questions', 'notes'],
            'additionalProperties' => false,
        ];
    }
}
