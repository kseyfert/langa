// Сводит частоты WordNet в content/wordnet/verbs.tsv — по нему переводчик решает, глагол ли слово
// (specs/translator-spec.md, «Три формы глагола»). Пакет wordnet-db в зависимости не входит:
//   npm pack wordnet-db && tar xzf wordnet-db-*.tgz
//   node scripts/wordnet-verbs.mjs package/dict/index.sense
// Строка файла: слово, частота глагольных употреблений, частота всех употреблений (tag_cnt из
// index.sense по всем значениям). Только слова с глагольным значением и только из одного слова.
import fs from 'node:fs';

const src = process.argv[2];
if (!src) throw new Error('Путь к index.sense: node scripts/wordnet-verbs.mjs <index.sense>');
const words = new Map();
for (const line of fs.readFileSync(src, 'utf8').split('\n')) {
    if (!line) continue;
    // sense_key synset_offset sense_number tag_cnt; sense_key = лемма%часть_речи:…, глагол — 2.
    const [key, , , count] = line.split(' ');
    const [lemma, rest] = key.split('%');
    const w = words.get(lemma) ?? { verb: 0, all: 0, isVerb: false };
    w.all += Number(count);
    if (rest[0] === '2') { w.verb += Number(count); w.isVerb = true; }
    words.set(lemma, w);
}
const rows = [...words].filter(([k, w]) => w.isVerb && /^[a-z][a-z'-]*$/.test(k)).sort(([a], [b]) => (a < b ? -1 : 1));
fs.writeFileSync('content/wordnet/verbs.tsv', rows.map(([k, w]) => `${k}\t${w.verb}\t${w.all}`).join('\n') + '\n');
console.log(`${rows.length} глаголов → content/wordnet/verbs.tsv`);
