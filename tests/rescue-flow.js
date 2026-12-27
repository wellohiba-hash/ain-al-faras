// Delivery failed: the store decides, the office carries it out in one tap, the driver sees it.
// Usage: node tests/rescue-flow.js index.html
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
const yes = async p => { await p.waitForSelector('#ay'); await p.click('#ay'); await p.waitForTimeout(200); };
const X = (i, x) => O(i, Object.assign({}, OUT, { status: 'failed', reason: 'الزبون لا يرد', comm: 4, drv: 11, log: OUT.log.concat({ s: 'failed', t: now - 5000 + i }) }, x));
(async () => {
  const b = await chromium.launch(), jobs = [];
  const job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));
  const list = () => [X(1), X(2), X(3), X(4), X(5, { status: 'atoffice' }), O(6, OUT), X(7, { store: 'store2' })];
  const send = async (p, id, k, f) => { await p.evaluate(i => rqSheet(i), id); await p.click('.sheet [data-k="' + k + '"]'); for (const s in f || {}) await p.fill(s, f[s]); await p.click('#rqgo'); await p.waitForTimeout(150); };
  job(async () => {
    const s = await open(b, seed(list()), 'store1');
    check('Q1 the store is asked about its own failed parcels', (await s.locator('.rqs h2').innerText()).includes('(5)'), await s.locator('main').innerText());
    await send(s, 'AF-1', 'again', { '#rqn': 'غداً بعد العصر' }); await send(s, 'AF-2', 'less', { '#rqv': '150' });
    check('Q2 a higher amount is refused', await s.locator('#rqgo').count() === 1); await s.fill('#rqv', '80'); await s.click('#rqgo'); await s.waitForTimeout(150);
    await send(s, 'AF-3', 'addr', { '#rqp': '0917778899', '#rqn': 'جنزور <b>قرب المدرسة' }); await send(s, 'AF-4', 'back'); await send(s, 'AF-5', 'again');
    let d = await raw(s); check('Q3 the decision is saved and no amount or address moved', ['again', 'less', 'addr', 'back', 'again'].every((a, i) => d['orders/AF-' + (i + 1)].rq.a === a) && d['orders/AF-2'].cod === 100 && d['orders/AF-3'].phone === '0912345678' && d['orders/AF-1'].log.length === 4, d['orders/AF-2']);
    check('Q4 nothing left to ask, no errors', await s.locator('.rqs').count() === 0 && !s.errs.length, s.errs);
    const dr = await open(b, carry(d), 'driver1'); check('Q5 the driver sees it on the parcel in his hands', (await dr.locator('main').innerText()).includes('غداً بعد العصر'));
    const h = await open(b, carry(d), 'hassan'); const ht = await h.locator('.rqs').innerText(); check('Q6 the employee can resend; money and addresses wait for the admin', (ht.match(/يحتاج المدير/g) || []).length === 2, ht);
    await h.evaluate(() => rqDo('AF-2')); check('Q7 and cannot force them', await h.locator('#ay').count() === 0 && (await raw(h))['orders/AF-2'].status === 'failed');
    await h.evaluate(() => rqDo('AF-1')); await yes(h); d = await raw(h); check('Q8 one tap: back with the same driver', d['orders/AF-1'].status === 'out' && d['orders/AF-1'].driver === 'driver1' && !h.errs.length, [d['orders/AF-1'], h.errs]);
    const a = await open(b, carry(d), 'admin'); check('Q9 text from a store is never markup', await a.locator('.rqs b b').count() === 0 && (await a.locator('.rqs').innerText()).includes('<b>'));
    for (const i of [2, 3, 5]) { await a.evaluate(i => rqDo('AF-' + i), i); await yes(a); } await a.evaluate(() => rqDo('AF-4')); await yes(a); d = await raw(a);
    check('Q10 the admin applies the amount', d['orders/AF-2'].cod === 80 && d['orders/AF-2'].fee === 15 && d['orders/AF-2'].status === 'out', d['orders/AF-2']);
    check('Q11 the phone and address', d['orders/AF-3'].phone === '0917778899' && d['orders/AF-3'].addr.startsWith('جنزور') && d['orders/AF-3'].status === 'out');
    check('Q12 back means the office receives it; a parcel in the office goes to the warehouse', d['orders/AF-4'].status === 'atoffice' && d['orders/AF-5'].status === 'pending' && d['orders/AF-5'].driver === '');
    check('Q13 no errors', !a.errs.length, a.errs);
    const v = await open(b, carry(d), 'driver1'); check('Q14 the driver sees the decision on his task', (await v.locator('main').innerText()).includes('قرار المتجر: أعد المحاولة، غداً بعد العصر'));
    await v.evaluate(() => { failSheet('AF-1'); FR = REASONS[1]; doFail('AF-1'); }); await v.waitForTimeout(150); d = await raw(v);
    const s2 = await open(b, carry(d), 'store1'); check('Q15 a second failure asks again, the old decision does not count', await s2.evaluate(() => rqAsk(findO('AF-1'))));
  });
  job(async () => { // told at the moment it fails
    const s = await open(b, seed(list()), 'store1'); await s.evaluate(() => { NSEEN = {}; S.orders.forEach(o => { NSEEN[o.id] = o.status + '|' + (o.driver || ''); }); const o = findO('AF-6'); o.status = 'failed'; o.reason = 'رفض الاستلام'; notifyCheck(); });
    check('Q16 the store is notified when a delivery fails', (await s.evaluate(() => NLOG.join())).includes('لم يُسلَّم طلبك AF-6'));
  });
  job(async () => { // «سبب آخر» is typed, for a failure and for cancelling
    const chip = (p, n) => p.click('.sheet .chp:has-text("' + n + '")');
    const v = await open(b, seed(list()), 'driver1'); await v.evaluate(() => failSheet('AF-6'));
    await chip(v, 'سبب آخر'); check('Q18 another reason must be written', await v.locator('#why').isVisible() && await v.locator('#fy').isDisabled());
    await v.fill('#why', '   '); check('Q19 spaces are not a reason', await v.locator('#fy').isDisabled());
    await chip(v, 'رفض الاستلام'); check('Q20 a ready reason needs no text', !(await v.locator('#why').isVisible()) && await v.locator('#fy').isEnabled());
    await chip(v, 'سبب آخر'); await v.fill('#why', 'المقاس <b>غير مناسب'); await v.click('#fy'); await v.waitForTimeout(150); const d = await raw(v), o = d['orders/AF-6'];
    check('Q21 the typed reason is saved on the order and in its steps', o.status === 'failed' && o.reason === 'المقاس <b>غير مناسب' && o.log[o.log.length - 1].r === o.reason && !v.errs.length, [o, v.errs]);
    const s = await open(b, carry(d), 'store1'); await s.evaluate(() => showOrder('AF-6')); check('Q22 the store reads it as plain text', (await s.locator('.sheet .why').innerText()).includes('المقاس <b>غير مناسب'));
    const a = await open(b, carry(d), 'admin'); await a.evaluate(() => cancelSheet('AF-1')); await chip(a, 'سبب آخر'); check('Q23 cancelling asks too', await a.locator('#cy').isDisabled()); await a.fill('#why', 'المتجر أغلق'); await a.click('#cy'); await a.waitForTimeout(150);
    const c = (await raw(a))['orders/AF-1']; check('Q24 and saves it', c.status === 'cancelled' && c.cr === 'المتجر أغلق' && !a.errs.length, [c, a.errs]);
  });
  job(async () => { const s = await open(b, seed(list(), { noCust: true }), 'store1'); check('Q17 before the new rules nothing is offered', await s.locator('.rqs').count() === 0 && !s.errs.length, s.errs); });
  await Promise.all(jobs); await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL RESCUE CHECKS PASSED'); process.exit(bad ? 1 : 0);
})();
