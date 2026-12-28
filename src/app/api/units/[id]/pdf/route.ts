import { getUnit } from '@/server/catalog';
import { answersOfUnit } from '@/server/catalog/answers';
import { articleTokens, PHOTO_NAME } from '@/server/catalog/article';
import { articleParts, selectedTokens } from '@/server/catalog/parts';
import { renderPdf } from '@/server/catalog/pdf';
import { articleDoc, pdfFileName, type Photos } from '@/server/catalog/pdfDoc';
import { photoDataUrl } from '@/server/catalog/photos';
import { body, failed, json } from '../../../dictionary/respond';

// Экспорт статьи юнита в PDF (catalog-spec.md, «Экспорт в PDF»): выбранные части статьи с ответами из базы.
// Route handler, а не server action: ответ — файл, с именем в Content-Disposition.

export const runtime = 'nodejs';

/** Content-Disposition с именем по-русски: filename* (RFC 5987) и запасное ASCII-имя для старых клиентов. */
function disposition(name: string): string {
    const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const id = Number((await params).id);
    const b = await body(req);
    const ids = b?.parts;
    if (!Number.isSafeInteger(id) || id <= 0) return json({ error: 'Нет такого юнита' }, 404);
    if (!Array.isArray(ids) || !ids.length || !ids.every((x) => typeof x === 'string')) return json({ error: 'Не выбрано ни одной части' }, 400);
    try {
        const unit = await getUnit(id);
        if (!unit.article.trim()) return json({ error: 'У юнита нет статьи' }, 404);
        const tokens = selectedTokens(articleParts(articleTokens(unit.article)), new Set(ids as string[]));
        if (!tokens.length) return json({ error: 'Выбранных частей в статье больше нет — открой список заново' }, 409);
        const answers = await answersOfUnit(id);
        // Фото — содержимым (data: URL): pdfmake читает с диска только шрифты.
        const photos: Photos = {};
        for (const v of Object.values(answers)) {
            const url = PHOTO_NAME.test(v) ? photoDataUrl(v) : null;
            if (url) photos[v] = url;
        }
        const pdf = await renderPdf(articleDoc(unit.title, tokens, answers, photos));
        return new Response(new Uint8Array(pdf), {
            headers: {
                'Content-Type': 'application/pdf',
                'Content-Disposition': disposition(pdfFileName(unit.title)),
                'Cache-Control': 'no-store',
            },
        });
    } catch (e) {
        return failed(e, 'PDF не собрался');
    }
}
