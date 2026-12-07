/**
 * Rule-based question parser (Phase 1, free).
 *
 * Understands the teacher template (see public/templates) and the most common
 * hand-written formats: numbered questions, A)-D) options, "Answer: B" lines,
 * an "Answer Key" section at the end, [answer] or ____ blanks, and 2-column
 * tables for match-the-following.
 */
import { DocSegment } from './document-import.service';

export type QuestionKind = 'mcq' | 'true_false' | 'fill_blanks' | 'match' | 'sequencing' | 'flashcard';

export interface ParsedOption {
  text: string;
  isCorrect: boolean;
}

export interface ParsedQuestion {
  uid: string;
  kind: QuestionKind;
  include: boolean;
  question: string;
  options: ParsedOption[];
  /** fill_blanks: sentence with [answer] or [right|wrong] blanks */
  text: string;
  pairs: { left: string; right: string }[];
  /** sequencing: steps in the correct order */
  items: string[];
  front: string;
  back: string;
  explanation: string;
  /** Problems the teacher must look at before importing. */
  warnings: string[];
  /** Question number in the source document, used to apply an answer key. */
  number?: number;
}

let uidCounter = 0;
export function newQuestion(kind: QuestionKind, partial: Partial<ParsedQuestion> = {}): ParsedQuestion {
  return {
    uid: `q${Date.now().toString(36)}${(uidCounter++).toString(36)}`,
    kind,
    include: true,
    question: '',
    options: [],
    text: '',
    pairs: [],
    items: [],
    front: '',
    back: '',
    explanation: '',
    warnings: [],
    ...partial,
  };
}

const SECTION_TAGS: Record<string, QuestionKind> = {
  MCQ: 'mcq', CHOOSE: 'mcq', 'MULTIPLE CHOICE': 'mcq', QUIZ: 'mcq',
  FILL: 'fill_blanks', 'FILL IN THE BLANKS': 'fill_blanks', 'FILL UPS': 'fill_blanks', FILLUPS: 'fill_blanks', BLANKS: 'fill_blanks',
  MATCH: 'match', 'MATCH THE FOLLOWING': 'match', 'MATCH IT': 'match',
  TF: 'true_false', 'TRUE FALSE': 'true_false', 'TRUE OR FALSE': 'true_false', 'TRUE/FALSE': 'true_false',
  ORDER: 'sequencing', SEQUENCE: 'sequencing', SEQUENCING: 'sequencing', 'ARRANGE IN ORDER': 'sequencing',
  FLASHCARD: 'flashcard', FLASHCARDS: 'flashcard', VOCAB: 'flashcard',
};

const RE_QUESTION_START = /^(?:Q(?:uestion)?\s*\.?\s*(\d+)\s*[.):-]?|(\d+)\s*[.)]|(\d+)\s*-\s)\s*(.*)$/i;
const RE_OPTION = /^\(?([A-Fa-f])\s*[).:\]]\s+(.+)$/;
const RE_OPTION_INLINE = /\(?\b([A-Fa-f])\s*[).]\s+/g;
const RE_ANSWER_LINE = /^(?:ans(?:wer)?|correct(?:\s+answer)?|key)\s*[:.\-=]\s*(.+)$/i;
const RE_ANSWER_KEY_HEADING = /^(?:answer\s*key|answers|key\s*answers|answer\s*sheet)\s*[:.-]?\s*$/i;
const RE_KEY_ENTRY = /^(?:Q\s*)?(\d+)\s*[.):\-=]\s*(.+)$/i;
const RE_BLANK = /_{3,}|\.{5,}/;
const RE_CORRECT_MARK = /\s*(?:\*|✓|✔|\(\s*correct\s*\)|\(\s*ans(?:wer)?\s*\))\s*$/i;
const RE_PAIR = /^(.+?)\s*(?:=|→|->|⇒|:-|\s-\s|\s–\s)\s*(.+)$/;
const TRUE_WORDS = ['true', 't', 'yes', 'right', 'correct', 'சரி'];
const FALSE_WORDS = ['false', 'f', 'no', 'wrong', 'incorrect', 'தவறு'];

