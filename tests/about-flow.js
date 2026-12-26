// The public page for new stores: its prices are the app's price list, the choices work, and every button leads somewhere real.
// Usage: node tests/about-flow.js
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..');
let bad = 0;
const check = (n, c, x) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || x === undefined ? '' : ' :: ' + JSON.stringify(x))); };
(async () => {
  const b = await chromium.launch();
  const local = path.join(os.tmpdir(), 'af-about-' + process.pid + '.html');
  fs.writeFileSync(local, fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/var CFG=\{[\s\S]*?\},VER=/, 'var CFG=null,VER='));
  const open = async (f, w) => { const p = await b.newPage({ viewport: { width: w || 390, height: 844 }, locale: 'ar' }); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.route(/^https?:/, r => r.abort()); await p.goto('file://' + f); return p; };
  const app = await open(local), list = await app.evaluate(() => seed().zones.map(z => [z.city || z.name, z.name, z.fee])); fs.unlinkSync(local);
  const p = await open(path.join(root, 'about.html'));
  const wrong = await p.evaluate(l => l.filter(z => (z[0] === 'طرابلس' ? Z[z[0]][z[1]] : Z[z[0]]) !== z[2]), list);
  const n = await p.evaluate(() => Object.keys(Z).length + Object.keys(Z['طرابلس']).length - 1);
  check('A1 every price is the one in the app\'s list, none missing or extra', wrong.length === 0 && n === list.length, [wrong, n, list.length]);
  const out = () => p.evaluate(() => document.getElementById('o').innerText.replace(/\s+/g, ' '));
  await p.selectOption('#c', 'طبرق'); check('A2 a town shows its fee, without the areas list', /طبرق.*40 د\.ل/.test(await out()) && await p.locator('#al').isHidden(), await out());
  await p.selectOption('#c', 'طرابلس'); await p.selectOption('#a', 'جنزور'); check('A3 Tripoli is priced by area', /جنزور.*20 د\.ل/.test(await out()) && await p.locator('#al').isVisible(), await out());
  await p.selectOption('#c', ''); check('A4 a town that is not listed leads to WhatsApp', await p.locator('#o a[href^="https://wa.me/218910022099?text="]').count() === 1);
  await p.click('summary'); check('A5 the whole list opens', (await p.locator('#g').innerText()).includes('أوباري') || (await p.locator('#g').innerText()).includes('اوباري'));
  const links = await p.evaluate(() => [...document.querySelectorAll('a')].map(a => a.getAttribute('href')));
  check('A6 every link leads to WhatsApp, the phone, the app or a page that exists', links.every(h => /^https:\/\/wa\.me\/218910022099\?text=./.test(h) || h === 'tel:0910022099' || h === './' || fs.existsSync(path.join(root, h))), links);
  for (const w of [320, 390, 860, 1280]) { const q = await open(path.join(root, 'about.html'), w); check('A7 no sideways scrolling at ' + w, await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && q.errs.length === 0, q.errs); }
  check('A8 no errors', p.errs.length === 0, p.errs);
  await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL ABOUT CHECKS PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
