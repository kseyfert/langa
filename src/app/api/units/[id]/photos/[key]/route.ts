import { getUnit } from '@/server/catalog';
import { savePhotoAnswer } from '@/server/catalog/answers';
import { ANSWER_KEY, hasPhotoField } from '@/server/catalog/article';
import { MAX_PHOTO_BYTES, PhotoError } from '@/server/catalog/photos';
import { failed, json } from '../../../../dictionary/respond';

// Фото в поле photo статьи юнита (catalog-spec.md, «Поля ответов»): PUT — тело JPEG (браузер уже уменьшил и
// пересохранил), DELETE — убрать. Route handler, а не server action: у server actions предел тела 1 МБ.

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; key: string }> };

/** Юнит и поле photo в его статье; иначе — ответ с ошибкой. */
async function field({ params }: Params): Promise<{ id: number; key: string } | Response> {
    const p = await params;
    const id = Number(p.id);
    if (!Number.isSafeInteger(id) || id <= 0 || !ANSWER_KEY.test(p.key)) return json({ error: 'Нет такого поля' }, 404);
    const unit = await getUnit(id).catch(() => null);
    if (!unit || !hasPhotoField(unit.article, p.key)) return json({ error: 'В статье нет такого поля для фото' }, 404);
    return { id, key: p.key };
}

export async function PUT(req: Request, ctx: Params) {
    try {
        const f = await field(ctx);
        if (f instanceof Response) return f;
        if (Number(req.headers.get('content-length') ?? 0) > MAX_PHOTO_BYTES) return json({ error: `Фото больше ${MAX_PHOTO_BYTES / 1024 / 1024} МБ` }, 413);
        const bytes = new Uint8Array(await req.arrayBuffer());
        return json({ name: await savePhotoAnswer(f.id, f.key, bytes) });
    } catch (e) {
        if (e instanceof PhotoError) return json({ error: e.message }, 422);
        return failed(e, 'Фото не сохранилось');
    }
}

export async function DELETE(_req: Request, ctx: Params) {
    try {
        const f = await field(ctx);
        if (f instanceof Response) return f;
        await savePhotoAnswer(f.id, f.key, null);
        return json({ name: '' });
    } catch (e) {
        return failed(e, 'Фото не убралось');
    }
}
