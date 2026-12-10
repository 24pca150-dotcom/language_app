<?php

namespace Database\Seeders;

use App\Models\Activity;
use Illuminate\Database\Seeder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Adds all 8 games to every chapter, with questions taken from that chapter's lessons.
 *
 *   php artisan db:seed --class=GamesSeeder
 *
 * Safe to run again: a game that already exists (same course + type + title) keeps the questions
 * edited in the Activity Builder, and it is only linked to a lesson that does not have it yet.
 * Run it after ContentSnapshotSeeder, which rewrites the lessons.
 *
 * Question format:  'Question | right answer | wrong answer | wrong answer'
 */
class GamesSeeder extends Seeder
{
    private const NAMES = [
        'word_ninja' => 'Word Ninja',
        'balloon_pop' => 'Balloon Pop',
        'car_racer' => 'Car Racer',
        'flappy_word' => 'Flappy Word',
        'space_defender' => 'Space Defender',
        'fish_catcher' => 'Fish Catcher',
        'frog_jump' => 'Frog Jump',
        'whack_word' => 'Whack-a-Word',
    ];

    public function run(): void
    {
        $created = $linked = 0;
        $skipped = [];

        DB::transaction(function () use (&$created, &$linked, &$skipped) {
            foreach ($this->chapters() as $code => $chapter) {
                $chapterId = DB::table('chapters')->where('code', $code)->where('name', $chapter['name'])->value('id')
                    ?? DB::table('chapters')->where('name', $chapter['name'])->value('id');
                if (!$chapterId) {
                    $skipped[] = $chapter['name'];
                    continue;
                }

                $courseId = $this->courseIdFor($chapterId);

                foreach ($chapter['lessons'] as $lessonName => $games) {
                    $lesson = $this->lessonFor($chapterId, $lessonName);

                    foreach ($games as $type => $game) {
                        $title = $chapter['name'] . ' – ' . self::NAMES[$type];
                        $activity = Activity::firstOrCreate(
                            ['course_id' => $courseId, 'type' => $type, 'title' => $title],
                            ['cover_image' => Activity::defaultCoverFor($type), 'data_json' => $this->gameData($type, $game)],
                        );
                        $created += $activity->wasRecentlyCreated ? 1 : 0;
                        $linked += $this->link($lesson, $activity) ? 1 : 0;
                    }
                }
            }
        });

        $this->command?->info("Games seeded: {$created} games created, {$linked} added to lessons.");
        if ($skipped) {
            $this->command?->warn('Chapters not found, skipped: ' . implode(', ', $skipped));
        }
    }

    /** The course a chapter belongs to: chapter -> level -> course. */
    private function courseIdFor(int $chapterId): ?int
    {
        return DB::table('level_chapter')
            ->join('course_package_levels', 'course_package_levels.level_id', '=', 'level_chapter.level_id')
            ->where('level_chapter.chapter_id', $chapterId)
            ->orderBy('course_package_levels.id')
            ->value('course_package_levels.course_id');
    }

