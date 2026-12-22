import 'server-only';
import fs from 'node:fs';
import { desc, eq } from 'drizzle-orm';
import { contentFile, contentPath } from '../content/settings';
import { db } from '../db/client';
import { dictionaryEntries } from '../db/schema';
import { audioFile, type SoundSource } from '../speech/audio';
import { merriamAudio } from '../speech/merriam';
import { phonemes } from '../speech/phonemes';
import { espeakVoice, pickVoices, voiceList } from '../speech/voices';
import { wikiAudio } from '../speech/wiktionary';
import { askJson, MODEL_GENERATE, type JsonSchema } from '../tasks/claude';
import { BAD_FORMAT, isStr, object, text } from '../tasks/define';
import { promptSet, type Values } from '../tasks/prompt';
import { fromEspeak } from '../tasks/britfone';
import { TaskError } from '../tasks/types';
import { entryDay } from './journal';
import { entryKey, speakable, tokenKey } from './normalize';
import { isSingleWord, sameAs, transcribe, type Transcription } from './pronounce';
import {
    ENTRY_TYPES,
    type Candidate, type Entry, type EntryAudio, type EntryExample, type EntryType, type NewEntry, type ParseResult,
    type ParseWarning,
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

/** Выбранное значение из запроса: токен, тип из списка, перевод (у «фразы целиком» пустой). Иначе null. */
export function pickOf(v: unknown): Pick | null {
    const o = (v ?? {}) as Record<string, unknown>;
    const token = isStr(o.token) ? o.token.trim().replace(/\s+/g, ' ') : '';
    const type = oneOf(ENTRY_TYPES, o.type);
    if (!token || token.length > 300 || !type) return null;
    return { token, type, meaning_ru: isStr(o.meaning_ru) ? o.meaning_ru.trim() : '' };
}

// Начатые сборки и записи — по ключу карточки (entryKey), в памяти процесса: одна карточка не
// собирается дважды (показ, потом «Сохранить»), повторное нажатие не создаёт вторую запись. В
// globalThis — у route handlers Next свои копии модулей. Процесс один (pm2, fork); после перезапуска
// забыто, это допустимо.
type Job<T> = { at: number; p: Promise<T>; done?: T };
type Jobs = { builds: Map<string, Job<NewEntry>>; saves: Map<string, Job<Entry>> };
const jobs: Jobs = ((globalThis as { __dictionaryJobs?: Jobs }).__dictionaryJobs ??= { builds: new Map(), saves: new Map() });
const JOB_TTL_MS = 6 * 60 * 60 * 1000;
const JOB_LIMIT = 300;

/** Задача по ключу: уже начатая — та же; сбой забывается, чтобы «Повторить» начал заново. */
function once<T>(map: Map<string, Job<T>>, key: string, make: () => Promise<T>): Promise<T> {
    const now = Date.now();
    for (const [k, j] of map) if (now - j.at > JOB_TTL_MS || map.size > JOB_LIMIT) map.delete(k); else break;
    const hit = map.get(key);
    if (hit) return hit.p;
    const job: Job<T> = { at: now, p: make() };
    job.p.then((v) => { job.done = v; }, () => { if (map.get(key) === job) map.delete(key); });
    map.set(key, job);
    return job.p;
}

/** Карточка без записи: собранная или начатая раньше — та же, без нового вызова модели. */
export function cardFor(sourceText: string, pick: Pick): Promise<NewEntry> {
    const source = sourceText.trim();
    return once(jobs.builds, entryKey(source, pick), () => buildEntry(source, pick));
}

const BAD_CARD = 'Карточка не в том виде — собери её заново';
const str = (v: unknown, max = 2000) => (isStr(v) && v.trim() && v.length <= max ? v.trim() : null);

const isUrl = (v: string, host?: string) => {
    try {
        const u = new URL(v);
        return u.protocol === 'https:' && (!host || u.hostname === host);
    } catch {
        return false;
    }
};

/** Источник звука из запроса: одно из трёх описаний, с полями своего вида. Иначе null. */
function audioOf(v: unknown): EntryAudio | null {
    const a = (v ?? {}) as { source?: unknown; accent?: unknown; sound?: Record<string, unknown> };
    const s = a.sound ?? {};
    if (a.source === 'wiktionary' && a.accent === 'uk') {
        const file = str(s.file, 500), page = str(s.page, 500), author = str(s.author, 300), license = str(s.license, 300);
        // Файл качается по этому адресу — только с хранилища Wikimedia и только звук.
        if (!file || !isUrl(file, 'upload.wikimedia.org') || !/\.(ogg|oga|wav|mp3|flac)$/i.test(new URL(file).pathname)) return null;
        if (!page || !isUrl(page) || !author || !license) return null;
        return { source: 'wiktionary', accent: 'uk', sound: { file, page, author, license } };
    }
    if (a.source === 'merriam-webster' && a.accent === 'us') {
        const mw = str(s.mw, 100);
        return mw && /^[\w-]+$/.test(mw) ? { source: 'merriam-webster', accent: 'us', sound: { mw } } : null;
    }
    if (a.source === 'piper' && a.accent === 'uk') {
        const text = str(s.text, 300), voice = str(s.voice, 100);
        const speaker = isStr(s.speaker) ? s.speaker : null;
        // Голос и диктор — только из списка словарика: синтез запускается по этому описанию.
        const model = voice ? voiceList('dictionary').find((m) => m.model === voice) : null;
        if (!text || !model || speaker === null || !model.speakers.includes(speaker)) return null;
        return { source: 'piper', accent: 'uk', sound: { text, voice: model.model, speaker } };
    }
    return null;
}

/**
 * Готовая карточка из запроса — перед записью: те же токен, тип и ввод, что у выбранного, все поля
 * NewEntry своего вида; лишнее отбрасывается. Модель не вызывается.
 */
export function checkEntry(v: unknown, sourceText: string, pick: Pick): NewEntry {
    const o = (v ?? {}) as Record<string, unknown>;
    const examples = Array.isArray(o.examples) && o.examples.length <= 10
        ? o.examples.map((e) => ({ en: str((e as EntryExample)?.en, 500), ru: str((e as EntryExample)?.ru, 500) }))
        : null;
    const audio = Array.isArray(o.audio) && o.audio.length <= 5 ? o.audio.map(audioOf) : null;
    const entry = {
        token: str(o.token, 300), sourceText: str(o.sourceText), type: oneOf(ENTRY_TYPES, o.type),
        meaningEn: str(o.meaningEn), meaningRu: str(o.meaningRu, 500),
        transcription: isStr(o.transcription) && o.transcription.length <= 300 ? o.transcription.trim() : null,
        youglishQuery: str(o.youglishQuery, 300), model: str(o.model, 100), promptVersion: str(o.promptVersion, 100),
    };
    if (Object.values(entry).some((x) => x === null) || !examples?.length || examples.some((e) => !e.en || !e.ru) || !audio || audio.includes(null)) {
        throw new TaskError(BAD_CARD);
    }
    if (tokenKey(entry.token!) !== tokenKey(pick.token) || entry.type !== pick.type || entry.sourceText !== sourceText.trim()) throw new TaskError(BAD_CARD);
    return { ...(entry as Omit<NewEntry, 'examples' | 'audio'>), examples: examples as EntryExample[], audio: audio as EntryAudio[] };
}

const toEntry = (r: typeof dictionaryEntries.$inferSelect): Entry => ({
    ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), day: entryDay(r.createdAt),
});

