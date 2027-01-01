// The page fetches maps/ relative to itself, so they are copied beside the output
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const argv = process.argv.slice(2);
const OUT = path.resolve(ROOT, argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : 'dist/game.html');
const SHELL = path.join(ROOT, 'index.html');
const ENTRY = 'src/9-main.js';
const TAG = `<script type="module" src="${ENTRY}"></script>`;
const EXTERNAL = ['three', 'three/*'];   // the importmap's two entries

const result = await esbuild.build({
  entryPoints: [path.join(ROOT, ENTRY)], bundle: true, format: 'esm', external: EXTERNAL,
  minify: false, write: false, target: 'esnext', charset: 'utf8', legalComments: 'inline', logLevel: 'warning', metafile: true
});
if (result.errors.length) process.exit(1);
const code = result.outputFiles[0].text;
if (/<\/script/i.test(code)) throw new Error('the bundle contains "</script", which would end the inline tag');

const shell = fs.readFileSync(SHELL, 'utf8');
const at = shell.indexOf(TAG);
if (at < 0 || shell.indexOf(TAG, at + 1) >= 0) throw new Error(`index.html must contain ${TAG} exactly once`);
const html = shell.slice(0, at) + '<script type="module">\n' + code + '</script>' + shell.slice(at + TAG.length);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
const MAPS = path.join(ROOT, 'maps');
if (fs.existsSync(MAPS)) {
  fs.cpSync(MAPS, path.join(path.dirname(OUT), 'maps'), { recursive: true });
  console.log(`maps    ${fs.readdirSync(MAPS).join(', ')} -> ${path.relative(ROOT, path.join(path.dirname(OUT), 'maps'))}/`);
}
const inputs = Object.keys(result.metafile.inputs);
console.log(`bundle  ${inputs.length} modules (${inputs.join(', ')}) -> ${path.relative(ROOT, OUT)}: ` +
  `${(code.length / 1024).toFixed(1)} KB script, ${(html.length / 1024).toFixed(1)} KB html`);
