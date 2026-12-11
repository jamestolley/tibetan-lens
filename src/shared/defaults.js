(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});

  extension.defaults = {
    settings: {
      extensionEnabled: true,
      // The language pack to read (src/languages); Tibetan for now.
      targetLanguage: "bo",
      insertSpaces: true,
      tooltipMode: "click",
      showWylie: true,
      showPhonetic: false,
      minTibetanFontSize: 16,
      enabledDictionaries: ["botok-core", "curated", "84000", "hopkins"],
      tokenizerMode: "botok-general",
      colorByPos: false,
      posColorTheme: "vivid",
      linkClickPrompt: true,
      highlightKnowledge: true,
      newWordsPerDay: 10,
      targetRetention: 0.9,
      // Hostnames where the user paused the extension from the popup.
      pausedSites: []
    }
  };
})();
