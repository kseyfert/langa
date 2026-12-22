import { pickOf, saveEntry } from '@/server/dictionary';
import { body, failed, json } from '../respond';

/**
 * Записать одну карточку: POST { sourceText, pick, entry? } → { entry: Entry }. С entry — готовая карточка
 * из виджета: сервер проверяет её вид и пишет без вызова модели; без него — собирает (или берёт уже
 * собранную) и пишет. Тот же pick второй раз — та же запись. Сигнал запроса дальше не передаётся:
 * закрытая вкладка запись не отменяет.
 */
export async function POST(req: Request) {
    const b = await body(req);
    const source = typeof b?.sourceText === 'string' ? b.sourceText.trim() : '';
    const pick = pickOf(b?.pick);
    if (!source || !pick) return json({ error: 'Нечего сохранять' }, 400);
    try {
        return json({ entry: await saveEntry(source, pick, b?.entry ?? undefined) });
    } catch (e) {
        return failed(e, 'Не получилось сохранить');
    }
}
