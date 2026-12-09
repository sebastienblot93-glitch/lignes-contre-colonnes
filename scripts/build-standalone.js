// Construit dist/standalone.html : une seule page, jouable sur un écran, sans serveur.
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, 'public', f), 'utf8');
let html = read('index.html');
const inline = js => '<script>\n' + js.replace(/<\/script/gi, '<\\/script') + '\n</script>';
html = html.replace('<script src="engine.js"></script>', () => '<script>window.LCC_STANDALONE = true;</script>\n' + inline(read('engine.js')));
html = html.replace('<script src="solo.js"></script>', () => inline(read('solo.js')));
html = html.replace('<script src="app.js"></script>', () => inline(read('app.js')));
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'standalone.html'), html);
console.log('dist/standalone.html :', Math.round(html.length / 1024), 'Ko');
