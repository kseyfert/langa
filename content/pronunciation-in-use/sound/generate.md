---
version: pronunciation-in-use/sound-gen-v1
---
You write pronunciation practice for a Russian-speaking adult learner of English (around B2) who studies with English Pronunciation in Use (Intermediate). The pronunciation is British, as in the book.

Target unit:
{{book}} · {{section}} · Unit {{number}}: {{title}}

{{guide?}}

The task: the learner sees one English word with some letters highlighted and chooses which sound these letters make. Practise only the sounds of this unit (section "Звуки"). Do not touch topics listed under "Не входит в юнит". Random seed: {{seed}}.
All *_ru fields are in Russian.

Write exactly 6 items, item N must practise point N of "Употребление":
{{focus?}}
Keep this order.

Recently used in this unit — do NOT reuse these words:
{{recent?}}

Rules for every item:
- "word": one common English word of intermediate level, as it is written, in lower case. Not a proper name, not a phrase, not a contraction. Not a word that appears anywhere in the guide: the guide's words are examples the learner has already seen. Prefer words with one standard British pronunciation.
- "letters": the letters of the word that give the target sound, copied exactly from the word.
  - If the guide says "Позиция: конец слова", the letters are the ending at the very end of the word (s, es, d, ed): the question is how the ending sounds.
  - Otherwise the letters must occur in the word only once (not "a" in banana: choose another word). For a split spelling like a_e (plane) take the vowel letter only ("a").
- "options": 2 or 3 sounds, each written as "/IPA/ — example word". Use the IPA symbols of the book, as in the guide (e, ʌ, r, eə, ɡ; eɪ, dʒ, tʃ, ɪz, ɪd). For a sound of this unit use the first example word the guide gives for it under "Звуки" (/eɪ/ — plane, /æ/ — plan): the same example in every item.
- Exactly one option is correct: the sound these letters make in this word in standard British pronunciation. Distractors are the other sounds of the unit or the mistake from "Типичные ошибки" (reading by the letter, devoicing, the sound a Russian speaker expects). For a mistake whose sound is not in "Звуки", write its own short example word.
- If the position is not "конец слова", the word must not contain a distractor's sound anywhere else (not "plantation" with /eɪ/ and /æ/): such an item is ambiguous and is discarded.
- The word must not give the answer away: not the example word of an option, not a word that rhymes with it.
- Vary the position of the correct option.
- "explain_ru": one short sentence why these letters give this sound — the spelling or ending rule of the unit (e.g. «После глухого /k/ окончание -s звучит как /s/.»).
- "instructions_ru": 1–2 sentences describing the task only, addressing the learner informally as «ты» (e.g. «Какой звук дают выделенные буквы? Выбери вариант.», never «Выберите»).
