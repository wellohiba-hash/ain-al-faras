// The store sends its customer a link; the answer reaches the store, the office and the driver. The page itself is checked here without a server.
// Usage: node tests/confirm-flow.js index.html
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const APP = path.resolve(process.argv[2]);
const FAKE = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
const D = 'ain-al-faras.firebaseapp.com', now = Date.now(), period = new Date(now).toISOString().slice(0, 7), KEY = 'ab'.repeat(32);
let bad = 0;
const check = (n, c, x) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c || x === undefined ? '' : ' :: ' + JSON.stringify(x))); };
const O = (i, x) => Object.assign({ id: 'AF-' + i, store: 'store1', cust: 'زبون ' + i, phone: '0912345678', addr: 'طرابلس', map: '', note: '', zone: 'center', zname: 'وسط البلاد', cod: 100, fee: 15, comm: null, drv: null, status: 'pending', driver: '', ar: '', ts: now - i, log: [{ s: 'created', t: now - i }] }, x);
const OUT = { status: 'out', driver: 'driver1', log: [{ s: 'created', t: now }, { s: 'assigned', d: 'driver1', t: now }] };
const DEL = { status: 'delivered', driver: 'driver1', log: OUT.log.concat({ s: 'delivered', t: now }) };
function seed(orders, over) {
  const docs = { 'logins/admin': { v: 1 }, 'logins/store1': { v: 1 }, 'logins/driver1': { v: 1 }, 'logins/hassan': { v: 1 }, 'logins/driver2': { v: 1 },
    'users/admin': { name: 'المدير', role: 'admin', uid: 'uA' }, 'users/store1': { name: 'النور', role: 'store', uid: 'uS', ph: '0911000001' }, 'users/driver1': { name: 'أحمد', role: 'driver', uid: 'uD', ph: '0921000003' },
    'users/driver2': { name: 'خالد', role: 'driver', uid: 'uD2', ph: '0921000004' }, 'users/hassan': { name: 'حسن', role: 'staff', uid: 'uH', ph: '' },
    'meta/config': { zones: [{ id: 'center', name: 'وسط البلاد', fee: 15, fixed: 1 }, { id: 'sub', name: 'ضواحي طرابلس', fee: 25, fixed: 1 }], fees: { center: 15, sub: 25 }, period, closedFor: '', bk: now, bka: now, live: 1, zv: 99 },
    'meta/oc': { m: { center: 4 } }, 'meta/counter': { next: 1500 } };
  orders.forEach(o => { docs['orders/' + o.id] = o; });
  return Object.assign({ docs, accounts: [['admin', 'uA'], ['store1', 'uS'], ['driver1', 'uD'], ['driver2', 'uD2'], ['hassan', 'uH']].map(a => ({ email: a[0] + '.1@' + D, uid: a[1], pw: 'pass1234' })) }, over);
}
async function open(b, s, u) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' }), p = await ctx.newPage(); p.errs = [];
  await ctx.addInitScript('window.__SEED = ' + JSON.stringify(s) + ';\n' + FAKE);
  p.on('pageerror', e => p.errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.route(/^https?:/, r => /firebasejs/.test(r.request().url()) ? r.fulfill({ contentType: 'application/javascript', body: '' }) : r.abort());
  await p.goto('file://' + APP); await p.waitForSelector('.lform'); await p.fill('#lu', u); await p.fill('#lp', 'pass1234'); await p.click('.lform button[type=submit]');
  await p.waitForSelector('main.in', { timeout: 8000 }); await p.waitForTimeout(200); return p;
}
const raw = p => p.evaluate(() => JSON.parse(JSON.stringify(window.__fake.DBS)));
const carry = d => { const s = seed([]); s.docs = d; return s; };
const K = 'A1b2C3d4E5f6G7h8J9k0', CF = x => Object.assign({ k: K, a: 'ok', w: 'غداً صباحاً', n: '', c: 1, t: now }, x);
(async () => {
  const b = await chromium.launch(), jobs = [], job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));
  const list = () => [O(1), O(2, { ck: K, cf: CF({ n: 'قرب <b>المسجد', la: 32.88, lo: 13.19 }) }), O(3, { ck: K, cf: CF({ a: 'no', n: 'اشتريت غيره' }) }), O(4, Object.assign({}, OUT, { ck: K, cf: CF({ la: 32.88, lo: 13.19 }) })),
    O(5, { status: 'failed', driver: 'driver1', reason: 'الزبون لا يرد', ck: K, cf: CF({ t: now - 9e5 }), log: OUT.log.concat({ s: 'failed', t: now }) }), O(6, Object.assign({}, DEL, { ck: K, cf: CF() })), O(7, { ck: K })];
  job(async () => {
    const s = await open(b, seed(list()), 'store1'); await s.evaluate(() => { window.__w = []; window.open = u => { __w.push(u); return null; }; showOrder('AF-1'); });
    await s.click('.sheet .ckb'); await s.waitForTimeout(150); let d = await raw(s); const o = d['orders/AF-1'], u = (await s.evaluate(() => __w[0])) || '', m = decodeURIComponent(u.split('text=')[1] || ''), url = (/(\S+c\.html#\S+)/.exec(m) || [])[1] || '';
    check('L1 the store opens WhatsApp to its customer with the link', u.startsWith('https://wa.me/218912345678?') && url.includes('#1.' + o.ck + '.') && /^[A-Za-z0-9]{20}$/.test(o.ck), [u, o.ck]);
    check('L2 only the secret code is written', JSON.stringify(Object.assign({}, o, { ck: undefined })) === JSON.stringify(O(1)), o);
    await s.evaluate(() => ckSend('AF-1')); check('L3 sending again keeps the same link', (await s.evaluate(() => __w[1])) === u);
    const c = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(), er = [], sent = []; c.on('pageerror', e => er.push(e.message));
    await c.route(/^https?:/, r => { if (/firestore/.test(r.request().url())) { sent.push(JSON.parse(r.request().postData())); return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }); } return r.abort(); });
    await c.goto(url); const t = await c.innerText('main'); check('L4 the customer sees the store and the amount, and no phone or address', t.includes('النور') && t.includes('100 د.ل') && !/0912345678|طرابلس/.test(t), t);
    check('L5 and the page asks the database for nothing', sent.length === 0);
    await c.click('.w:last-child'); await c.click('#ok'); await c.waitForSelector('.c.ok'); const w = sent[0].writes[0];
    check('L6 it writes the answer and nothing else', sent.length === 1 && sent[0].writes.length === 1 && w.update.name.endsWith('/orders/AF-1') && w.updateMask.fieldPaths.join() === 'cf' && w.update.fields.cf.mapValue.fields.k.stringValue === o.ck && !er.length, [sent, er]);
    for (const [w2, sc] of [[320, 'light'], [390, 'dark']]) { const q = await (await b.newContext({ viewport: { width: w2, height: 700 }, colorScheme: sc })).newPage(); await q.route(/^https?:/, r => r.abort()); await q.goto(url); check('L7 no sideways scrolling at ' + w2, await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
    await s.evaluate(() => { T = 'mine'; render(); }); const x = await s.innerText('main'); check('L8 the store reads the answers', x.includes('أكّد الزبون: غداً صباحاً، قرب <b>المسجد. أرسل موقعه.') && x.includes('الزبون لا يريد الطلب: اشتريت غيره') && x.includes('بانتظار تأكيد الزبون'), x.slice(0, 1500));
    check('L9 an answer from before a failed delivery does not count', await s.evaluate(() => !cfOf(findO('AF-5')) && ckMay(findO('AF-5')) && !ckMay(findO('AF-6')) && !ckMay(findO('AF-2'))));
    await s.evaluate(() => { NSEEN = {}; S.orders.forEach(o => { NSEEN[o.id] = o.status + '|' + (o.driver || ''); }); NLOG = []; const o = findO('AF-1'); o.cf = { k: o.ck, a: 'no', w: '', n: '', c: 1, t: Date.now() }; ['AF-2', 'AF-3', 'AF-4', 'AF-5'].forEach(i => { const c = cfOf(findO(i)); if (c) NSEEN['c:' + i] = c.a + c.t; }); notifyCheck(); });
    check('L10 the store is notified once', await s.evaluate(() => { notifyCheck(); return NLOG.join(); }) === 'الزبون لا يريد الطلب AF-1' && !s.errs.length, [await s.evaluate(() => NLOG), s.errs]);
  });
  job(async () => {
    const a = await open(b, seed(list()), 'admin'); const t = await a.locator('.rqs').innerText(); check('L11 the office sees who does not want the order', t.includes('زبائن لا يريدون الطلب (1)') && t.includes('AF-3'), t);
    await a.evaluate(() => { const o = findO('AF-2'); o.note = 'x'; save(); }); await a.waitForTimeout(200); const o = (await raw(a))['orders/AF-2']; check('L12 an admin save keeps the answer', o.note === 'x' && o.cf.a === 'ok' && o.ck === K && !a.errs.length, [o, a.errs]);
    const v = await open(b, seed(list()), 'driver1'); const h = await v.locator('main').innerHTML(); check('L13 the driver gets the time and the exact place on the map button', h.includes('أكّد الزبون:') && h.includes('query=32.88,13.19') && !(await v.locator('.ckb').count()) && !v.errs.length, v.errs);
    const f = await open(b, seed(list()), 'hassan'); check('L14 the employee sees it too', (await f.locator('.rqs').innerText()).includes('AF-3') && !f.errs.length, f.errs);
  });
  job(async () => { const s = await open(b, seed(list(), { noR2: true }), 'store1'); await s.evaluate(() => { T = 'mine'; render(); }); check('L15 before the new rules there is no link button, and the rescue still works', !(await s.locator('.ckb').count()) && await s.locator('.rqs').count() === 1 && !s.errs.length, s.errs); });
  await Promise.all(jobs); await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL CONFIRM CHECKS PASSED'); process.exit(bad ? 1 : 0);
})();
