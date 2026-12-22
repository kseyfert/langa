import 'server-only';
import fs from 'node:fs';
import { contentFile, contentPath } from '../content/settings';
import { db } from '../db/client';
import { dictionaryEntries } from '../db/schema';
import { audioFile, type SoundSource } from '../speech/audio';
import { merriamAudio } from '../speech/merriam';
import { phonemes } from '../speech/phonemes';
import { espeakVoice, pickVoices } from '../speech/voices';
import { wikiAudio } from '../speech/wiktionary';
import { askJson, MODEL_GENERATE, type JsonSchema } from '../tasks/claude';
import { BAD_FORMAT, isStr, object, text } from '../tasks/define';
import { promptSet, type Values } from '../tasks/prompt';
import { fromEspeak } from '../tasks/britfone';
import { TaskError } from '../tasks/types';
import { speakable, tokenKey } from './normalize';
import { isSingleWord, sameAs, transcribe, type Transcription } from './pronounce';
import {
    ENTRY_TYPES,
    type Candidate, type Entry, type EntryAudio, type EntryExample, type EntryType, type NewEntry, type ParseResult,
    type ParseWarning, type Selection,
} from './types';

export * from './types';

// Словарик — отдельный модуль, не рабочая область (specs/dictionary-spec.md): юниты, планировщик и
// модель ученика его не видят. Здесь — разбор ввода (без записи) и сохранение выбранного.

/** Промпт словарика: content/dictionary/<name>.md с версией, как у областей. */
export const DICTIONARY_PROMPTS = ['parse', 'card'] as const;
type PromptName = (typeof DICTIONARY_PROMPTS)[number];

export function dictionaryPrompt(name: PromptName) {
    return promptSet([{ name, file: contentFile('dictionary', `${name}.md`), text: fs.readFileSync(contentPath('dictionary', `${name}.md`), 'utf8') }]);
}

const entryType = { type: 'string', enum: [...ENTRY_TYPES] };

/** Ответ разбора. Предупреждение первым: модель сначала решает, есть ли ошибка, и кандидат — уже верная форма. */
const PARSE_SCHEMA: JsonSchema = object({
    warning: { anyOf: [object({ message_ru: text('one sentence in Russian, informal «ты»'), correction: text('the corrected text') }), { type: 'null' }] },
    candidates: {
        type: 'array',
        items: object({
            token: text('standard dictionary form'),
            type: entryType,
            meaning_ru: text('1–4 words'),
            checked: { type: 'boolean' },
        }),
    },
});

/**
 * Ответ карточки. Транскрипция — только подсказка: по ней выбирается вариант Britfone, в базу идёт
 * транскрипция словаря. homograph — произношение зависит от значения или части речи (до транскрипции:
 * она пишется уже в выбранном произношении).
 */
const CARD_SCHEMA: JsonSchema = object({
    meaning_en: text(),
    meaning_ru: text(),
    homograph: { type: 'boolean', description: 'pronunciation depends on the meaning or part of speech' },
    transcription: text('British IPA between slashes'),
    youglish_query: text(),
    examples: { type: 'array', items: object({ en: text(), ru: text() }) },
});

async function ask(name: PromptName, values: Values, schema: JsonSchema) {
    const p = dictionaryPrompt(name);
    const raw = await askJson(p.fill(name, values), MODEL_GENERATE, undefined, {
        call: `dictionary-${name}`, promptVersion: p.version, module: 'dictionary',
    }, schema);
    return { raw: (raw ?? {}) as Record<string, unknown>, version: p.version };
}

