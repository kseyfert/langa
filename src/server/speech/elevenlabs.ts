import { TaskError } from '@/server/tasks/types';

// ElevenLabs Speech to Text: устный ответ открытого задания → текст. Ключ — только здесь, на сервере:
// в ответ клиенту, в лог и в текст ошибки он не попадает (тела ответов ElevenLabs пользователю не показываем).
// Аудио не хранится: приходит в запросе, уходит в ElevenLabs и забывается.

const URL_STT = 'https://api.elevenlabs.io/v1/speech-to-text';

/** Больше — уже не ответ на задание: минута речи в opus — около 0.5 МБ. */
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

export const hasSpeechKey = () => !!process.env.ELEVENLABS_API_KEY;

/** Статус ElevenLabs → понятный текст. */
export function speechError(status: number): string {
    if (status === 401 || status === 403) return 'Ключ ElevenLabs не подходит';
    if (status === 429) return 'ElevenLabs просит подождать — попробуй через минуту';
    if (status === 402) return 'В ElevenLabs закончились кредиты';
    if (status === 422 || status === 400) return 'ElevenLabs не принял запись';
    return `ElevenLabs ответил ${status}`;
}

/**
 * Распознавание дословно. Ни задания, ни эталона, ни keyterms: подсказка тянет текст к правильному
 * ответу, а проверять надо сказанное, с ошибками. По той же причине нет no_verbatim.
 */
export async function transcribe(audio: Blob): Promise<string> {
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) throw new TaskError('Нет ключа ElevenLabs (ELEVENLABS_API_KEY)');
    const form = new FormData();
    form.set('model_id', 'scribe_v3');
    form.set('language_code', 'en');
    form.set('numbers_format', 'words');
    form.set('tag_audio_events', 'false');
    form.set('timestamps_granularity', 'none');
    form.set('file', audio, 'answer');
    const res = await fetch(URL_STT, {
        method: 'POST',
        headers: { 'xi-api-key': key },
        body: form,
        signal: AbortSignal.timeout(60_000),
    }).catch(() => { throw new TaskError('Нет связи с ElevenLabs'); });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new TaskError(speechError(res.status));
    const text = (data as { text?: unknown } | null)?.text;
    if (typeof text !== 'string') throw new TaskError('ElevenLabs вернул пустой ответ');
    return text.trim();
}
