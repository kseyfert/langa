import 'server-only';
import type { ItemAudio } from '../exercises/types';
import { phonemes } from '../speech/phonemes';
import { espeakVoice, pickVoices, type Voice } from '../speech/voices';
import { wikiAudio } from '../speech/wiktionary';
import { fromEspeak, type Pron } from './britfone';
import type { Vetted } from './define';

// Общее у заданий на слух (hear, stressear; specs/exercise-spec.md §4.2): голос пункта, проверка
// звука фонемами phonemizer в голосе этого пункта, запись Wiktionary для слова отдельно.

/** Фонемы слова (или его места во фразе) голосом espeak; null — фраза разбилась на слова не так. */
export type Spoken = (voice: string) => Promise<Pron | null>;

/** Слово отдельно. */
export const alone = (word: string): Spoken => async (voice) => fromEspeak((await phonemes(word, voice)).join(' '));

/** Рамка «Write the word … here.»: фонемы слова — четвёртое слово фразы, как его и произнесёт синтез. */
export const FRAME = (word: string) => `Write the word ${word} here.`;
export const framed = (word: string): Spoken => async (voice) => {
    const words = (await phonemes(FRAME(word).replace(/\.$/, ''), voice)).join(' ').split(/\s+/);
    return words.length === 5 ? fromEspeak(words[3]) : null;
};

/**
 * Голоса пунктов: каждому — свой, не повторяясь. Проверка звука (check: undefined — прошла, иначе
 * причина) — голосом espeak модели этого пункта; не прошла — пункт отбрасывается.
 */
export async function withVoices<C>(area: string, list: Vetted<C>[], check: (c: C, espeak: string) => Promise<string | undefined>): Promise<Vetted<C & { voice: Voice }>[]> {
    const voices = pickVoices(area, list.length);
    let k = 0;
    const out: Vetted<C & { voice: Voice }>[] = [];
    for (const v of list) {
        if (!('item' in v)) { out.push(v); continue; }
        const voice = voices[k++ % voices.length];
        const ev = espeakVoice(voice.voice);
        const problem = await check(v.item, ev);
        out.push(problem ? { rejected: `${problem} (голос ${voice.name}, espeak ${ev})` } : { item: { ...v.item, voice } });
    }
    return out;
}

/** Звук слова отдельно: запись Wiktionary, если есть, иначе синтез голосом пункта. */
export async function wordAudio(word: string, voice: Voice): Promise<ItemAudio> {
    return (await wikiAudio(word)) ?? { text: word, voice: voice.voice, speaker: voice.speaker };
}

/** Адрес звука пункта для клиента: ни слова, ни голоса. */
export const audioUrl = (id: number, item: number) => `/api/audio/${id}/${item}`;
