// Exchange orders: the driver hands over the new piece and takes the old one back.
// Usage: node tests/exchange-flow.js index.html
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
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' }), p = await ctx.newPage(); p.setDefaultTimeout(8000); p.errs = [];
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
const OLD = 'قميص أزرق <b>M', X = (i, x) => G(i, Object.assign({ xc: OLD, snm: 'النور', sph: '0911000001' }, x));
(async () => {
  const b = await chromium.launch(), jobs = [];
  const job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));
  const o = (r, i) => r['orders/AF-' + i];
  // the whole way: taken, in the office, with the store
  job(async () => {
    const d = await open(b, seed([X(1), G(2), X(3), X(4)]), 'driver1'); let t = await d.locator('.tk:not(.tkm)').innerText();
    check('X1 the task says what to take', t.includes('استبدال، خذ من الزبون') && t.includes(OLD) && (await d.locator('.tkm').nth(1).innerText()).includes('استبدال') && !(await d.locator('.tkm').nth(0).innerText()).includes('استبدال'), t);
    await d.evaluate(() => podSheet('AF-1')); await d.click('#podok'); await d.waitForTimeout(150); check('X2 no delivery before the old piece is taken', o(await raw(d), 1).status === 'out' && (await d.locator('#xgk').count()) === 1);
    await d.check('#xgk'); await d.click('#podok'); await d.waitForTimeout(250); let r = await raw(d);
    check('X3 then it is recorded, and no amount changes', o(r, 1).status === 'delivered' && typeof o(r, 1).xg === 'number' && o(r, 1).cod === 100 && !('cod0' in o(r, 1)), o(r, 1));
    check('X4 the driver sees what he carries', (await d.locator('.pbh').innerText()).includes(OLD), 0);
    await d.evaluate(() => podSheet('AF-2')); check('X5 an ordinary order asks nothing', !(await d.locator('#xgk').count())); await d.click('#podok'); await d.waitForTimeout(250);
    check('X6 no script runs from the text', !(await d.locator('.xcl b b').count()) && !d.errs.length, d.errs); r = await raw(d);
    const a = await open(b, carry(r), 'admin'); const m = await a.evaluate(() => { S.orders.forEach(o => { if (o.status == 'delivered') o.dp = o.sp = 5; }); return [S.orders.filter(finOrd).map(o => o.id).join(), S.orders.filter(backWait).map(o => o.id).join(), archived(findO('AF-1'))]; }); check('X7 the month stays open until the old piece reaches its store', m.join('|') === 'AF-2|AF-1|false', m);
    const h = await open(b, carry(r), 'hassan'); await h.evaluate(() => { F = 'ret'; render(); }); await h.click('[data-oid="AF-1"] button:has-text("استلمتها")'); await yes(h); r = await raw(h);
    check('X8 the employee receives it from the driver', typeof o(r, 1).po === 'number' && !('pb' in o(r, 1)) && !h.errs.length, [o(r, 1), h.errs]);
    const d2 = await open(b, carry(r), 'driver1'); check('X9 and it leaves the driver\'s list', !(await d2.locator('.pbh').count()));
    const s = await open(b, carry(r), 'store1'); await s.evaluate(() => tab('mine')); t = await s.locator('[data-oid="AF-1"]').innerText(); check('X10 the store sees where it is', t.includes('القطعة القديمة في المكتب'), t);
    await s.click('[data-oid="AF-1"] button:has-text("تأكيد استلام القديمة")'); await yes(s); r = await raw(s); check('X11 and confirms it has it', typeof o(r, 1).pb === 'number' && !s.errs.length, s.errs);
    const a2 = await open(b, carry(r), 'admin'); await a2.evaluate(() => setStatus('AF-1', 'out')); await yes(a2); r = await raw(a2); check('X12 a delivery taken back clears it', !['xg', 'pb', 'po', 'xn'].some(k => k in o(r, 1)) && o(r, 1).xc === OLD && o(r, 1).cod === 100 && !a2.errs.length, o(r, 1));
  });
  // the customer does not give it
  job(async () => {
    const d = await open(b, seed([X(1), X(2)]), 'driver1'); const ask = async i => { await d.evaluate(i => podSheet(i), 'AF-' + i); await d.click('.sheet button:has-text("الزبون لا يعطيها")'); await yes(d); };
    await ask(1); await ask(2); let r = await raw(d); check('K1 the store is asked; nothing else changes', o(r, 1).px.k === 'keep' && o(r, 1).px.v === 100 && o(r, 1).status === 'out', o(r, 1).px);
    await d.evaluate(() => podSheet('AF-1')); let t = await d.locator('.sheet').innerText(); await d.click('#podok'); await d.waitForTimeout(150); check('K2 no delivery while he waits', t.includes('لم يرد المتجر بعد') && o(await raw(d), 1).status === 'out', t); await d.evaluate(() => closeSheet());
    const wa = decodeURIComponent(await d.locator('.pxw').getAttribute('href')); check('K3 the WhatsApp reminder asks the question, without amounts', wa.includes('هل أسلّم الجديدة بدونها') && !wa.includes('بدل'), wa);
    const s = await open(b, carry(r), 'store1'); t = await s.locator('.pxs').innerText(); check('K4 the store reads it clearly', t.includes('هل نسلّم الجديدة بدون القديمة') && t.includes(OLD) && !t.includes('بدل') && t.includes('100'), t);
    await s.click('.pxs .btn.ok[data-id="AF-1"]'); await yes(s); await s.click('.pxs .btn.bad[data-id="AF-2"]'); await yes(s); r = await raw(s); check('K5 both answers are saved', o(r, 1).px.a === 'ok' && o(r, 2).px.a === 'no' && !s.errs.length, s.errs);
    const d2 = await open(b, carry(r), 'driver1'); await d2.evaluate(() => podSheet('AF-1')); t = await d2.locator('.sheet').innerText(); await d2.click('#podok'); await d2.waitForTimeout(250); r = await raw(d2);
    check('K6 approved: delivered without it, same amount, nothing to bring back', t.includes('وافق المتجر') && o(r, 1).status === 'delivered' && !('xg' in o(r, 1)) && !('cod0' in o(r, 1)) && o(r, 1).cod === 100 && !(await d2.locator('.pbh').count()), [t, o(r, 1)]);
    await d2.evaluate(() => podSheet('AF-2')); t = await d2.locator('.sheet').innerText(); await d2.click('#podok'); await d2.waitForTimeout(150); check('K7 refused: still not without it', t.includes('لا تسلّم الجديدة بدونها') && o(await raw(d2), 2).status === 'out' && !d2.errs.length, t);
    const a = await open(b, carry(r), 'admin'); check('K8 the approved one is finished and explained', await a.evaluate(() => archived(findO('AF-1')) && !xcQ(findO('AF-1')) && xcLine(findO('AF-1')).includes('بقيت القطعة القديمة عند الزبون')) && !a.errs.length);
  });
  // the admin records the delivery, or an old app did: somebody has to say where the old piece is
  job(async () => {
    const DX = { status: 'delivered', log: [{ s: 'created', t: AT }, { s: 'assigned', d: 'driver1', t: AT }, { s: 'delivered', t: now }] };
    const a = await open(b, seed([X(1), X(2, DX), O(3, { xc: OLD, comm: 4, drv: 11 })]), 'admin'); await a.evaluate(() => setSt('AF-1', 'delivered')); await yes(a); check('Q1 the admin is asked right after', (await a.locator('.sheet').innerText()).includes('هل أُخذت القطعة القديمة من الزبون'));
    await a.click('.sheet button:has-text("نعم")'); await a.waitForTimeout(200); await a.evaluate(() => { F = 'ret'; render(); }); check('Q2 an unanswered one waits in the returns', (await a.locator('[data-oid="AF-2"]').innerText()).includes('حدّد: أين القديمة؟') && await a.evaluate(() => !finOrd(Object.assign({}, findO('AF-2'), { dp: 1, sp: 1 }))));
    await a.click('[data-oid="AF-2"] button:has-text("حدّد")'); await a.click('.sheet button:has-text("بقيت عنده")'); await a.waitForTimeout(200); await a.evaluate(() => pickUp('AF-3')); await yes(a); await a.click('.sheet button:has-text("نعم")'); await a.waitForTimeout(200);
    const r = await raw(a); check('Q3 each answer is kept; from the office it is already in the office', typeof o(r, 1).xg === 'number' && !o(r, 1).po && typeof o(r, 2).xn === 'number' && !o(r, 2).xg && !!o(r, 3).xg && !!o(r, 3).po && !a.errs.length, [o(r, 1), o(r, 2), o(r, 3), a.errs]);
    await a.evaluate(() => { SC.m = 'ret'; }); const sc = await a.evaluate(() => [scApply('AF-1'), scApply('AF-1'), scApply('AF-2')]); check('Q4 the scanner receives it too, once', sc[0][1] === 1 && sc[1][1] === 2 && sc[2][1] === 0 && typeof o(await raw(a), 1).po === 'number', sc);
    await a.evaluate(() => backAll('store1')); await yes(a); const r2 = await raw(a); check('Q5 handing everything back at once includes them', !!o(r2, 1).pb && !!o(r2, 3).pb && !o(r2, 2).pb);
  });
  // making one
  job(async () => {
    const h = await open(b, seed([G(1, { status: 'delivered', it: 'قميص أزرق', ph2: '0923456789', map: 'https://maps.google.com/x', zone: 'sub', zname: 'ضواحي طرابلس', log: DEL.log })]), 'hassan');
    await h.evaluate(() => xcNew('AF-1')); const v = await h.evaluate(() => ['as', 'ac', 'ap', 'aa', 'am', 'az', 'a_xct', 'a_ph2', 'acc'].map(i => document.getElementById(i).value).concat(document.getElementById('a_xck').checked)); check('N1 from a delivered order everything is filled in', JSON.stringify(v) === JSON.stringify(['store1', 'زبون 1', '0912345678', 'طرابلس', 'https://maps.google.com/x', 'sub', 'قميص أزرق', '0923456789', '0', true]), v);
    await h.fill('#a_xct', ' '); await h.click('.sheet .btn.pri.big'); await h.waitForTimeout(150); check('N2 what to take must be written', await h.locator('#a_xct').count() === 1); await h.fill('#a_xct', OLD); await h.click('.sheet .btn.pri.big'); await h.waitForTimeout(400);
    const r = await raw(h), n = Object.values(r).find(x => x && x.id === 'AF-1500'); check('N3 the employee\'s exchange is saved', !!n && n.xc === OLD && n.status === 'pending' && n.fee === 25 && !h.errs.length, [n, h.errs]);
    const a = await open(b, carry(r), 'admin'); const l = await a.evaluate(() => [lblHtml(findO('AF-1500')), msgFor(findO('AF-1500')), lblHtml(findO('AF-1'))]); check('N4 the label and the customer\'s message say it', l[0].includes('lb-xc') && l[0].includes('&lt;b') && l[1].includes('جهّز القطعة القديمة') && !l[2].includes('lb-xc'), l);
    await a.evaluate(() => editOrder('AF-1500')); await a.uncheck('#e_xck'); await a.click('.sheet .btn.pri.big'); await a.waitForTimeout(250); check('N5 editing can make it ordinary again', !('xc' in o(await raw(a), 1500)) && !a.errs.length, a.errs);
    const s = await open(b, carry(r), 'store1'); await s.evaluate(() => showOrder('AF-1')); await s.click('.sheet button:has-text("استبدال لهذا الزبون")'); check('N6 the store has the same button', await s.inputValue('#cn') === 'زبون 1' && await s.inputValue('#c_xct') === 'قميص أزرق' && await s.isChecked('#c_xck') && !s.errs.length, s.errs);
  });
  // before the rules are published nothing of it is offered, and an exchange the admin made still goes through
  job(async () => {
    const q = u => open(b, seed([X(1), G(2, { status: 'delivered', log: DEL.log })], { noR5: true }), u), d = await q('driver1'), s = await q('store1'), h = await q('hassan');
    await s.evaluate(() => tab('new')); await h.evaluate(() => adminOrderSheet()); check('O1 not offered', !(await s.locator('#c_xck').count()) && !(await h.locator('#a_xck').count()) && await s.locator('#c_it').count() === 1);
    await d.evaluate(() => podSheet('AF-1')); const t = await d.locator('.sheet').innerText(); await d.click('#podok'); await d.waitForTimeout(250); check('O2 the driver is told, and can finish', t.includes(OLD.slice(0, 9)) && o(await raw(d), 1).status === 'delivered' && !d.errs.length && !s.errs.length && !h.errs.length, d.errs);
  });
  // the customer's confirmation page
  job(async () => {
    const enc = a => Buffer.from(JSON.stringify(a)).toString('base64url'), c = await b.newContext(), pg = async a => { const p = await c.newPage(); await p.route(/^https?:/, r => r.abort()); await p.goto('file://' + path.join(path.dirname(APP), 'c.html') + '#5.' + 'a'.repeat(20) + '.' + enc(a)); return p.locator('main').innerHTML(); };
    const y = await pg(['النور', 0, 'مريم', OLD]), n = await pg(['النور', 50, 'مريم']); check('C1 the customer is told to prepare the old piece', y.includes('هذا طلب استبدال') && y.includes('&lt;b') && !n.includes('استبدال'), y.slice(0, 500));
  });
  await Promise.all(jobs); await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL EXCHANGE CHECKS PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
