// Appointments (another day), call attempts and the messages on an order.
// Usage: node tests/chat-flow.js index.html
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
const AT = now - 60000, G = (i, x) => O(i, Object.assign({}, OUT, { comm: 4, drv: 11, dnm: 'أحمد', dph: '0911000003', ts: AT, log: [{ s: 'created', t: AT }, { s: 'assigned', d: 'driver1', t: AT }] }, x));
const day = n => { const d = new Date(now + n * 864e5), q = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + q(d.getMonth() + 1) + '-' + q(d.getDate()); };
const OLD = now - 5 * 864e5, L = (i, x) => G(i, Object.assign({ ts: OLD, log: [{ s: 'created', t: OLD }, { s: 'assigned', d: 'driver1', t: OLD }] }, x));
(async () => {
  const b = await chromium.launch(), jobs = [];
  const job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));
  const say = async (p, id, x) => { await p.evaluate(i => chSheet(i), id); await p.fill('#chx', x); await p.click('.chs .btn'); await p.waitForTimeout(200); };
  // another day
  job(async () => {
    const d = await open(b, seed([G(1), G(2), L(3), L(4, { pp: { d: day(-1), h: '', t: 1, f: OLD } }), G(5, { pp: { d: day(0), h: 'مساءً', t: 1, f: AT } }), G(6, { pp: { d: day(2), h: '', t: 1, f: 5 } })]), 'driver1');
    check('P1 today\'s appointment comes first', (await d.locator('.tk:not(.tkm)').innerText()).includes('AF-5') && (await d.locator('.pps').first().innerText()).includes('اليوم مساءً'));
    check('P2 an appointment of an earlier trip does not count', !(await d.locator('.ppd').count()) && (await d.locator('.hero.day .hn').innerText()).includes('6'));
    await d.evaluate(() => tkOpen('AF-3')); await d.click('.tk button:has-text("تأجيل لموعد")'); check('P3 a day must be chosen', await d.locator('#ppy').isDisabled());
    await d.click('.sheet [data-d="' + day(1) + '"]'); await d.click('.sheet [data-h="صباحاً"]'); await d.click('#ppy'); await d.waitForTimeout(250);
    let r = await raw(d), o = r['orders/AF-3']; check('P4 saved, the parcel stays with him and no amount moves', o.pp.d === day(1) && o.pp.h === 'صباحاً' && o.status === 'out' && o.cod === 100 && o.log.slice(-1)[0].s === 'pp', o);
    check('P5 it moved to its own list and out of the count', (await d.locator('.ppd').innerText()).includes('غداً صباحاً') && (await d.locator('.hero.day .hn').innerText()).includes('5'));
    check('P6 not late while it waits, late when its day has passed', await d.evaluate(() => !isLate(findO('AF-3')) && isLate(findO('AF-4'))));
    await d.click('.ppd .tkm button'); check('P7 it opens from there', (await d.locator('.tk:not(.tkm)').innerText()).includes('AF-3'));
    await d.click('button:has-text("إلغاء الموعد")'); await d.waitForTimeout(200); check('P8 and can be cleared', !('pp' in (await raw(d))['orders/AF-3']) && !(await d.locator('.ppd').count()));
    await d.evaluate(() => failSheet('AF-1')); await d.click('.sheet button:has-text("أجّله لموعد")'); await d.click('.sheet [data-d="' + day(2) + '"]'); await d.click('#ppy'); await d.waitForTimeout(200); r = await raw(d);
    check('P9 offered in place of a failure', r['orders/AF-1'].status === 'out' && r['orders/AF-1'].pp.d === day(2) && !d.errs.length, d.errs);
    const s = await open(b, carry(r), 'store1'); check('P10 the store sees the day', (await s.locator('[data-oid="AF-1"]').innerText()).includes('موعد التسليم') && !s.errs.length, s.errs);
    const a = await open(b, carry(r), 'admin'); await a.evaluate(() => { F = 'late'; render(); }); check('P11 the office sees only the really late', await a.locator('#ol .oc').count() === 2, await a.locator('#ol').innerText()); await a.evaluate(() => showOrder('AF-1')); check('P12 and the day in the order', (await a.locator('.sheet').innerText()).includes('تأجّل التسليم إلى') && !a.errs.length, a.errs);
    await d.evaluate(() => podSheet('AF-1')); await d.click('#podok'); await d.waitForTimeout(200); check('P13 delivered before its day', (await raw(d))['orders/AF-1'].status === 'delivered' && !(await d.locator('.ppd').count()));
  });
  // calls
  job(async () => {
    const d = await open(b, seed([G(1, { ph2: '0922222222' }), G(2)]), 'driver1'); await d.evaluate(() => document.addEventListener('click', e => { if (e.target.closest('a')) e.preventDefault(); }));
    const press = async s => { await d.click(s); await d.waitForTimeout(150); };
    await press('.tk:not(.tkm) .acts a >> nth=0'); await press('.tk:not(.tkm) .acts a >> nth=0'); await press('.tk:not(.tkm) .acts a >> nth=1'); await press('.tkm a');
    let r = await raw(d); const calls = i => r['orders/AF-' + i].log.filter(e => e.s === 'call').map(e => e.k).join();
    check('C1 a call and a WhatsApp are written once each, not twice in two minutes', calls(1) === 'c,w' && calls(2) === 'c', [calls(1), calls(2)]);
    check('C2 the driver sees his attempts', (await d.locator('.tk:not(.tkm) .cll').innerText()).includes('مرتين'));
    await d.evaluate(() => failSheet('AF-1')); check('C3 the failure sheet states them', (await d.locator('.sheet').innerText()).includes('مرتين')); await d.click('.sheet .chp'); await d.click('#fy'); await d.waitForTimeout(200); r = await raw(d);
    const s = await open(b, carry(Object.assign(r, { 'orders/AF-7': Object.assign({}, r['orders/AF-2'], { id: 'AF-7', status: 'failed', reason: 'الزبون لا يرد', log: [{ s: 'created', t: AT }, { s: 'assigned', d: 'driver1', t: AT }, { s: 'failed', t: now }] }) })), 'store1');
    check('C4 the store sees the attempts beside the failure', (await s.locator('[data-oid="AF-1"] .cll').innerText()).includes('مرتين') && (await s.locator('[data-oid="AF-7"] .cll').innerText()).includes('لم يُسجَّل'));
    await s.evaluate(() => showOrder('AF-1')); check('C5 and in the steps', (await s.locator('.sheet .tl').innerText()).includes('واتساب') && !s.errs.length && !d.errs.length, [s.errs, d.errs]);
    check('C6 a store pressing call writes nothing', await s.evaluate(() => { const n = findO('AF-1').log.length; called('AF-1', 'c'); return findO('AF-1').log.length === n; }));
  });
  // messages
  job(async () => {
    let s = await open(b, seed([G(1), G(2)]), 'store1'); await say(s, 'AF-1', 'أين <b>الطلب؟'); await s.fill('#chx', '   '); await s.click('.chs .btn');
    let r = await raw(s); check('M1 the store writes, empty is refused', r['orders/AF-1'].ms.length === 1 && r['orders/AF-1'].ms[0].r === 'store' && !s.errs.length, s.errs);
    const d = await open(b, carry(r), 'driver1'); const card = await d.locator('.mcard').innerText(); check('M2 the driver sees it first', card.includes('(1)') && card.includes('<b>الطلب'), card);
    await d.click('.mcard .mrow'); await d.click('.sheet .chp >> nth=0'); check('M3 a ready answer fills the box', await d.inputValue('#chx') === 'وصلت إلى العنوان'); await d.press('#chx', 'Enter'); await d.waitForTimeout(200);
    r = await raw(d); check('M4 answered; both kept in order', r['orders/AF-1'].ms.map(m => m.r).join() === 'store,driver' && await d.locator('.chm .mine').count() === 1);
    // a message that arrives while the sheet is open shows without closing it, and keeps the typed text
    await d.fill('#chx', 'نص لم يُرسل'); await d.evaluate(() => { const o = findO('AF-1'); o.ms = o.ms.concat([{ u: 'store1', r: 'store', x: 'تمام شكراً', t: Date.now() + 5 }]); sync(); }); check('M5 live while open', (await d.locator('.chm').innerText()).includes('تمام شكراً') && await d.inputValue('#chx') === 'نص لم يُرسل');
    await d.evaluate(() => { closeSheet(); render(); }); check('M6 read messages leave the card', !(await d.locator('.mcard').count()) && !d.errs.length, d.errs);
    const h = await open(b, carry(r), 'hassan'); await say(h, 'AF-1', 'سنتابع'); r = await raw(h); check('M7 the employee joins as the office', r['orders/AF-1'].ms.length === 3 && r['orders/AF-1'].ms[2].r === 'office' && !h.errs.length, h.errs);
    const a = await open(b, carry(r), 'admin'); await say(a, 'AF-1', 'من الإدارة'); r = await raw(a); check('M8 and the admin', r['orders/AF-1'].ms.length === 4 && !a.errs.length, a.errs);
    s = await open(b, carry(r), 'store1'); await s.click('.mcard .mrow'); const t = await s.locator('.chm').innerText(); check('M9 the store sees the office without the employee\'s name', t.includes('المكتب') && !/hassan|حسن/.test(t) && t.includes('<b>'), t);
    check('M10 another store cannot open it', await s.evaluate(() => { closeSheet(); findO('AF-2').store = 'x'; chSheet('AF-2'); return !document.getElementById('chm'); }) && !s.errs.length, s.errs);
  });
  job(async () => {
    const n = await open(b, seed([G(1)]), 'driver1'); await n.evaluate(() => { notifyCheck(); NLOG.length = 0; findO('AF-1').ms = [{ u: 'store1', r: 'store', x: 'سلام', t: Date.now() }]; notifyCheck(); notifyCheck(); }); check('N1 one notice for a new message', await n.evaluate(() => NLOG.length === 1 && NLOG[0].includes('رسالة')), await n.evaluate(() => NLOG));
    const p = await open(b, seed([G(1)]), 'store1'); await p.evaluate(d => { notifyCheck(); NLOG.length = 0; findO('AF-1').pp = { d: d, h: '', t: 9, f: pxTrip(findO('AF-1')) }; notifyCheck(); notifyCheck(); }, day(1)); check('N2 the store is told of a new day once', await p.evaluate(() => NLOG.length === 1 && NLOG[0].includes('تأجّل')), await p.evaluate(() => NLOG));
  });
  job(async () => {
    const sd = u => open(b, seed([G(1), G(2, { status: 'failed', reason: 'x' })], { noR4: true }), u), d = await sd('driver1'), s = await sd('store1'); await s.evaluate(() => showOrder('AF-1')); await d.evaluate(() => called('AF-1', 'c'));
    check('G1 nothing new before the new rules', !(await d.locator('.chb,.cll,button:has-text("تأجيل لموعد")').count()) && !(await s.locator('.chb,.cll').count()) && (await raw(d))['orders/AF-1'].log.length === 2);
    await d.evaluate(() => podSheet('AF-1')); await d.click('#podok'); await d.waitForTimeout(200); check('G2 delivery works as before', (await raw(d))['orders/AF-1'].status === 'delivered' && !d.errs.length && !s.errs.length, [d.errs, s.errs]);
  });
  await Promise.all(jobs); await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL CHAT CHECKS PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
