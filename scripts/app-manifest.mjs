// Run after changing anything in app/: node scripts/app-manifest.mjs
// Lists the app's screens with their checksums and raises the version when
// something changed. Phones pick up a version higher than the one they have.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../app/', import.meta.url));
/** Raise only when the screens need something an older installed app doesn't have. */
const API = 2;

export function build() {
  const files = {};
  for (const f of readdirSync(dir, { recursive: true }).map((x) => x.replaceAll('\\', '/')).sort()) {
    if (!/\.(js|css|html)$/.test(f)) continue;
    files[f] = createHash('sha256').update(readFileSync(dir + f)).digest('hex');
  }
  return { api: API, files };
}

export const current = () => (existsSync(`${dir}manifest.json`) ? JSON.parse(readFileSync(`${dir}manifest.json`, 'utf8')) : { web: 0 });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const now = build(), old = current();
  if (JSON.stringify(old.files) === JSON.stringify(now.files) && old.api === now.api) console.log(`Version ${old.web} is up to date.`);
  else {
    writeFileSync(`${dir}manifest.json`, `${JSON.stringify({ web: old.web + 1, ...now }, null, 2)}\n`);
    console.log(`Version ${old.web + 1}`);
  }
}
