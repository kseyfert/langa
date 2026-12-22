import { deleteEntry, editMeaning } from '@/server/dictionary';
import { body, failed, json } from '../../respond';

// Запись словарика с вкладки «Словарик» (dictionary-spec.md §10): правка перевода и удаление.

type Ctx = { params: Promise<{ id: string }> };
const idOf = async (ctx: Ctx) => {
    const { id } = await ctx.params;
    return /^\d+$/.test(id) ? Number(id) : null;
};

/** PATCH { meaningRu } → { entry }: меняется только перевод. */
export async function PATCH(req: Request, ctx: Ctx) {
    const id = await idOf(ctx);
    const b = await body(req);
    if (id === null || !b) return json({ error: 'Нечего менять' }, 400);
    try {
        const entry = await editMeaning(id, b.meaningRu);
        return entry ? json({ entry }) : json({ error: 'Записи уже нет' }, 404);
    } catch (e) {
        return failed(e, 'Не получилось сохранить перевод');
    }
}

/**
 * DELETE → { ok: true }. Приходит и при уходе со страницы (fetch с keepalive): ответ тогда никто не
 * читает, поэтому удаление уже удалённой — тоже успех.
 */
export async function DELETE(_req: Request, ctx: Ctx) {
    const id = await idOf(ctx);
    if (id === null) return json({ error: 'Нечего удалять' }, 400);
    try {
        await deleteEntry(id);
        return json({ ok: true });
    } catch (e) {
        return failed(e, 'Не получилось удалить');
    }
}
