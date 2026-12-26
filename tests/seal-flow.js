// The office commission of each order is stored sealed: a store or an employee who reads the order's document finds no amount in it.
// Usage: node tests/seal-flow.js index.html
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
const mem = (p, id) => p.evaluate(i => { const o = findO(i); return o && [o.comm, o.drv, 'x' in o]; }, id);
const sealed = o => !!o && typeof o.x === 'string' && o.comm === '' && o.drv === null;
const yes = async p => { await p.waitForSelector('#ay'); await p.click('#ay'); await p.waitForTimeout(200); };
const carry = d => { const s = seed([]); s.docs = d; return s; }; // the same database, opened by somebody else

(async () => {
  const b = await chromium.launch(), jobs = [];
  const job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));

  job(async () => { // moving the old orders, then everybody's view of the result
    const p = await open(b, seed([O(1, { comm: 6, drv: 9 }), O(2, Object.assign({ comm: 5, drv: 10 }, OUT)), O(3, Object.assign({ comm: 7, drv: 8, sp: now, dp: now, ar: 'd' }, DEL)), O(4, Object.assign({ comm: 3, drv: 12, sp: 1, dp: 1 }, DEL, { ar: '2026-10' })),
      O(5, { status: 'request' }), O(6, { zone: 'sub', zname: 'ضواحي طرابلس', fee: 25 })]), 'admin');
    await p.waitForTimeout(3300); let d = await raw(p);
    check('X1 a key is made and every old order is sealed, whatever its month', d['meta/key'].k.length === 64 && [1, 2, 3, 4].every(i => sealed(d['orders/AF-' + i])), d);
    check('X2 the admin sees the same amounts', JSON.stringify([await mem(p, 'AF-1'), await mem(p, 'AF-2')]) === '[[6,9,false],[5,10,false]]');
    check('X3 the fixed share of the zone is sealed too, and a zone without one stays unset', sealed(d['orders/AF-5']) && (await mem(p, 'AF-5'))[0] === 4 && d['orders/AF-6'].comm === null && !d['orders/AF-6'].x);
    const n = (await p.evaluate(() => window.__fake.writes.length)); await p.waitForTimeout(500); check('X4 it settles, no endless writing', await p.evaluate(() => window.__fake.writes.length) === n);
    await p.evaluate(() => { showOrder('AF-6'); document.getElementById('cmx').value = '11'; setComm('AF-6'); }); await p.waitForTimeout(150); d = await raw(p);
    check('X5 a commission typed by hand is sealed', sealed(d['orders/AF-6']) && (await mem(p, 'AF-6'))[1] === 14);
    await p.evaluate(() => { const o = findO('AF-6'); o.zone = 'center'; o.zname = 'وسط البلاد'; o.fee = 15; o.comm = null; o.drv = null; save(); render(); }); await p.waitForTimeout(200); d = await raw(p);
    check('X6 a new zone by the admin: its own share, sealed again', sealed(d['orders/AF-6']) && (await mem(p, 'AF-6')).join() === '4,11,false', await mem(p, 'AF-6'));
    await p.evaluate(() => { closeSheet(); addCloud(Object.assign(mkOrd('store1', { cust: 'جديد', phone: '0912345678', addr: 'ط', cod: 10 }, zn('center')))); }); await p.waitForTimeout(250); d = await raw(p);
    check('X7 an order the admin makes is sealed from its first moment', sealed(d['orders/AF-1500']) && (await mem(p, 'AF-1500'))[0] === 4, d['orders/AF-1500']);
    await p.evaluate(() => { openOld('2026-10'); }); await p.waitForTimeout(150);
    check('X8 a closed month shows the amounts', await p.evaluate(() => { const o = OMO['2026-10'][0]; return o.comm + '/' + o.drv; }) === '3/12');
    const dr = await p.evaluate(() => { S.archive = [{ label: '2026-10' }]; return new Promise(r => drvOrders('driver1', { a: Date.parse('2026-10-01'), b: Date.now() }, l => r(l.map(o => o.id + ':' + o.drv).sort().join()))); });
    check('X9 the driver sheet of past months too', dr.includes('AF-4:12') && dr.includes('AF-2:10'), dr);
    check('X10 no errors', p.errs.length === 0, p.errs);
    // a store with technical skill reads its documents
    d = await raw(p); const s = await open(b, carry(d), 'store1');
    const seen = await s.evaluate(async () => { const r = []; for (const i of [1, 2, 3, 4, 5, 6, 1500]) { const o = (await DB.doc('orders/AF-' + i).get()).data(); r.push([o.comm, o.drv]); } return [r, await DB.doc('meta/key').get().then(() => 'READ', e => e.code)]; });
    check('X11 a store finds no amount and cannot read the key', seen[0].every(x => !x[0] && !x[1]) && seen[1] === 'permission-denied', seen);
    check('X11b the store app works as before', s.errs.length === 0 && await s.evaluate(() => { tab('mine'); return document.querySelectorAll('main [data-oid]').length; }) >= 4, s.errs);
    const st = await open(b, carry(d), 'hassan');
    check('X12 an employee sees no commission either', (await mem(st, 'AF-1')).join() === ',,false' && await st.evaluate(() => DB.doc('meta/key').get().then(() => 'READ', e => e.code)) === 'permission-denied');
    await st.evaluate(() => assign('AF-1', 'driver2')); await st.waitForTimeout(200); d = await raw(st); check('X13 he gives the parcel to a driver', d['orders/AF-1'].driver === 'driver2' && sealed(d['orders/AF-1']) && st.errs.length === 0, st.errs);
    const v = await open(b, carry(d), 'driver2'); check('X14 and the new driver sees his share at once', (await mem(v, 'AF-1')).join() === '6,9,false' && (await v.locator('main').innerText()).includes('9'));
    await v.evaluate(() => { const o = findO('AF-1'); o.status = 'delivered'; lg(o, { s: 'delivered', by: 'driver' }); save(); }); await v.waitForTimeout(200); d = await raw(v); check('X15 delivering leaves the seal as it is', d['orders/AF-1'].status === 'delivered' && sealed(d['orders/AF-1']) && v.errs.length === 0, v.errs);
    const a = await open(b, carry(d), 'admin'); await a.evaluate(() => settle('driver', 'driver2')); await yes(a); d = await raw(a);
    check('X16 the settlement uses the right amount', d['orders/AF-1'].dp > 0 && Object.keys(d).some(k => k.startsWith('setl/') && d[k].u === 'driver2' && d[k].amt === 91 || k.startsWith('setl/') && JSON.stringify(d[k]).includes('91')), Object.keys(d).filter(k => k.startsWith('setl/')).map(k => d[k]));
  });

  job(async () => { // a store moves its order to another zone; month close; backup and restore
    const p0 = await open(b, seed([O(1, { status: 'request', comm: 9, drv: 6 }), O(2, Object.assign({ comm: 5, drv: 10, sp: now, dp: now }, DEL))]), 'admin'); await p0.waitForTimeout(2000);
    let d = await raw(p0); const s = await open(b, carry(d), 'store1');
    d['orders/AF-1'] = Object.assign({}, d['orders/AF-1'], await s.evaluate(() => { const o = findO('AF-1'), js = SHD.o['AF-1']; o.zone = 'sub'; o.fee = 25; o.comm = null; o.drv = null; const a = JSON.parse(js), r = {}; Object.keys(o).forEach(k => { if (JSON.stringify(a[k]) !== JSON.stringify(o[k])) r[k] = o[k]; }); return r; }));
    const p = await open(b, carry(d), 'admin'); check('X20 after a store changes the zone the old commission is unset', (await mem(p, 'AF-1')).join() === ',,false', await mem(p, 'AF-1'));
    await p.evaluate(() => { ocSheet('sub'); document.getElementById('ocx').value = '8'; saveOc('sub'); }); await p.waitForTimeout(250); d = await raw(p);
    check('X21 and the new zone\'s share is sealed', sealed(d['orders/AF-1']) && (await mem(p, 'AF-1')).join() === '8,17,false', await mem(p, 'AF-1'));
    const bk = await p.evaluate(async () => { await new Promise(r => needDone(r)); fullBackup(); await new Promise(r => setTimeout(r, 250)); const k = Object.keys(window.__fake.DBS).filter(x => /^backups\/full-\d-0$/.test(x))[0]; return window.__fake.DBS[k].orders; });
    check('X22 the backup (admin only) holds the real amounts', bk.length === 2 && bk.every(o => typeof o.comm === 'number' && !o.x), bk);
    await p.evaluate(o => DB.doc('orders/AF-2').delete(), 0); await p.waitForTimeout(200);
    await p.evaluate(os => doMissing(os.filter(o => o.id === 'AF-2').map(o => ({ p: 'orders/' + o.id, d: o, o: 1 })), { next: 1500 }), bk); await p.waitForTimeout(300); d = await raw(p);
    check('X23 an order brought back from a backup is sealed', sealed(d['orders/AF-2']) && (await p.evaluate(() => opn(Object.assign({}, window.__fake.DBS['orders/AF-2'])).comm)) === 5, d['orders/AF-2']);
    await p.evaluate(() => { tab('fin'); }); await p.waitForTimeout(300); await p.evaluate(() => manualClose()); await yes(p); d = await raw(p); const ar = Object.keys(d).filter(k => k.startsWith('archive/')).map(k => d[k])[0];
    check('X24 the month report adds up', ar && ar.comm === 5 && ar.drv === 10 && sealed(d['orders/AF-2']) && /^\d{4}-/.test(d['orders/AF-2'].ar) && p.errs.length === 0, [ar, p.errs]);
  });

  job(async () => { // before the new rules are published: exactly as before
    const p = await open(b, seed([O(1, { comm: 6, drv: 9 }), O(5)], { noKey: true }), 'admin'); await p.waitForTimeout(1900); let d = await raw(p);
    check('X30 with the old rules the commission is stored and read as before', !d['meta/key'] && d['orders/AF-1'].comm === 6 && d['orders/AF-5'].comm === 4 && !d['orders/AF-5'].x && (await mem(p, 'AF-1'))[0] === 6 && p.errs.length === 0, p.errs);
    d['orders/AF-1'] = Object.assign(d['orders/AF-1'], OUT); const v = await open(b, Object.assign(carry(d), { noKey: true }), 'driver1');
    check('X31 and the driver sees his share', (await mem(v, 'AF-1'))[1] === 9 && !(await v.locator('main').innerText()).includes('لا تملك') && v.errs.length === 0, v.errs);
    // the rules are published while the driver's app is open and another device seals the order
    await v.evaluate(k => { window.__fake.opts.noKey = false; window.__fake.DBS['meta/key'] = { k }; FK.k = k; const o = window.__fake.DBS['orders/AF-1']; o.x = seal(o); o.comm = ''; o.drv = null; FK.k = ''; FK.t = 0; OL.o = [opn(JSON.parse(JSON.stringify(o)))]; setOrders(); }, KEY); await v.waitForTimeout(250);
    check('X32 an app that was open during the change finds the key by itself', (await mem(v, 'AF-1')).join() === '6,9,false', await mem(v, 'AF-1'));
  });

  job(async () => { // an older admin app on another device
    const p = await open(b, seed([O(1, { comm: 6, drv: 9 }), O(2, Object.assign({ comm: 5, drv: 10, sp: now, dp: now }, DEL))]), 'admin'); await p.waitForTimeout(2000);
    await p.evaluate(() => { MG.t = 0; return DB.doc('orders/AF-1').update({ comm: 2, drv: 13 }); }); await p.waitForTimeout(200);
    check('X40 an amount typed in an older version is accepted', (await mem(p, 'AF-1')).join() === '2,13,false'); await p.waitForTimeout(1700); check('X41 and sealed again', sealed((await raw(p))['orders/AF-1']) && (await mem(p, 'AF-1'))[0] === 2);
    await p.evaluate(() => tab('fin')); await p.waitForTimeout(200);
    const flips = () => p.evaluate(async () => { let c = 0; for (let i = 0; i < 12; i++) { await new Promise(r => setTimeout(r, 50)); if (window.__fake.DBS['orders/AF-2'].ar === 'd') { c++; await DB.doc('orders/AF-2').update({ ar: '' }); } } return c; });
    const c1 = await flips(); await p.reload(); await p.waitForSelector('.lform, main.in'); const kept = await p.evaluate(() => (JSON.parse(localStorage.getItem('af_brk') || '{}')['AF-2|ard'] || []).length);
    check('X42 an older version that undoes «finished» gets two answers, and reopening the app does not start again', c1 === 2 && kept === 2, [c1, kept]);
    // no key yet: nothing may be filled in over a sealed amount
    const s = seed([O(1)]); s.docs['orders/AF-1'].x = 'aa.bb.cc'; s.docs['orders/AF-1'].comm = ''; s.noKey = true; const q = await open(b, s, 'admin'); await q.waitForTimeout(300);
    check('X43 a sealed amount is never replaced while the key is missing', (await raw(q))['orders/AF-1'].x === 'aa.bb.cc' && (await raw(q))['orders/AF-1'].comm === '' && q.errs.length === 0, q.errs);
  });

  job(async () => { // many old orders
    const l = []; for (let i = 1; i <= 450; i++) l.push(O(i, { comm: i % 15, drv: 15 - i % 15, ar: i % 3 ? '2026-10' : '', status: 'delivered', driver: 'driver1' })); const p = await open(b, seed(l), 'admin'); await p.waitForTimeout(3500);
    const d = await raw(p), left = l.filter(o => !sealed(d['orders/' + o.id])).length, wrong = await p.evaluate(() => Object.keys(window.__fake.DBS).filter(k => /^orders/.test(k)).filter(k => { const o = opn(Object.assign({}, window.__fake.DBS[k])), i = +o.id.slice(3); return o.comm !== i % 15 || o.drv !== 15 - i % 15; }).length);
    const w = await p.evaluate(() => window.__fake.writes.filter(x => /orders/.test(x)).length); check('X50 450 old orders: all sealed, one write each (and on the 150 open ones one for the names and one for the customer record), no amount changed', left === 0 && wrong === 0 && w === 750, [left, wrong, w]);
  });

  await Promise.all(jobs); await b.close();
  console.log(bad ? bad + ' FAILED' : 'ALL SEAL CHECKS PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