function sectionTagOf(text: string): QuestionKind | null {
  const m = /^\s*[\[(<{]?\s*([A-Za-z/ ]{2,30}?)\s*[\])>}]?\s*[:.-]?\s*$/.exec(text);
  if (!m) return null;
  const key = m[1].toUpperCase().replace(/\s+/g, ' ').trim();
  // Plain words like "Match" are only a tag when bracketed or followed by ":" to avoid eating real sentences.
  const bracketed = /^\s*[\[(<{]/.test(text) || /:\s*$/.test(text) || key.split(' ').length > 1 || text.trim() === text.trim().toUpperCase();
  return bracketed ? SECTION_TAGS[key] ?? null : null;
}

function stripCorrectMark(text: string): { text: string; marked: boolean } {
  if (RE_CORRECT_MARK.test(text)) return { text: text.replace(RE_CORRECT_MARK, '').trim(), marked: true };
  return { text: text.trim(), marked: false };
}

/** Converts "The sun ____ in the east" + "rises" into "The sun [rises] in the east". */
function fillBlanks(sentence: string, answers: string[]): { text: string; missing: boolean } {
  let i = 0;
  const text = sentence.replace(new RegExp(RE_BLANK.source, 'g'), () => {
    const a = answers[i++];
    return a ? `[${a.trim()}]` : '[ ]';
  });
  return { text, missing: text.includes('[ ]') };
}

function splitAnswers(raw: string): string[] {
  return raw.split(/\s*[,;/]\s*|\s+and\s+/i).map((s) => s.trim()).filter(Boolean);
}

function applyAnswer(q: ParsedQuestion, raw: string): void {
  const answer = raw.trim().replace(/[.]$/, '');
  if (q.kind === 'mcq') {
    const letter = /^\(?([A-Fa-f])\)?(?:[).:\s]|$)/.exec(answer);
    let idx = -1;
    if (letter && q.options.length) idx = letter[1].toUpperCase().charCodeAt(0) - 65;
    if (idx < 0 || idx >= q.options.length) {
      const wanted = answer.replace(/^\(?[A-Fa-f][).:]\s*/, '').toLowerCase();
      idx = q.options.findIndex((o) => o.text.toLowerCase() === wanted);
    }
    if (idx >= 0 && idx < q.options.length) {
      q.options.forEach((o, i) => (o.isCorrect = i === idx));
    }
  } else if (q.kind === 'true_false') {
    const isTrue = TRUE_WORDS.includes(answer.toLowerCase());
    const isFalse = FALSE_WORDS.includes(answer.toLowerCase());
    if (isTrue || isFalse) q.options = [{ text: 'True', isCorrect: isTrue }, { text: 'False', isCorrect: isFalse }];
  } else if (q.kind === 'fill_blanks') {
    if (q.text.includes('[ ]') || RE_BLANK.test(q.question)) {
      const base = q.question || q.text.replace(/\[ \]/g, '_____');
      q.text = fillBlanks(base, splitAnswers(answer)).text;
    }
  } else if (q.kind === 'flashcard') {
    q.back = answer;
  }
}

/** Fills in warnings for anything the teacher has to fix before importing. */
export function validateQuestion(q: ParsedQuestion): ParsedQuestion {
  const w: string[] = [];
  switch (q.kind) {
    case 'mcq':
      if (!q.question.trim()) w.push('Question text is empty');
      if (q.options.filter((o) => o.text.trim()).length < 2) w.push('Needs at least 2 options');
      if (!q.options.some((o) => o.isCorrect)) w.push('Correct answer not found — select one');
      break;
    case 'true_false':
      if (!q.question.trim()) w.push('Statement is empty');
      if (!q.options.some((o) => o.isCorrect)) w.push('Answer (True/False) not found');
      break;
    case 'fill_blanks':
      if (!/\[[^\]\s][^\]]*\]/.test(q.text)) w.push('No blank with an answer — write the answer in [brackets]');
      else if (q.text.includes('[ ]')) w.push('Some blanks have no answer');
      break;
    case 'match':
      if (q.pairs.filter((p) => p.left.trim() && p.right.trim()).length < 2) w.push('Needs at least 2 complete pairs');
      break;
    case 'sequencing':
      if (q.items.filter((i) => i.trim()).length < 2) w.push('Needs at least 2 steps');
      break;
    case 'flashcard':
      if (!q.front.trim() || !q.back.trim()) w.push('Front and back are both needed');
      break;
  }
  q.warnings = w;
  return q;
}

