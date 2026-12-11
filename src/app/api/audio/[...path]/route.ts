import fs from 'node:fs';
import path from 'node:path';
import { getExercise, statusOf } from '@/server/exercises';
import type { ItemAudio } from '@/server/exercises/types';
import { audioFile, CONTENT_TYPES, SynthesisError } from '@/server/speech/audio';

// Звук пункта задания на слух: /api/audio/<задание>/<пункт>, после ответа у hear ещё
// /api/audio/<задание>/<пункт>/both — оба слова пары. Описание звука остаётся на сервере:
// клиент до ответа не знает ни слова, ни голоса. Файл — из data/audio-cache/ или делается сейчас.

const notFound = () => new Response('Звука нет', { status: 404 });

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
    const [id, item, kind, ...rest] = (await params).path;
    if (!/^\d+$/.test(id ?? '') || !/^\d+$/.test(item ?? '') || rest.length || (kind != null && kind !== 'both')) return notFound();
    const ex = await getExercise(Number(id)).catch(() => null);
    if (!ex || (ex.type !== 'hear' && ex.type !== 'stressear')) return notFound();
    const it = ex.content.items[Number(item)];
    if (!it) return notFound();
    let audio: ItemAudio = it.audio;
    if (kind === 'both') {
        // Оба слова подряд — только после ответа: по порядку и голосу ответ не выдаётся, но и незачем.
        if (ex.type !== 'hear' || !statusOf(ex.attempts)) return notFound();
        audio = ex.content.items[Number(item)].both;
    }
    try {
        const file = await audioFile(audio);
        return new Response(fs.readFileSync(file), {
            headers: {
                'Content-Type': CONTENT_TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream',
                // Звук пункта не меняется: адрес — задание и пункт.
                'Cache-Control': 'private, max-age=31536000, immutable',
            },
        });
    } catch (e) {
        console.error(e);
        // Синтез не похож на речь — файл в кэш не записан, причина — в ответе.
        const message = e instanceof SynthesisError ? `Синтез речи не удался: ${e.message}` : 'Не получилось сделать звук';
        return new Response(message, { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
}