    /** The named lesson, else the chapter's last lesson, else a new "Games" lesson. Returns the content id. */
    private function lessonFor(int $chapterId, string $name): int
    {
        /** @var Collection $lessons only lessons whose text can hold activity blocks */
        $lessons = DB::table('contents')
            ->join('content_chapters', 'content_chapters.content_id', '=', 'contents.id')
            ->where('content_chapters.chapter_id', $chapterId)
            ->where('contents.is_active', true)
            ->orderBy('contents.sort_order')->orderBy('contents.id')
            ->get(['contents.id', 'contents.name', 'contents.text_content'])
            ->filter(fn ($c) => is_array(json_decode((string) $c->text_content)?->blocks ?? null));

        $lesson = $lessons->firstWhere('name', $name) ?? $lessons->last();
        if ($lesson) {
            return $lesson->id;
        }

        $id = DB::table('contents')->insertGetId([
            'name' => 'Games', 'sort_order' => 99, 'is_active' => true,
            'text_content' => json_encode(['blocks' => []]), 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('content_chapters')->insert([
            'content_id' => $id, 'chapter_id' => $chapterId, 'sort_order' => 99, 'created_at' => now(), 'updated_at' => now(),
        ]);

        return $id;
    }

    /** Adds the game to the end of the lesson, unless it is already there. */
    private function link(int $contentId, Activity $activity): bool
    {
        // Decoded as objects (not arrays) so the other blocks are written back exactly as they were
        $doc = json_decode(DB::table('contents')->where('id', $contentId)->value('text_content'));
        foreach ($doc->blocks as $block) {
            if (($block->type ?? '') === 'activity' && (int) ($block->data->activityReferenceId ?? 0) === $activity->id) {
                return false;
            }
        }

        $doc->blocks[] = [
            'type' => 'activity',
            'data' => [
                'type' => 'activity_reference',
                'activityReferenceId' => $activity->id,
                'activityReferenceTitle' => $activity->title,
                'activityReferenceType' => $activity->type,
            ],
        ];
        DB::table('contents')->where('id', $contentId)->update([
            'text_content' => json_encode($doc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
            'updated_at' => now(),
        ]);

        return true;
    }

    /** Turns the short notation below into the data_json each game reads. */
    private function gameData(string $type, array $game): array
    {
        if (isset($game['right'])) { // Word Ninja, Balloon Pop
            return [
                'type' => $type,
                'question' => $game['question'],
                'speed' => 'normal',
                'correctWords' => explode(', ', $game['right']),
                'wrongWords' => explode(', ', $game['wrong']),
                'explanation' => '',
            ];
        }

        $data = ['type' => $type, 'speed' => 'normal', 'explanation' => ''];
        foreach ($game as $i => $line) {
            [$question, $right, $wrong, $wrong2] = array_pad(explode(' | ', $line), 4, null);
            $wrongs = array_values(array_filter([$wrong, $wrong2], fn ($w) => $w !== null));

            if ($type === 'space_defender') {
                $data['challenges'][] = ['question' => $question, 'targetWord' => $right, 'distractors' => $wrongs];
            } elseif ($type === 'flappy_word') {
                $options = [['text' => $right, 'isCorrect' => true], ['text' => $wrong, 'isCorrect' => false]];
                $options = in_array($i, [1, 2, 4], true) ? array_reverse($options) : $options; // not always on top
                $data['waves'][] = ['question' => $question, 'topOption' => $options[0], 'bottomOption' => $options[1]];
            } else {
                $options = array_map(fn ($w) => ['text' => $w, 'isCorrect' => false], $wrongs);
                array_splice($options, [1, 0, 2, 1, 2][$i % 5], 0, [['text' => $right, 'isCorrect' => true]]); // not always in the same lane
                $data['rounds'][] = ['question' => $question, 'options' => $options];
            }
        }

        return $data;
    }

    /** chapter code => [name, lessons => [lesson name => [game type => questions]]] */
    private function chapters(): array
    {
        return [
            'CH001' => ['name' => 'Homophones', 'lessons' => [
                'What are Homophones?' => [
                    'flappy_word' => [
                        'A lion has a long ___. | tail | tale',
                        'There are seven days in a ___. | week | weak',
                        'Ships sail on the ___. | sea | see',
                        'I bought a ___ of shoes. | pair | pear',
                        'He cried because of the ___. | pain | pane',
                    ],
                    'whack_word' => [
                        'Use the ___ to stop the car. | brake | break | bake',
                        'The ___ ran into the forest. | deer | dear | door',
                        'He ___ the ball over the wall. | threw | through | though',
                        'She ___ the first prize. | won | one | own',
                        'Please be ___ in the library. | quiet | quite | quit',
                    ],
                ],
                'List of Homophones from A to Z' => [
                    'word_ninja' => [
                        'question' => 'Slice only the ANIMALS!',
                        'right' => 'Ant, Bear, Bee, Deer, Hare, Horse, Toad',
                        'wrong' => 'Aunt, Bare, Be, Dear, Hair, Hoarse, Towed',
                    ],
                    'balloon_pop' => [
                        'question' => 'Pop only the FOOD words!',
                        'right' => 'Flour, Berry, Celery, Cereal, Dessert, Steak, Pear, Meat',
                        'wrong' => 'Flower, Bury, Salary, Serial, Desert, Stake, Pair, Meet',
                    ],
                    'fish_catcher' => [
                        "Which word means 'the number 4'? | Four | For | From",
                        "Which word means 'a sweet dish'? | Dessert | Desert | Dust",
                        "Which word means 'a story'? | Tale | Tail | Tall",
                        "Which word means 'not strong'? | Weak | Week | Wake",
                        "Which word means '60 minutes'? | Hour | Our | Are",
                    ],
                    'frog_jump' => [
                        "Which word sounds like 'flower'? | Flour | Floor | Flow",
                        "Which word sounds like 'night'? | Knight | Kite | Light",
                        "Which word sounds like 'right'? | Write | Wrote | Ride",
                        "Which word sounds like 'blue'? | Blew | Blow | Glue",
                        "Which word sounds like 'son'? | Sun | Soon | Sin",
                    ],
                ],
                'Homophones – Exercises' => [
                    'car_racer' => [
                        'I can ___ the birds singing. | hear | here | hair',
                        "My ___ is my father's sister. | aunt | ant | and",
                        'We ___ rice for lunch. | ate | eight | at',
                        'Please ___ a letter to me. | write | right | ride',
                        'The ___ is shining brightly. | sun | son | soon',
                    ],
                    'space_defender' => [
                        "Shoot the word that sounds like 'meet' | meat | mat | mate",
                        "Shoot the word that sounds like 'know' | no | now | not",
                        "Shoot the word that sounds like 'two' | too | tow | toy",
                        "Shoot the word that sounds like 'whole' | hole | hall | hill",
                        "Shoot the word that sounds like 'one' | won | own | on",
                    ],
                ],
            ]],

            'CH002' => ['name' => 'Sounds of Animals', 'lessons' => [
                'List of Animal & Bird Sounds' => [
                    'word_ninja' => [
                        'question' => 'Slice only the BIRD sounds!',
                        'right' => 'Chirp, Tweet, Quack, Caw, Hoot, Coo, Cluck',
                        'wrong' => 'Bark, Moo, Roar, Neigh, Oink, Meow, Bray',
                    ],
                    'balloon_pop' => [
                        'question' => 'Pop the sounds of DOGS and CATS!',
                        'right' => 'Bark, Woof, Arf, Meow, Purr, Mew',
                        'wrong' => 'Moo, Quack, Neigh, Oink, Hoot, Buzz',
                    ],
                    'car_racer' => [
                        'What sound does a cow make? | Moo | Bark | Quack',
                        'What sound does a horse make? | Neigh | Hiss | Caw',
                        'What sound does a lion make? | Roar | Chirp | Bleat',
                        'What sound does a snake make? | Hiss | Moo | Crow',
                        'What sound does a frog make? | Croak | Bark | Neigh',
                    ],
                    'flappy_word' => [
                        "Who makes the sound 'quack'? | Duck | Dog",
                        "Who makes the sound 'buzz'? | Bee | Cow",
                        "Who makes the sound 'trumpet'? | Elephant | Goat",
                        "Who makes the sound 'howl'? | Wolf | Hen",
                        "Who makes the sound 'coo'? | Pigeon | Pig",
                    ],
                    'space_defender' => [
                        'Shoot the sound of a chick | Cheep | Roar | Growl',
                        'Shoot the sound of a pig | Oink | Moo | Caw',
                        'Shoot the sound of an owl | Hoot | Bark | Bray',
                        'Shoot the sound of a donkey | Bray | Quack | Buzz',
                        'Shoot the sound of a sheep | Bleat | Hiss | Crow',
                    ],
                    'fish_catcher' => [
                        'Which animal meows? | Cat | Cow | Frog',
                        'Which animal neighs? | Horse | Sheep | Duck',
                        'Which animal squeaks? | Mouse | Lion | Wolf',
                        'Which animal growls? | Tiger | Hen | Bee',
                        'Which bird crows in the morning? | Rooster | Owl | Parrot',
                    ],
                    'frog_jump' => [
                        'The crow began to ___. | caw | moo | purr',
                        'The bees ___ around the flowers. | buzz | bark | roar',
                        'The turkey began to ___. | gobble | neigh | moo',
                        'The hyena seemed to ___. | laugh | chirp | quack',
                        'The monkeys ___ in the trees. | chatter | trumpet | bleat',
                    ],
                    'whack_word' => [
                        'Which animal trumpets? | Elephant | Mouse | Cat',
                        'Which bird hoots? | Owl | Duck | Hen',
                        'Which animal brays? | Donkey | Dog | Goat',
                        'Which animal hisses? | Snake | Cow | Sheep',
                        'Which insect hums? | Bee | Lion | Bear',
                    ],
                ],
            ]],

            'CH003' => ['name' => 'Parts of Speech', 'lessons' => [
                'Parts of Speech' => [
                    'word_ninja' => [
                        'question' => 'Slice only the VERBS!',
                        'right' => 'Sing, Eat, Write, Read, Bring, Speak, Go',
                        'wrong' => 'Teacher, Chennai, Happy, Under, Quickly, Tiger, And',
                    ],
                    'balloon_pop' => [
                        'question' => 'Pop only the NOUNS!',
                        'right' => 'Tiger, Teacher, Chennai, School, Pen, Apple',
                        'wrong' => 'She, Quickly, Under, Tall, But, Sings',
                    ],
                    'car_racer' => [
                        'Which word is an ADJECTIVE? | Beautiful | Slowly | Teacher',
                        'Which word is a PRONOUN? | They | Table | Jump',
                        'Which word is an ADVERB? | Loudly | Loud | Book',
                        'Which word is a PREPOSITION? | Between | And | Red',
                        'Which word is a CONJUNCTION? | Because | Happy | Run',
                    ],
                    'flappy_word' => [
                        "In 'a red pen', the word 'red' is... | Adjective | Noun",
                        "The word 'Wow!' is... | Interjection | Verb",
                        "The word 'and' is... | Conjunction | Pronoun",
                        "The word 'slowly' is... | Adverb | Adjective",
                        "The word 'she' is... | Pronoun | Noun",
                    ],
                    'space_defender' => [
                        'Shoot the PRONOUN | We | Cat | Big',
                        'Shoot the VERB | Sing | Blue | Under',
                        'Shoot the NOUN | Tiger | Tall | Quickly',
                        'Shoot the PREPOSITION | On | He | Run',
                        'Shoot the INTERJECTION | Ouch! | Green | Jump',
                    ],
                    'fish_catcher' => [
                        'She ___ every morning. (verb) | runs | happy | book',
                        'The cat slept ___ the chair. (preposition) | under | and | she',
                        '___ is my best friend. (pronoun) | He | Slowly | Under',
                        'The ___ boy plays basketball. (adjective) | tall | quickly | jump',
                        'The children played ___. (adverb) | happily | happy | them',
                    ],
                    'frog_jump' => [
                        "The word 'honesty' is... | Noun | Verb | Adverb",
                        "The word 'clever' is... | Adjective | Pronoun | Conjunction",
                        "The word 'sing' is... | Verb | Adjective | Conjunction",
                        "The word 'but' is... | Conjunction | Noun | Verb",
                        "The word 'between' is... | Preposition | Interjection | Verb",
                    ],
                    'whack_word' => [
                        'Which word joins two words? | and | tall | sing',
                        'Which word shows an action? | write | blue | under',
                        'Which word names a place? | Chennai | quickly | they',
                        'Which word describes a noun? | happy | eat | but',
                        'Which word shows a sudden feeling? | Hurray! | table | slowly',
                    ],
                ],
            ]],

            'CH004' => ['name' => 'Alphabets, Vowels & Consonants', 'lessons' => [
                'English Alphabets' => [
                    'car_racer' => [
                        'Which letter comes after D? | E | C | F',
                        'Which letter comes before M? | L | N | K',
                        'Which letter comes after S? | T | R | U',
                        'Which letter is between G and I? | H | J | F',
                        'Which is the last letter? | Z | Y | X',
                    ],
                    'flappy_word' => [
                        "Find the small letter of 'B' | b | d",
                        "Find the capital letter of 'q' | Q | G",
                        "Find the small letter of 'R' | r | n",
                        "Find the capital letter of 'e' | E | F",
                        'How many letters are in the alphabet? | 26 | 21',
                    ],
                ],
                'Vowels' => [
                    'word_ninja' => [
                        'question' => 'Slice only the VOWELS!',
                        'right' => 'A, E, I, O, U',
                        'wrong' => 'B, C, D, F, G, K, M, T',
                    ],
                    'space_defender' => [
                        "Shoot the vowel in 'CAT' | A | C | T",
                        "Shoot the vowel in 'PEN' | E | P | N",
                        "Shoot the vowel in 'FISH' | I | F | H",
                        "Shoot the vowel in 'HOT' | O | H | T",
                        "Shoot the vowel in 'SUN' | U | S | N",
                    ],
                    'frog_jump' => [
                        'Which word begins with a vowel? | Orange | Tiger | Mango',
                        'Which word begins with a vowel? | Umbrella | Garden | School',
                        'Which word begins with a vowel? | Ice | Pen | Fish',
                        'Which word begins with a vowel? | Egg | Book | Cat',
                        'Which word ends with a vowel? | Apple | Tiger | Pencil',
                    ],
                ],
                'Consonants' => [
                    'balloon_pop' => [
                        'question' => 'Pop only the CONSONANTS!',
                        'right' => 'B, C, D, F, G, H, K, M, P, T',
                        'wrong' => 'A, E, I, O, U',
                    ],
                    'fish_catcher' => [
                        "How many letters are in 'Apple'? | 5 | 4 | 6",
                        "How many letters are in 'Teacher'? | 7 | 6 | 8",
                        "How many letters are in 'Cat'? | 3 | 2 | 4",
                        "How many letters are in 'Garden'? | 6 | 5 | 7",
                        "How many letters are in 'Elephant'? | 8 | 7 | 9",
                    ],
                    'whack_word' => [
                        'Unjumble the letters: wolfre | flower | follow | wolf',
                        'Unjumble the letters: lcaned | candle | cancel | dance',
                        'Unjumble the letters: nirat | train | rain | tiny',
                        'Unjumble the letters: ridgeb | bridge | bright | badge',
                        'Unjumble the letters: ronwb | brown | bread | born',
                    ],
                ],
            ]],

            'CH005' => ['name' => 'Compound Words', 'lessons' => [
                'Compound Words' => [
                    'word_ninja' => [
                        'question' => 'Slice only the CLOSED compound words!',
                        'right' => 'notebook, football, sunflower, rainbow, bedroom, airport, cupcake',
                        'wrong' => 'ice cream, bus stop, part-time, ice-cold, hot dog, full moon',
                    ],
                    'flappy_word' => [
                        'Which is an OPEN compound word? | bus stop | rainbow',
                        'Which is a CLOSED compound word? | airport | hot dog',
                        'Which is a HYPHENATED compound word? | part-time | bedroom',
                        'Which is an OPEN compound word? | ice cream | football',
                        'Which is a HYPHENATED compound word? | well-known | full moon',
                    ],
                    'fish_catcher' => [
                        "'post office' is which type? | Open | Closed | Hyphenated",
                        "'mailbox' is which type? | Closed | Open | Hyphenated",
                        "'ice-cold' is which type? | Hyphenated | Open | Closed",
                        "'cell phone' is which type? | Open | Closed | Hyphenated",
                        "'firefly' is which type? | Closed | Open | Hyphenated",
                    ],
                ],
                'List of Compound Words' => [
                    'balloon_pop' => [
                        'question' => "Pop the words that join with 'ROOM'!",
                        'right' => 'Bed, Class, Bath, Dining, Living',
                        'wrong' => 'Rain, Tooth, Cup, Key, Snow, Foot',
                    ],
                    'car_racer' => [
                        'sun + ___ | flower | pack | port',
                        'tooth + ___ | brush | moon | cream',
                        'rain + ___ | bow | paper | cake',
                        'key + ___ | board | moon | shell',
                        'snow + ___ | man | dog | office',
                    ],
                    'space_defender' => [
                        'foot + ___ | ball | moon | clock',
                        'cup + ___ | cake | bow | sea',
                        'bed + ___ | room | fly | cream',
                        'hair + ___ | cut | stop | pool',
                        'air + ___ | port | shell | book',
                    ],
                    'frog_jump' => [
                        "Finish the word: 'alarm ___' | clock | brush | flower",
                        "Finish the word: 'traffic ___' | light | cake | shell",
                        "Finish the word: 'swimming ___' | pool | paper | bow",
                        "Finish the word: 'police ___' | station | cream | flower",
                        "Finish the word: 'mother-in-___' | law | time | cold",
                    ],
                    'whack_word' => [
                        'A place where planes land | airport | bookshelf | mailbox',
                        'A bag you carry on your back | backpack | notebook | keyboard',
                        'You clean your teeth with it | toothbrush | seashell | snowman',
                        'Colours in the sky after rain | rainbow | sunflower | moonlight',
                        'A place to keep books | bookshelf | cupcake | football',
                    ],
                ],
            ]],

            'CH006' => ['name' => 'Types of Sentences', 'lessons' => [
                'Types of Sentences' => [
                    'car_racer' => [
                        "'Where is my car?' | Interrogative | Declarative | Imperative",
                        "'What a cute baby!' | Exclamatory | Interrogative | Imperative",
                        "'Close the window.' | Imperative | Declarative | Interrogative",
                        "'She is my best friend.' | Declarative | Imperative | Exclamatory",
                        "'Do your homework.' | Imperative | Interrogative | Exclamatory",
                    ],
                    'whack_word' => [
                        'Which sentence asks a question? | Interrogative | Imperative | Declarative',
                        'Which sentence gives an order? | Imperative | Exclamatory | Declarative',
                        'Which sentence shows strong feeling? | Exclamatory | Declarative | Imperative',
                        'Which sentence gives information? | Declarative | Interrogative | Exclamatory',
                        "'Please come with me.' | Imperative | Interrogative | Exclamatory",
                    ],
                ],
                'Declarative Sentences' => [
                    'flappy_word' => [
                        "'Have you finished?' is a... | question | command",
                        "'Sit down, please.' is a... | command | question",
                        "'What a lovely day!' is an... | exclamation | question",
                        "'I like mangoes.' is a... | statement | command",
                        "'Who painted this?' is a... | question | statement",
                    ],
                    'fish_catcher' => [
                        "Make it negative: 'I ___ ride a bike.' | can't | can | will",
                        "Make it negative: 'She is ___ at home.' | not | now | still",
                        "Make it negative: 'We ___ watch TV.' | do not | always | often",
                        "Make it negative: 'They have ___ finished.' | not | just | all",
                        'A declarative sentence ends with a... | full stop | question mark | comma',
                    ],
                ],
                'Interrogative, Imperative & Exclamatory Sentences' => [
                    'word_ninja' => [
                        'question' => 'Slice only the QUESTION words!',
                        'right' => 'Who, What, Where, When, Why, How, Which',
                        'wrong' => 'Please, Stop, Wow, Close, Happy, Never',
                    ],
                    'balloon_pop' => [
                        'question' => 'Pop the words that start a COMMAND!',
                        'right' => 'Open, Close, Stop, Sit, Bring, Go',
                        'wrong' => 'Who, What, She, They, Where, Are',
                    ],
                    'space_defender' => [
                        "'Where are you going' ends with... | ? mark | full stop | ! mark",
                        "'What a beautiful rainbow' ends with... | ! mark | ? mark | comma",
                        "'We visited the museum' ends with... | full stop | ? mark | comma",
                        "'Can you help me' ends with... | ? mark | full stop | comma",
                        "'How fast the train is' ends with... | ! mark | ? mark | comma",
                    ],
                    'frog_jump' => [
                        '___ is your name? | What | Why | When',
                        '___ do you live? | Where | What | Who',
                        '___ old are you? | How | Why | Who',
                        '___ a delicious cookie! | What | How | Why',
                        '___ the door, please. | Open | Opens | Opening',
                    ],
                ],
            ]],

            'CH007' => ['name' => 'Everyday Conversations', 'lessons' => [
                'Everyday Conversations' => [
                    'word_ninja' => [
                        'question' => 'Slice only the POLITE words!',
                        'right' => 'Please, Thank you, Welcome, Sorry, Excuse me, Kindly',
                        'wrong' => 'Push, Shout, Rude, Noisy, Angry, Never',
                    ],
                    'balloon_pop' => [
                        'question' => 'Pop the TRAVEL words!',
                        'right' => 'Train, Ticket, Platform, Luggage, Flight, Airport',
                        'wrong' => 'Dessert, Doctor, Menu, Fever, Juice, Novel',
                    ],
                    'car_racer' => [
                        "Where do you hear 'Which platform?' | Station | Hospital | Restaurant",
                        "Where do you hear 'How long have you had a fever?' | Hospital | Book store | Airport",
                        "Where do you hear 'Boarding begins at 11'? | Airport | Hospital | Restaurant",
                        "Where do you hear 'What would you like to order?' | Restaurant | Hospital | Station",
                        "Where do you hear 'Which author do you prefer?' | Book store | Station | Hospital",
                    ],
                    'flappy_word' => [
                        "Someone says 'Thank you'. You say... | You're welcome | I'm sorry",
                        'How much does this book ___? | cost | read',
                        '___, which train goes to Chennai? | Excuse me | Goodbye',
                        'Have a pleasant ___! (to a traveller) | journey | fever',
                        "I'd ___ a sandwich, please. | like | likes",
                    ],
                    'space_defender' => [
                        'Who serves food? | Waiter | Pilot | Nurse',
                        'Who flies a plane? | Pilot | Waiter | Doctor',
                        'Who treats sick people? | Doctor | Porter | Pilot',
                        'Who writes books? | Author | Nurse | Waiter',
                        'Who carries your luggage? | Porter | Doctor | Author',
                    ],
                    'fish_catcher' => [
                        'The train leaves from ___ 5. | Platform | Menu | Shelf',
                        'I have had a ___ for three days. | headache | sandwich | flight',
                        'Would you like something to ___? (juice) | drink | read | wear',
                        'For your flight, please go to ___ 6. | Gate | Shelf | Menu',
                        'The book is on the second ___. | shelf | platform | gate',
                    ],
                    'frog_jump' => [
                        'You need this to travel by train | Ticket | Menu | Medicine',
                        'You read this to order food | Menu | Ticket | Passport',
                        'The doctor gives you this | Medicine | Novel | Dessert',
                        'You show this at the airport | Passport | Menu | Spoon',
                        'You pay this at a restaurant | Bill | Gate | Shelf',
                    ],
                    'whack_word' => [
                        'You meet a friend at 9 a.m. Good ___! | morning | evening | night',
                        'Take the medicine ___ a day. | twice | two | second',
                        'What time ___ it leave? | does | do | are',
                        'I will pay ___ card. | by | at | on',
                        "The waiter says 'Enjoy your ___!' | meal | flight | book",
                    ],
                ],
            ]],

            'CH008' => ['name' => 'Story Sequencing', 'lessons' => [
                'Well Done!' => [
                    'word_ninja' => [
                        'question' => "Slice the words from 'The Pied Piper'!",
                        'right' => 'Flute, Rats, River, Mayor, Children, Mountain, Hamelin',
                        'wrong' => 'Axe, Salt, Bees, Garden, Snow, Kitchen',
                    ],
                    'balloon_pop' => [
                        'question' => 'Pop the words that show ORDER!',
                        'right' => 'First, Then, Next, Finally, After, Later',
                        'wrong' => 'Happy, River, King, Tree, Blue, Eat',
                    ],
                    'car_racer' => [
                        'Who built a wall around his garden? | Giant | Piper | Woodcutter',
                        'What did the Piper play? | Flute | Drum | Guitar',
                        "What did the woodcutter drop in the river? | Axe | Flute | Crown",
                        'Princess Meera loved her father as much as... | Salt | Gold | Sugar',
                        "Who was Devaki's eighth child? | Krishna | Kans | Nand",
                    ],
                    'flappy_word' => [
                        "The Giant's garden was covered in... | snow | sand",
                        'The rats followed the Piper to the... | river | palace',
                        'The woodcutter was rewarded for his... | honesty | strength',
                        'The bees sat on the ___ flowers. | original | artificial',
                        'Princess Meera worked in the royal... | kitchen | garden',
                    ],
                    'space_defender' => [
                        'Who played a magical flute? | Piper | Giant | Kans',
                        'Which king was wise? | Solomon | Kans | Ugrasena',
                        'Solomon visited the Queen of... | Sheba | Gokul | Hamelin',
                        'Who carried baby Krishna to safety? | Vasudeva | Kans | Ugrasena',
                        'Which axe did the Goddess show first? | Silver | Golden | Iron',
                    ],
                    'fish_catcher' => [
                        'Which story has thousands of rats? | Pied Piper | Salt Princess | Selfish Giant',
                        'Which story has a lost axe? | Woodcutter | Pied Piper | Solomon',
                        'Which story has a meal without salt? | Salt Princess | Pied Piper | Woodcutter',
                        'Which story has a high garden wall? | Selfish Giant | Woodcutter | Solomon',
                        'Which story has real and false flowers? | Solomon | Krishna | Woodcutter',
                    ],
                    'frog_jump' => [
                        'The mayor ___ to pay the Piper. | refused | agreed | hurried',
                        'In the end, the Giant ___ the children. | welcomed | punished | sold',
                        'The king sent Princess Meera ___. | away | home | to school',
                        'In the end, the woodcutter got ___ axes. | three | two | one',
                        'Kans put Devaki and Vasudeva in... | prison | school | a garden',
                    ],
                    'whack_word' => [
                        'Which word tells how a story begins? | First | Finally | Next',
                        'Which word tells how a story ends? | Finally | First | Then',
                        'Who wanted to kill baby Krishna? | Kans | Nand | Vasudeva',
                        'Where were the celebrations for Krishna? | Gokul | Hamelin | Sheba',
                        'Solomon opened the doors and the ___. | windows | books | boxes',
                    ],
                ],
            ]],
        ];
    }
}
