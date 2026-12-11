// Lays out the extension as Chrome loads it, without the bundler:
// the repository files plus public/ copied to the root (the dictionaries
// are fetched as data/..., which the build also puts at the root).
//
//   node tools/stage-unpacked.js [target]   (default: dist/unpacked)
//
// Then load the folder from chrome://extensions with "Load unpacked".
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const ENTRIES = ["manifest.json", "_locales", "src", "pages", "public"];

function stage(target = path.join(root, "dist", "unpacked")) {
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  for (const entry of ENTRIES) {
    fs.cpSync(path.join(root, entry), path.join(target, entry), { recursive: true });
  }
  for (const entry of fs.readdirSync(path.join(root, "public"))) {
    fs.cpSync(path.join(root, "public", entry), path.join(target, entry), { recursive: true });
  }
  return target;
}

if (require.main === module) {
  console.log(`Staged the extension in ${stage(process.argv[2] && path.resolve(process.argv[2]))}`);
}

module.exports = { stage };
