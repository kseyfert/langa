import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { contentFile, contentPath } from '../content/settings';
import type { PiperAudio } from '../exercises/types';
import { TaskError } from '../tasks/types';

// Голоса синтеза речи (specs/architecture.md, «Синтез речи»): список — content/<key>/voices.yaml,
// модели — data/tts-voices/ (scripts/tts-voices.sh). Без server-only: голос для фонемизации нужен и evals.

/** Модели — на диске сервера, вне git. Корень — литерал, как у content. */
export const VOICES_DIR = path.join(process.cwd(), 'data', 'tts-voices');

type Model = { model: string; name: string; speakers: string[] };

/** Список голосов области; файл читается при каждом обращении — вычеркнутый диктор пропадает без перезапуска. */
export function voiceList(key: string): Model[] {
    const file = contentFile(key, 'voices.yaml');
    const raw = (parse(fs.readFileSync(contentPath(key, 'voices.yaml'), 'utf8')) ?? {}) as { voices?: unknown };
    const list = Array.isArray(raw.voices) ? raw.voices : [];
    const models = list.map((v) => {
        const o = (v ?? {}) as { model?: unknown; name?: unknown; speakers?: unknown };
        if (typeof o.model !== 'string' || !/^[\w-]+$/.test(o.model)) throw new Error(`${file}: model — имя модели Piper`);
        const speakers = o.speakers == null ? [''] : Array.isArray(o.speakers) ? o.speakers.map(String) : null;
        if (!speakers?.length) throw new Error(`${file}: ${o.model} — speakers: список имён дикторов`);
        return { model: o.model, name: typeof o.name === 'string' ? o.name : o.model, speakers };
    });
    if (!models.length) throw new Error(`${file}: нет ни одного голоса`);
    return models;
}

const dirOf = (model: string) => path.join(VOICES_DIR, `vits-piper-en_GB-${model}`);
export const modelFiles = (model: string) => ({
    onnx: path.join(dirOf(model), `en_GB-${model}.onnx`),
    tokens: path.join(dirOf(model), 'tokens.txt'),
    config: path.join(dirOf(model), `en_GB-${model}.onnx.json`),
});

type ModelConfig = { espeak: { voice: string }; speaker_id_map?: Record<string, number> };
const configs = new Map<string, ModelConfig>();

/** Конфиг модели (.onnx.json); модели нет на диске — понятная ошибка генерации. */
function configOf(model: string): ModelConfig {
    let c = configs.get(model);
    if (!c) {
        const file = modelFiles(model).config;
        // Модели — данные сервера, а не код: сборке их трассировать незачем.
        if (!fs.existsSync(/*turbopackIgnore: true*/ file)) throw new TaskError(`Голос ${model} не скачан в data/tts-voices: запусти bash scripts/tts-voices.sh`);
        c = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, 'utf8')) as ModelConfig;
        configs.set(model, c);
    }
    return c;
}

/**
 * Голос espeak, которым phonemizer фонемизирует текст для этой модели, — строго из её конфига:
 * с другим голосом фонемы другие (en: plˈan, en-gb-x-rp: plˈæn). Строчными: phonemizer
 * падает на «en-GB-x-rp».
 */
export const espeakVoice = (model: string) => configOf(model).espeak.voice.toLowerCase();

/** Номер диктора в модели; у одноголосой — 0. */
export function speakerId(model: string, speaker: string): number {
    if (!speaker) return 0;
    const id = configOf(model).speaker_id_map?.[speaker];
    if (id == null) throw new TaskError(`У голоса ${model} нет диктора ${speaker}`);
    return id;
}

export type Voice = Omit<PiperAudio, 'text'> & { name: string };

function shuffle<T>(xs: T[]): T[] {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

/**
 * n разных голосов: модели по кругу в случайном порядке, у каждой — случайный ещё не взятый диктор.
 * Так в задании из 6 пунктов при 6 моделях звучат все модели, а 109 дикторов VCTK не вытесняют
 * одиночные голоса. Голоса кончились раньше n — сколько есть.
 */
export function pickVoices(key: string, n: number): Voice[] {
    const models = shuffle(voiceList(key)).map((m) => ({ ...m, left: shuffle(m.speakers) }));
    const out: Voice[] = [];
    for (let round = 0; out.length < n && models.some((m) => m.left.length); round++) {
        for (const m of models) {
            const speaker = m.left.pop();
            if (speaker == null || out.length >= n) continue;
            configOf(m.model);   // модели нет на диске — ошибка сейчас, а не при синтезе
            out.push({ voice: m.model, speaker, name: speaker ? `${m.name} ${speaker}` : m.name });
        }
    }
    return out;
}
