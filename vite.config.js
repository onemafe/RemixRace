import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// virtual:asset-sizes: the size in bytes of every file under public/models and public/audio, keyed by
// its path there ("models/traffic.glb"). The loading bar (src/ui/Loading.js) counts the bytes that
// actually arrive against these, so it moves with the download itself.
function assetSizes() {
  const ID = 'virtual:asset-sizes';
  const pub = path.resolve('public');
  const walk = (dir, out) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, out);
      else out[path.relative(pub, p).split(path.sep).join('/')] = fs.statSync(p).size;
    }
    return out;
  };
  return {
    name: 'asset-sizes',
    resolveId: (id) => (id === ID ? '\0' + ID : null),
    load(id) {
      if (id !== '\0' + ID) return null;
      const sizes = {};
      for (const d of ['models', 'audio']) if (fs.existsSync(path.join(pub, d))) walk(path.join(pub, d), sizes);
      return `export default ${JSON.stringify(sizes)};`;
    },
  };
}

export default defineConfig({
  base: './',
  server: { port: 5173 },
  plugins: [assetSizes()],
});
