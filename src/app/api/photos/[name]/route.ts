import fs from 'node:fs';
import { photoPath } from '@/server/catalog/photos';

// Фото из полей статей: /api/photos/<sha-256>.jpg (catalog-spec.md, «Поля ответов»). Имя другого вида — 404:
// в путь к файлу ничего, кроме хеша, не попадает.

export const runtime = 'nodejs';

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
    const file = photoPath((await params).name);
    if (!file || !fs.existsSync(/*turbopackIgnore: true*/ file)) return new Response('Фото нет', { status: 404 });
    return new Response(new Uint8Array(fs.readFileSync(/*turbopackIgnore: true*/ file)), {
        headers: {
            'Content-Type': 'image/jpeg',
            // Имя — хеш содержимого: файл под ним не меняется.
            'Cache-Control': 'private, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}
