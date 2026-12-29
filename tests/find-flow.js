// The admin searches every month by code, customer name or phone, without spending the free daily reads.
// Usage: node tests/find-flow.js index.html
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
const M = (i, m, x) => O(i, Object.assign({}, DEL, { ar: m, dp: 1, sp: 1, ts: Date.parse(m + '-10') }, x)), A = (l, n) => ({ k: l + '-1', t: Date.parse(l + '-28'), label: l, date: '28', total: n, delivered: n, returned: 0, cancelled: 0, cod: 0, fees: 0, comm: 0, drv: 0, bz: {}, dp: {} });
(async () => {
  const b = await chromium.launch(), jobs = [], job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));
  const mk = () => { const s = seed([O(901, { cust: 'أحمد الفيتوري', phone: '0925554433' }), M(101, '2026-10', { cust: 'احمد سالم الفيتورى' }), M(102, '2026-10', { cust: 'مريم', phone: '0925554433' }), M(103, '2026-10', { cust: 'علي', phone: '+218925554433' }),
    M(51, '2026-09', { cust: 'فاطمة <b>x', phone: '092 555 44 33' }), M(52, '2026-09', { cust: 'هدى' }), M(21, '2026-08', { cust: 'أحمد القديم' })]); [A('2026-10', 3), A('2026-09', 2), A('2026-08', 1)].forEach(a => { s.docs['archive/' + a.k] = a; }); return s; };
  const arch = async s => { const p = await open(b, s, 'admin'); await p.click('nav.nav button:has-text("الأرشيف")'); await p.waitForTimeout(250); return p; };
  const find = async (p, v) => { await p.fill('#ofc', v); await p.press('#ofc', 'Enter'); await p.waitForTimeout(350); };
  const ids = p => p.locator('#ofr .oc').evaluateAll(a => a.map(e => e.dataset.oid.slice(3)).join());
  const reads = p => p.evaluate(() => Object.keys(__fake.reads).reduce((n, k) => n + (/^(ar=2|phone=0925554433,925554433,)/.test(k) ? __fake.reads[k] : 0), 0));
  job(async () => {
    const p = await arch(mk()); let r = await reads(p); await find(p, '0925554433');
    check('F1 a phone finds this month and the closed ones, however the country code was written', await ids(p) === '901,102,103', await ids(p)); check('F2 and reads only that customer', await reads(p) - r === 3, await reads(p) - r);
    await p.click('#ofm'); await p.waitForTimeout(400); check('F3 the rest of the months find a number typed with spaces', await ids(p) === '901,102,103,51', await ids(p)); check('F4 nothing left to search', await p.locator('#ofm').count() === 0);
    r = await reads(p); await find(p, 'فيتوري احمد'); check('F5 a name, in any word order and with any hamza', await ids(p) === '901,101', await ids(p)); check('F6 months already loaded cost nothing', await reads(p) === r, await p.evaluate(() => [__fake.reads, __fake.writes]));
    await find(p, '٠٩٢٥٥٥'); check('F7 part of a number, in Arabic digits', await ids(p) === '901,102,103,51', await ids(p));
    await find(p, 'فاطمة'); const t = await p.locator('#ofr').innerText(); check('F8 the month is shown and the name is plain text', t.includes('شهر مغلق: سبتمبر 2026') && t.includes('<b>x'), t);
    await p.click('#ofr .oc'); await p.waitForSelector('.sheet .tl'); check('F9 a closed order opens read only', (await p.locator('.sheet').innerText()).includes('للاطلاع فقط')); await p.evaluate(() => closeSheet()); await p.waitForTimeout(300);
    await find(p, 'أحمد الفيتوري'); await p.click('#ofr .oc[data-oid="AF-901"]'); await p.waitForSelector('.sheet'); check('F10 an open order opens with its buttons', !(await p.locator('.sheet').innerText()).includes('للاطلاع فقط')); await p.evaluate(() => closeSheet()); await p.waitForTimeout(300);
    await find(p, '99999'); check('F11 an unknown code says so', (await p.locator('#ofr').innerText()).includes('لا توجد طلبات مطابقة'));
    await find(p, '102'); await p.waitForSelector('.sheet .tl'); check('F12 a code opens its order at once', (await p.locator('.sheet').innerText()).includes('AF-102')); await p.evaluate(() => closeSheet()); await p.waitForTimeout(300);
    await find(p, 'زبون غير موجود'); check('F13 nothing found says so', (await p.locator('#ofr').innerText()).includes('لا توجد طلبات مطابقة'));
    const w = await p.evaluate(() => __fake.writes.filter(x => /orders\/AF-(1|5|2)/.test(x)).length); check('F14 searching changes nothing', w === 0 && await p.evaluate(() => S.orders.every(o => !o.ar || o.ar === 'd')) && !p.errs.length, [p.errs, await p.evaluate(() => __fake.writes)]);
    await p.evaluate(() => { OMO = {}; }); r = await reads(p); await find(p, 'القديم'); check('F15 a complete copy on the device is used instead of the server', await ids(p) === '21' && await reads(p) === r, [await ids(p), await reads(p) - r]);
  });
  job(async () => {
    const p = await arch(mk()); await p.evaluate(() => { OFC = 4; }); await find(p, 'أحمد');
    check('F16 the search waits before it spends the daily reads', await ids(p) === '901,101' && (await p.locator('#ofr').innerText()).includes('توقف البحث قبل سبتمبر 2026'), await p.locator('#ofr').innerText());
    await p.click('#ofm'); await p.waitForTimeout(400); check('F17 and a tap goes on to the older months', await ids(p) === '901,101,21', await ids(p));
    await p.evaluate(() => { OFT = 'نص'; render(); }); check('F18 a refresh keeps what is typed', await p.inputValue('#ofc') === 'نص' && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !p.errs.length, p.errs);
  });
  await Promise.all(jobs); await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL FIND CHECKS PASSED'); process.exit(bad ? 1 : 0);
})();
