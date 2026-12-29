// The customer record: a store that types a phone sees how many orders it received and how many it did not, and nothing about whose they were.
// Usage: node tests/record-flow.js index.html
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
const F = (i, ph, st, why, x) => O(i, Object.assign({}, DEL, { phone: ph, status: st, reason: why || '', comm: 4, drv: 11 }, x));
const NO = 'رفض الاستلام', ANS = 'الزبون لا يرد', ADR = 'العنوان غير صحيح';
const type = async (p, sel, v) => { if (!await p.locator(sel).count()) await p.evaluate(() => tab('new')); await p.fill(sel, ''); await p.fill(sel, v); await p.waitForTimeout(120); return p.evaluate(() => { const e = document.querySelector('#rep .crec'); return e ? e.className + ' ' + e.innerText.replace(/\s+/g, ' ') : ''; }); };

(async () => {
  const b = await chromium.launch(), jobs = [];
  const job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));
  const list = () => [F(1, '0911111111', 'delivered'), F(2, '+218911111111', 'delivered', '', { store: 'store2' }), F(3, '091-111 1111', 'delivered'), // one person, three spellings, two stores
    F(4, '0922222222', 'returned', NO), F(5, '0922222222', 'returned', ANS, { store: 'store2' }), F(6, '0922222222', 'delivered'), F(7, '0922222222', 'atoffice', NO),
    F(8, '0933333333', 'returned', ADR), O(9, { phone: '0944444444', status: 'cancelled' }), O(10, { phone: '0922222222', status: 'request' })];
  job(async () => {
    const p = await open(b, seed(list()), 'admin'); await p.waitForTimeout(3600); let d = await raw(p);
    check('R1 every spelling of a phone is one customer', JSON.stringify(d['cust/911111111']) === '{"d":3,"r":0}', d['cust/911111111']);
    check('R2 refusals and no answers count, of every store', JSON.stringify(d['cust/922222222']) === '{"d":1,"r":3}', d['cust/922222222']);
    check('R3 a wrong address or a cancelled order is not held against anybody', !d['cust/933333333'] && !d['cust/944444444']);
    const n = await p.evaluate(() => window.__fake.writes.length); await p.waitForTimeout(3200); check('R4 it settles, no endless writing', await p.evaluate(() => window.__fake.writes.length) === n);
    await p.evaluate(() => { const o = findO('AF-7'); o.status = 'pending'; o.reason = ''; o.driver = ''; save(); }); await p.waitForTimeout(3000); d = await raw(p);
    check('R5 a parcel that is sent again is taken out of the count', JSON.stringify(d['cust/922222222']) === '{"d":1,"r":2}' && d['orders/AF-7'].cs === '', d['cust/922222222']);
    await p.evaluate(() => showOrder('AF-10')); await p.waitForTimeout(200); const a = await p.locator('#rep').innerText();
    check('R6 the admin sees the same numbers, and the last reason', /استلم 1 من 3/.test(a) && a.includes('آخر سبب'), a); check('R7 no errors', !p.errs.length, p.errs);
    const s = await open(b, carry(d), 'store1');
    const w = await type(s, '#cp', '0922222222'), g = await type(s, '#cp', '0911111111'), nw = await type(s, '#cp', '0955555555'), half = await type(s, '#cp', '09555');
    check('R8 a store is warned of a risky phone', /crec no/.test(w) && /استلم 1 من 3 طلبات/.test(w), w); check('R9 and reassured by a good one', /crec ok/.test(g) && /استلم 3 من 3/.test(g), g);
    check('R10 a new phone is only new; half a phone shows nothing', /رقم جديد/.test(nw) && half === '', [nw, half]);
    check('R11 Arabic digits work', /crec no/.test(await type(s, '#cp', '٠٩٢٢٢٢٢٢٢٢')));
    const x = await s.evaluate(async () => [Object.keys((await DB.doc('cust/922222222').get()).data()).join(), await DB.collection('cust').get().then(() => 'LIST', e => e.code), await DB.doc('cust/922222222').set({ d: 9, r: 0 }).then(() => 'WROTE', e => e.code)]);
    check('R12 a store reads two numbers, cannot list or change them', x.join('|') === 'd,r|permission-denied|permission-denied', x); check('R13 no errors', !s.errs.length, s.errs);
    const v = await open(b, carry(d), 'driver1'); check('R14 a driver cannot read it', await v.evaluate(() => DB.doc('cust/922222222').get().then(() => 'READ', e => e.code)) === 'permission-denied');
  });
  job(async () => { // the closed months, once
    const p = await open(b, seed([F(1, '0911111111', 'returned', NO, { ar: '2026-10' }), F(2, '0911111111', 'delivered', '', { ar: '2026-11' })]), 'admin');
    await p.waitForTimeout(3000); check('R15 closed months wait for the button', !(await raw(p))['cust/911111111']);
    await p.evaluate(() => { tab('users'); csAll(); }); await p.click('#ay'); await p.waitForTimeout(400);
    check('R16 the button adds them and disappears', JSON.stringify((await raw(p))['cust/911111111']) === '{"d":1,"r":1}' && !(await p.locator('main').innerText()).includes('إضافة الطلبات القديمة') && !p.errs.length, p.errs);
  });
  job(async () => { // before the new rules are published
    const p = await open(b, seed(list(), { noCust: true }), 'admin'); await p.waitForTimeout(3600); const d = await raw(p);
    check('R17 old rules: nothing is written, nobody is disturbed', !d['orders/AF-1'].cs && !p.errs.length && !(await p.locator('.toast').count()), p.errs);
    const s = await open(b, Object.assign(carry(d), { noCust: true }), 'store1'); check('R18 the store form works without it', (await type(s, '#cp', '0922222222')) === '' && !s.errs.length, s.errs);
  });
  await Promise.all(jobs); await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL RECORD CHECKS PASSED'); process.exit(bad ? 1 : 0);
})();
