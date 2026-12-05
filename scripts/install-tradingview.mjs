// Installs TradingView Advanced Charts into public/ from a local copy you are licensed to use.
//
//   npm run tv:install -- /path/to/charting_library-master.zip
//   npm run tv:install -- /path/to/charting_library-master        (an unpacked folder)
//
// The library is licensed by TradingView and must not be published in a public repository, so
// public/charting_library and public/datafeeds are git-ignored. Without them the app falls back to
// the open-source Lightweight Charts.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, "..", "public");
const src = process.argv[2];
if (!src) {
  console.error("Usage: npm run tv:install -- <charting_library zip or folder>");
  process.exit(1);
}

let dir = path.resolve(src);
if (fs.statSync(dir).isFile()) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tv-"));
  execFileSync("unzip", ["-q", dir, "-d", tmp]);
  dir = tmp;
}

// Find the folder that holds charting_library/charting_library.standalone.js.
function find(d, depth = 0) {
  if (fs.existsSync(path.join(d, "charting_library", "charting_library.standalone.js"))) return d;
  if (depth > 2) return null;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) {
      const r = find(path.join(d, e.name), depth + 1);
      if (r) return r;
    }
  }
  return null;
}
const base = find(dir);
if (!base) {
  console.error("Could not find charting_library/charting_library.standalone.js in " + src);
  process.exit(1);
}
for (const sub of ["charting_library", "datafeeds"]) {
  const from = path.join(base, sub);
  if (!fs.existsSync(from)) continue;
  const to = path.join(pub, sub);
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  console.log(`Installed ${sub} -> public/${sub}`);
}
