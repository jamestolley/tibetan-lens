// Checks src/background/lexicon-store.js against a small in-memory stand-in
// for IndexedDB: the first request builds and stores the lexicon, and a fresh
// service worker (nothing in memory) reads back exactly the same answers.
//
//   npm run test:store
const fs = require("fs"), path = require("path"), vm = require("vm");
const repo = path.resolve(__dirname, "..");
function fakeIDB() {
  const dbs = new Map();
  const later = (fn) => setTimeout(fn, 0);
  function request(fn) { const r = {}; later(() => { try { r.result = fn(); r.onsuccess && r.onsuccess(); } catch (e) { r.error = e; r.onerror && r.onerror(); } }); return r; }
  function makeDb(data) {
    return {
      objectStoreNames: { contains: (n) => data.has(n) },
      createObjectStore: (n) => data.set(n, new Map()),
      transaction(_names) {
        const tx = {}; let pending = 0;
        const done = () => later(() => { if (pending === 0) tx.oncomplete && tx.oncomplete(); });
        tx.objectStore = (n) => { const s = data.get(n); const op = (fn) => { pending++; return request(() => { const v = fn(); pending--; done(); return v; }); };
          return { get: (k) => op(() => s.has(k) ? structuredClone(s.get(k)) : undefined), put: (v, k) => op(() => s.set(k, structuredClone(v))), clear: () => op(() => s.clear()) }; };
        later(done); return tx;
      }
    };
  }
  return { open(name) { const r = {}; later(() => { let fresh = !dbs.has(name); if (fresh) dbs.set(name, new Map()); r.result = makeDb(dbs.get(name)); if (fresh) r.onupgradeneeded && r.onupgradeneeded(); r.onsuccess(); }); return r; }, _dbs: dbs };
}
const idb = fakeIDB();
function load() {
  const ctx = { console, setTimeout, clearTimeout, setInterval, clearInterval, structuredClone, TextDecoder, URL, indexedDB: idb,
    chrome: { runtime: { getURL: (p) => "ext:///" + p, getManifest: () => ({ version: "0.50.46" }), getPlatformInfo: async () => ({}) }, storage: { local: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), set: async () => {} } } },
    fetch: async (url) => { const p = path.join(repo, "public", url.replace("ext:///", "").replace(/^public\//, "")); const b = fs.readFileSync(p); return { ok: true, text: async () => b.toString("utf8"), json: async () => JSON.parse(b.toString("utf8")), arrayBuffer: async () => b }; } };
  ctx.globalThis = ctx; vm.createContext(ctx);
  for (const f of ["src/shared/constants.js", "src/shared/defaults.js", "src/core/botokPackManifest.js", "src/core/botokTokenizer.js", "src/background/lexicon-store.js"]) vm.runInContext(fs.readFileSync(path.join(repo, f), "utf8"), ctx, { filename: f });
  return ctx.TibetanExtension;
}
(async () => {
  const runs = ["བཀྲ་ཤིས་བདེ་ལེགས།", "ང་བོད་ཡིག་སློབ་སྦྱོང་བྱེད་ཀྱི་ཡོད།", "སངས་རྒྱས་ཀྱི་ཆོས་ལ་སྐྱབས་སུ་མཆིའོ།", "མི་མང་པོས་རྒྱལ་སྤྱིའི་ཚོགས་འདུར་ཞུགས།"];
  const settings = { enabledDictionaries: ["botok-core", "hopkins", "84000", "curated"] };
  const a = load();
  let t = Date.now();
  const first = await a.lexiconStore.segment(runs, settings);
  console.log("first request (build) ms", Date.now() - t);
  const stores = idb._dbs.get("teahouse-lexicon");
  for (let waited = 0; !stores.get("meta").get("version"); waited += 200) {
    if (waited > 120000) throw new Error("The lexicon was never written to IndexedDB");
    await new Promise((r) => setTimeout(r, 200));
  }
  console.log("stored version", stores.get("meta").get("version"), "word shards", stores.get("wordShards").size);
  const b = load(); // a fresh service worker: nothing in memory
  t = Date.now();
  const second = await b.lexiconStore.segment(runs, settings);
  console.log("fresh worker from IndexedDB ms", Date.now() - t);
  const sameTokens = JSON.stringify(first) === JSON.stringify(second);
  console.log("same tokens", sameTokens);
  const look1 = await a.lexiconStore.lookup(["བཀྲ་ཤིས", "ཆོས"], settings), look2 = await b.lexiconStore.lookup(["བཀྲ་ཤིས", "ཆོས"], settings);
  const sameLookups = JSON.stringify(look1) === JSON.stringify(look2);
  const glossed = (look2[0] || []).some((entry) => (entry.glosses || []).some((gloss) => /fortune|luck/i.test(gloss)));
  console.log("same lookups", sameLookups, "བཀྲ་ཤིས glossed", glossed);
  if (!sameTokens || !sameLookups || !glossed || !second[0].length) {
    console.error("FAIL: the stored lexicon does not give the same answers");
    process.exit(1);
  }
  console.log("PASS: the lexicon store builds once and reads back the same answers from IndexedDB.");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
