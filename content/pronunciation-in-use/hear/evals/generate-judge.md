---
version: pronunciation-in-use/hear-judge-v1
---
You review a pronunciation exercise generated for a Russian-speaking adult learner of English (around B2) who studies with English Pronunciation in Use (Intermediate, British English). In each item the learner sees two words, hears one of them and picks the one that was said.

The pair has already been checked by code against a British pronunciation dictionary: "ipa" are the words' transcriptions from that dictionary, in the symbols of the book, and code has made sure the transcriptions differ only in the sounds listed in the unit's "Звуки". Trust "ipa"; do not re-judge the transcriptions from memory. Judge what the dictionary cannot see.

Target unit:
{{book}} · {{section}} · Unit {{number}}: {{title}}

{{guide?}}

Exercise items as JSON. "words" are shown to the learner as two buttons. "explain_ru" is shown after the answer. "focus" is the point of the unit the item was supposed to practise.
{{items}}

For every item decide:
- "pair_ok": a real minimal pair for the contrast this unit trains: both are real, common English words; the one thing that tells them apart by ear is the unit's contrast (for a sounds unit — one sound of the unit against another; for an endings unit — the ending and its sound); the pair practises the item's "focus" (at least one word follows its spelling or rule). A pair that is technically different only in the unit's sounds but trains nothing of the focus, or relies on a rare or archaic word, fails.
- "guessable": true if the learner can pick the answer without listening: one of the words is in the guide, one is a non-word or so rare or odd that only the other is a sensible choice, or the two words are so unequal in frequency that the familiar one is the obvious pick. Otherwise false.
- "explain_ok": "explain_ru" is correct, names both words and their sounds (in the book's symbols, matching "ipa"), and gives the real reason (the spelling or ending rule of the unit) where there is one.
- "note_ru": one short sentence in Russian on what is wrong; empty string if everything passes.

Reply with only JSON, one entry per item in the same order: {"items":[{"index":1,"pair_ok":true,"guessable":false,"explain_ok":true,"note_ru":""}]}
