// Language packs. Each pack describes one language to read (the target
// language): how to find its text on a page, split it into words, look words
// up, and explain them. The rest of the extension asks the active pack, so a
// new Teahouse language is a new pack (see docs/language-packs.md), not a
// rewrite. The base language, the one definitions and the interface are in,
// comes from _locales and from each dictionary's own language.
(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});
  const packs = new Map();
  let currentId = "bo";

  // Every pack must provide these; optional ones can be left out.
  const REQUIRED = ["id", "name", "nativeName", "htmlLang", "containsText", "splitRuns", "alignTokens", "normalizeLookupKey", "sentenceEnd"];

  extension.languages = {
    DEFAULT: "bo",

    register(pack) {
      const missing = REQUIRED.filter((key) => pack[key] === undefined);
      if (missing.length) {
        throw new Error(`Language pack ${pack.id || "?"} is missing ${missing.join(", ")}`);
      }
      packs.set(pack.id, Object.freeze({ ...pack }));
    },

    ids() {
      return [...packs.keys()];
    },

    get(id) {
      return packs.get(id) || packs.get(this.DEFAULT);
    },

    // The pack for the user's settings (falls back to Tibetan).
    active(settings) {
      return this.get(settings?.targetLanguage);
    },

    // The pack in use on this page: set from settings by the content script,
    // Tibetan until then.
    current() {
      return this.get(currentId);
    },

    use(id) {
      currentId = packs.has(id) ? id : this.DEFAULT;
      return this.current();
    }
  };
})();
