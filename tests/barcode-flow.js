// Barcodes: Code 128 on every label, read back by a scanner device (also on an Arabic keyboard layout),
// a photo, and the live camera (Chromium's fake camera playing a video of a label, when ffmpeg is available).
// Admin scan modes: receive into the warehouse, hand to a driver, receive returns.
// Usage: node tests/barcode-flow.js <path to a local copy of index.html>
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const FILE = 'file://' + process.argv[2];
const errors = [];
const check = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); if (!cond) errors.push('FAILED: ' + name); };

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar', permissions: ['camera'] });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_INTERNET|ERR_NAME|fonts\.g|gstatic/.test(m.text())) errors.push('CONSOLE ' + m.text()); });
  await page.goto(FILE);
  return { ctx, page };
}
const H = (page) => ({
  st: () => page.evaluate(() => JSON.parse(localStorage.getItem('af_v1'))),
  byId: async (id) => (await page.evaluate(() => JSON.parse(localStorage.getItem('af_v1')))).orders.find(o => o.id === id),
  login: async (u, p) => { await page.fill('#lu', u); await page.fill('#lp', p); await page.click('.lform button[type=submit]'); await page.waitForSelector('nav.nav', { timeout: 5000 }); },
  logout: async () => { await page.click('button.me'); await page.click('.sheet button:has-text("تسجيل الخروج")'); await page.waitForSelector('.lform', { timeout: 5000 }); },
  tab: async (label) => { await page.click('nav.nav button:has-text("' + label + '")'); await page.waitForTimeout(120); },
  toast: async () => (await page.locator('.toast').allInnerTexts()).join(' '),
  // a scanner device: keys ~8ms apart, then Enter. With ar=true it sends the Arabic layout's characters (ش for A, ب for F).
  scanKeys: async (code, ar) => {
    await page.evaluate(async ({ code, ar }) => {
      const t = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
      for (const ch of code) {
        const c = /[A-Z]/.test(ch) ? 'Key' + ch : /\d/.test(ch) ? 'Digit' + ch : ch === '-' ? 'Minus' : '';
        const key = ar && ch === 'A' ? 'ش' : ar && ch === 'F' ? 'ب' : ch;
        const ev = new KeyboardEvent('keydown', { key, code: c, bubbles: true, cancelable: true });
        if (t.dispatchEvent(ev) && t.tagName === 'INPUT') { t.value += key; t.dispatchEvent(new Event('input', { bubbles: true })); }
        await new Promise(r => setTimeout(r, 8));
      }
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    }, { code, ar: !!ar });
    await page.waitForTimeout(250);
  }
});

