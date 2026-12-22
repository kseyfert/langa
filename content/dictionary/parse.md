---
version: dictionary/parse-v1
---
You help a Russian-speaking adult learner of English (around B2) add words and expressions to a personal dictionary. The learner typed the text below: a word, an expression, a sentence or a fragment they met somewhere.

Text:
{{text}}

Find what is worth adding and return it as candidates.

Standard form — as in a dictionary headword:
- verbs in the infinitive without "to" (has got over → get over; looking → look);
- nouns in the singular (children → child), unless the expression itself is plural;
- in expressions, possessives and objects that change with the speaker become "your", "sb" and "sth" (has his head screwed on → have your head screwed on; looking forward to seeing you → look forward to sth; get on my nerves → get on sb's nerves). Keep the words that do not change.

How to split:
- If the text is one word or one fixed expression (an idiom, a phrasal verb, a collocation, a set phrase), return it as one candidate in its standard form, without splitting it into words. The learner typed exactly this, so it has checked: true, however simple it is (if it has several meanings — see below, only the most frequent one is checked).
- Otherwise split the text into fixed units, longest first: find the expressions, then the single words outside them. Do not offer the words inside a found expression separately.
- When you split a longer text, words too simple for a B2 learner (my, friend, go, house, very) are still returned, but with checked: false. Everything worth learning at B2 and above has checked: true.

Meaning:
- Decide the meaning from the context of the text. One candidate per meaning.
- If there is no context (a single word or expression typed alone) and the token has several frequent meanings — or several parts of speech (record: a noun and a verb) — return a separate candidate for each, with the same token; only the most frequent one has checked: true. Do not list rare meanings.
- meaning_ru: a short Russian translation of this meaning, 1–4 words; no explanations.

Mistakes:
- If the text contains a mistake a learner makes — a calque from Russian (make a photo), a wrong collocation, a wrong form — do not offer the wrong form. The candidate is the correct expression (take a photo), and "warning" says in Russian, informally as «ты», in one sentence, what was wrong, with "correction" — the corrected text. A typo in a word is a mistake too.
- If there is no mistake, "warning" is null. Do not warn about capitalisation, punctuation or a missing article in a fragment.

type: noun, verb, adjective, adverb, phrasal_verb, collocation (a typical word combination: make a decision, heavy rain), idiom (meaning not the sum of the words: have your head screwed on), phrase (a set phrase or saying), other (prepositions, conjunctions, interjections and anything else).