/** Parses a Word / PDF document flattened into lines and tables. */
export function parseDocumentSegments(segments: DocSegment[]): ParsedQuestion[] {
  const questions: ParsedQuestion[] = [];
  let section: QuestionKind | null = null;
  let current: ParsedQuestion | null = null;
  let inAnswerKey = false;
  const answerKey = new Map<number, string>();
  let sequence: ParsedQuestion | null = null;
  let matchGroup: ParsedQuestion | null = null;

  const finish = () => {
    if (current) {
      // A numbered question with options but no section tag is an MCQ; with a blank it's a fill-up.
      if (current.kind === 'fill_blanks' && !current.text) {
        const { text } = fillBlanks(current.question, []);
        current.text = /\[/.test(current.question) ? current.question : text;
      }
      questions.push(current);
    }
    current = null;
  };
  const closeGroups = () => {
    if (sequence && sequence.items.length) questions.push(sequence);
    if (matchGroup && matchGroup.pairs.length) questions.push(matchGroup);
    sequence = null;
    matchGroup = null;
  };

  for (const seg of segments) {
    if (seg.kind === 'table') {
      const rows = seg.rows || [];
      if (inAnswerKey) {
        rows.forEach((r) => {
          const n = parseInt(r[0], 10);
          if (!isNaN(n) && r[1]) answerKey.set(n, r[1]);
        });
        continue;
      }
      finish();
      const twoCol = rows.filter((r) => r.filter((c) => c).length >= 2);
      if (twoCol.length >= 2 && (section === 'match' || section === null || section === 'flashcard')) {
        // Skip a header row like "Column A | Column B".
        const body = /column|list\s*[a-b12]|^a$|^b$/i.test(twoCol[0][0]) ? twoCol.slice(1) : twoCol;
        if (section === 'flashcard') {
          body.forEach((r) => questions.push(newQuestion('flashcard', { front: r[0], back: r[1] })));
        } else {
          questions.push(newQuestion('match', {
            question: matchGroup?.question || 'Match the following',
            pairs: body.map((r) => ({ left: r[0], right: r[r.length - 1] })),
          }));
          matchGroup = null;
        }
      }
      continue;
    }

    const raw = seg.line!.text.trim();
    if (!raw) continue;
    // Help lines in the template ("Note: ...") are never questions.
    if (/^(?:note|help|instructions?|ℹ️?)\s*[:-]/i.test(raw)) continue;

    if (RE_ANSWER_KEY_HEADING.test(raw)) {
      finish();
      closeGroups();
      inAnswerKey = true;
      continue;
    }

    const tag = sectionTagOf(raw);
    if (tag) {
      finish();
      closeGroups();
      inAnswerKey = false;
      section = tag;
      if (tag === 'sequencing') sequence = newQuestion('sequencing', { question: 'Arrange in the correct order' });
      if (tag === 'match') matchGroup = newQuestion('match', { question: 'Match the following' });
      continue;
    }

    if (inAnswerKey) {
      // "1. B   2. C   3. A" on one line, or one per line.
      const multi = raw.match(/(\d+)\s*[.):\-=]\s*([^\d]+?)(?=\s+\d+\s*[.):\-=]|$)/g);
      (multi || [raw]).forEach((part) => {
        const m = RE_KEY_ENTRY.exec(part.trim());
        if (m) answerKey.set(parseInt(m[1], 10), m[2].trim());
      });
      continue;
    }

    // Answer line belongs to the question above it.
    const ans = RE_ANSWER_LINE.exec(raw);
    if (ans && current) {
      applyAnswer(current, ans[1]);
      continue;
    }

    const explanation = /^(?:explanation|reason|hint)\s*[:.-]\s*(.+)$/i.exec(raw);
    if (explanation && current) {
      current.explanation = explanation[1].trim();
      continue;
    }

    if (section === 'sequencing' && sequence) {
      const q = RE_QUESTION_START.exec(raw);
      const titled = /^(?:q(?:uestion)?|title|instruction)\s*[:.-]\s*(.+)$/i.exec(raw);
      if (titled) {
        if (sequence.items.length) { questions.push(sequence); sequence = newQuestion('sequencing'); }
        sequence.question = titled[1].trim();
      } else {
        sequence.items.push((q ? q[4] : raw.replace(/^[-•*]\s*/, '')).trim());
      }
      continue;
    }

    if (section === 'match' && matchGroup) {
      const pair = RE_PAIR.exec(raw.replace(/^(\d+|[a-z])[.)]\s*/i, ''));
      if (pair) {
        matchGroup.pairs.push({ left: pair[1].trim(), right: pair[2].trim() });
        continue;
      }
      const titled = /^(?:q(?:uestion)?|title|instruction)\s*[:.-]\s*(.+)$/i.exec(raw);
      if (titled) { matchGroup.question = titled[1].trim(); continue; }
    }

    if (section === 'flashcard') {
      const pair = RE_PAIR.exec(raw.replace(/^(\d+)[.)]\s*/, ''));
      if (pair) {
        questions.push(newQuestion('flashcard', { front: pair[1].trim(), back: pair[2].trim() }));
        continue;
      }
    }

    // Option line "A) Delhi *"
    const opt = RE_OPTION.exec(raw);
    if (opt && current && (current.kind === 'mcq' || current.kind === 'fill_blanks')) {
      const { text, marked } = stripCorrectMark(opt[2]);
      // Several options on one line: "A) cat  B) dog  C) cow"
      const inline = splitInlineOptions(raw);
      if (inline.length > 1) {
        inline.forEach((o) => current!.options.push(o));
      } else {
        current.options.push({ text, isCorrect: marked || !!seg.line!.marked });
      }
      if (current.kind === 'fill_blanks') current.kind = 'mcq';
      continue;
    }

    // New question line (an unnumbered line under an MCQ still waiting for options continues its text)
    const qm = RE_QUESTION_START.exec(raw);
    const continuesCurrent = !qm && !!current && (current as ParsedQuestion).kind === 'mcq' && (current as ParsedQuestion).options.length === 0;
    if (!continuesCurrent && (qm || section !== null)) {
      finish();
      const number = qm ? parseInt(qm[1] || qm[2] || qm[3], 10) : undefined;
      let body = (qm ? qm[4] : raw).trim();
      const kind: QuestionKind = section ?? (RE_BLANK.test(body) || /\[[^\]]+\]/.test(body) ? 'fill_blanks' : 'mcq');

      if (kind === 'true_false') {
        const tf = /^(.*?)\s*[-–(:]\s*(true|false|t|f|சரி|தவறு)\s*\)?\s*$/i.exec(body);
        current = newQuestion('true_false', { number, question: tf ? tf[1].trim() : body });
        if (tf) applyAnswer(current, tf[2]);
        continue;
      }

      if (kind === 'fill_blanks') {
        // Answer may be written after the sentence: "The sun ____ in the east. (rises)"
        const trailing = /^(.*(?:_{3,}|\.{5,}).*?)\s*[(\[]\s*([^()\[\]]+)\s*[)\]]\s*$/.exec(body);
        if (trailing) {
          current = newQuestion('fill_blanks', { number, question: trailing[1], text: fillBlanks(trailing[1], splitAnswers(trailing[2])).text });
        } else {
          current = newQuestion('fill_blanks', { number, question: body, text: /\[[^\]]+\]/.test(body) && !RE_BLANK.test(body) ? body : '' });
        }
        continue;
      }

      if (kind === 'flashcard') {
        current = newQuestion('flashcard', { number, front: body });
        continue;
      }

      if (kind === 'mcq') {
        const inline = splitInlineOptions(body);
        if (inline.length > 1) {
          body = body.slice(0, body.search(/\(?\b[Aa]\s*[).]\s+/)).trim();
        }
        current = newQuestion('mcq', { number, question: body, options: inline.length > 1 ? inline : [] });
        continue;
      }
      continue;
    }

    // Continuation of the previous question text.
    if (current) {
      const c = current as ParsedQuestion;
      if (c.kind === 'mcq' && c.options.length === 0) c.question += ' ' + raw;
      else if (c.kind === 'fill_blanks' && !c.text) c.question += ' ' + raw;
    }
  }
  finish();
  closeGroups();

  // Apply the answer key by question number.
  if (answerKey.size) {
    for (const q of questions) {
      if (q.number !== undefined && answerKey.has(q.number)) applyAnswer(q, answerKey.get(q.number)!);
    }
  }

  return questions
    .map(normaliseQuestion)
    .filter((q) => !isEmpty(q))
    .map(validateQuestion);
}

