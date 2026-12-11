(() => {
  const extension = globalThis.TibetanExtension || (globalThis.TibetanExtension = {});

  // The reader shows pasted or opened text as plain paragraphs; the
  // content-script files this page loads annotate them as they appear.
  // The text stays in this tab (sessionStorage) and is never sent anywhere.
  const MAX_CHARACTERS = 1000000;
  const STORAGE_KEY = "teahouse-reader-text";
  const ui = {};

  function show(text) {
    const trimmed = String(text || "").slice(0, MAX_CHARACTERS);
    const paragraphs = trimmed
      .split(/\n\s*\n|\r\n\s*\r\n/u)
      .map((part) => part.trim())
      .filter(Boolean);

    ui.output.replaceChildren(
      ...paragraphs.map((part) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = part;
        return paragraph;
      })
    );

    ui.status.textContent = text.length > MAX_CHARACTERS ? extension.i18n.getMessage("readerTooLong") : "";
    try {
      sessionStorage.setItem(STORAGE_KEY, trimmed);
    } catch (_error) {
      // Too large to keep; it still shows.
    }
  }

  async function openFile() {
    const [file] = ui.file.files;
    if (!file) {
      return;
    }
    const text = await file.text();
    ui.text.value = text.slice(0, MAX_CHARACTERS);
    show(text);
    ui.file.value = "";
  }

  function init() {
    extension.i18n.localizePage();
    ui.text = document.getElementById("readerText");
    ui.output = document.getElementById("readerOutput");
    ui.status = document.getElementById("readerStatus");
    ui.file = document.getElementById("readerFile");

    document.getElementById("readerShow").addEventListener("click", () => show(ui.text.value));
    document.getElementById("readerClear").addEventListener("click", () => {
      ui.text.value = "";
      show("");
    });
    ui.file.addEventListener("change", openFile);

    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (saved) {
      ui.text.value = saved;
      show(saved);
    }
  }

  document.addEventListener("DOMContentLoaded", init, { once: true });
})();
