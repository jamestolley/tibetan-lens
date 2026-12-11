// Background service worker (an ES module, so the bundler follows imports).
// It owns the shared lexicon: pages send it Tibetan text and get words back,
// so no tab has to load the dictionaries itself.
import "../shared/constants.js";
import "../shared/defaults.js";
import "../shared/storage.js";
import "../core/botokPackManifest.js";
import "../core/botokTokenizer.js";
import "./lexicon-store.js";

const extension = globalThis.TibetanExtension;
const { messages } = extension.constants;

// Opens the welcome page once, when the extension is first installed
// (not on updates or browser restarts).
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.tabs.create({ url: chrome.runtime.getURL("pages/welcome.html") });
  }

  // Build the lexicon now, after an install or update, rather than when the
  // first Tibetan page asks for it.
  extension.lexiconStore.ensureReady().catch((error) => {
    console.error("[Teahouse:lexicon] could not prepare the lexicon", error);
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only this extension's own pages and content scripts.
  if (sender.id !== chrome.runtime.id) {
    return undefined;
  }

  let work = null;
  if (message?.type === messages.lexiconSegment && Array.isArray(message.runs)) {
    work = extension.lexiconStore.segment(message.runs.map(String), message.settings).then((tokens) => ({ tokens }));
  } else if (message?.type === messages.lexiconLookup && Array.isArray(message.terms)) {
    work = extension.lexiconStore.lookup(message.terms.map(String), message.settings).then((entries) => ({ entries }));
  }

  if (!work) {
    return undefined;
  }

  work
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) => {
      console.error("[Teahouse:lexicon] request failed", error);
      sendResponse({ ok: false, error: String(error?.message || error) });
    });
  return true;
});

// The keyboard shortcut (chrome://extensions/shortcuts) pauses or resumes
// the current site, like the switch in the popup. Pressing it grants
// activeTab, so the tab's address is readable without more permissions.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "toggle-annotations") {
    return;
  }

  let site = "";
  try {
    const url = new URL(tab?.url || "");
    site = /^https?:$/.test(url.protocol) ? url.hostname : "";
  } catch (_error) {
    return;
  }
  if (!site) {
    return;
  }

  const { pausedSites } = await extension.storage.getSettings();
  const next = pausedSites.includes(site)
    ? pausedSites.filter((paused) => paused !== site)
    : [...pausedSites, site];
  // Content scripts listen for settings changes and update the page.
  await extension.storage.setSettings({ pausedSites: next });
});