function splitInlineOptions(line: string): ParsedOption[] {
  const positions: { idx: number; len: number }[] = [];
  let m: RegExpExecArray | null;
  RE_OPTION_INLINE.lastIndex = 0;
  while ((m = RE_OPTION_INLINE.exec(line))) positions.push({ idx: m.index, len: m[0].length });
  if (positions.length < 2) return [];
  return positions.map((p, i) => {
    const end = i + 1 < positions.length ? positions[i + 1].idx : line.length;
    const { text, marked } = stripCorrectMark(line.slice(p.idx + p.len, end));
    return { text, isCorrect: marked };
  }).filter((o) => o.text);
}

function normaliseQuestion(q: ParsedQuestion): ParsedQuestion {
  q.question = q.question.replace(/\s+/g, ' ').trim();
  if (q.kind === 'mcq' && q.options.length === 2 &&
      q.options.every((o) => [...TRUE_WORDS, ...FALSE_WORDS].includes(o.text.toLowerCase()))) {
    q.kind = 'true_false';
  }
  if (q.kind === 'true_false' && q.options.length === 0) {
    q.options = [{ text: 'True', isCorrect: false }, { text: 'False', isCorrect: false }];
  }
  if (q.kind === 'fill_blanks' && !q.text) {
    q.text = RE_BLANK.test(q.question) ? fillBlanks(q.question, []).text : q.question;
  }
  return q;
}

