// A small hand-checked set of Tibetan sentences and the words they should
// split into, run through the in-memory tokenizer with every Tibetan
// dictionary turned on. A failing case means word splitting changed.
//
// KNOWN_GAPS lists splits we know are wrong today. They are printed but do
// not fail the run; move a case up to CASES once the tokenizer gets it right.
//
// Run with: node tools/test-segment.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");

globalThis.chrome = {
  runtime: { id: "test", getURL: (resource) => resource },
  i18n: { getMessage: (key) => key, getUILanguage: () => "en" }
};
globalThis.fetch = async (resource) => {
  const text = fs.readFileSync(path.join(root, "public", resource), "utf8");
  return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
};

[
  "src/shared/defaults.js",
  "src/core/botokPackManifest.js",
  "src/core/botokTokenizer.js"
].forEach((file) => vm.runInThisContext(fs.readFileSync(path.join(root, file), "utf8"), { filename: file }));

const extension = globalThis.TibetanExtension;
const SETTINGS = { enabledDictionaries: ["botok-core", "curated", "84000", "hopkins"] };

// [sentence, expected words joined by " | "]. Shad and other punctuation
// come out as their own tokens.
const CASES = [
  ["བཀྲ་ཤིས་བདེ་ལེགས།", "བཀྲ་ཤིས | བདེ་ལེགས | །"],
  ["ངས་དཔེ་ཆ་ཀློག་གི་ཡོད།", "ངས | དཔེ་ཆ | ཀློག | གི | ཡོད | །"],
  ["ཁྱེད་རང་གང་ནས་ཡིན།", "ཁྱེད་རང | གང | ནས | ཡིན | །"],
  ["ང་ལྷ་སར་འགྲོ་གི་ཡིན།", "ང | ལྷ་སར | འགྲོ | གི | ཡིན | །"],
  ["དེ་རིང་གནམ་གཤིས་ཡག་པོ་འདུག", "དེ་རིང | གནམ་གཤིས | ཡག་པོ | འདུག"],
  ["སློབ་ཕྲུག་ཚོས་སློབ་སྦྱོང་བྱེད་ཀྱི་ཡོད།", "སློབ་ཕྲུག | ཚོས | སློབ་སྦྱོང | བྱེད | ཀྱི | ཡོད | །"],
  ["ཐུགས་རྗེ་ཆེ།", "ཐུགས་རྗེ | ཆེ | །"]
];

const KNOWN_GAPS = [
  // དགའ་པོ is one word ("liking"), as in དགའ་པོ་བྱེད "to like".
  ["བོད་སྐད་ཡིག་ལ་མི་མང་པོས་དགའ་པོ་བྱེད།", "བོད་སྐད | ཡིག | ལ | མི | མང་པོས | དགའ་པོ | བྱེད | །"]
];

function split(sentence) {
  return extension.tokenizer
    .segment(sentence, SETTINGS)
    .map((token) => token.text)
    .join(" | ");
}

async function main() {
  await extension.lexicon.ensurePack();
  const failures = [];
  for (const [sentence, expected] of CASES) {
    const actual = split(sentence);
    if (actual !== expected) {
      failures.push(`${sentence}\n  expected: ${expected}\n  actual:   ${actual}`);
    }
  }
  for (const [sentence, expected] of KNOWN_GAPS) {
    const actual = split(sentence);
    console.log(
      actual === expected
        ? `Known gap now passes, move it to CASES: ${sentence}`
        : `Known gap (not failing): ${sentence}\n  wanted: ${expected}\n  got:    ${actual}`
    );
  }
  if (failures.length) {
    console.error(`Word splitting differs in ${failures.length} of ${CASES.length} sentences:\n${failures.join("\n")}`);
    process.exit(1);
  }
  console.log(`Word splitting matches for all ${CASES.length} sentences.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
