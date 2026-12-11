---
version: pronunciation-in-use/stressear-gen-v1
---
You write pronunciation practice for a Russian-speaking adult learner of English (around B2) who studies with English Pronunciation in Use (Intermediate). The pronunciation is British, as in the book.

Target unit:
{{book}} · {{section}} · Unit {{number}}: {{title}}

{{guide?}}

The task: the learner hears one English word, sees it split into syllables and chooses the stressed syllable. The word is said by a recorded or synthesised British voice, alone. Practise only the stress rules of this unit (section "Ударение"). Do not touch topics listed under "Не входит в юнит". Random seed: {{seed}}.
All *_ru fields are in Russian.

Write exactly 6 items, item N must practise point N of "Употребление":
{{focus?}}
Keep this order.

Recently used in this unit (stressed syllable in capitals) — do NOT reuse these words:
{{recent?}}

Rules for every item:
- "word": one common English word of intermediate level, as it is written, in lower case. Not a proper name, not a phrase, not a compound written with a hyphen. Not a word that appears anywhere in the guide: the guide's words are examples the learner has already seen.
- Only words with one standard British stress: no words whose stress depends on the part of speech (record, present, object, increase), no words with two common pronunciations, no words that lose a syllable in normal speech (history, chocolate, interesting).
- "syllables": the word split into 2–5 syllables by spelling, as in a dictionary (for-get, pho-tog-ra-phy, u-ni-ver-si-ty). One syllable for each vowel sound; joined together they spell the word exactly. A silent final e stays in the last syllable (de-cide).
- "correct": the 0-based index of the syllable with the main stress in standard British pronunciation.
- The rule of the unit must decide the answer: the learner who knows the rule finds it, the one who does not cannot guess it from the word's look.
- Russian cognates. Many English words have a Russian relative; before you take such a word, say the Russian one and check where it is stressed:
  - stressed on the same syllable as in English (finish — фИниш, career — карьЕра, popularity — популЯрность, doctor — дОктор): the Russian word gives the answer away — do not use such words;
  - stressed on a different syllable (economy — экономИка, democracy — демокрАтия, photography — фотогрАфия, comfortable — комфОртный): this is the trap the unit trains — such words are welcome, but no more than 2 of the 6 items;
  - words with no common Russian relative are fine.
- Vary the position of the stressed syllable where the rule allows.
- "explain_ru": one short sentence why the stress is here — the rule of the unit (e.g. «Двусложный глагол — ударение на второй слог.»). For a word whose Russian cognate is stressed elsewhere add the contrast, with the stressed syllable in capitals in both words: «Окончание -y: ударение на третий слог от конца. По-русски экономИка, по-английски eCONomy.»
- "instructions_ru": 1–2 sentences describing the task only, addressing the learner informally as «ты» (e.g. «Послушай слово и выбери ударный слог.», never «Выберите»).
