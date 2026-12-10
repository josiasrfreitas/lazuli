// node scripts/benchmark-teacher-record-bundle.mjs [path/to/baseline/.next path/to/candidate/.next]
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";

function entryAssets(build, route) {
  const page = `/(app)/${route}/page`;
  const manifest = path.join(build, "server/app", `${page}_client-reference-manifest.js`);
  const context = {};
  runInNewContext(readFileSync(manifest, "utf8"), context);
  const { entryJSFiles, entryCSSFiles } = context.__RSC_MANIFEST[page];
  const key = Object.keys(entryJSFiles).find((entry) => entry.endsWith(page));
  if (!key || !entryCSSFiles[key]) throw new Error(`Missing entry assets for ${page}`);
  return new Set([...entryJSFiles[key], ...entryCSSFiles[key].map((entry) => entry.path)]);
}

function additionalBytes(build) {
  const list = entryAssets(build, "professores");
  const record = entryAssets(build, "professores/[id]");
  const sizes = {
    js: { files: 0, bytes: 0, gzipBytes: 0 },
    css: { files: 0, bytes: 0, gzipBytes: 0 },
  };
  for (const asset of record) {
    if (list.has(asset)) continue;
    const size = asset.endsWith(".js") ? sizes.js : sizes.css;
    const contents = readFileSync(path.join(build, decodeURIComponent(asset)));
    size.files += 1;
    size.bytes += contents.length;
    size.gzipBytes += gzipSync(contents).length;
  }
  return sizes;
}

const builds = process.argv.length > 2 ? process.argv.slice(2) : ["apps/web/.next"];
for (const build of builds)
  process.stdout.write(JSON.stringify({ build, ...additionalBytes(build) }) + "\n");