function isEmpty(q: ParsedQuestion): boolean {
  switch (q.kind) {
    case 'match': return q.pairs.length === 0;
    case 'sequencing': return q.items.length === 0;
    case 'flashcard': return !q.front && !q.back;
    case 'fill_blanks': return !q.text && !q.question;
    // A numbered line with no options and no blank is ordinary text, not a question.
    case 'mcq': return !q.question || q.options.length === 0;
    default: return !q.question;
  }
}

/**
 * Parses spreadsheet rows (Excel template or CSV).
 * Template columns: type | question | option_a..option_f | answer | explanation
 * The older Activity Builder CSV (Title, Type, Question, Options) is accepted too.
 */
export function parseSpreadsheetRows(rows: string[][]): ParsedQuestion[] {
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.toLowerCase().trim().replace(/\s+/g, '_'));
  const col = (...names: string[]) => header.findIndex((h) => names.includes(h));

  const typeIdx = col('type', 'question_type', 'kind');
  const questionIdx = col('question', 'question_text', 'sentence', 'statement', 'front', 'left');
  const answerIdx = col('answer', 'correct_answer', 'correct', 'ans', 'back', 'right');
  const explanationIdx = col('explanation', 'reason', 'hint');
  const optionsIdx = col('options');
  const optionCols = header
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => /^(option|opt|choice)_?[a-f1-6]$/.test(h))
    .map(({ i }) => i);

  if (typeIdx === -1 || questionIdx === -1) {
    throw new Error('The sheet needs at least the columns "type" and "question". Download the template to see the format.');
  }

  const questions: ParsedQuestion[] = [];
  let matchGroup: ParsedQuestion | null = null;
  const flushMatch = () => { if (matchGroup) questions.push(matchGroup); matchGroup = null; };

  for (const r of rows.slice(1)) {
    const type = (r[typeIdx] || '').toLowerCase().replace(/[\s/-]+/g, '_');
    const qText = (r[questionIdx] || '').trim();
    const answer = answerIdx >= 0 ? (r[answerIdx] || '').trim() : '';
    const explanation = explanationIdx >= 0 ? (r[explanationIdx] || '').trim() : '';
    let options = optionCols.map((i) => (r[i] || '').trim()).filter(Boolean);
    // Activity Builder CSV: "Paris*;London;Rome" or "Apple=ஆப்பிள்;Dog=நாய்"
    const legacy = optionsIdx >= 0 ? (r[optionsIdx] || '').split(';').map((s) => s.trim()).filter(Boolean) : [];
    if (!type && !qText) continue;

    const kind = toKind(type);
    if (kind !== 'match') flushMatch();

    if (kind === 'mcq' || kind === 'true_false') {
      if (!options.length && legacy.length) options = legacy;
      const q = newQuestion(kind, {
        question: qText,
        explanation,
        options: options.map((o) => stripCorrectMark(o)).map(({ text, marked }) => ({ text, isCorrect: marked })),
      });
      if (kind === 'true_false' && !q.options.length) q.options = [{ text: 'True', isCorrect: false }, { text: 'False', isCorrect: false }];
      if (answer) applyAnswer(q, answer);
      questions.push(q);
    } else if (kind === 'fill_blanks') {
      const answers = answer ? splitAnswers(answer) : [];
      const text = RE_BLANK.test(qText) ? fillBlanks(qText, answers).text : qText;
      questions.push(newQuestion('fill_blanks', { question: qText, text, explanation }));
    } else if (kind === 'match') {
      if (legacy.length) {
        flushMatch();
        questions.push(newQuestion('match', {
          question: 'Match the following',
          pairs: legacy.map((p) => { const [l, rr] = p.split('='); return { left: (l || '').trim(), right: (rr || '').trim() }; }),
          explanation,
        }));
        continue;
      }
      const right = answer || options[0] || '';
      if (!matchGroup) matchGroup = newQuestion('match', { question: 'Match the following', explanation });
      matchGroup.pairs.push({ left: qText, right });
    } else if (kind === 'sequencing') {
      const steps = options.length ? options : legacy;
      questions.push(newQuestion('sequencing', { question: qText || 'Arrange in the correct order', items: steps, explanation }));
    } else if (kind === 'flashcard') {
      questions.push(newQuestion('flashcard', { front: qText, back: answer || options[0] || legacy[0] || '', explanation }));
    }
  }
  flushMatch();
  return questions.map(normaliseQuestion).map(validateQuestion);
}

