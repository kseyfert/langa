// Типы модуля «Задания» — specs/exercise-spec.md, разделы 2–4.
// Без server-only: схема БД импортирует их и в скриптах вне Next.

export const EXERCISE_TYPES = ['gap', 'choice', 'rephrase', 'translate', 'free', 'sound', 'stress', 'hear', 'stressear'] as const;
export type ExerciseType = (typeof EXERCISE_TYPES)[number];

/** Статус задания — не хранится, выводится из последней попытки (exercises/index.ts, statusOf). */
export type ExerciseStatus = 'accepted' | 'failed';

export const VERDICTS = ['correct_target', 'correct_non_target', 'incorrect'] as const;
export type Verdict = (typeof VERDICTS)[number];

// --- Содержимое задания (раздел 3) ---

export type GapContent = {
    instructions_ru: string;
    items: { text: string; answers: string[]; explain_ru: string }[];
    /** Пункты «Употребления» из guide, на которые составлено задание; в старых записях нет. */
    focus?: string[];
};

export type ChoiceContent = {
    instructions_ru: string;
    items: { text: string; options: string[]; correct: number; explain_ru: string }[];
    /** Как у GapContent. */
    focus?: string[];
};

/**
 * Звук по написанию (произношение): какой звук дают выделенные буквы слова. Варианты — «/IPA/ — слово-пример»
 * в символах книги. ipa — транскрипция слова из словаря (Britfone), в символах книги, со знаком ударения.
 */
export type SoundContent = {
    instructions_ru: string;
    items: { word: string; letters: string; options: string[]; correct: number; explain_ru: string; ipa: string }[];
    /** Как у GapContent. */
    focus?: string[];
    /** Пункты, отброшенные при нормализации: «слово — причина». Для evals и разбора; ученику не показывается. */
    rejected?: string[];
};

/** Ударение по написанию: на какой из слогов (по написанию) падает ударение. ipa — как у SoundContent. */
export type StressContent = {
    instructions_ru: string;
    items: { word: string; syllables: string[]; correct: number; explain_ru: string; ipa: string }[];
    /** Как у GapContent. */
    focus?: string[];
    /** Как у SoundContent. */
    rejected?: string[];
};

/**
 * Звук пункта (hear, stressear): описание, а не сам звук. Синтез Piper — текст, модель из voices.yaml
 * и диктор (имя из её speaker_id_map, у одноголосой — пусто); живая запись — файл Wiktionary.
 * Звук по описанию синтезирует или скачивает маршрут /api/audio и кладёт в data/audio-cache/.
 */
export type PiperAudio = { text: string; voice: string; speaker: string };
export type WikiAudio = { file: string; page: string; author: string; license: string };
export type ItemAudio = PiperAudio | WikiAudio;
export const isWikiAudio = (a: ItemAudio): a is WikiAudio => 'file' in a;

/**
 * На слух: звучит одно слово пары, какое — выбрал код, не модель. Пара отличается только звуками
 * юнита. ipa — транскрипции обоих слов из Britfone; both — оба слова голосом пункта (после ответа);
 * voice_name — голос для показа после ответа.
 */
export type HearContent = {
    instructions_ru: string;
    items: { words: string[]; correct: number; explain_ru: string; ipa: string[]; audio: ItemAudio; both: PiperAudio; voice_name: string }[];
    /** Как у GapContent. */
    focus?: string[];
    /** Как у SoundContent. */
    rejected?: string[];
};

/** Ударение на слух: как StressContent, но слово звучит. */
export type StressearContent = {
    instructions_ru: string;
    items: { word: string; syllables: string[]; correct: number; explain_ru: string; ipa: string; audio: ItemAudio; voice_name: string }[];
    /** Как у GapContent. */
    focus?: string[];
    /** Как у SoundContent. */
    rejected?: string[];
};

export type TranslateContent = {
    instructions_ru: string;
    source_ru: string;
    target_note_ru: string;
    reference_en: string[];
    /** Как у RephraseContent. */
    focus?: string[];
};

export type RephraseContent = {
    instructions_ru: string;
    source_en: string;
    /** Пункт «Употребления» из guide, на который составлено задание; в старых записях нет. */
    focus?: string[];
    /** Только в старых заданиях (до rephrase-gen-v3): начало ответа выдавало конструкцию, больше не генерируется и не показывается. */
    start_with?: string;
    reference_en: string[];
};

