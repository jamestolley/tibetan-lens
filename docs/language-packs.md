# Language packs

Teahouse is meant to become a family of reading companions, one per
language. Everything that is specific to Tibetan sits behind a language
pack, so adding a language means writing a pack and its data, not changing
the content script, the definition box or the dictionary pages.

There are two languages in play:

- **Target language**: the one being read on the page (Tibetan today). It
  comes from a pack in `src/languages/`, chosen by the `targetLanguage`
  setting (default `"bo"`).
- **Base language**: the one the learner reads definitions and the interface
  in. The interface comes from `_locales/` (16 languages). Definitions are in
  whatever language each dictionary is written in (English for all current
  Tibetan dictionaries).

## What a pack provides

A pack registers itself with `extension.languages.register({...})`. The
registry (`src/languages/registry.js`) rejects a pack that leaves out a
required field.

| Field | Required | What it is |
| --- | --- | --- |
| `id` | yes | Language code, also the `targetLanguage` setting value (`"bo"`). |
| `name`, `nativeName` | yes | English and native names (`"Tibetan"`, `"བོད་ཡིག"`). |
| `htmlLang` | yes | Value for `lang=` attributes, so the right fonts are used. |
| `translateCode` | no | Source language code for Google Translate. |
| `containsText(text)` | yes | True when text holds this language's script. |
| `splitRuns(text)` | yes | Splits text into `{type, text}` segments; `type` is `"text"` for anything not in this language. |
| `alignTokens(run, tokens)` | yes | Lays the segmenter's tokens over the page's own characters, so annotated text copies exactly as it was. |
| `normalizeLookupKey(text)` | yes | The form used to look a word up and to save it. |
| `sentenceEnd` | yes | `{pattern, marks, trailing, tidy, suffix}`: how sentences end, for "Translate this sentence". |
| `segmenter`, `dictionaries` | no | Which word splitter and dictionaries the background uses. |
| `transliterate`, `fromTransliteration`, `transliterationName` | no | Romanization (Wylie for Tibetan), shown in the definition box and used for search. |
| `pronounce(term)` | no | A pronunciation guide. |
| `grammarNote(term, pos)` | no | Plain-words note on particles and endings (`src/shared/particles.js` for Tibetan). |

Pages and scripts reach the pack in use with `extension.languages.current()`.
The content script sets it from settings with `extension.languages.use(id)`.

## Adding a language

1. Write `src/languages/<id>.js` and load it after `registry.js` in
   `manifest.json` and in each page under `pages/`.
2. Provide word splitting. Tibetan uses botok in the background service
   worker (`src/core/botokTokenizer.js`, `src/background/lexicon-store.js`).
   A language written with spaces can split on them; others need a
   segmenter. The lexicon store is still Tibetan-only: it needs a
   `segmenter` switch before a second pack can ship.
3. Add dictionaries in the same sharded format under `public/data/`, and list
   them in the pack's `dictionaries`.
4. Add a way to choose the language in Options (not built yet: with one pack
   there is nothing to choose).
5. Update `docs/chrome-web-store-listing.md` and the privacy page if the new
   pack changes what the extension does with data.
