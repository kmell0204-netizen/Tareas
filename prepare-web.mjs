// Prepara www/ desde el HTML de la raíz:
//  - jsPDF local (sin internet)
//  - inyecta native-bridge.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const SRC = root;
const OUT = path.join(root, 'www');
const nm = (...p) => path.join(root, 'node_modules', ...p);

const htmlName = fs.readdirSync(SRC).find((f) => f.toLowerCase().endsWith('.html'));
if (!htmlName) throw new Error('No hay ningún .html en la raíz');
let html = fs.readFileSync(path.join(SRC, htmlName), 'utf8');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'vendor'), { recursive: true });

// jsPDF local
const jspdfRe = /https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/jspdf\/[^"']+/;
if (jspdfRe.test(html)) {
  const found = [
    nm('jspdf', 'dist', 'jspdf.umd.min.js'),
    nm('jspdf', 'dist', 'jspdf.umd.js'),
  ].find((f) => fs.existsSync(f));
  if (found) {
    fs.copyFileSync(found, path.join(OUT, 'vendor', 'jspdf.umd.min.js'));
    html = html.replace(jspdfRe, 'vendor/jspdf.umd.min.js');
    console.log('✓ jsPDF local');
  } else {
    console.warn('⚠ jsPDF no encontrado en node_modules (¿npm install?)');
  }
}

// Puente nativo
fs.copyFileSync(path.join(root, 'native-bridge.js'), path.join(OUT, 'native-bridge.js'));
html = html.replace(/<script/, '<script src="native-bridge.js"></script>\n<script');

fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

const left = html.match(/<script[^>]+src="https?:\/\/[^"]+"/g);
if (left) console.warn('⚠ Scripts remotos restantes:', left);
console.log('✓ www/index.html listo (' + htmlName + ')');