(async () => {
  const browser = await chromium.launch();
  const { ctx, page } = await open(browser);
  const h = H(page);

  // 0. the encoder and reader agree on thousands of codes, also with ink spread (bars 0.3 module wider) and ±0.2 module jitter
  const unit = await page.evaluate(() => {
    let bad = 0, jit = 0, wrong = 0, n = 0;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 1001; i < 21000; i += 13) {
      const t = 'AF-' + i, r = bcWidths(t).split('').map(Number); n++;
      if (bcRuns(r) !== t) bad++;
      const q = bcRuns(r.map((x, k) => 3 * (x + (k % 2 ? -.3 : .3) + (rnd() - .5) * .4))); if (q !== t) { jit++; if (q) wrong++; }
    }
    return { n, bad, jit, wrong, nonOrder: bcNorm('HELLO'), digits: bcNorm('1005'), spaced: bcNorm('af 1005') };
  });
  check('every code reads back exactly', unit.bad === 0, unit);
  check('uneven print widths: never a wrong code, almost always read', unit.wrong === 0 && unit.jit / unit.n < .01, [unit.jit, unit.wrong]);
  check('code normalising: digits alone, lower case, junk', unit.digits === 'AF-1005' && unit.spaced === 'AF-1005' && unit.nonOrder === '');

  // 1. store sends three requests, its labels carry the barcode
  await h.login('store1', '1234');
  for (const [c, ph] of [['زبون واحد', '0914440001'], ['زبون اثنين', '0914440002'], ['زبون ثلاثة', '0914440003']]) {
    await h.tab('طلب جديد');
    await page.fill('#cn', c); await page.fill('#cp', ph); await page.fill('#ca', 'طرابلس - قرجي'); await page.fill('#cc', '50');
    await page.click('form.card button[type=submit]'); await page.waitForTimeout(250);
  }
  await page.evaluate(() => { window.print = () => {}; });
  await h.tab('طلباتي');
  await page.click('button:has-text("طباعة البوالص")'); await page.click('.sheet button.pri:has-text("طباعة")'); await page.waitForTimeout(200);
  const lbls = await page.evaluate(() => [...document.querySelectorAll('#prt .lbl')].map(l => {
    const svg = l.querySelector('.lb-bc svg'); if (!svg) return null;
    const rects = [...svg.querySelectorAll('g rect')].map(r => [+r.getAttribute('x'), +r.getAttribute('width')]);
    const runs = []; for (let i = 0; i < rects.length; i++) { runs.push(rects[i][1]); if (i + 1 < rects.length) runs.push(rects[i + 1][0] - rects[i][0] - rects[i][1]); }
    return { id: l.querySelector('.lb-co b').textContent, read: bcRuns(runs) };
  }));
  check('every label has a barcode of its own code', lbls.length === 3 && lbls.every(x => x && x.read === x.id), lbls);
  // the printed label as a picture: our reader finds the code in it
  const fromPic = await page.evaluate(async () => {
    const svg = document.querySelector('#prt .lbl .lb-bc svg').cloneNode(true); svg.setAttribute('width', 600); svg.setAttribute('height', 130);
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await img.decode(); BD = null; return bcFrom(img, 600, 130, 12);
  });
  check('the label barcode reads from a picture', fromPic === lbls[0].id, fromPic);
  await page.evaluate(() => { document.getElementById('prt').innerHTML = ''; });

  // 2. scanner device in the store's list opens the store's own order; a scan into the search box is taken back out
  await h.scanKeys('AF-1002');
  check('scanner opens the order', (await page.locator('.sheet .code').innerText()).includes('AF-1002'));
  check('order sheet shows its barcode', (await page.locator('.sheet .bcbox svg').count()) === 1);
  await page.click('.sheet button[aria-label="إغلاق"]');
  await page.click('#q'); await h.scanKeys('AF-1003');
  check('scan into the search box opens the order and leaves the box empty', (await page.locator('.sheet .code').innerText()).includes('AF-1003') && (await page.inputValue('#q')) === '', await page.inputValue('#q'));
  await page.click('.sheet button[aria-label="إغلاق"]');
  // a person typing slowly is not a scan
  await page.keyboard.type('AF-1001', { delay: 140 }); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  check('slow typing is not taken for a scan', (await page.locator('.sheet').count()) === 0);
  await h.logout();

  // 3. admin: scan modes
  await h.login('admin', 'admin123');
  await h.tab('الطلبات');
  await page.click('button:has-text("مسح الباركود")'); await page.waitForSelector('.sheet #scl', { state: 'attached' });
  check('scan sheet offers the four modes', (await page.locator('.scm .chp').count()) === 4);
  await page.click('.scm .chp:has-text("استلام في المخزن")');
  await h.scanKeys('AF-1001', true);   // Arabic keyboard layout on the PC
  check('Arabic keyboard layout: the scan still reads AF-1001 and receives it', (await h.byId('AF-1001')).status === 'pending', (await h.byId('AF-1001')).status);
  await h.scanKeys('AF-1002'); await h.scanKeys('AF-1002');
  check('scanning the same parcel twice says it is already in', (await page.locator('.scr').count()) === 3 && (await page.locator('.scr').first().innerText()).includes('في المخزن من قبل'));
  await page.fill('#scin', '1002'); await page.press('#scin', 'Enter'); await page.waitForTimeout(200);
  check('typing the code by hand works and says already in the warehouse', (await page.locator('.scr').first().innerText()).includes('في المخزن من قبل'));
  check('counter shows done and repeated', (await page.locator('.scn').innerText()).includes('تم 2') && (await page.locator('.scn').innerText()).includes('مكرر 2'), await page.locator('.scn').innerText());
  await page.fill('#scin', 'AF-9999'); await page.press('#scin', 'Enter'); await page.waitForTimeout(200);
  check('unknown code is refused', (await page.locator('.scr.k0').first().innerText()).includes('غير موجود'));
  await page.click('.scm .chp:has-text("تسليم لمندوب")');
  await page.selectOption('#scd', 'driver1');
  await h.scanKeys('AF-1001'); await h.scanKeys('AF-1003');
  let o1 = await h.byId('AF-1001'), o3 = await h.byId('AF-1003');
  check('hand to driver: pending parcel goes out with driver1', o1.status === 'out' && o1.driver === 'driver1');
  check('hand to driver: a request is accepted and assigned in one scan', o3.status === 'out' && o3.driver === 'driver1' && o3.log.some(e => e.s === 'accepted'));
  await page.selectOption('#scd', 'driver2'); await page.waitForTimeout(2600); await h.scanKeys('AF-1001');
  check('a parcel already with another driver is refused', (await h.byId('AF-1001')).driver === 'driver1' && (await page.locator('.scr').first().innerText()).includes('مع المندوب'));
  await page.click('.sheet button[aria-label="إغلاق"]');
  check('the list behind shows the new status', (await page.locator('.oc[data-oid="AF-1003"]').innerText()).includes('مع المندوب'));
  await h.logout();

  // 4. driver: fails AF-1003; scanning opens only his own parcels
  await h.login('driver1', '1234');
  await h.scanKeys('AF-1003');
  check('driver scan opens his parcel', (await page.locator('.sheet .code').innerText()).includes('AF-1003'));
  await page.click('.sheet button[aria-label="إغلاق"]');
  await page.evaluate(() => { const o = findO('AF-1003'); o.status = 'failed'; o.reason = 'الزبون لا يرد'; lg(o, { s: 'failed', r: o.reason }); save(); render(); });
  await h.scanKeys('AF-1002');
  check('driver cannot open a parcel that is not his', (await page.locator('.sheet').count()) === 0 && /غير موجود/.test(await h.toast()));
  await h.logout();

  // 5. admin receives the return by scanning a photo of its label
  await h.login('admin', 'admin123'); await h.tab('الطلبات');
  await page.click('.oc[data-oid="AF-1003"] .lnk'); await page.click('.sheet summary:has-text("باركود الطلب")');
  const shot = await page.locator('.sheet .bcbox').screenshot();
  await page.click('.sheet button[aria-label="إغلاق"]');
  await page.click('button:has-text("مسح الباركود")'); await page.click('.scm .chp:has-text("استلام راجع")');
  await page.setInputFiles('.sheet input[type=file]', { name: 'label.png', mimeType: 'image/png', buffer: shot });
  await page.waitForTimeout(1500);
  check('photo of the barcode: the return is received at the office', (await h.byId('AF-1003')).status === 'atoffice', (await h.byId('AF-1003')).status);
  await page.click('.sheet button[aria-label="إغلاق"]');

  // 6. live camera (fake camera playing a video of the barcode)
  let ffmpeg = true; try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch (e) { ffmpeg = false; }
  if (ffmpeg) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afcam-'));
    await page.click('.oc[data-oid="AF-1002"] .lnk'); await page.click('.sheet summary:has-text("باركود الطلب")');
    fs.writeFileSync(path.join(dir, 'bc.png'), await page.locator('.sheet .bcbox').screenshot());
    await page.click('.sheet button[aria-label="إغلاق"]');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-loop', '1', '-i', path.join(dir, 'bc.png'), '-t', '2', '-vf', 'scale=640:-2,pad=1280:720:(ow-iw)/2:(oh-ih)/2:white,format=yuv420p', '-r', '10', path.join(dir, 'cam.y4m')]);
    const state = await h.st();
    const cb = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + path.join(dir, 'cam.y4m')] });
    const c2 = await open(cb); const p2 = c2.page, h2 = H(p2);
    await p2.evaluate(s => localStorage.setItem('af_v1', JSON.stringify(s)), state); await p2.reload();
    await h2.login('admin', 'admin123'); await h2.tab('الطلبات');
    await p2.click('button:has-text("مسح الباركود")'); await p2.click('#scb');
    await p2.waitForSelector('.sheet .code', { timeout: 8000 }).catch(() => {});
    const opened = (await p2.locator('.sheet .code').count()) ? await p2.locator('.sheet .code').innerText() : '';
    check('live camera reads the barcode and opens the order', opened.includes('AF-1002'), opened);
    check('camera is switched off once the scan sheet closes', await p2.evaluate(() => SC.st === null));
    await cb.close(); fs.rmSync(dir, { recursive: true, force: true });
  } else console.log('SKIP live camera (no ffmpeg)');

  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); console.log('BARCODE FAILED'); process.exit(1); }
  console.log('BARCODE PASSED'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
