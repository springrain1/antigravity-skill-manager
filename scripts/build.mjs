import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist');
const PLACEHOLDER = '<!-- __APP_SCRIPT__ -->';

async function buildUi() {
  const templatePath = path.join(rootDir, 'ui', 'template.html');
  const entryPath = path.join(rootDir, 'ui', 'app.js');
  const outPath = path.join(outDir, 'app.html');

  const template = fs.readFileSync(templatePath, 'utf8');
  if (!template.includes(PLACEHOLDER)) {
    throw new Error(`Template missing placeholder: ${PLACEHOLDER}`);
  }

  const result = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    write: false,
  });

  const bundledJs = result.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
  const html = template.replace(PLACEHOLDER, () => `<script>\n${bundledJs}\n</script>`);
  if (html.includes(PLACEHOLDER)) {
    throw new Error('Placeholder replacement failed');
  }

  fs.writeFileSync(outPath, html, 'utf8');
  const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  console.log(`Built ${outPath} (${kb} KiB)`);
}

async function buildServer() {
  const entryPath = path.join(rootDir, 'server.mjs');
  const outPath = path.join(outDir, 'server.mjs');

  const result = await esbuild.build({
    entryPoints: [entryPath],
    outfile: outPath,
    bundle: true,
    platform: 'node',
    target: ['node20'],
    format: 'esm',
    minify: false,
    metafile: true,
    banner: {
      js: [
        '#!/usr/bin/env node',
        "import { createRequire as __smCreateRequire } from 'node:module';",
        'const require = __smCreateRequire(import.meta.url);',
      ].join('\n'),
    },
  });

  const outputs = Object.values(result.metafile?.outputs || {});
  const badExternals = [];
  for (const out of outputs) {
    for (const imp of out.imports || []) {
      if (imp.external && !String(imp.path).startsWith('node:')) {
        badExternals.push(imp.path);
      }
    }
  }
  if (badExternals.length > 0) {
    throw new Error(`Unexpected external non-node dependencies in server bundle: ${badExternals.join(', ')}`);
  }

  const written = fs.readFileSync(outPath, 'utf8');
  const shebangCount = (written.match(/^#!\/usr\/bin\/env node/gm) || []).length;
  if (shebangCount !== 1 || !written.startsWith('#!/usr/bin/env node')) {
    throw new Error(`Invalid shebang count/position in ${outPath}: count=${shebangCount}`);
  }

  const kb = (Buffer.byteLength(written, 'utf8') / 1024).toFixed(1);
  console.log(`Built ${outPath} (${kb} KiB, zero external runtime deps)`);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  await buildUi();
  await buildServer();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
