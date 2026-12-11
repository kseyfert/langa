import type { WikiAudio } from '../exercises/types';

// Живая запись слова с Wiktionary (Wikimedia Commons) для пункта «слово отдельно» (hear, stressear).
// Только британские файлы en-uk-<слово> и en-gb-<слово>: американскую запись фонемами не проверить,
// а контрасты книги британские (not /ɒ/, car/care, ударение). У иных записей в имени фраза
// (en-uk-a plane — «a plane») или неизвестный акцент. Без server-only: генерацию зовут и evals.

const API = 'https://en.wiktionary.org/w/api.php';
const HEADERS = { 'User-Agent': 'langa/0.1 (personal pronunciation trainer)' };
const TIMEOUT_MS = 5000;

async function query(params: Record<string, string>): Promise<unknown> {
    const url = `${API}?${new URLSearchParams({ action: 'query', format: 'json', origin: '*', ...params })}`;
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Wiktionary: ${res.status}`);
    return res.json();
}

const stripTags = (html: string) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

/** Британская запись слова; нет её или Wiktionary не ответил — null (тогда звучит Piper). */
export async function wikiAudio(word: string): Promise<WikiAudio | null> {
    try {
        const pages = (await query({ titles: word.toLowerCase(), prop: 'images', imlimit: '100' })) as {
            query?: { pages?: Record<string, { images?: { title: string }[] }> };
        };
        const files = Object.values(pages.query?.pages ?? {}).flatMap((p) => p.images ?? []).map((i) => i.title);
        const escaped = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pick = (accent: string) => files.find((f) => new RegExp(`^File:en-${accent}-${escaped}\\.(ogg|oga|wav|mp3|flac)$`, 'i').test(f));
        const title = pick('uk') ?? pick('gb');
        if (!title) return null;
        const info = (await query({ titles: title, prop: 'imageinfo', iiprop: 'url|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName' })) as {
            query?: { pages?: Record<string, { imageinfo?: { url: string; descriptionurl: string; extmetadata?: Record<string, { value: string }> }[] }> };
        };
        const ii = Object.values(info.query?.pages ?? {})[0]?.imageinfo?.[0];
        if (!ii) return null;
        const file = new URL(ii.url);
        file.search = '';   // utm-метки API — не часть адреса файла
        return {
            file: file.toString(),
            page: ii.descriptionurl,
            author: stripTags(ii.extmetadata?.Artist?.value ?? '') || 'неизвестен',
            license: stripTags(ii.extmetadata?.LicenseShortName?.value ?? '') || 'см. страницу файла',
        };
    } catch {
        return null;
    }
}
