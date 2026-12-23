# WordNet: частоты глаголов

`verbs.tsv` — свод из `dict/index.sense` пакета npm [wordnet-db](https://www.npmjs.com/package/wordnet-db) 3.1.14 (база WordNet 3.1, https://wordnet.princeton.edu/). По нему переводчик решает, глагол ли слово, и показывает три формы (`src/server/translate/forms.ts`, `specs/translator-spec.md`).

Строка: слово, частота глагольных употреблений, частота всех употреблений (сумма `tag_cnt` по значениям). В файле только слова из одного слова, у которых есть глагольное значение. Собирает `scripts/wordnet-verbs.mjs` (как — в его начале); пакет в зависимости проекта не входит.

## Лицензия

WordNet License (Princeton University), разрешает использование, копирование и распространение с сохранением уведомления:

WordNet 3.0 Copyright 2006 by Princeton University. All rights reserved.

THIS SOFTWARE AND DATABASE IS PROVIDED "AS IS" AND PRINCETON UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR IMPLIED. BY WAY OF EXAMPLE, BUT NOT LIMITATION, PRINCETON UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES OF MERCHANT-ABILITY OR FITNESS FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF THE LICENSED SOFTWARE, DATABASE OR DOCUMENTATION WILL NOT INFRINGE ANY THIRD PARTY PATENTS, COPYRIGHTS, TRADEMARKS OR OTHER RIGHTS.

The name of Princeton University or Princeton may not be used in advertising or publicity pertaining to distribution of the software and/or database. Title to copyright in this software, database and any associated documentation shall at all times remain with Princeton University and LICENSEE agrees to preserve same.

Пакет wordnet-db — MIT (обёртка), сами файлы базы — под лицензией WordNet выше (текст — `LICENSE` в пакете).
