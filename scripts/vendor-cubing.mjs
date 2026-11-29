// Copies the scramble and solver part of cubing.js to public/vendor, unbundled.
// Its web worker imports other files by relative path, and Turbopack copies the worker
// file without them, so a bundled build cannot make scrambles. Runs before dev and build.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const project = resolve(import.meta.dirname, "..");
const out = join(project, "public", "vendor", "cubing");
const packageRoot = join(project, "node_modules", "cubing");
const source = join(packageRoot, "dist", "lib", "cubing");
const ENTRIES = ["search/index.js", "scramble/index.js", "chunks/search-worker-entry.js"];
const IMPORT = /((?:from|import)\s*\(?\s*)(["'])([^"']+)\2/g;

// The few npm packages cubing.js needs, as single files.
const cubingRequire = createRequire(join(packageRoot, "package.json"));
function packageFile(name) {
  try {
    return fileURLToPath(import.meta.resolve(name));
  } catch {
    return cubingRequire.resolve(name);
  }
}
const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

rmSync(out, { recursive: true, force: true });
const done = new Set();

function write(target, code) {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, code);
}

function copyPackage(name) {
  const target = join(out, "npm", `${name.replace(/\W/g, "-")}.js`);
  if (done.has(target)) return target;
  done.add(target);
  const code = stripComments(readFileSync(packageFile(name), "utf8"));
  if (IMPORT.test(code)) throw new Error(`${name} imports other files; extend vendor-cubing.mjs`);
  IMPORT.lastIndex = 0;
  write(target, code);
  return target;
}

function copy(file) {
  if (done.has(file)) return;
  done.add(file);
  const target = join(out, relative(source, file));
  const code = stripComments(readFileSync(file, "utf8")).replace(IMPORT, (all, lead, quote, spec) => {
    if (spec.startsWith(".")) {
      copy(resolve(dirname(file), spec));
      return all;
    }
    if (spec.startsWith("node:")) return all; // only reached in Node
    const path = relative(dirname(target), copyPackage(spec)).split(sep).join(posix.sep);
    return `${lead}${quote}${path.startsWith(".") ? path : `./${path}`}${quote}`;
  });
  write(target, code);
}

for (const entry of ENTRIES) copy(join(source, entry));
for (const name of ["LICENSE", "LICENSE.md", "LICENSE-MPL.md", "LICENSE-GPL.md"]) {
  try {
    cpSync(join(packageRoot, name), join(out, name));
  } catch {
    // not every version ships every file
  }
}
console.log(`copied ${done.size} cubing.js files to public/vendor`);
