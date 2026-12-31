// At the customer's door: a partial delivery or a lower amount, the store's answer, the accounts, the pieces that come back; and the optional parcel details.
// Usage: node tests/door-flow.js index.html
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
const PX = (x) => Object.assign({ k: 'part', v: 60, n: 'القميص الأزرق', t: AT + 9, f: AT, a: '' }, x);
(async () => {
  const b = await chromium.launch(), jobs = [];
  const job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));
  const ask = async (p, id, k, n, v) => { await p.evaluate(i => pxSheet(i), id); await p.click('.sheet [data-k="' + k + '"]'); await p.fill('#pxn', n); await p.fill('#pxv', String(v)); await p.click('.sheet .btn.pri.big'); await p.waitForTimeout(200); };
  // the whole way: driver asks, store answers, driver delivers, both settle, the pieces go back
  job(async () => {
    let d = await open(b, seed([G(1), G(2), G(3), G(4)]), 'driver1');
    check('D1 the open task offers it', await d.locator('.pxb').count() === 1);
    await ask(d, 'AF-1', 'part', 'القميص <b>الأزرق', '150'); check('D2 more than the amount is refused', await d.locator('#pxv').count() === 1);
    await d.fill('#pxv', '٦٠').catch(() => {}); await d.fill('#pxv', '60'); await d.click('.sheet .btn.pri.big'); await d.waitForTimeout(200);
    await ask(d, 'AF-2', 'less', 'خدش في العلبة', '100'); check('D3 «less» must be less', await d.locator('#pxv').count() === 1); await d.fill('#pxv', '80.5'); await d.click('.sheet .btn.pri.big'); await d.waitForTimeout(200);
    await ask(d, 'AF-3', 'part', 'x', '10'); check('D4 what returns must be written', await d.locator('#pxn').count() === 1); await d.fill('#pxn', 'حذاء'); await d.click('.sheet .btn.pri.big'); await d.waitForTimeout(200);
    let r = await raw(d); check('D5 asking changes no amount', ['AF-1', 'AF-2', 'AF-3'].every(i => r['orders/' + i].cod === 100 && r['orders/' + i].status === 'out' && r['orders/' + i].px.a === ''), r['orders/AF-1']);
    check('D6 the driver sees that it waits', (await d.locator('main').innerText()).includes('بانتظار موافقة المتجر') && !d.errs.length, d.errs);
    const s = await open(b, carry(r), 'store1'), tx = await s.locator('.pxs').innerText();
    check('D7 the store sees all three first, with its net', tx.includes('(3)') && tx.includes('يدفع 60 د.ل بدل 100 د.ل') && tx.includes('45 د.ل') && tx.includes('المندوب أحمد') && await s.locator('.pxs a[href="tel:0911000003"]').count() === 3 && tx.includes('<b>'), tx);
    check('D8 it sits above everything on the page', await s.evaluate(() => document.querySelector('.pxs').getBoundingClientRect().top < document.querySelector('.shs').getBoundingClientRect().top));
    const ans = async (id, y) => { await s.click('.pxs .btn.' + (y ? 'ok' : 'bad') + '[data-id="' + id + '"]'); await yes(s); };
    await ans('AF-1', 1); await ans('AF-2', 1); await ans('AF-3', 0); r = await raw(s);
    check('D9 answers saved, amounts still untouched', r['orders/AF-1'].px.a === 'ok' && r['orders/AF-3'].px.a === 'no' && r['orders/AF-1'].cod === 100 && !(await s.locator('.pxs').count()) && !s.errs.length, [r['orders/AF-1'], s.errs]);
    d = await open(b, carry(r), 'driver1');
    const go = async id => { await d.evaluate(i => podSheet(i), id); const t = await d.locator('.sheet').innerText(); await d.click('#podok'); await d.waitForTimeout(250); return t; };
    const t1 = await go('AF-1'), t2 = await go('AF-2'), t3 = await go('AF-3'); await go('AF-4');
    check('D10 the delivery sheet says how much to take', t1.includes('المبلغ المعتمد 60') && t2.includes('80.5') && t3.includes('كاملاً'), [t1, t2, t3]);
    r = await raw(d); const o = i => r['orders/AF-' + i];
    check('D11 the amounts recorded are what was paid', o(1).cod === 60 && o(1).cod0 === 100 && o(2).cod === 80.5 && o(2).cod0 === 100 && o(3).cod === 100 && !('cod0' in o(3)) && o(4).cod === 100, [o(1), o(2), o(3)]);
    check('D12 the driver sees the pieces he carries', (await d.locator('.pbh').innerText()).includes('(1)') && !d.errs.length, d.errs);
    const a = await open(b, carry(r), 'admin');
    const m = await a.evaluate(() => ({ dr: r2(dNet(S.orders.filter(dDue))), st: r2(sNet(S.orders.filter(sDue))), held: held('driver1'), ret: S.orders.filter(backWait).map(o => o.id), fin: S.orders.filter(finOrd).length }));
    check('D13 driver owes 60+80.5+100+100 less 4 fees of 11; store gets the same less 4 of 15', m.dr === 296.5 && m.st === 280.5 && m.held === 340.5, m);
    check('D14 only the partial one still waits to go back', m.ret.join() === 'AF-1', m);
    await a.evaluate(() => { S.orders.forEach(o => { o.dp = o.sp = 5; }); }); check('D15 the month cannot close over pieces not handed back', await a.evaluate(() => !finOrd(findO('AF-1')) && finOrd(findO('AF-2'))));
    await a.evaluate(() => { S.orders.forEach(o => { delete o.dp; delete o.sp; }); F = 'ret'; T = 'orders'; render(); });
    check('D16 it is in the returns list with its button', (await a.locator('[data-oid="AF-1"]').innerText()).includes('سُلّمت القطع للمتجر')); await a.evaluate(() => showOrder('AF-1'));
    check('D17 the order shows both amounts', (await a.locator('.sheet').innerText()).includes('المبلغ قبل التعديل') && !a.errs.length, a.errs);
    const h = await open(b, carry(r), 'hassan'); await h.evaluate(() => { F = 'ret'; render(); }); await h.click('[data-oid="AF-1"] button:has-text("سُلّمت القطع")'); await yes(h);
    check('D18 the employee hands the pieces over', typeof (await raw(h))['orders/AF-1'].pb === 'number' && !h.errs.length, h.errs);
    const s2 = await open(b, carry(r), 'store1'); await s2.click('[data-oid="AF-1"] button:has-text("تأكيد استلام القطع")'); await yes(s2); r = await raw(s2);
    check('D19 or the store confirms it itself', typeof r['orders/AF-1'].pb === 'number' && r['orders/AF-1'].cod === 60 && !s2.errs.length, s2.errs);
    const a2 = await open(b, carry(r), 'admin'); await a2.evaluate(() => setStatus('AF-1', 'out')); await yes(a2); r = await raw(a2);
    check('D20 a delivery taken back returns the first amount', r['orders/AF-1'].cod === 100 && !('cod0' in r['orders/AF-1']) && !('px' in r['orders/AF-1']) && !('pb' in r['orders/AF-1']), r['orders/AF-1']);
  });
  job(async () => {
    const a = await open(b, seed([G(1, { px: PX() }), G(2, { px: PX({ a: 'ok' }) }), G(3, { px: PX({ f: 5, a: 'ok' }) })]), 'admin');
    await a.click('.pxs .btn.ok'); check('E1 the admin is asked whether he called the store', (await a.locator('.ask').innerText()).includes('هل اتصلت بالمتجر')); await yes(a);
    await a.evaluate(() => setSt('AF-1', 'delivered')); check('E2 the question states the amount', (await a.locator('.ask').innerText()).includes('60')); await yes(a);
    await a.evaluate(() => setSt('AF-3', 'delivered')); await yes(a); await a.evaluate(() => { cancelSheet('AF-2'); }); await a.evaluate(() => closeSheet());
    const r = await raw(a); check('E3 delivered by the admin at the approved amount', r['orders/AF-1'].cod === 60 && r['orders/AF-1'].cod0 === 100);
    check('E4 an approval from an earlier trip does not count', r['orders/AF-3'].cod === 100 && !('cod0' in r['orders/AF-3']) && !a.errs.length, a.errs);
  });
  job(async () => {
    const d = await open(b, seed([G(1, { px: PX() }), G(2, { px: PX({ a: 'no' }) })]), 'driver1');
    await d.click('button:has-text("إلغاء التعديل")'); await d.waitForTimeout(200); let r = await raw(d); check('E5 the driver takes his request back', !('px' in r['orders/AF-1']) && await d.locator('.pxb').count() === 1);
    await d.evaluate(() => tkOpen('AF-2')); check('E6 a refusal is shown with the full amount', (await d.locator('.pxl').innerText()).includes('لم تتم الموافقة'));
    await d.evaluate(() => { failSheet('AF-2'); }); await d.click('.sheet .chp'); await d.click('#fy'); await d.waitForTimeout(200); r = await raw(d); check('E7 failing after a request keeps the amount', r['orders/AF-2'].status === 'failed' && r['orders/AF-2'].cod === 100 && !d.errs.length, d.errs);
  });
  // the optional details
  job(async () => {
    const h = await open(b, seed([]), 'hassan'); await h.evaluate(() => adminOrderSheet());
    await h.fill('#ac', 'سالم'); await h.fill('#ap', '0912345678'); await h.fill('#aa', 'الظهرة'); await h.fill('#acc', '90'); await h.click('.xfm summary');
    await h.fill('#a_it', 'قميص <i>وبنطلون'); await h.fill('#a_pc', '3'); await h.fill('#a_ph2', '12'); await h.check('#a_fr'); await h.check('#a_op'); await h.click('button:has-text("إنشاء الطلب")'); await h.waitForTimeout(150);
    check('F1 a wrong second phone is refused', !(await raw(h))['orders/AF-1500']); await h.fill('#a_ph2', '0922222222'); await h.click('button:has-text("إنشاء الطلب")'); await h.waitForTimeout(300);
    const o = (await raw(h))['orders/AF-1500']; check('F2 the details are saved', !!o && o.it === 'قميص <i>وبنطلون' && o.pc === 3 && o.ph2 === '0922222222' && o.fr === true && o.op === true && !h.errs.length, [o, h.errs]);
    const a = await open(b, seed([Object.assign({}, o, { id: 'AF-1' }), O(2, {})]), 'admin');
    const lb = await a.evaluate(() => { const e = document.createElement('div'); e.innerHTML = lblHtml(findO('AF-1')); return e.innerText; }); check('F3 the label carries them', ['قابل للكسر', 'يُسمح بفتح الطرد', '3 قطع', '0922222222', '<i>'].every(x => lb.includes(x)), lb);
    await a.evaluate(() => editOrder('AF-1')); await a.fill('#e_it', ''); await a.uncheck('#e_fr'); await a.fill('#e_pc', '2'); await a.click('button:has-text("حفظ التعديل")'); await a.waitForTimeout(200);
    const e = (await raw(a))['orders/AF-1']; check('F4 editing changes and clears them', !('it' in e) && !('fr' in e) && e.pc === 2 && e.op === true, e);
    await a.evaluate(() => editOrder('AF-2')); await a.click('button:has-text("حفظ التعديل")'); await a.waitForTimeout(200); const e2 = (await raw(a))['orders/AF-2']; check('F5 an order without details stays without them', !['it', 'pc', 'ph2', 'fr', 'op'].some(k => k in e2) && !a.errs.length, e2);
    await a.evaluate(() => { T = 'orders'; Q = '0922222222'; render(); }); check('F6 the second phone is searchable', await a.locator('#ol .oc').count() === 1);
  });
  // before the new rules are published nothing new is offered
  job(async () => {
    const sd = u => open(b, seed([G(1)], { noR3: true }), u), d = await sd('driver1'), s = await sd('store1'), h = await sd('hassan'); await s.evaluate(() => tab('new')); await h.evaluate(() => adminOrderSheet());
    check('G1 no door button and no details before the new rules', !(await d.locator('.pxb').count()) && !(await s.locator('.xfm').count()) && !(await h.locator('.xfm').count()));
    await d.evaluate(() => podSheet('AF-1')); await d.click('#podok'); await d.waitForTimeout(200); check('G2 delivery works as before', (await raw(d))['orders/AF-1'].status === 'delivered' && ![...d.errs, ...s.errs, ...h.errs].length);
  });
  await Promise.all(jobs); await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL DOOR CHECKS PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