function toKind(type: string): QuestionKind {
  if (/^(mcq|multiple_choice|choose|quiz|choice)/.test(type)) return 'mcq';
  if (/^(fill|blank|fillups|fill_ups|fill_blanks|fill_in)/.test(type)) return 'fill_blanks';
  if (/^(match|pair)/.test(type)) return 'match';
  if (/^(tf|true|true_false|truefalse)/.test(type)) return 'true_false';
  if (/^(order|seq|sequence|sequencing|arrange)/.test(type)) return 'sequencing';
  if (/^(flash|card|vocab)/.test(type)) return 'flashcard';
  return 'mcq';
}

/** Converts AI output (snake_case, flat schema) into ParsedQuestion objects. */
export function fromAiQuestions(items: any[]): ParsedQuestion[] {
  return (items || []).map((it) => {
    const kind = (['mcq', 'true_false', 'fill_blanks', 'match', 'sequencing', 'flashcard'].includes(it.type) ? it.type : 'mcq') as QuestionKind;
    const q = newQuestion(kind, {
      question: it.question || '',
      options: (it.options || []).map((o: any) => ({ text: String(o.text ?? ''), isCorrect: !!o.is_correct })),
      text: it.text || '',
      pairs: (it.pairs || []).map((p: any) => ({ left: String(p.left ?? ''), right: String(p.right ?? '') })),
      items: (it.items || []).map((s: any) => String(s)),
      front: it.front || '',
      back: it.back || '',
      explanation: it.explanation || '',
    });
    const v = validateQuestion(normaliseQuestion(q));
    if (it.answer_source === 'suggested' && !v.warnings.length) {
      v.warnings.push('Answer suggested by AI (not in the document) — please check');
    }
    return v;
  });
}

/** Activity type + data_json the existing players understand. */
export function toActivityData(q: ParsedQuestion, matchTheme: 'standard' | 'cloud' = 'standard'): { type: string; data: any } {
  switch (q.kind) {
    case 'mcq':
    case 'true_false':
      return {
        type: 'mcq',
        data: { type: 'mcq', question: q.question, options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })), explanation: q.explanation },
      };
    case 'fill_blanks':
      return { type: 'fill_blanks', data: { type: 'fill_blanks', text: q.text, explanation: q.explanation } };
    case 'match':
      return {
        type: 'match',
        data: {
          type: 'match',
          theme: matchTheme,
          allowDragDrop: true,
          allowClickMatch: true,
          pairs: q.pairs.map((p) => ({ left: p.left, leftImage: '', leftAudio: '', right: p.right, rightImage: '', rightAudio: '', result: '' })),
          explanation: q.explanation,
        },
      };
    case 'sequencing':
      return { type: 'sequencing', data: { type: 'sequencing', question: q.question, events: q.items, explanation: q.explanation } };
    case 'flashcard':
      return { type: 'flashcard', data: { type: 'flashcard', front: q.front, back: q.back, explanation: q.explanation } };
  }
}

export const KIND_LABELS: Record<QuestionKind, string> = {
  mcq: 'MCQ',
  true_false: 'True / False',
  fill_blanks: 'Fill in the blanks',
  match: 'Match it',
  sequencing: 'Sequencing',
  flashcard: 'Flashcard',
};