export type FreeContent = {
    instructions_ru: string;
    prompt_en: string;
    /** Только в старых заданиях: вопрос по-русски больше не генерируется, задание целиком на английском. */
    prompt_ru?: string;
    reference_en: string[];
    /** Как у RephraseContent. */
    focus?: string[];
};

export type ContentByType = {
    gap: GapContent;
    choice: ChoiceContent;
    translate: TranslateContent;
    rephrase: RephraseContent;
    free: FreeContent;
    sound: SoundContent;
    stress: StressContent;
    hear: HearContent;
    stressear: StressearContent;
};
export type ExerciseContent = ContentByType[ExerciseType];

// --- Содержимое для клиента до проверки: без ключей и объяснений ---
// explain_ru тоже снят: объяснение пункта раскрывает ответ.

export type PublicContentByType = {
    gap: { instructions_ru: string; items: { text: string }[] };
    choice: { instructions_ru: string; items: { text: string; options: string[] }[] };
    translate: Omit<TranslateContent, 'target_note_ru' | 'reference_en' | 'focus'>;
    rephrase: Omit<RephraseContent, 'reference_en' | 'focus' | 'start_with'>;
    free: Omit<FreeContent, 'reference_en' | 'focus'>;
    sound: { instructions_ru: string; items: { word: string; letters: string; options: string[] }[] };
    stress: { instructions_ru: string; items: { word: string; syllables: string[] }[] };
    /** audio — адрес /api/audio: ни слова, ни голоса клиент до ответа не видит. */
    hear: { instructions_ru: string; items: { words: string[]; audio: string }[] };
    stressear: { instructions_ru: string; items: { word: string; syllables: string[]; audio: string }[] };
};

// --- Ответ и оценка попытки (раздел 4) ---

export type OpenAnswer = { text: string };
export type GapAnswer = string[];
export type ChoiceAnswer = (number | null)[];   // null — пункт без ответа
export type AnswerByType = {
    gap: GapAnswer;
    choice: ChoiceAnswer;
    translate: OpenAnswer;
    rephrase: OpenAnswer;
    free: OpenAnswer;
    sound: ChoiceAnswer;
    stress: ChoiceAnswer;
    hear: ChoiceAnswer;
    stressear: ChoiceAnswer;
};
export type Answer = AnswerByType[ExerciseType];

export type OpenEvaluation = {
    verdict: Verdict;
    summary_ru: string;
    target: {
        status: 'correct' | 'error' | 'partial' | 'not_used';
        score: number | null;
        fragment: string;
        fix: string;
        comment_ru: string;
    };
    others: {
        unit_id: number;
        status: 'correct' | 'error' | 'partial';
        score: number;
        notable: boolean;
        fragment: string;
        fix: string;
        comment_ru: string;
    }[];
    issues: { fragment: string; fix: string; comment_ru: string }[];
    corrected_answer: string;
    natural_version: string;
};

/**
 * Решение судьи по оспоренному пункту (gap, choice; exercise-spec §4.2). accepted — ответ засчитан,
 * correct пункта стал true; иначе вердикт прежний. explain_ru заменяет на экране explain_ru пункта.
 */
export type ItemDispute = {
    accepted: boolean;
    explain_ru: string;
    model: string;
    prompt_version: string;
    /** Время решения, ISO. Время попытки (created_at) оспаривание не меняет. */
    at: string;
};

export type ClosedEvaluation = {
    items: { index: number; given: string | number | null; correct: boolean; dispute?: ItemDispute }[];
    correct: number;
    total: number;
};

export type Evaluation = OpenEvaluation | ClosedEvaluation;
export const isOpenEvaluation = (e: Evaluation): e is OpenEvaluation => 'verdict' in e;

// --- Записи из БД ---

type ExerciseBase = {
    id: number;
    unitId: number;
    topic: string;
    model: string;
    promptVersion: string;
    createdAt: string;
};

/** Задание; type и content связаны: по type TypeScript знает форму content. */
export type Exercise = { [T in ExerciseType]: ExerciseBase & { type: T; content: ContentByType[T] } }[ExerciseType];

export type Attempt = {
    id: number;
    exerciseId: number;
    seq: number;
    answer: Answer;
    evaluation: Evaluation;
    verdict: Verdict | null;
    model: string | null;
    promptVersion: string | null;
    createdAt: string;
};

export type ExerciseWithAttempts = Exercise & { attempts: Attempt[] };
