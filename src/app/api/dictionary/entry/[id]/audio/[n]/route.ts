import fs from 'node:fs';
import path from 'node:path';
import { getEntry } from '@/server/dictionary';
import { audioFile, CONTENT_TYPES, SynthesisError } from '@/server/speech/audio';

// Звук сохранённой записи: /api/dictionary/entry/<id>/audio/<номер источника>. Описание звука — из базы;
// файла в кэше может не быть (другая машина, чистый кэш) — тогда он делается сейчас, как у заданий.

const notFound = () => new Response('Звука нет', { status: 404 });

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
    const { id, n } = await params;
    if (!/^\d+$/.test(id) || !/^\d+$/.test(n)) return notFound();
    const entry = await getEntry(Number(id)).catch(() => null);
    const source = entry?.audio[Number(n)];
    if (!source) return notFound();
    try {
        const file = await audioFile(source.sound);
        return new Response(fs.readFileSync(file), {
            headers: {
                'Content-Type': CONTENT_TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream',
                // Звук записи не меняется, но запись можно удалить и id не вернётся — кэш на день, не навсегда.
                'Cache-Control': 'private, max-age=86400',
            },
        });
    } catch (e) {
        console.error(e);
        const message = e instanceof SynthesisError ? `Синтез речи не удался: ${e.message}` : 'Не получилось сделать звук';
        return new Response(message, { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
}