/** Записи с теми же токенами, что у кандидатов: по tokenKey. Записей немного — сравнение в коде, одним запросом. */
async function sameTokens(tokens: string[]): Promise<Map<string, Candidate['existing']>> {
    const keys = new Set(tokens.map(tokenKey));
    const rows = await db()
        .select({ id: dictionaryEntries.id, token: dictionaryEntries.token, type: dictionaryEntries.type, meaningRu: dictionaryEntries.meaningRu })
        .from(dictionaryEntries)
        .orderBy(dictionaryEntries.id);
    const out = new Map<string, Candidate['existing']>();
    for (const r of rows) {
        const k = tokenKey(r.token);
        if (!keys.has(k)) continue;
        out.set(k, [...(out.get(k) ?? []), { id: r.id, type: r.type, meaning_ru: r.meaningRu }]);
    }
    return out;
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (list.includes(v as T) ? (v as T) : null);

/**
 * Разбор ввода моделью: кандидаты в стандартной форме и предупреждение об ошибке, без базы
 * (existing пуст) — так его гоняют случаи разбора (npm run eval:dictionary).
 */
export async function parseText(input: string): Promise<ParseResult> {
    const source = input.trim();
    if (!source) throw new TaskError('Пустой ввод');
    const { raw, version } = await ask('parse', { text: source }, PARSE_SCHEMA);
    const list = Array.isArray(raw.candidates) ? raw.candidates : [];
    const parsed = list.flatMap((c) => {
        const o = (c ?? {}) as Record<string, unknown>;
        const type = oneOf(ENTRY_TYPES, o.type);
        const token = isStr(o.token) ? o.token.trim().replace(/\s+/g, ' ') : '';
        return token && type ? [{ token, type, meaning_ru: isStr(o.meaning_ru) ? o.meaning_ru.trim() : '', checked: o.checked === true }] : [];
    });
    if (!parsed.length) throw new TaskError(BAD_FORMAT);
    const w = raw.warning as Record<string, unknown> | null;
    const warning: ParseWarning | null = w && isStr(w.message_ru) && w.message_ru.trim()
        ? { message_ru: w.message_ru.trim(), correction: isStr(w.correction) ? w.correction.trim() : '' }
        : null;
    return { candidates: parsed.map((c) => ({ ...c, existing: [] })), warning, model: MODEL_GENERATE, promptVersion: version };
}

/**
 * Разбор ввода для пользователя: parseText и у каждого кандидата — значения уже записанных токенов
 * с тем же token. В базу ничего не пишет; добавлять или нет, решает пользователь.
 */
export async function parseInput(input: string): Promise<ParseResult> {
    const r = await parseText(input);
    const same = await sameTokens(r.candidates.map((c) => c.token));
    return { ...r, candidates: r.candidates.map((c) => ({ ...c, existing: same.get(tokenKey(c.token)) ?? [] })) };
}

/** Звук готов: скачан или синтезирован в кэш. Сбой источника записи не мешает — источник просто не берётся. */
const ready = (a: SoundSource) => audioFile(a).then(() => true, (e) => (console.error(e), false));

/**
 * Все доступные источники звука (specs/dictionary-spec.md, «Звук»): Wiktionary — только одиночное слово
 * и не омограф (по имени файла не понять вариант); Merriam-Webster — по совпадению заголовка или фразы
 * с token и части речи с type; Piper — голос выбирается сейчас и хранится, у омографа — только если
 * фонемы espeak совпали с выбранной транскрипцией. Омограф — по признаку карточки, а не по числу
 * вариантов Britfone (у family их несколько, но это допустимые произношения). Каждый звук — сразу в кэш.
 */
async function gatherAudio(token: string, type: EntryType, query: string, tr: Transcription): Promise<EntryAudio[]> {
    const say = speakable(token).trim();
    const single = isSingleWord(say);
    const out: EntryAudio[] = [];

    const wiki = single && !tr.homograph ? await wikiAudio(say) : null;
    if (wiki && await ready(wiki)) out.push({ source: 'wiktionary', accent: 'uk', sound: wiki });

    // Поиск — по неизменной части: у «look forward to sth» в API нет заголовка, фраза — внутри статьи.
    const mw = await merriamAudio(single ? say : query || say, token, type);
    if (mw && await ready(mw)) out.push({ source: 'merriam-webster', accent: 'us', sound: mw });

    try {
        const [voice] = pickVoices('dictionary', 1);
        if (voice) {
            const spoken = tr.homograph && tr.pron
                ? fromEspeak((await phonemes(say, espeakVoice(voice.voice))).join(' '))
                : null;
            const sound = { text: say, voice: voice.voice, speaker: voice.speaker };
            if ((!spoken || sameAs(spoken, tr.pron!)) && await ready(sound)) out.push({ source: 'piper', accent: 'uk', sound });
        }
    } catch (e) {
        console.error(e);   // голосов нет на диске — запись без синтеза
    }
    return out;
}

/** Что сохраняется: токен с типом и выбранным значением (пусто — значение берётся из ввода). */
export type Pick = { token: string; type: EntryType; meaning_ru: string };

/**
 * Карточка без записи в базу: второй вызов (значение, перевод, запрос YouGlish, 3 примера, подсказка
 * транскрипции), транскрипция словаря, источники звука.
 */
export async function buildEntry(sourceText: string, pick: Pick): Promise<NewEntry> {
    const { raw, version } = await ask('card', { source: sourceText, token: pick.token, type: pick.type, meaning: pick.meaning_ru }, CARD_SCHEMA);
    const str = (v: unknown) => (isStr(v) ? v.trim() : '');
    const examples: EntryExample[] = (Array.isArray(raw.examples) ? raw.examples : [])
        .map((e) => ({ en: str((e as EntryExample)?.en), ru: str((e as EntryExample)?.ru) }))
        .filter((e) => e.en && e.ru);
    const meaningEn = str(raw.meaning_en), meaningRu = str(raw.meaning_ru);
    if (!meaningEn || !meaningRu || !examples.length) throw new TaskError(BAD_FORMAT);
    const youglishQuery = str(raw.youglish_query) || pick.token;
    const tr = await transcribe(pick.token, str(raw.transcription), raw.homograph === true);
    return {
        token: pick.token,
        sourceText,
        type: pick.type,
        meaningEn,
        meaningRu,
        transcription: tr.ipa,
        audio: await gatherAudio(pick.token, pick.type, youglishQuery, tr),
        youglishQuery,
        examples,
        model: MODEL_GENERATE,
        promptVersion: version,
    };
}

/** Что сохранять: «фраза целиком» — token = ввод как есть, type phrase, значение — из самой фразы. */
export function picksOf(sourceText: string, selection: Selection): Pick[] {
    if (selection.whole) return [{ token: sourceText.trim(), type: 'phrase', meaning_ru: '' }];
    return selection.candidates.map((c) => ({ token: c.token.trim(), type: c.type, meaning_ru: c.meaning_ru.trim() }));
}

/** Сохранить выбранное: карточки собираются параллельно, записи вставляются одним запросом. */
export async function saveEntries(sourceText: string, selection: Selection): Promise<Entry[]> {
    const source = sourceText.trim();
    const picks = picksOf(source, selection);
    if (!source || !picks.length || picks.some((p) => !p.token || !ENTRY_TYPES.includes(p.type))) throw new TaskError('Нечего сохранять');
    const rows = await Promise.all(picks.map((p) => buildEntry(source, p)));
    const saved = await db().insert(dictionaryEntries).values(rows).returning();
    return saved.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }));
}
