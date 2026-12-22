import path from 'node:path';
import { cardFor, pickOf } from '@/server/dictionary';
import { audioFile } from '@/server/speech/audio';
import { body, failed, json } from '../respond';

/**
 * Карточка без записи в базу: POST { sourceText, pick: { token, type, meaning_ru } } → { entry, sounds }.
 * «Фраза целиком» — тоже pick: токен — фраза, тип phrase, перевод пустой. entry — NewEntry целиком
 * («Сохранить» в карточках пришлёт его обратно), sounds — по источнику адрес звука: имя файла в кэше.
 * Та же карточка второй раз — из памяти сервера (cardFor). Обрыв запроса сборку не прерывает.
 */
export async function POST(req: Request) {
    const b = await body(req);
    const source = typeof b?.sourceText === 'string' ? b.sourceText.trim() : '';
    const pick = pickOf(b?.pick);
    if (!source || !pick) return json({ error: 'Нечего показывать' }, 400);
    try {
        const entry = await cardFor(source, pick);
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
