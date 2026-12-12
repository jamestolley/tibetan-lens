// Reads words aloud with the browser's own voices (Web Speech API). Chrome
// has Chinese and Japanese voices built in; nothing is sent anywhere by this
// file, though some voices are provided by the operating system or Google.
// A language pack opts in with speechLang (for example "zh-CN").
(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});
  const synth = globalThis.speechSynthesis;

  let voices = [];
  function loadVoices() {
    voices = synth ? synth.getVoices() : [];
  }
  if (synth) {
    loadVoices();
    // Chrome fills the list a moment after the page loads.
    synth.addEventListener?.("voiceschanged", loadVoices);
  }

  // The best voice for a language tag such as "zh-CN": an exact match first,
  // then any voice for the same language ("zh-TW" for "zh-CN").
  function voiceFor(speechLang) {
    if (!speechLang || !voices.length) return null;
    const want = speechLang.toLowerCase();
    const base = want.split("-")[0];
    const lang = (voice) => String(voice.lang || "").toLowerCase().replace("_", "-");
    return (
      voices.find((voice) => lang(voice) === want && voice.localService) ||
      voices.find((voice) => lang(voice) === want) ||
      voices.find((voice) => lang(voice).split("-")[0] === base) ||
      null
    );
  }

  // Before Chrome has listed its voices, assume it has one for the language;
  // speak() checks again.
  function canSpeak(speechLang) {
    if (!synth || !speechLang) return false;
    if (!voices.length) loadVoices();
    return !voices.length || Boolean(voiceFor(speechLang));
  }

  function speak(text, speechLang) {
    if (!voices.length) loadVoices();
    const voice = voiceFor(speechLang);
    if (!synth || !voice || !text) return false;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.85;
    synth.speak(utterance);
    return true;
  }

  extension.speech = { canSpeak, speak, voiceFor };
})();
