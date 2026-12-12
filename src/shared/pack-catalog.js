// The languages Teahouse can read, and where each one's dictionary comes from.
//
// Tibetan's dictionaries ship inside the extension and are free. Chinese and
// Japanese are downloaded from their publishers when the reader turns the
// language on, so the extension package holds none of their data; "tier"
// marks which languages are free and which are meant to be unlocked later.
// No payment or unlock check exists yet: every language can be turned on.
(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});

  const JMDICT_LANGUAGES = {
    en: "eng",
    de: "ger",
    fr: "fre",
    ru: "rus",
    es: "spa",
    nl: "dut",
    hu: "hun",
    sl: "slv",
    sv: "swe"
  };

  const packs = {
    bo: {
      id: "bo",
      name: "Tibetan",
      nativeName: "བོད་ཡིག",
      tier: "free",
      source: "bundled",
      // The same credits as NOTICE and the options page.
      dictionaries: [
        { name: "Botok wordlists", by: "Esukhia / OpenPecha", license: "CC BY 4.0", licenseUrl: "https://github.com/Esukhia/botok-data" },
        { name: "84000 glossary", by: "84000: Translating the Words of the Buddha", license: "CC BY 4.0", licenseUrl: "https://read.84000.co/glossary/downloads.html" },
        { name: "Hopkins dictionary", by: "Jeffrey Hopkins / Dharma Drum Buddhist College", license: "CC BY-SA 3.0", licenseUrl: "https://glossaries.dila.edu.tw/data/hopkins.dila.pdf" },
        { name: "ACTib POS lexicon", by: "Annotated Corpus of Classical Tibetan / Esukhia bo-pos", license: "CC BY 4.0", licenseUrl: "https://doi.org/10.5281/zenodo.822537" },
        { name: "SOAS POS lexicon", by: "SOAS POS-tagged corpus of Classical Tibetan / Esukhia bo-pos", license: "CC BY 4.0", licenseUrl: "https://doi.org/10.5281/zenodo.574878" }
      ],
      definitionLanguages: ["en"]
    },
    zh: {
      id: "zh",
      name: "Chinese",
      nativeName: "中文",
      tier: "paid",
      source: "download",
      // About 4 MB to download and 120,000 entries.
      approxDownloadMb: 4,
      download: () => ({
        urls: ["https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz"],
        format: "cedict"
      }),
      permissions: ["https://www.mdbg.net/*"],
      dictionaries: [
        {
          name: "CC-CEDICT",
          by: "MDBG and the CC-CEDICT contributors",
          license: "CC BY-SA 4.0",
          licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
          url: "https://cc-cedict.org/wiki/"
        }
      ],
      definitionLanguages: ["en"],
      // Downloaded again when older than this, to pick up corrections.
      refreshDays: 30
    },
    ja: {
      id: "ja",
      name: "Japanese",
      nativeName: "日本語",
      tier: "paid",
      source: "download",
      approxDownloadMb: 10,
      // English comes from the English-only file; other definition languages
      // need the full file, which is about twice the size.
      download: (definitionLanguage) => {
        const file = definitionLanguage && definitionLanguage !== "en" ? "JMdict.gz" : "JMdict_e.gz";
        return {
          urls: [`https://ftp.edrdg.org/pub/Nihongo/${file}`, `http://ftp.edrdg.org/pub/Nihongo/${file}`],
          format: "jmdict",
          glossLanguage: JMDICT_LANGUAGES[definitionLanguage] || "eng"
        };
      },
      permissions: ["*://ftp.edrdg.org/*"],
      dictionaries: [
        {
          name: "JMdict",
          by: "the Electronic Dictionary Research and Development Group (EDRDG)",
          license: "CC BY-SA 4.0",
          licenseUrl: "https://www.edrdg.org/edrdg/licence.html",
          url: "https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project",
          // The acknowledgement the EDRDG licence asks for, in its own words.
          statement: "This software uses the JMdict dictionary files. These files are the property of the Electronic Dictionary Research and Development Group, and are used in conformance with the Group's licence."
        }
      ],
      definitionLanguages: Object.keys(JMDICT_LANGUAGES),
      // EDRDG's licence asks for regular updates from the latest file.
      refreshDays: 30
    }
  };

  extension.packCatalog = {
    ids: () => Object.keys(packs),
    get: (id) => packs[id] || null
  };
})();