/**
 * Записать одну карточку: присланную готовой (проверяется, модель не вызывается) или собранную сейчас
 * (начатая сборка того же ключа — та же). Тот же ключ второй раз — та же запись, пока она есть в базе.
 * Сборку и запись не прерывает обрыв запроса: вкладку можно закрыть.
 */
export function saveEntry(sourceText: string, pick: Pick, ready?: unknown): Promise<Entry> {
    const source = sourceText.trim();
    if (!source) throw new TaskError('Пустой ввод');
    const key = entryKey(source, pick);
    const hit = jobs.saves.get(key);
    const write = async () => {
        const entry = ready !== undefined ? checkEntry(ready, source, pick) : await cardFor(source, pick);
        const [row] = await db().insert(dictionaryEntries).values(entry).returning();
        return toEntry(row);
    };
    if (hit?.done) {
        // Запись уже сделана — та же, если её не удалили; удалили — пишется заново.
        const id = hit.done.id;
        return getEntry(id).then((e) => {
            if (e) return e;
            jobs.saves.delete(key);
            return once(jobs.saves, key, write);
        });
    }
    return once(jobs.saves, key, write);
}

/** Запись по id или null. */
export async function getEntry(id: number): Promise<Entry | null> {
    const [row] = await db().select().from(dictionaryEntries).where(eq(dictionaryEntries.id, id));
    return row ? toEntry(row) : null;
}

/** Последние записи, новые первыми. */
export async function recentEntries(limit: number): Promise<Entry[]> {
    const rows = await db().select().from(dictionaryEntries).orderBy(desc(dictionaryEntries.id)).limit(limit);
    return rows.map(toEntry);
}

/** Все записи, новые первыми: вкладка грузит словарик целиком — записей сотни, не миллионы. */
export async function allEntries(): Promise<Entry[]> {
    const rows = await db().select().from(dictionaryEntries).orderBy(desc(dictionaryEntries.id));
    return rows.map(toEntry);
}

/** Новый перевод записи: меняется только meaning_ru. Пустой или длиннее 500 — TaskError; записи нет — null. */
export async function editMeaning(id: number, meaningRu: unknown): Promise<Entry | null> {
    const ru = isStr(meaningRu) ? meaningRu.trim().replace(/\s+/g, ' ') : '';
    if (!ru) throw new TaskError('Перевод пустой');
    if (ru.length > 500) throw new TaskError('Перевод длиннее 500 символов');
    const [row] = await db().update(dictionaryEntries).set({ meaningRu: ru, updatedAt: new Date() })
        .where(eq(dictionaryEntries.id, id)).returning();
    return row ? toEntry(row) : null;
}

/** Удалить запись. Её уже нет — тоже успех: удаление по уходу со страницы могло дойти дважды. */
export async function deleteEntry(id: number): Promise<void> {
    await db().delete(dictionaryEntries).where(eq(dictionaryEntries.id, id));
}
