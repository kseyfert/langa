import fs from 'node:fs';
import path from 'node:path';
import { cachedFile, CONTENT_TYPES } from '@/server/speech/audio';

/**
 * Звук карточки словарика по имени файла в data/audio-cache/: только <32 hex>.<известное расширение> и
 * только готовый файл, иначе 404. Имя — хэш описания звука, файл под ним не меняется.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
    const file = cachedFile((await params).file);
    if (!file) return new Response('Звука нет', { status: 404 });
    return new Response(fs.readFileSync(file), {
        headers: {
            'Content-Type': CONTENT_TYPES[path.extname(file).slice(1)],
            'Cache-Control': 'private, max-age=31536000, immutable',
        },
    });
}
