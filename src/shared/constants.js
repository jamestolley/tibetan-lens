(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});

  extension.constants = {
    classes: {
      processedNode: "tibetan-extension-node",
      word: "tibetan-extension-word",
      wordMatched: "is-matched",
      wordUnmatched: "is-unmatched",
      tooltip: "tibetan-extension-tooltip",
      tooltipVisible: "is-visible",
      linkChoice: "tibetan-extension-link-choice",
      sentenceEnd: "tibetan-extension-sentence-end"
    },
    storageKeys: {
      // chrome.storage.local: what each downloaded language pack holds.
      packState: "packState"
    },
    messages: {
      refreshAnnotations: "refresh-annotations",
      insertTestText: "insert-test-text",
      // Page scripts ask the background to segment text and look words up.
      lexiconSegment: "lexicon-segment",
      lexiconLookup: "lexicon-lookup",
      // Options downloads or removes a language's dictionary.
      packInstall: "pack-install",
      packRemove: "pack-remove"
    }
  };
})();
