// The shared lexicon, kept once per browser in IndexedDB.
//
// The first time it's needed after an install or update, this builds the
// lexicon from the packaged dictionaries (extension.lexicon.buildLexicon),
// answers from memory while it writes the records to IndexedDB, then frees
// that memory. After that, each request reads only the shards (one per first
// syllable) and senses its text needs. Web pages never load the dictionaries.
(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});

  const DB_NAME = "teahouse-lexicon";
  const DB_VERSION = 1;
  const STORES = { words: "wordShards", senses: "senses", entries: "entryShards", meta: "meta" };
  const WRITE_BATCH = 2000;
  const CACHE_LIMIT = 3000;

  let dbPromise = null;
  let readyPromise = null;
  // The freshly built lexicon, used until it is written to IndexedDB.
  let memory = null;
  const caches = {
    [STORES.words]: new Map(),
    [STORES.senses]: new Map(),
    [STORES.entries]: new Map()
  };

  function lexiconVersion() {
    return `${extension.lexicon.schema}:${chrome.runtime.getManifest().version}`;
  }

  function promisify(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function transactionDone(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted"));
    });
  }

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          Object.values(STORES).forEach((name) => {
            if (!request.result.objectStoreNames.contains(name)) {
              request.result.createObjectStore(name);
            }
          });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch((error) => {
        dbPromise = null;
        throw error;
      });
    }
    return dbPromise;
  }

  // Extension API calls keep the service worker alive during a long build.
  function keepAlive() {
    const timer = setInterval(() => {
      chrome.runtime.getPlatformInfo().catch(() => {});
    }, 20000);
    return () => clearInterval(timer);
  }

  async function writeLexicon(db, built) {
    const clear = db.transaction(Object.values(STORES), "readwrite");
    Object.values(STORES).forEach((name) => clear.objectStore(name).clear());
    await transactionDone(clear);

    const sources = [
      [STORES.words, built.wordShards],
      [STORES.senses, built.senses],
      [STORES.entries, built.entryShards]
    ];
    for (const [name, records] of sources) {
      const items = [...records];
      for (let start = 0; start < items.length; start += WRITE_BATCH) {
        const transaction = db.transaction(name, "readwrite");
        const store = transaction.objectStore(name);
        items.slice(start, start + WRITE_BATCH).forEach(([key, value]) => store.put(value, key));
        await transactionDone(transaction);
      }
    }

    // Written last, so a build cut short is redone next time.
    const meta = db.transaction(STORES.meta, "readwrite");
    meta.objectStore(STORES.meta).put(lexiconVersion(), "version");
    await transactionDone(meta);
  }

  async function prepare() {
    const db = await openDb();
    const stored = await promisify(db.transaction(STORES.meta).objectStore(STORES.meta).get("version"));
    if (stored === lexiconVersion()) {
      return;
    }

    const stopKeepAlive = keepAlive();
    try {
      await extension.lexicon.ensurePack();
      memory = extension.lexicon.buildLexicon();
      extension.lexicon.releasePack();
      Object.values(caches).forEach((cache) => cache.clear());
    } catch (error) {
      stopKeepAlive();
      throw error;
    }

    // Requests are answered from memory while this runs.
    writeLexicon(db, memory)
      .then(() => {
        memory = null;
      })
      .catch((error) => {
        console.error("[Teahouse:lexicon] could not store the lexicon; using memory for now", error);
      })
      .finally(stopKeepAlive);
  }

  // Resolves once requests can be answered (from memory or IndexedDB).
  function ensureReady() {
    if (!readyPromise) {
      readyPromise = prepare().catch((error) => {
        readyPromise = null;
        throw error;
      });
    }
    return readyPromise;
  }

  function remember(cache, key, value) {
    if (cache.size >= CACHE_LIMIT) {
      cache.delete(cache.keys().next().value);
    }
    cache.set(key, value);
  }

  async function readMany(storeName, keys) {
    await ensureReady();
    const found = new Map();
    const source = memory && {
      [STORES.words]: memory.wordShards,
      [STORES.senses]: memory.senses,
      [STORES.entries]: memory.entryShards
    }[storeName];

    if (source) {
      keys.forEach((key) => {
        if (source.has(key)) {
          found.set(key, source.get(key));
        }
      });
      return found;
    }

    const cache = caches[storeName];
    const missing = [];
    keys.forEach((key) => {
      if (cache.has(key)) {
        const value = cache.get(key);
        if (value !== undefined) {
          found.set(key, value);
        }
      } else {
        missing.push(key);
      }
    });

    if (missing.length) {
      const db = await openDb();
      const store = db.transaction(storeName).objectStore(storeName);
      const values = await Promise.all(missing.map((key) => promisify(store.get(key))));
      missing.forEach((key, index) => {
        remember(cache, key, values[index]);
        if (values[index] !== undefined) {
          found.set(key, values[index]);
        }
      });
    }

    return found;
  }

  const store = {
    getWordShards: (keys) => readMany(STORES.words, keys),
    getSenses: (ids) => readMany(STORES.senses, ids),
    getEntryShards: (keys) => readMany(STORES.entries, keys)
  };

  // Only what web pages use from each token, to keep messages small.
  function pageToken(token) {
    if (token.type !== "word") {
      return { type: token.type, text: token.text };
    }
    return {
      type: "word",
      text: token.text,
      lookupKey: token.lookupKey,
      matched: token.matched,
      pos: token.pos,
      posList: token.posList,
      posInferred: token.posInferred
    };
  }

  extension.lexiconStore = {
    ensureReady,
    async segment(runs, settings) {
      const tokens = await extension.lexicon.segmentRuns(runs, settings, store);
      return tokens.map((list) => list.map(pageToken));
    },
    lookup(terms, settings) {
      return extension.lexicon.lookup(terms, settings, store);
    }
  };
})();
