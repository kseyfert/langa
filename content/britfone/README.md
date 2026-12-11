# Britfone

Словарь британского произношения: `britfone.main.3.0.1.csv` из https://github.com/JoseLlarena/Britfone (версия 3.0.1, ~16 тыс. слов), без изменений. По нему код сверяет ключ заданий sound и stress области Pronunciation In Use (`src/server/tasks/britfone.ts`, `specs/exercise-spec.md` §4.2).

Формат строки — `WORD, ф о н е м ы`: фонемы через пробел, `ˈ` / `ˌ` — перед ударной гласной, варианты произношения — `WORD(1)`, `WORD(2)`.

Лицензия — MIT, текст ниже (из README репозитория Britfone).

## MIT License (MIT)

Copyright (c) 2017 by Jose Llarena

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.