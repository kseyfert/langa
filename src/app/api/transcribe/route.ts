import { MAX_AUDIO_BYTES, transcribe } from '@/server/speech/elevenlabs';
import { failed, json } from '../dictionary/respond';

export const runtime = 'nodejs';

/**
 * Устный ответ открытого задания: POST, тело — запись (audio/*) → { text }. Route handler, а не server
 * action: actions идут по очереди (распознавание задержало бы «Дальше») и ограничены 1 МБ.
 * Ни задания, ни юнита запрос не знает — распознаётся только звук (architecture.md, «Голосовой ввод»).
 */
export async function POST(req: Request) {
    const type = req.headers.get('content-type') ?? '';
    if (!/^(audio|video)\//.test(type)) return json({ error: 'Это не запись звука' }, 415);
    if (Number(req.headers.get('content-length') ?? 0) > MAX_AUDIO_BYTES) return json({ error: 'Запись слишком длинная' }, 413);
    const audio = await req.blob().catch(() => null);
    if (!audio || audio.size === 0) return json({ error: 'Пустая запись' }, 400);
    if (audio.size > MAX_AUDIO_BYTES) return json({ error: 'Запись слишком длинная' }, 413);
    try {
        return json({ text: await transcribe(new Blob([audio], { type })) });
    } catch (e) {
        return failed(e, 'Не получилось распознать');
    }
}
