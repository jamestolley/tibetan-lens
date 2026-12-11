(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});
  const TIBETAN_RUN_PATTERN = /[\u0F00-\u0FFF]+/gu;
  const TIBETAN_CHAR_PATTERN = /[\u0F00-\u0FFF]/u;
  const TIBETAN_PUNCTUATION_PATTERN = /[།༎༏༐༑༔]/u;
  const EDGE_MARK_PATTERN = /^[\s་།༎༏༐༑༔,.;:!?()"'\u2018\u2019\u201c\u201d]+|[\s་།༎༏༐༑༔,.;:!?()"'\u2018\u2019\u201c\u201d]+$/gu;

  function splitByTibetanRuns(text) {
    const segments = [];
    let lastIndex = 0;

    for (const match of text.matchAll(TIBETAN_RUN_PATTERN)) {
      const index = match.index ?? 0;

      if (index > lastIndex) {
        segments.push({ type: "text", text: text.slice(lastIndex, index) });
      }

      segments.push({ type: "tibetan", text: match[0] });
      lastIndex = index + match[0].length;
    }

    if (lastIndex < text.length) {
      segments.push({ type: "text", text: text.slice(lastIndex) });
    }

    return segments;
  }

  function normalizeLookupKey(text) {
    const trimmed = text.trim().replace(EDGE_MARK_PATTERN, "");
    return trimmed.replace(/་{2,}/gu, "་").replace(/་$/u, "");
  }

  // Romanizations use the vendored converters (jsewts.js, ewts-converter.js)
  // when the page has loaded them, and return "" otherwise.
  function toWylie(term) {
    const jsEWTS = globalThis.jsEWTS;
    if (jsEWTS && typeof jsEWTS.toWylie === "function") {
      return jsEWTS.toWylie(term).trim().normalize("NFC");
    }
    return "";
  }

  function fromWylie(text) {
    const jsEWTS = globalThis.jsEWTS;
    if (jsEWTS && typeof jsEWTS.fromWylie === "function") {
      try {
        return jsEWTS.fromWylie(text, null, []).normalize("NFC");
      } catch (_e) {
        return "";
      }
    }
    return "";
  }

  function toPhonetic(term) {
    const converter = globalThis.TibetanConverter;
    if (converter && typeof converter.get_phonetics === "function") {
      try {
        return converter
          .get_phonetics({ style: "thl", lang: "en" })
          .phonetics(term, { autosplit: true })
          .normalize("NFC");
      } catch (_e) {
        return "";
      }
    }
    return "";
  }

  // Marks that sit between words in the original text: tsek, the
  // non-breaking tsek and whitespace.
  const BETWEEN_WORDS = /[\u0f0b\u0f0c\s]/u;

  // Lays tokens back over the text they came from, so the page keeps its
  // exact characters: each word takes its own syllables plus the tsek that
  // follows it in the original (none before a shad), and anything the
  // tokenizer dropped stays as plain text. Returns pieces of
  // { token, text } (token is null for plain text); joined, their text is
  // always the original run.
  function alignTokens(run, tokens) {
    const pieces = [];
    let cursor = 0;

    for (const token of tokens) {
      const text = token?.text || "";
      if (!text) {
        continue;
      }
      let start = cursor;
      while (start < run.length && !run.startsWith(text, start) && BETWEEN_WORDS.test(run[start])) {
        start += 1;
      }
      if (!run.startsWith(text, start)) {
        // The token isn't where we expected it: keep the rest as plain text.
        break;
      }
      if (start > cursor) {
        pieces.push({ token: null, text: run.slice(cursor, start) });
      }
      let end = start + text.length;
      if (token.type === "word") {
        while (end < run.length && /[\u0f0b\u0f0c]/u.test(run[end])) {
          end += 1;
        }
      }
      pieces.push({ token, text: run.slice(start, end) });
      cursor = end;
    }

    if (cursor < run.length) {
      pieces.push({ token: null, text: run.slice(cursor) });
    }
    return pieces;
  }

  extension.tibetan = {
    alignTokens,

    toWylie,
    fromWylie,
    toPhonetic,

    containsTibetan(text) {
      return TIBETAN_CHAR_PATTERN.test(text);
    },

    splitByTibetanRuns,

    normalizeLookupKey,

    countSyllables(text) {
      return normalizeLookupKey(text).split("་").filter(Boolean).length;
    },

    isTibetanPunctuation(char) {
      return TIBETAN_PUNCTUATION_PATTERN.test(char);
    }
  };
})();
