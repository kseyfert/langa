import path from 'node:path';
import { buildEntry, ENTRY_TYPES, picksOf, type EntryType } from '@/server/dictionary';
import { audioFile } from '@/server/speech/audio';
import { body, failed, json } from '../respond';

/**
 * Карточка без записи в базу: POST { sourceText, whole: true } или { sourceText, pick: { token, type, meaning_ru } }
 * → { entry, sounds }. entry — NewEntry целиком (позже «Сохранить» запишет его без новой сборки), sounds — по
 * источнику адрес звука: имя файла в кэше. Звук buildEntry уже сделал, audioFile отдаёт готовый файл.
 */
export async function POST(req: Request) {
    const b = await body(req);
    const source = typeof b?.sourceText === 'string' ? b.sourceText.trim() : '';
    const p = (b?.pick ?? null) as { token?: unknown; type?: unknown; meaning_ru?: unknown } | null;
    const pick = b?.whole === true
        ? picksOf(source, { whole: true })[0]
        : p && typeof p.token === 'string' && p.token.trim() && ENTRY_TYPES.includes(p.type as EntryType)
            ? { token: p.token.trim(), type: p.type as EntryType, meaning_ru: typeof p.meaning_ru === 'string' ? p.meaning_ru.trim() : '' }
            : null;
    if (!source || !pick) return json({ error: 'Нечего показывать' }, 400);
    try {
        const entry = await buildEntry(source, pick);
        const sounds = await Promise.all(entry.audio.map(async (a) => ({
            source: a.source,
            accent: a.accent,
            url: `/api/dictionary/audio/${path.basename(await audioFile(a.sound))}`,
        })));
        return json({ entry, sounds });
    } catch (e) {
        return failed(e, 'Не получилось собрать карточку');
    }
}
