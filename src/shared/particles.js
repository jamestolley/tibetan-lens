// Plain-words notes on Tibetan grammatical particles and endings, shown in
// the definition box. The notes are English, like the dictionaries.
(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});

  const GROUPS = [
    {
      forms: ["ཀྱི", "གི", "གྱི", "ཡི", "འི"],
      name: "of",
      note: "Links a word to the next one, like “of” or “’s”: X-kyi Y is “X’s Y” or “the Y of X”. After a verb it can mean “while” or “but”."
    },
    {
      forms: ["ཀྱིས", "གིས", "གྱིས", "ཡིས", "འིས"],
      name: "by, with",
      note: "Marks who does the action (“by me”) or what it is done with (“with a pen”). It also gives a reason: “because of”."
    },
    {
      forms: ["ལ", "ར", "རུ", "སུ", "ཏུ", "དུ", "ན"],
      name: "to, at, in",
      note: "Marks where something goes or is (“to Lhasa”, “in the house”), who receives it (“to him”) or a purpose (“in order to”)."
    },
    {
      forms: ["ནས"],
      name: "from, after",
      note: "After a place or person: “from”. After a verb: “after doing” or “and then”."
    },
    {
      forms: ["ལས"],
      name: "from, than",
      note: "“From” a source (“arose from”), or “than” in a comparison (“bigger than”)."
    },
    {
      forms: ["དང"],
      name: "and, with",
      note: "Joins nouns (“tea and bread”) or means “with” (“went with a friend”)."
    },
    {
      forms: ["ཀྱང", "ཡང", "འང"],
      name: "also, even",
      note: "After a noun: “also” or “even”. After a verb: “although” or “even if”."
    },
    {
      forms: ["ནི"],
      name: "topic",
      note: "Marks what the sentence is about, like “as for…”. It adds emphasis but no meaning of its own."
    },
    {
      forms: ["མ"],
      name: "not",
      note: "“Not”, before a past-tense verb or a command (མ་སོང = didn’t go, མ་བྱེད = don’t)."
    },
    {
      forms: ["མི"],
      name: "not",
      note: "“Not”, before a present or future verb (མི་ཤེས = don’t know)."
    },
    {
      forms: ["ཅིང", "ཞིང", "ཤིང"],
      name: "and",
      note: "Joins two actions or descriptions: “and”, or “while”."
    },
    {
      forms: ["ཏེ", "དེ", "སྟེ"],
      name: "and so",
      note: "Joins a clause to what follows: “and then”, “and so” or “that is”."
    },
    {
      forms: ["གམ", "ངམ", "དམ", "ནམ", "བམ", "མམ", "འམ", "རམ", "ལམ", "སམ", "ཏམ"],
      name: "or, question",
      note: "Between two things: “or”. At the end of a sentence it makes a question."
    },
    {
      forms: ["གོ", "ངོ", "དོ", "ནོ", "བོ", "མོ", "འོ", "རོ", "ལོ", "སོ", "ཏོ"],
      name: "end of sentence",
      note: "Marks the end of a statement, like a full stop said out loud."
    }
  ];

  // Parts of speech a particle can have; a word like མ ("mother", a noun)
  // with any other tag gets no note.
  const PARTICLE_POS = new Set(["ADP", "PART", "SCONJ", "CCONJ", "AUX"]);
  // Endings that join the syllable before them (ལྷའི = ལྷ + འི).
  const AFFIXES = ["འིས", "འི", "འོ", "འམ", "འང"];

  const byForm = new Map();
  GROUPS.forEach((group) => group.forms.forEach((form) => byForm.set(form, group)));

  function stripTsek(text) {
    return String(text || "").replace(/[་༌\s]+$/u, "");
  }

  extension.particles = {
    // Returns { form, name, note, affixed } for a particle or an affixed
    // ending, or null.
    explain(term, pos) {
      const word = stripTsek(term);
      if (!word) {
        return null;
      }

      const whole = byForm.get(word);
      if (whole && (!pos || PARTICLE_POS.has(pos))) {
        return { form: word, name: whole.name, note: whole.note, affixed: false };
      }

      const lastSyllable = word.split(/[་༌]/u).pop();
      const affix = AFFIXES.find((ending) => lastSyllable.length > ending.length && lastSyllable.endsWith(ending));
      if (affix) {
        const group = byForm.get(affix);
        return { form: affix, name: group.name, note: group.note, affixed: true };
      }
      return null;
    }
  };
})();
