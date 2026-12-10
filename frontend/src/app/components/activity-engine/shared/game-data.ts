/**
 * What each game saves and needs. Games have no built-in words: everything they show
 * comes from the Activity Builder (or the GamesSeeder on the server).
 */

/** How fast every game runs: 1 is the original speed, smaller is slower. */
export const GAME_PACE = 0.6;

/** Fields of data_json that belong to each game type. */
export const GAME_FIELDS: Record<string, string[]> = {
  car_racer: ['speed', 'rounds'],
  word_ninja: ['question', 'speed', 'correctWords', 'wrongWords'],
  flappy_word: ['speed', 'waves'],
  space_defender: ['speed', 'challenges'],
  balloon_pop: ['question', 'speed', 'correctWords', 'wrongWords'],
  fish_catcher: ['speed', 'rounds'],
  frog_jump: ['speed', 'rounds'],
  whack_word: ['speed', 'rounds'],
};

const filled = (v: any): boolean => String(v ?? '').trim().length > 0;
const list = (v: any): any[] => (Array.isArray(v) ? v : []);
const filledOptions = (options: any): any[] => list(options).filter(o => filled(o?.text ?? o?.option_text));

/** Copy of a game's data without the rows that were left blank in the builder. */
export function cleanGameData(data: any): any {
  return {
    ...data,
    rounds: list(data?.rounds).map(r => ({ ...r, options: filledOptions(r?.options) })).filter(r => r.options.length >= 2),
    waves: list(data?.waves).filter(w => filled(w?.topOption?.text) && filled(w?.bottomOption?.text)),
    challenges: list(data?.challenges)
      .filter(c => filled(c?.targetWord))
      .map(c => ({ ...c, distractors: list(c.distractors).filter(filled) })),
    correctWords: list(data?.correctWords).filter(filled),
    wrongWords: list(data?.wrongWords).filter(filled),
  };
}

/** True for a game that has nothing to play yet. Always false for types that are not games. */
export function isEmptyGame(type: string, data: any): boolean {
  if (!GAME_FIELDS[type]) return false;
  const d = cleanGameData(data);
  switch (type) {
    case 'word_ninja':
    case 'balloon_pop': return d.correctWords.length === 0;
    case 'flappy_word': return d.waves.length === 0;
    case 'space_defender': return d.challenges.length === 0;
    default: return d.rounds.length === 0 && filledOptions(data?.options).length < 2;
  }
}
