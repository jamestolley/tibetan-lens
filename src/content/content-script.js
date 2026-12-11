(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});

  const state = {
    initialized: false,
    isRendering: false,
    // Text the page added or changed since the last pass, annotated on its
    // own; a full scan only when settings change or the popup asks.
    pendingRoots: new Set(),
    needsFullScan: true,
    knowledgeLoaded: false,
    observer: null,
    refreshTimer: null,
    tooltipHideTimer: null,
    linkChoiceWord: null,
    linkChoiceAnchor: null,
    settings: null,
    // Saved-word knowledge for highlighting: headwords known (or mastered)
    // and headwords saved but still being learned.
    knowledge: { known: new Set(), learning: new Set() },
    spinner: null,
    // Tokens and definitions from the background, by text, for the current
    // dictionary settings (see lexiconRequest).
    tokenCache: new Map(),
    lookupCache: new Map(),
    cacheSettingsKey: "",
    // Bumped whenever the tooltip closes, so a slow lookup doesn't reopen it.
    tooltipRequest: 0,
    stats: {
      processedNodes: 0,
      annotatedWords: 0
    }
  };

  function extensionContextValid() {
    try {
      return Boolean(chrome?.runtime?.id);
    } catch (_error) {
      return false;
    }
  }

  function teardownIfInvalidated() {
    if (extensionContextValid()) {
      return false;
    }

    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }

    if (state.refreshTimer) {
      window.clearTimeout(state.refreshTimer);
      state.refreshTimer = null;
    }

    state.initialized = false;
    console.warn("[Teahouse] Extension context invalidated (extension was reloaded/updated). Reload this page to re-enable Teahouse Languages.");
    return true;
  }

  function knowledgeClass(lookupKey) {
    if (!state.settings?.highlightKnowledge) {
      return "";
    }
    const key = language().normalizeLookupKey(lookupKey || "");
    if (state.knowledge.known.has(key)) {
      return "is-known";
    }
    return state.knowledge.learning.has(key) ? "is-learning" : "";
  }

  async function loadKnowledge() {
    try {
      updateKnowledge(await extension.wordList.getAll());
    } catch (_error) {
      // Storage is unavailable once the extension context is invalidated.
    }
  }

  function updateKnowledge(words) {
    const known = new Set();
    const learning = new Set();
    words.forEach((word) => {
      const stage = extension.wordList.stageOf(word);
      (stage === "known" || stage === "mastered" ? known : learning).add(word.headword);
    });
    state.knowledge = { known, learning };
  }

  // Re-tags words already on the page after the saved list changes, without
  // re-segmenting the document.
  function applyKnowledgeClasses() {
    document.querySelectorAll(`.${extension.constants.classes.word}`).forEach((element) => {
      const knowledge = knowledgeClass(element.dataset.lookupKey);
      element.classList.toggle("is-known", knowledge === "is-known");
      element.classList.toggle("is-learning", knowledge === "is-learning");
    });
  }

  // text is the word exactly as the page has it (with its tsek, if any).
  function createWordElement(token, text) {
    const element = document.createElement("span");
    const posClass = state.settings?.colorByPos
      ? `tibetan-extension-word--${token.pos || "UNKNOWN"}`
      : "";
    element.className = [
      extension.constants.classes.word,
      token.matched ? extension.constants.classes.wordMatched : extension.constants.classes.wordUnmatched,
      posClass,
      knowledgeClass(token.lookupKey || token.text)
    ].filter(Boolean).join(" ");
    element.tabIndex = 0;
    element.setAttribute("role", "button");
    element.dataset.term = token.text;
    element.dataset.lookupKey = token.lookupKey || token.text;
    element.dataset.pos = token.pos || "";
    element.dataset.posList = (token.posList || []).join("|");
    element.dataset.posInferred = token.posInferred ? "1" : "";

    // The page's own characters, so copied text matches the original.
    element.textContent = text;

    if (state.settings?.minTibetanFontSize) {
      element.style.fontSize = `max(1em, ${state.settings.minTibetanFontSize}px)`;
    }

    return element;
  }

  // The language pack for this page (src/languages), from settings.
  function language() {
    return extension.languages.current();
  }

  // Appends punctuation, wrapping each run of sentence-ending marks in a
  // focusable span that offers "Translate this sentence".
  function appendPunctuation(fragment, text) {
    text.split(language().sentenceEnd.pattern).forEach((part, index) => {
      if (!part) {
        return;
      }
      if (index % 2 === 0) {
        fragment.appendChild(document.createTextNode(part));
        return;
      }
      const mark = document.createElement("span");
      mark.className = extension.constants.classes.sentenceEnd;
      mark.tabIndex = 0;
      mark.setAttribute("role", "button");
      mark.title = extension.i18n.getMessage("translateSentence");
      mark.textContent = part;
      fragment.appendChild(mark);
    });
  }

  // The sentence a mark ends: the text since the previous sentence end in the
  // same block. Marks that follow another mark (as in "། །") belong to the
  // sentence before them.
  function sentenceForMark(mark) {
    const block =
      mark.closest("p, li, td, th, dd, dt, blockquote, figcaption, h1, h2, h3, h4, h5, h6, div, section, article") ||
      document.body;
    const range = document.createRange();
    range.setStart(block, 0);
    range.setEndAfter(mark);
    const { trailing, marks, tidy } = language().sentenceEnd;
    const parts = range.toString().replace(trailing, "").split(marks);
    return tidy((parts[parts.length - 1] || "").trim());
  }

  // Google Translate wants a primary language code, except for Chinese,
  // where the script variant matters.
  function translateTargetLanguage() {
    let language = "en";
    try {
      language = chrome.i18n.getUILanguage() || "en";
    } catch (_error) {
      // Fall back to English when the extension context is gone.
    }
    return /^zh/i.test(language) ? language.replace("_", "-") : language.split(/[-_]/)[0];
  }

  function showSentenceForMark(mark) {
    const sentence = sentenceForMark(mark);
    if (!sentence) {
      return;
    }
    const { translateCode, sentenceEnd } = language();
    const url = `https://translate.google.com/?sl=${encodeURIComponent(translateCode)}&tl=${encodeURIComponent(translateTargetLanguage())}&text=${encodeURIComponent(
      `${sentence}${sentenceEnd.suffix || ""}`
    )}&op=translate`;
    extension.tooltip.showSentence(mark, { sentence, url });
  }

  // Lays the run's tokens over its original text. The text is never changed:
  // word spacing is a CSS margin (class is-spaced), which copying ignores.
  function appendTokens(fragment, run, tokens) {
    let annotatedWords = 0;
    const pieces = language().alignTokens(run, tokens);

    pieces.forEach((piece, index) => {
      const token = piece.token;
      if (token?.type === "word") {
        const element = createWordElement(token, piece.text);
        if (state.settings.insertSpaces && pieces[index + 1]?.token?.type === "word") {
          element.classList.add("is-spaced");
        }
        fragment.appendChild(element);
        annotatedWords += 1;
        return;
      }

      if (token?.type === "punctuation") {
        appendPunctuation(fragment, piece.text);
        return;
      }

      fragment.appendChild(document.createTextNode(piece.text));
    });

    return annotatedWords;
  }

  // Ask the background for work on the shared lexicon. Pages don't load the
  // dictionaries; the background keeps them once for the whole browser.
  async function lexiconRequest(message) {
    if (!extensionContextValid()) {
      const error = new Error("Extension context invalidated");
      error.contextInvalidated = true;
      throw error;
    }
    const response = await chrome.runtime.sendMessage({
      ...message,
      settings: { enabledDictionaries: state.settings?.enabledDictionaries }
    });
    if (!response?.ok) {
      throw new Error(response?.error || "No response from the Teahouse background");
    }
    return response;
  }

  // Tokens and definitions depend on which dictionaries are on.
  function syncCachesWithSettings() {
    const key = JSON.stringify(state.settings?.enabledDictionaries || []);
    if (key !== state.cacheSettingsKey || state.tokenCache.size > 20000 || state.lookupCache.size > 5000) {
      state.tokenCache.clear();
      state.lookupCache.clear();
      state.cacheSettingsKey = key;
    }
  }

  function tibetanRunsOf(texts) {
    const runs = new Set();
    texts.forEach((text) => {
      language().splitRuns(text || "").forEach((segment) => {
        if (segment.type !== "text") {
          runs.add(segment.text);
        }
      });
    });
    return [...runs];
  }

  async function ensureTokens(runs) {
    syncCachesWithSettings();
    const missing = runs.filter((run) => !state.tokenCache.has(run));
    if (!missing.length) {
      return;
    }

    // The first request after an install builds the shared lexicon, which
    // takes a few seconds; show the spinner only if it's slow.
    const spinnerTimer = window.setTimeout(
      () => showSpinner(extension.i18n.getMessage("loadingDictionaries")),
      400
    );
    try {
      const { tokens } = await lexiconRequest({ type: extension.constants.messages.lexiconSegment, runs: missing });
      missing.forEach((run, index) => state.tokenCache.set(run, tokens[index] || []));
    } finally {
      window.clearTimeout(spinnerTimer);
    }
  }

  async function lookupTerms(terms) {
    syncCachesWithSettings();
    const missing = [...new Set(terms)].filter((term) => !state.lookupCache.has(term));
    if (missing.length) {
      const { entries } = await lexiconRequest({ type: extension.constants.messages.lexiconLookup, terms: missing });
      missing.forEach((term, index) => state.lookupCache.set(term, uniqueEntries(entries[index] || [])));
    }
    return terms.map((term) => state.lookupCache.get(term) || []);
  }

  // Replaces a text node with annotated words, using tokens already fetched.
  // Returns null (and leaves the node alone) if any run has no tokens yet.
  function renderTextNode(textNode) {
    const segments = language().splitRuns(textNode.textContent || "");
    if (segments.some((segment) => segment.type !== "text" && !state.tokenCache.has(segment.text))) {
      return null;
    }

    const fragment = document.createDocumentFragment();
    let annotatedWords = 0;

    segments.forEach((segment) => {
      if (segment.type === "text") {
        fragment.appendChild(document.createTextNode(segment.text));
        return;
      }

      annotatedWords += appendTokens(fragment, segment.text, state.tokenCache.get(segment.text));
    });

    extension.replacementEngine.replaceTextNode(textNode, fragment);
    return annotatedWords;
  }

  function resetStats() {
    state.stats = {
      processedNodes: 0,
      annotatedWords: 0
    };
  }

  function clearAnnotations() {
    extension.replacementEngine.restoreProcessedNodes(document);
    hideTooltipNow();
    resetStats();
    return state.stats;
  }

  async function scanDocument() {
    if (!activeOnThisPage()) {
      return clearAnnotations();
    }

    // Fetch tokens for everything that will be rendered before touching the
    // page, so the text doesn't flash back to plain while waiting.
    const root = document.body || document.documentElement;
    const processed = root.querySelectorAll(`.${extension.constants.classes.processedNode}`);
    await ensureTokens(
      tibetanRunsOf([
        ...Array.from(processed, (node) => node.dataset.originalText),
        ...extension.replacementEngine.collectTextNodes(root).map((node) => node.textContent)
      ])
    );

    clearAnnotations();
    document.documentElement.setAttribute(
      "data-tibetan-extension-pos-theme",
      state.settings.posColorTheme || "vivid"
    );

    let nodes = extension.replacementEngine.collectTextNodes(root);
    const late = tibetanRunsOf(nodes.map((node) => node.textContent)).filter((run) => !state.tokenCache.has(run));
    if (late.length) {
      // The page changed while we waited.
      await ensureTokens(late);
      nodes = extension.replacementEngine.collectTextNodes(root);
    }

    nodes.forEach((textNode) => {
      const annotatedWords = renderTextNode(textNode);
      if (annotatedWords !== null) {
        state.stats.processedNodes += 1;
        state.stats.annotatedWords += annotatedWords;
      }
    });

    dropOwnMutations();
    return state.stats;
  }

  // Our own edits to the page show up as mutations too; throw those away
  // straight after making them.
  function dropOwnMutations() {
    state.observer?.takeRecords();
  }

  // Annotates only the text under the given nodes (added or changed by the
  // page), leaving everything already annotated as it is.
  async function scanRoots(roots) {
    const collect = () => {
      const nodes = new Set();
      roots.forEach((root) => {
        if (root.isConnected) {
          extension.replacementEngine.collectTextNodes(root).forEach((node) => nodes.add(node));
        }
      });
      return [...nodes];
    };

    await ensureTokens(tibetanRunsOf(collect().map((node) => node.textContent)));

    // The page may have moved on while we waited, so collect again.
    collect().forEach((textNode) => {
      const annotatedWords = renderTextNode(textNode);
      if (annotatedWords === null) {
        // Arrived after the lookup: take it on the next pass.
        state.pendingRoots.add(textNode);
        state.refreshPending = true;
        return;
      }
      state.stats.processedNodes += 1;
      state.stats.annotatedWords += annotatedWords;
    });

    dropOwnMutations();
    return state.stats;
  }

  function ensureSpinner() {
    if (state.spinner) {
      return state.spinner;
    }

    const node = document.createElement("div");
    node.id = "teahouse-tibetan-loading";
    node.className = "teahouse-tibetan-loading";
    node.setAttribute("aria-live", "polite");
    node.setAttribute("aria-label", extension.i18n.getMessage("loadingAria"));
    node.innerHTML = `<div class="teahouse-tibetan-spinner" role="status" aria-hidden="true"></div><span class="teahouse-tibetan-loading-text">${extension.i18n.getMessage("loadingDefault")}</span>`;
    (document.body || document.documentElement).appendChild(node);
    state.spinner = node;
    return node;
  }

  function showSpinner(message) {
    const node = ensureSpinner();
    const text = node.querySelector(".teahouse-tibetan-loading-text");
    if (text) text.textContent = message || extension.i18n.getMessage("loadingDefault");
    node.classList.add("is-visible");
  }

  function hideSpinner() {
    if (state.spinner) {
      state.spinner.classList.remove("is-visible");
    }
  }

  // Off everywhere when disabled in Options, or on sites paused from the popup.
  function activeOnThisPage() {
    return Boolean(state.settings?.extensionEnabled) && !state.settings.pausedSites?.includes(location.hostname);
  }

  function pageHasTibetan() {
    const root = document.body || document.documentElement;
    return Boolean(root) && language().containsText(root.textContent || "");
  }

  // A full rescan of the page.
  function refreshAnnotations() {
    state.needsFullScan = true;
    return runRefresh();
  }

  async function runRefresh() {
    if (teardownIfInvalidated()) {
      return state.stats;
    }

    if (state.isRendering) {
      // Lookups now wait on the background, so changes can arrive mid-render.
      state.refreshPending = true;
      return state.stats;
    }

    state.isRendering = true;

    try {
      if (state.needsFullScan) {
        state.needsFullScan = false;
        state.pendingRoots.clear();
        state.settings = await extension.storage.getSettings();
        extension.languages.use(state.settings.targetLanguage);

        // Most pages have no Tibetan: nothing to ask the background there. The
        // mutation observer calls back here if Tibetan text appears later.
        if (!activeOnThisPage() || !pageHasTibetan()) {
          return clearAnnotations();
        }

        await loadKnowledge();
        state.knowledgeLoaded = true;
        return await scanDocument();
      }

      const roots = [...state.pendingRoots];
      state.pendingRoots.clear();
      if (!roots.length || !activeOnThisPage()) {
        return state.stats;
      }
      if (!state.knowledgeLoaded) {
        await loadKnowledge();
        state.knowledgeLoaded = true;
      }
      return await scanRoots(roots);
    } catch (err) {
      if (err && err.contextInvalidated) {
        teardownIfInvalidated();
        return state.stats;
      }
      if (teardownIfInvalidated()) {
        return state.stats;
      }
      console.error('[Teahouse] refreshAnnotations ERROR:', err);
      return state.stats;
    } finally {
      hideSpinner();
      state.isRendering = false;
      if (state.refreshPending) {
        state.refreshPending = false;
        queueRefresh();
      }
    }
  }

  // With roots, annotate just those nodes; without, rescan the whole page.
  function scheduleRefresh(roots) {
    if (roots) {
      roots.forEach((root) => state.pendingRoots.add(root));
    } else {
      state.needsFullScan = true;
    }
    queueRefresh();
  }

  function queueRefresh() {
    if (state.refreshTimer) {
      window.clearTimeout(state.refreshTimer);
    }

    state.refreshTimer = window.setTimeout(() => {
      state.refreshTimer = null;
      runRefresh();
    }, 180);
  }

  function uniqueEntries(entries) {
    const seen = new Set();

    return entries.filter((entry) => {
      const key = JSON.stringify(entry);

      if (seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    });
  }

  // When a multi-syllable word has no definition, gloss its component
  // syllables so compounds like རྒྱལ་སྤྱི still teach the reader something.
  async function lookupParts(term) {
    const parts = (term || "")
      .split("་")
      .map((part) => part.trim())
      .filter((part) => part && /[\u0f20-\u0fbc]/u.test(part));

    if (parts.length < 2) {
      return [];
    }

    const entriesByPart = await lookupTerms(parts);
    const results = [];
    parts.forEach((part, index) => {
      const gloss = entriesByPart[index]
        .flatMap((entry) => entry.glosses || [])
        .find((text) => text && text !== part);
      if (gloss) {
        results.push({ part, gloss });
      }
    });
    return results;
  }

  function hideTooltipNow() {
    state.tooltipRequest += 1;
    extension.tooltip.hideTooltip();
  }

  async function showTooltipForWord(wordElement) {
    const request = ++state.tooltipRequest;
    const term = wordElement.dataset.term || wordElement.textContent || "";
    const lookupTerm = wordElement.dataset.lookupKey || term;
    let entries = [];
    let parts = [];
    try {
      [entries] = await lookupTerms([lookupTerm]);
      const hasGlosses = entries.some((entry) => (entry.glosses || []).length > 0);
      parts = hasGlosses ? [] : await lookupParts(term);
    } catch (error) {
      if (!error?.contextInvalidated) {
        console.error("[Teahouse] lookup failed", error);
      }
      return;
    }

    // The reader moved on, or another word was opened, while this loaded.
    if (request !== state.tooltipRequest || !wordElement.isConnected) {
      return;
    }

    extension.tooltip.showTooltip(wordElement, {
      term,
      lookupTerm,
      pos: wordElement.dataset.pos || "",
      posList: (wordElement.dataset.posList || "").split("|").filter(Boolean),
      posInferred: wordElement.dataset.posInferred === "1",
      entries,
      parts,
      settings: state.settings
    });
  }

  function scheduleHideTooltip() {
    state.tooltipHideTimer = window.setTimeout(() => {
      hideTooltipNow();
      state.tooltipHideTimer = null;
    }, 200);
  }

  function cancelHideTooltip() {
    if (state.tooltipHideTimer) {
      window.clearTimeout(state.tooltipHideTimer);
      state.tooltipHideTimer = null;
    }
  }

  function handleDocumentClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    if (target.closest(`#${extension.constants.classes.linkChoice}`)) {
      return;
    }

    const sentenceEnd = target.closest(`.${extension.constants.classes.sentenceEnd}`);
    if (sentenceEnd && !sentenceEnd.closest("a")) {
      hideLinkChoice();
      cancelHideTooltip();
      showSentenceForMark(sentenceEnd);
      return;
    }

    if (state.settings?.tooltipMode !== "click") {
      hideLinkChoice();
      return;
    }

    const word = target.closest(`.${extension.constants.classes.word}`);
    if (!word) {
      if (!extension.tooltip.isTooltipElement(target)) {
        hideTooltipNow();
      }
      hideLinkChoice();
      return;
    }

    const anchor = word.closest("a");
    if (anchor) {
      if (state.settings?.linkClickPrompt) {
        event.preventDefault();
        event.stopPropagation();
        showLinkChoice(word, anchor);
      } else {
        hideLinkChoice();
        // Let the click follow the link normally. Hover still shows the tooltip (3a).
      }
      return;
    }

    hideLinkChoice();
    cancelHideTooltip();
    showTooltipForWord(word);
  }
  function handleMouseOver(event) {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const sentenceEnd = target.closest(`.${extension.constants.classes.sentenceEnd}`);
    if (sentenceEnd) {
      if (state.settings?.tooltipMode === "hover" && !sentenceEnd.contains(event.relatedTarget)) {
        cancelHideTooltip();
        showSentenceForMark(sentenceEnd);
      }
      return;
    }

    const word = target.closest(`.${extension.constants.classes.word}`);
    if (!word) {
      return;
    }

    const inAnchor = word.closest("a");

    if (state.settings?.tooltipMode === "click") {
      if (!inAnchor) {
        return;
      }

      if (event.relatedTarget instanceof Element && word.contains(event.relatedTarget)) {
        return;
      }

      cancelHideTooltip();
      showTooltipForWord(word);
      return;
    }

    if (state.settings?.tooltipMode !== "hover") {
      return;
    }

    if (event.relatedTarget instanceof Element && word.contains(event.relatedTarget)) {
      return;
    }

    cancelHideTooltip();
    showTooltipForWord(word);
  }
  function handleMouseOut(event) {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const sentenceEnd = target.closest(`.${extension.constants.classes.sentenceEnd}`);
    if (sentenceEnd) {
      const into = event.relatedTarget;
      const staying = into instanceof Element && (sentenceEnd.contains(into) || extension.tooltip.isTooltipElement(into));
      if (state.settings?.tooltipMode === "hover" && !staying) {
        scheduleHideTooltip();
      }
      return;
    }

    const word = target.closest(`.${extension.constants.classes.word}`);
    if (!word) {
      return;
    }

    if (state.settings?.tooltipMode === "click") {
      if (!word.closest("a")) {
        return;
      }

      if (event.relatedTarget instanceof Element) {
        if (word.contains(event.relatedTarget)) {
          return;
        }
        if (extension.tooltip.isTooltipElement(event.relatedTarget)) {
          return;
        }
        if (event.relatedTarget.closest(`#${extension.constants.classes.linkChoice}`)) {
          return;
        }
      }

      scheduleHideTooltip();
      return;
    }

    if (state.settings?.tooltipMode !== "hover") {
      return;
    }

    if (event.relatedTarget instanceof Element) {
      if (word.contains(event.relatedTarget)) {
        return;
      }
      if (extension.tooltip.isTooltipElement(event.relatedTarget)) {
        return;
      }
    }

    scheduleHideTooltip();
  }
  function handleTooltipMouseEnter() {
    cancelHideTooltip();
  }

  function handleTooltipMouseLeave() {
    scheduleHideTooltip();
  }

  function handleFocusIn(event) {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const word = target.closest(`.${extension.constants.classes.word}`);
    if (word) {
      cancelHideTooltip();
      showTooltipForWord(word);
      return;
    }

    const sentenceEnd = target.closest(`.${extension.constants.classes.sentenceEnd}`);
    if (sentenceEnd) {
      cancelHideTooltip();
      showSentenceForMark(sentenceEnd);
    }
  }

  function handleKeyDown(event) {
    if (event.key === "Escape") {
      cancelHideTooltip();
      hideTooltipNow();
      hideLinkChoice();
    }
  }
  // The nodes a mutation added or changed that hold Tibetan to annotate.
  function rootsForMutation(mutation) {
    const ignoreSelector = `.${extension.constants.classes.processedNode}, #${extension.constants.classes.tooltip}, .${extension.constants.classes.linkChoice}, #${extension.constants.classes.linkChoice}`;
    const wanted = (node) => {
      const element = node instanceof Element ? node : node.parentElement;
      return (node instanceof Element || node instanceof Text)
        && !element?.closest(ignoreSelector)
        && language().containsText(node.textContent || "");
    };

    if (mutation.type === "characterData") {
      return wanted(mutation.target) ? [mutation.target] : [];
    }

    return Array.from(mutation.addedNodes).filter(wanted);
  }
  function observeDocument() {
    if (state.observer) {
      return;
    }

    state.observer = new MutationObserver((mutations) => {
      if (teardownIfInvalidated()) {
        return;
      }

      if (!activeOnThisPage()) {
        return;
      }

      const roots = mutations.flatMap(rootsForMutation);
      if (roots.length) {
        scheduleRefresh(roots);
      }
    });

    state.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

    function ensureLinkChoice() {
    let node = document.getElementById(extension.constants.classes.linkChoice);
    if (node) {
      return node;
    }

    node = document.createElement("div");
    node.id = extension.constants.classes.linkChoice;
    node.className = extension.constants.classes.linkChoice;
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-live", "polite");

    const followBtn = document.createElement("button");
    followBtn.type = "button";
    followBtn.className = "tibetan-extension-link-choice__primary";
    followBtn.dataset.action = "follow";

    const showBtn = document.createElement("button");
    showBtn.type = "button";
    showBtn.className = "tibetan-extension-link-choice__secondary";
    showBtn.dataset.action = "show";

    node.appendChild(followBtn);
    node.appendChild(showBtn);
    node.addEventListener("click", handleLinkChoiceClick);

    (document.body || document.documentElement).appendChild(node);
    return node;
  }

  function positionLinkChoice(anchor) {
    const node = ensureLinkChoice();
    const rect = anchor.getBoundingClientRect();
    const viewportLeft = window.scrollX + 12;
    const viewportRight = window.scrollX + window.innerWidth - 12;
    const bottomAlignedTop = window.scrollY + rect.bottom + 8;
    const topAlignedTop = window.scrollY + rect.top - node.offsetHeight - 8;
    const top =
      bottomAlignedTop + node.offsetHeight > window.scrollY + window.innerHeight - 12
        ? Math.max(window.scrollY + 12, topAlignedTop)
        : bottomAlignedTop;

    const unclampedLeft = window.scrollX + rect.left;
    const left = Math.min(Math.max(unclampedLeft, viewportLeft), viewportRight - node.offsetWidth);

    node.style.top = `${top}px`;
    node.style.left = `${left}px`;
  }

  function showLinkChoice(word, anchor) {
    hideTooltipNow();
    cancelHideTooltip();
    hideLinkChoice();

    const node = ensureLinkChoice();
    state.linkChoiceWord = word;
    state.linkChoiceAnchor = anchor;

    node.querySelector('[data-action="follow"]').textContent = extension.i18n.getMessage("followLink");
    node.querySelector('[data-action="show"]').textContent = extension.i18n.getMessage("showTranslation");

    node.classList.add("is-visible");
    positionLinkChoice(word);
  }

  function hideLinkChoice() {
    const node = document.getElementById(extension.constants.classes.linkChoice);
    if (node) {
      node.classList.remove("is-visible");
    }

    state.linkChoiceWord = null;
    state.linkChoiceAnchor = null;
  }

  function handleLinkChoiceClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }

    event.stopPropagation();

    const word = state.linkChoiceWord;
    const anchor = state.linkChoiceAnchor;

    if (button.dataset.action === "follow" && anchor) {
      if (anchor.target === "_blank") {
        window.open(anchor.href, "_blank");
      } else {
        window.location.assign(anchor.href);
      }
    } else if (button.dataset.action === "show" && word) {
      cancelHideTooltip();
      showTooltipForWord(word);
    }

    hideLinkChoice();
  }

  function bindEvents() {
    if (state.initialized) {
      return;
    }

    document.addEventListener("click", handleDocumentClick, true);
    document.addEventListener("mouseover", handleMouseOver);
    document.addEventListener("mouseout", handleMouseOut);
    document.addEventListener("focusin", handleFocusIn, true);
    document.addEventListener("keydown", handleKeyDown, true);

    extension.tooltip.onMouseEnter = handleTooltipMouseEnter;
    extension.tooltip.onMouseLeave = handleTooltipMouseLeave;

    extension.storage.onSettingsChanged((settings) => {
      state.settings = settings;
      extension.languages.use(settings.targetLanguage);
      scheduleRefresh();
    });

    extension.wordList.onChanged((words) => {
      updateKnowledge(words);
      applyKnowledgeClasses();
    });

    function insertTestText() {
      const id = "teahouse-tibetan-test-sample";
      const existing = document.getElementById(id);
      if (existing) {
        existing.remove();
      }

      const container = document.createElement("div");
      container.id = id;
      container.lang = "bo";
      container.style.cssText = "margin:1rem;padding:1rem;border-radius:12px;background:#fff7e8;color:#2c2117;font:18px/1.6 Georgia,\"Palatino Linotype\",serif;";
      container.innerHTML = `
        <p class="teahouse-tibetan-test-heading" style="margin:0 0 .5rem;color:#7a2f2a;font-weight:700;"></p>
        <p>བོད་སྐད་ཡིག་ལ་མི་མང་པོས་དགའ་པོ་བྱེད།</p>
        <p>ཆོས་དང་ཞི་བདེ་ནི་གལ་ཆེན་པོ་རེད།</p>
        <p>དགེ་རྒན་ཞིག་གིས་བོད་སྐད་བསླབས།</p>
        <p>ཨོཾ་ག་ཏེ་ག་ཏེ་པཱ་ར་ག་ཏེ་པཱ་ར་སཾ་ག་ཏེ་བོ་དྷི་སྭཱ་ཧཱ།</p>
      `;

      container.querySelector(".teahouse-tibetan-test-heading").textContent =
        extension.i18n.getMessage("testTextHeading");

      const target = document.body || document.documentElement;
      target.insertBefore(container, target.firstChild);
    }

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message?.type) {
        return undefined;
      }

      if (message.type === extension.constants.messages.refreshAnnotations) {
        refreshAnnotations().then((stats) => {
          sendResponse({
            ok: true,
            stats,
            settings: state.settings
          });
        });
        return true;
      }

      if (message.type === extension.constants.messages.insertTestText) {
        insertTestText();
        refreshAnnotations().then((stats) => {
          sendResponse({
            ok: true,
            stats,
            settings: state.settings
          });
        });
        return true;
      }

      return undefined;
    });

    state.initialized = true;
  }

  async function bootstrap() {
    bindEvents();
    observeDocument();
    await refreshAnnotations();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
