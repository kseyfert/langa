// Проверка синтеза по длительности: модель, сорвавшаяся в шум (так было у cori-medium —
// 4.4–4.7 с на «ɹˈat. ɹˈeɪt.» вместо ~1 с), даёт звук далеко за пределами речи. Чистая функция:
// её проверяет тест, а зовёт синтез (audio.ts).

/** Секунд на фонему у нормальной речи: от быстрой до очень медленной. */
export const PER_PHONEME = { min: 0.04, max: 0.25 } as const;

/** Фонем в строке phonemizer: символы без пробелов, знаков ударения и пунктуации. */
export const phonemeCount = (phonemes: string) => [...phonemes.replace(/[\sˈˌ.,?!]/g, '')].length;

/** undefined — длительность похожа на речь, иначе причина. */
export function durationProblem(seconds: number, phonemes: string): string | undefined {
    const n = phonemeCount(phonemes);
    if (!n) return 'нет фонем';
    const per = seconds / n;
    if (per < PER_PHONEME.min || per > PER_PHONEME.max) {
        return `синтез не похож на речь: ${seconds.toFixed(2)} с на ${n} фонем (${per.toFixed(3)} с на фонему, норма ${PER_PHONEME.min}–${PER_PHONEME.max})`;
    }
}
