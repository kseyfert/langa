import { cookies } from 'next/headers';
import { DictionaryTab } from '@/components/dictionary/DictionaryTab';
import { allEntries } from '@/server/dictionary';
import { entryDay, tabViewOf, VIEW_COOKIE } from '@/server/dictionary/journal';
import type { Entry } from '@/server/dictionary/types';

// Записи меняются из виджета на любой странице — вкладка всегда читает базу заново.
export const dynamic = 'force-dynamic';

export default async function DictionaryPage() {
    // Вид — из cookie: сервер сразу отдаёт выбранный, страница не перестраивается после загрузки.
    const view = tabViewOf((await cookies()).get(VIEW_COOKIE)?.value);
    let entries: Entry[];
    try {
        entries = await allEntries();
    } catch (e) {
        return (
            <div className="stack">
                <h1>Словарик</h1>
                <p className="banner">Не получилось прочитать словарик: {e instanceof Error ? e.message : String(e)}</p>
            </div>
        );
    }
    return <DictionaryTab entries={entries} initialView={view} today={entryDay(Date.now())} />;
}
