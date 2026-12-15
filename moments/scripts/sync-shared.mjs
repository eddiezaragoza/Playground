// Copies shared modules from src/ to src/client/ so the browser can load them (the Text rule only covers src/client/).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
for (const f of ['presets.js', 'exif-gps.js']) {
  const from = new URL(`../src/${f}`, import.meta.url);
  if (!existsSync(from)) continue;
  const src = readFileSync(from, 'utf8');
  writeFileSync(new URL(`../src/client/${f}`, import.meta.url), `// GENERATED from src/${f} – edit that file, not this one.\n${src}`);
}
