import 'server-only';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { OfflineTts, writeWave } from 'sherpa-onnx-node';
import type { MerriamAudio } from '../dictionary/types';
import { isWikiAudio, type ItemAudio, type PiperAudio } from '../exercises/types';
import { TaskError } from '../tasks/types';
import { durationProblem } from './duration';
import { mwAudioUrl } from './merriam';
import { phonemes } from './phonemes';
import { espeakVoice, modelFiles, speakerId } from './voices';

// Звук заданий и записей словарика по описанию (specs/architecture.md, «Синтез речи»): в базе хранится
// описание, звук — файл data/audio-cache/<hash>.<ext> на диске сервера. Нет файла — синтез Piper или
// скачивание (Wiktionary, Merriam-Webster); записанное на одной машине звучит на другой (база общая).

/** Описание звука: задания (ItemAudio) или ещё Merriam-Webster — только у словарика. */
export type SoundSource = ItemAudio | MerriamAudio;
const isMerriam = (a: SoundSource): a is MerriamAudio => 'mw' in a;

const CACHE_DIR = path.join(process.cwd(), 'data', 'audio-cache');

const models = new Map<string, Promise<OfflineTts>>();

/** Модель грузится один раз на процесс (~0.5–1.3 с), дальше слово синтезируется за десятки мс. */
function model(voice: string): Promise<OfflineTts> {
    let m = models.get(voice);
    if (!m) {
        const f = modelFiles(voice);
        m = OfflineTts.createAsync({ model: { vits: { model: f.onnx, tokens: f.tokens, lexicon: '' }, numThreads: 2, provider: 'cpu', debug: 0 } });
        m.catch(() => models.delete(voice));
        models.set(voice, m);
    }
    return m;
}

/** Синтез не похож на речь (durationProblem): пункт отбрасывается, файл в кэш не пишется. */
export class SynthesisError extends TaskError {}

/** Пауза между предложениями при склейке: «pain. pan.» — два слова, а не одно. */
const PAUSE_S = 0.4;

/**
 * Синтез: каждое предложение — отдельным вызовом модели (несколько предложений одним вызовом
 * у cori давали секунды шума), фонемы phonemizer голосом espeak модели, с точкой, чтобы
 * интонация закрывалась. Длительность каждого предложения сверяется с числом фонем.
 * Склейка — с паузой PAUSE_S.
 */
async function synthesize(a: PiperAudio, file: string): Promise<void> {
    const voice = espeakVoice(a.voice);
    const sid = speakerId(a.voice, a.speaker);
    const tts = await model(a.voice);
    const parts: Float32Array[] = [];
    let rate = tts.sampleRate;
    for (const sentence of a.text.split(/(?<=[.?!])\s+/).filter(Boolean)) {
        const ph = (await phonemes(sentence.replace(/[.?!]+$/, ''), voice)).join(' ');
        const wave = await tts.generateAsync({
            text: '', sid, speed: 1,
            generationConfig: { sid, speed: 1, phonemeCodepoints: [[...`${ph}.`].map((c) => c.codePointAt(0)!)] },
        });
        const problem = durationProblem(wave.samples.length / wave.sampleRate, ph);
        if (problem) throw new SynthesisError(`«${sentence}», голос ${a.voice}${a.speaker ? ` ${a.speaker}` : ''}: ${problem}`);
        rate = wave.sampleRate;
        if (parts.length) parts.push(new Float32Array(Math.round(PAUSE_S * rate)));
        parts.push(wave.samples);
    }
    const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (samples.set(p, at), at + p.length), 0);
    writeWave(file, { samples, sampleRate: rate });
}

/** Запись Wiktionary или Merriam-Webster — как есть, без перекодирования. */
async function download(url: string, file: string): Promise<void> {
    const res = await fetch(url, { headers: { 'User-Agent': 'langa/0.1 (personal pronunciation trainer)' } });
    if (!res.ok) throw new Error(`Звук: ${res.status} на ${url}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

const extOf = (a: SoundSource) =>
    isMerriam(a) ? 'mp3' : isWikiAudio(a) ? path.extname(new URL(a.file).pathname).slice(1).toLowerCase() || 'ogg' : 'wav';
export const CONTENT_TYPES: Record<string, string> = { wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', mp3: 'audio/mpeg', flac: 'audio/flac' };

/** Имя файла в кэше — хэш описания: то же описание на любой машине даёт тот же файл. */
function cachePath(a: SoundSource): string {
    // Ключи заданий прежние — их файлы в кэше остаются на месте; у Merriam-Webster — свой префикс.
    const key = isMerriam(a) ? `mw:${a.mw}` : isWikiAudio(a) ? a.file : JSON.stringify([a.text, a.voice, a.speaker]);
    return path.join(CACHE_DIR, `${crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)}.${extOf(a)}`);
}

/**
 * Файл кэша по имени — для адреса звука словарика: только имя, которое кэш сам даёт (32 hex и известное
 * расширение), и только готовый файл. Иначе null: по адресу не достать ничего, кроме кэша.
 */
export function cachedFile(name: string): string | null {
    const m = /^[0-9a-f]{32}\.([a-z0-9]+)$/.exec(name);
    if (!m || !(m[1] in CONTENT_TYPES)) return null;
    const file = path.join(CACHE_DIR, name);
    return fs.existsSync(file) ? file : null;
}

const pending = new Map<string, Promise<string>>();

/** Файл звука по описанию: из кэша или только что сделанный. Одновременные запросы одного звука делают его один раз. */
export function audioFile(a: SoundSource): Promise<string> {
    const file = cachePath(a);
    if (fs.existsSync(file)) return Promise.resolve(file);
    let p = pending.get(file);
    if (!p) {
        p = (async () => {
            fs.mkdirSync(CACHE_DIR, { recursive: true });
            // Во временный файл и переименованием: оборванный синтез не оставит в кэше битый файл.
            const tmp = `${file}.${process.pid}.tmp`;
            try {
                if (isMerriam(a)) await download(mwAudioUrl(a.mw), tmp);
                else if (isWikiAudio(a)) await download(a.file, tmp);
                else await synthesize(a, tmp);
                fs.renameSync(tmp, file);
            } finally {
                fs.rmSync(tmp, { force: true });
            }
            return file;
        })().finally(() => pending.delete(file));
        pending.set(file, p);
    }
    return p;
}
