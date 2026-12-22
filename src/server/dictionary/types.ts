import type { PiperAudio, WikiAudio } from '../exercises/types';

// Словарик — specs/dictionary-spec.md. Без server-only: схема БД и тесты импортируют их вне Next.

export const ENTRY_TYPES = ['noun', 'verb', 'adjective', 'adverb', 'phrasal_verb', 'collocation', 'idiom', 'phrase', 'other'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

/** Звук Merriam-Webster Learner's: имя файла из prs[].sound.audio; адрес строит mwAudioUrl. */
export type MerriamAudio = { mw: string };

/**
 * Источник звука записи. Сам звук в базе не хранится — только описание, по нему audio.ts
 * скачивает или синтезирует файл в data/audio-cache/, как у заданий.
 */
export type EntryAudio =
    | { source: 'wiktionary'; accent: 'uk'; sound: WikiAudio }
    | { source: 'merriam-webster'; accent: 'us'; sound: MerriamAudio }
    | { source: 'piper'; accent: 'uk'; sound: PiperAudio };

export type EntryExample = { en: string; ru: string };

/** Кандидат разбора ввода. existing — значения уже записанных токенов с тем же token (tokenKey). */
export type Candidate = {
    token: string;
    type: EntryType;
    meaning_ru: string;
    /** Отмечен по умолчанию. */
    checked: boolean;
    existing: { id: number; type: EntryType; meaning_ru: string }[];
};

/** Ошибка во вводе (калька, неверная форма): что не так и как верно. */
export type ParseWarning = { message_ru: string; correction: string };

export type ParseResult = { candidates: Candidate[]; warning: ParseWarning | null; model: string; promptVersion: string };

/** Что сохранить: выбранные кандидаты или ввод целиком как фразу. */
export type Selection = { whole: true } | { whole?: false; candidates: Pick<Candidate, 'token' | 'type' | 'meaning_ru'>[] };

/** Запись до вставки: всё, кроме id и времени. */
export type NewEntry = {
    token: string;
    sourceText: string;
    type: EntryType;
    meaningEn: string;
    meaningRu: string;
    transcription: string;
    audio: EntryAudio[];
    youglishQuery: string;
    examples: EntryExample[];
    model: string;
    promptVersion: string;
};

export type Entry = NewEntry & { id: number; createdAt: string; updatedAt: string };
