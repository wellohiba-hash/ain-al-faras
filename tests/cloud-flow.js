const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const APP = process.argv[2];
const FAKE = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
const D = 'ain-al-faras.firebaseapp.com';
const period = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();
const now = Date.now();

function baseSeed(over) {
  const docs = {
    'logins/admin': { v: 1 }, 'logins/store1': { v: 1 }, 'logins/driver1': { v: 1 },
    'users/admin': { name: 'مدير النظام', role: 'admin', uid: 'uA' },
    'users/store1': { name: 'متجر النور', role: 'store', uid: 'uS', ph: '0911000001' },
    'users/driver1': { name: 'أحمد', role: 'driver', uid: 'uD', ph: '0921000003' },
    'meta/config': { zones: [{ id: 'center', name: 'وسط البلاد', fee: 15, fixed: 1 }, { id: 'sub', name: 'ضواحي طرابلس', fee: 25, fixed: 1 }], fees: { center: 15, sub: 25 }, period, closedFor: '', bk: 0, live: 1 },
    'meta/counter': { next: 1003 },
    'orders/AF-1001': { id: 'AF-1001', store: 'store1', cust: 'علي الفيتوري', phone: '0912345678', addr: 'طرابلس - حي الأندلس', map: '', note: '', zone: 'center', zname: 'وسط البلاد', cod: 120, fee: 15, comm: null, drv: null, status: 'out', driver: 'driver1', ar: '', ts: now - 3e6, log: [{ s: 'created', t: now - 3e6 }, { s: 'assigned', d: 'driver1', t: now - 2e6 }] },
    'orders/AF-1002': { id: 'AF-1002', store: 'store1', cust: 'سالم البرعصي', phone: '0918887766', addr: 'الزاوية', map: '', note: '', zone: 'sub', zname: 'ضواحي طرابلس', cod: 60, fee: 25, comm: 5, drv: 20, status: 'delivered', driver: 'driver1', ar: '', ts: now - 4e6, log: [{ s: 'created', t: now - 4e6 }, { s: 'delivered', t: now - 1e6 }] },
    'orders/AF-1004': { id: 'AF-1004', store: 'store1', cust: 'مريم', phone: '0915555555', addr: 'طرابلس', map: '', note: '', zone: 'center', zname: 'وسط البلاد', cod: 0, fee: 15, comm: null, drv: null, status: 'pending', driver: '', ar: '', ts: now - 5e6, log: [{ s: 'created', t: now - 5e6 }] }
  };
  Object.assign(docs, over.docs || {});
  Object.keys(over.del || {}).forEach(k => delete docs[k]);
  return {
    docs,
    cache: over.cache || {},
    accounts: [
      { email: 'admin.1@' + D, uid: 'uA', pw: 'secret123' },
      { email: 'store1.1@' + D, uid: 'uS', pw: 'store123' },
      { email: 'driver1.1@' + D, uid: 'uD', pw: 'drv123' }
    ]
  };
}

const results = [];
let failures = 0;
function check(name, cond, extra) {
  results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''));
  if (!cond) failures++;
}

async function newPage(browser, seed) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' });
  await ctx.addInitScript('window.__SEED = ' + JSON.stringify(seed) + ';\n' + FAKE);
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_|gstatic|fonts/.test(m.text())) page.errs.push('CONSOLE ' + m.text()); });
  await page.route(/gstatic\.com\/firebasejs/, r => r.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  // the real notification service is never called from a test
  await page.route(/workers\.dev/, r => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{}' }));
  await page.goto('file://' + APP);
  return { ctx, page };
}

async function login(page, u, p) {
  await page.waitForSelector('.lform', { timeout: 8000 });
  await page.fill('#lu', u); await page.fill('#lp', p);
  await page.click('.lform button[type=submit]');
  await page.waitForTimeout(900);
}
// the database as the admin's app understands it: a sealed commission is opened (seal-flow.js checks what is really stored)
const F = (page) => page.evaluate(() => { const docs = Object.assign({}, window.__fake.DBS), k = (docs['meta/key'] || {}).k;
  if (k) { const k0 = FK.k, n0 = FK.n, x0 = XC, m0 = Object.assign({}, XM); FK.k = k; XC = {}; Object.keys(docs).forEach(p => { if (p.startsWith('orders/')) docs[p] = opn(JSON.parse(JSON.stringify(docs[p]))); }); FK.k = k0; FK.n = n0; XC = x0; XM = m0; }
  return { docs, writes: window.__fake.writes }; });
async function tab(page, label) { await page.click('nav.nav button:has-text("' + label + '")'); await page.waitForTimeout(200); }

(async () => {
  const browser = await chromium.launch();

  // S1: healthy admin signs in; nothing is rewritten
  {
    const { ctx, page } = await newPage(browser, baseSeed({}));
    await login(page, 'admin', 'secret123');
    const s = await F(page);
    check('S1 healthy admin reaches the app', await page.locator('nav.nav').count() === 1);
    check('S1 profile untouched when healthy', !s.writes.some(w => w.indexOf('users/admin') >= 0), s.writes);
    check('S1 no page errors', page.errs.length === 0, page.errs);
    await ctx.close();
  }

  // S1b: an older zone list (no version) gets the PDF towns written once by the admin; Tripoli prices stay
  {
    const { ctx, page } = await newPage(browser, baseSeed({}));
    await login(page, 'admin', 'secret123');
    await page.waitForTimeout(400);
    const s = await F(page);
    const cfg = s.docs['meta/config'];
    check('S1b config gets the zones version and the PDF towns', cfg && cfg.zv === 5 && cfg.zones.length > 50 && cfg.fees.x2 === 20 && cfg.fees.h1 === undefined, cfg && [cfg.zv, cfg.zones.length, cfg.fees.x2]);
    check('S1b Daraj and Ghadames carry the fixed 20 office share', ['درج', 'غدامس'].every(n => s.docs['meta/oc'].m[cfg.zones.find(z => z.name === n).id] === 20) && !cfg.zones.some(z => 'oc' in z));
    check('S1b Tripoli is split into its 47 areas, the two old blocks are gone', cfg && !cfg.zones.some(z => z.id === 'center' || z.id === 'sub') && cfg.fees.center === undefined && cfg.zones.filter(z => z.city === 'طرابلس').length === 47, cfg && cfg.zones.filter(z => z.city === 'طرابلس').length);
    check('S1b no page errors', page.errs.length === 0, page.errs);
    await ctx.close();
  }

  // S2: admin profile missing -> repaired by the first admin
  {
    const { ctx, page } = await newPage(browser, baseSeed({ del: { 'users/admin': 1 } }));
    await login(page, 'admin', 'secret123');
    const s = await F(page);
    check('S2 missing admin profile is recreated and app opens', await page.locator('nav.nav').count() === 1);
    check('S2 profile now points at the current sign-in', s.docs['users/admin'] && s.docs['users/admin'].uid === 'uA', s.docs['users/admin']);
    check('S2 no page errors', page.errs.length === 0, page.errs);
    await ctx.close();
  }

  // S3: admin profile points at an old sign-in (after a password reset / re-created account) -> repaired
  {
    const bad = { 'users/admin': { name: 'مدير', role: 'admin', uid: 'OLD' } };
    const { ctx, page } = await newPage(browser, baseSeed({ docs: bad, cache: bad }));
    await login(page, 'admin', 'secret123');
    const s = await F(page);
    check('S3 stale admin profile is repaired and app opens', await page.locator('nav.nav').count() === 1);
    check('S3 uid updated to current sign-in', s.docs['users/admin'].uid === 'uA', s.docs['users/admin']);
    await ctx.close();
  }

  // S4: stale admin profile but the rules were not republished -> clear message, not a silent lock
  {
    const bad = { 'users/admin': { name: 'مدير', role: 'admin', uid: 'OLD' } };
    const { ctx, page } = await newPage(browser, baseSeed({ docs: bad, cache: bad }));
    await page.evaluate(() => { window.__fake.opts.oldRules = true; });
    await login(page, 'admin', 'secret123');
    const le = await page.locator('#le').innerText();
    check('S4 repair refused -> tells the admin to publish the rules', le.indexOf('تعذّر إصلاح حساب المدير') >= 0, le);
    check('S4 stays on sign-in (no app)', await page.locator('nav.nav').count() === 0);
    await ctx.close();
  }

  // S5: a store with a stale profile is NOT auto-repaired (only the first admin may) -> blocked message
  {
    const bad = { 'users/store1': { name: 'متجر النور', role: 'store', uid: 'OLD' } };
    const { ctx, page } = await newPage(browser, baseSeed({ docs: bad, cache: bad }));
    await login(page, 'store1', 'store123');
    const le = await page.locator('#le').innerText();
    check('S5 stale store profile -> account message', le.indexOf('هذا الحساب موقوف') >= 0, le);
    const foot = await page.locator('p.mu[dir=ltr]').allInnerTexts();
    check('S5 footer shows the refused sign-in and its code', foot.some(t => t.indexOf('permission-denied') >= 0), foot);
    await ctx.close();
  }

  // S6: admin operations go through to the cloud
  {
    const { ctx, page } = await newPage(browser, baseSeed({}));
    await login(page, 'admin', 'secret123');
    // cancel AF-1001 (in transit)
    await page.click('.oc[data-oid="AF-1001"] .lnk'); await page.waitForSelector('.sheet');
    await page.click('.sheet button:has-text("إلغاء الطلب")'); await page.click('.sheet .chp:has-text("ألغاه الزبون")');
    await page.click('#cy'); await page.waitForTimeout(500);
    let s = await F(page);
    check('S6a cancel reaches Firestore with reason', s.docs['orders/AF-1001'].status === 'cancelled' && s.docs['orders/AF-1001'].cr === 'ألغاه الزبون', s.docs['orders/AF-1001'] && [s.docs['orders/AF-1001'].status, s.docs['orders/AF-1001'].cr]);
    // restore it
    await page.click('.oc[data-oid="AF-1001"] .lnk'); await page.waitForSelector('.sheet');
    await page.click('.sheet button:has-text("إعادة الطلب")'); await page.click('.sheet #ay'); await page.waitForTimeout(500);
    s = await F(page);
    check('S6b restore reaches Firestore (out, cr cleared)', s.docs['orders/AF-1001'].status === 'out' && !s.docs['orders/AF-1001'].cr, s.docs['orders/AF-1001'].status);
    // settle driver1 then undo
    await tab(page, 'المالية');
    await page.click('button[data-u="driver1"]'); await page.click('.sheet #ay'); await page.waitForTimeout(600);
    await page.click('.sheet #an'); await page.waitForTimeout(150);
    s = await F(page);
    const setlKeys = Object.keys(s.docs).filter(k => k.indexOf('setl/') === 0);
    check('S6c settlement writes order dp and a setl record', !!s.docs['orders/AF-1002'].dp && setlKeys.length === 1, [s.docs['orders/AF-1002'].dp, setlKeys]);
    await page.click('.urow button:has-text("تراجع")'); await page.click('.sheet #ay'); await page.waitForTimeout(600);
    s = await F(page);
    const setlAfter = Object.keys(s.docs).filter(k => k.indexOf('setl/') === 0);
    check('S6d undo removes dp (FieldValue.delete) and the setl doc', s.docs['orders/AF-1002'].dp === undefined && setlAfter.length === 0, [s.docs['orders/AF-1002'].dp, setlAfter]);
    // admin creates an order for store1 (counter transaction)
    await tab(page, 'الطلبات');
    await page.click('button:has-text("طلب جديد")'); await page.waitForSelector('#ac');
    await page.fill('#ac', 'ياسمين'); await page.fill('#ap', '0917777777'); await page.fill('#aa', 'طرابلس - سوق الجمعة'); await page.fill('#acc', '80');
    await page.selectOption('#as', 'store1'); await page.click('.sheet button:has-text("إنشاء الطلب")'); await page.waitForTimeout(600);
    s = await F(page);
    const newO = s.docs['orders/AF-1003'];
    check('S6e admin order gets next code and counter advances', newO && newO.store === 'store1' && s.docs['meta/counter'].next === 1004, [newO && newO.id, s.docs['meta/counter'].next]);
    // rename store1
    await tab(page, 'المستخدمون');
    await page.click('button[aria-label="تعديل بيانات متجر النور"]'); await page.fill('#rn', 'متجر النور الجديد'); await page.fill('#rph', '0911000007'); await page.click('.sheet button:has-text("حفظ")');
    await page.waitForTimeout(500);
    s = await F(page);
    check('S6f rename reaches users doc', s.docs['users/store1'].name === 'متجر النور الجديد', s.docs['users/store1'].name);
    check('S6f phone edit reaches users doc', s.docs['users/store1'].ph === '0911000007', s.docs['users/store1'].ph);
    // cancel the pending AF-1004 and close the month
    await tab(page, 'الطلبات');
    await page.click('.oc[data-oid="AF-1004"] .lnk'); await page.waitForSelector('.sheet');
    await page.click('.sheet button:has-text("إلغاء الطلب")'); await page.click('.sheet .chp:has-text("طلب مكرر")'); await page.click('#cy'); await page.waitForTimeout(500);
    // the cancelled parcel goes back to the store before the month can archive it
    await page.click('.oc[data-oid="AF-1004"] button:has-text("سُلّم للمتجر")'); await page.click('.sheet #ay'); await page.waitForTimeout(500);
    s = await F(page);
    check('S6f2 cancelled parcel handover reaches Firestore', typeof s.docs['orders/AF-1004'].back === 'number', s.docs['orders/AF-1004'].back);
    await tab(page, 'المالية');
    await page.click('button:has-text("إغلاق الشهر الآن")'); await page.click('.sheet #ay'); await page.waitForTimeout(700);
    s = await F(page);
    const arch = Object.keys(s.docs).filter(k => k.indexOf('archive/') === 0).map(k => s.docs[k]);
    check('S6g month close archives the cancelled order with its count', arch.length === 1 && arch[0].cancelled === 1, arch.map(a => [a.total, a.cancelled]));
    check('S6h archived order is stamped with the period', s.docs['orders/AF-1004'].ar === period, s.docs['orders/AF-1004'].ar);
    check('S6i no page errors', page.errs.length === 0, page.errs);
    await ctx.close();
  }

  // S7: a driver whose profile has no phone adds it himself; only the ph field changes
  {
    const { ctx, page } = await newPage(browser, baseSeed({ docs: { 'users/driver1': { name: 'أحمد', role: 'driver', uid: 'uD' } } }));
    await login(page, 'driver1', 'drv123');
    check('S7a driver without a phone sees the required card', (await page.locator('.phreq').count()) === 1);
    await page.fill('#myph0', '0921112223'); await page.click('.phreq button'); await page.waitForTimeout(600);
    const s = await F(page);
    const d = s.docs['users/driver1'];
    check('S7b own phone reaches the users doc, nothing else changes', d.ph === '0921112223' && d.role === 'driver' && d.uid === 'uD' && d.name === 'أحمد', d);
    check('S7c card goes away', (await page.locator('.phreq').count()) === 0);
    check('S7d no page errors', page.errs.length === 0, page.errs);
    await ctx.close();
  }

  // S9: the price list came back empty from the database: nothing writes an empty list, the admin restores it
  {
    const { ctx, page } = await newPage(browser, baseSeed({ docs: {
      'meta/config': { zones: [], fees: {}, period, closedFor: '', bk: 0, live: 1, zv: 1 },
      'orders/AF-1004': { id: 'AF-1004', store: 'store1', cust: 'مريم', phone: '0915555555', addr: 'جنزور', map: '', note: '', zone: 'x123', zname: 'جنزور', cod: 0, fee: 22, extra: 4, comm: null, drv: null, status: 'pending', driver: '', ar: '', ts: Date.now() - 5e6, log: [{ s: 'created', t: Date.now() - 5e6 }] },
      'orders/AF-1001': { id: 'AF-1001', store: 'store1', cust: 'علي', phone: '0912345678', addr: 'طرابلس', map: '', note: '', zone: 'center', zname: 'وسط البلاد', cod: 120, fee: 17, comm: null, drv: null, status: 'out', driver: 'driver1', ar: '', ts: Date.now() - 3e6, log: [{ s: 'created', t: Date.now() - 3e6 }] }
    } }));
    await login(page, 'admin', 'secret123');
    await page.click('nav.nav button:has-text("الأسعار")'); await page.waitForTimeout(300);
    check('S9a empty price list shows the restore card', (await page.locator('button:has-text("استرجاع الأسعار")').count()) === 1);
    // an unrelated admin save must not write the empty list over the config
    await page.evaluate(() => { const o = findO('AF-1001'); o.note = 'x'; save(); }); await page.waitForTimeout(400);
    let s = await F(page);
    check('S9b no empty price list is written', Array.isArray(s.docs['meta/config'].zones) && s.docs['meta/config'].zones.length === 0 && s.docs['orders/AF-1001'].note === 'x');
    await page.click('button:has-text("استرجاع الأسعار")'); await page.click('#ay'); await page.waitForTimeout(600);
    s = await F(page);
    const z = s.docs['meta/config'].zones, cf = s.docs['meta/config'].fees;
    check('S9c list restored in the database', z.length >= 61, z.length);
    check('S9d a zone known only from orders comes back at its last fee, without the size surcharge', z.some(q => q.id === 'x123' && q.name === 'جنزور' && q.fee === 18) && cf.x123 === 18, z.find(q => q.id === 'x123'));
    check('S9e the old Tripoli blocks are not brought back from old orders; the 47 areas are', !z.some(q => q.id === 'center') && cf.center === undefined && z.filter(q => q.city === 'طرابلس').length === 47);
    check('S9f prices tab lists the zones again', (await page.locator('.zc').count()) >= 61 && (await page.locator('button:has-text("استرجاع الأسعار")').count()) === 0);
    check('S9g no page errors', page.errs.length === 0, page.errs);
    await ctx.close();
  }
  // S10: no config document at all: the admin can still restore it
  {
    const seed = baseSeed({}); delete seed.docs['meta/config'];
    const { ctx, page } = await newPage(browser, seed);
    await login(page, 'admin', 'secret123');
    await page.click('nav.nav button:has-text("الأسعار")'); await page.waitForTimeout(300);
    await page.click('button:has-text("استرجاع الأسعار")'); await page.click('#ay'); await page.waitForTimeout(600);
    const s = await F(page);
    check('S10 missing config is recreated with the prices', s.docs['meta/config'] && s.docs['meta/config'].zones.length >= 61, s.docs['meta/config'] && s.docs['meta/config'].zones.length);
    await ctx.close();
  }

  // S11: finished orders leave the admin's live list (fewer reads), load only where needed; automatic backups
  {
    const T0 = Date.now() - 864e5, SP = T0 + 5000, DP = T0 + 6000;
    const ord = (id, x) => Object.assign({ id, store: 'store1', cust: 'زبون ' + id, phone: '0915550000', addr: 'طرابلس', map: '', note: '', zone: 'center', zname: 'وسط البلاد', cod: 100, fee: 15, comm: 5, drv: 10, status: 'delivered', driver: 'driver1', ar: '', ts: T0, log: [{ s: 'created', t: T0 }] }, x);
    const docs = {
      'orders/AF-2001': ord('AF-2001', { sp: SP, dp: DP }),
      'orders/AF-2002': ord('AF-2002', { sp: SP - 100, dp: DP - 100, ar: 'd' }),
      'orders/AF-2003': ord('AF-2003', { status: 'out' }),
      'orders/AF-2004': ord('AF-2004', { status: 'returned', ar: 'd', comm: null, drv: null }),
      'orders/AF-2005': ord('AF-2005', { dp: DP }),
      'setl/s1': { k: 's1', t: SP, role: 'store', u: 'store1', name: 'متجر النور', amt: 85, n: 1 }
    };
    const { ctx, page } = await newPage(browser, baseSeed({ docs }));
    await login(page, 'admin', 'secret123');
    await page.waitForTimeout(500);
    let s = await F(page);
    const rd = await page.evaluate(() => Object.assign({}, window.__fake.reads));
    check('S11a admin opening the orders tab reads none of the finished orders', !rd['ar=d'] && rd['ar='] > 0, rd);
    check('S11b a finished order is marked done and leaves the live list', s.docs['orders/AF-2001'].ar === 'd', s.docs['orders/AF-2001'].ar);
    let ids = await page.evaluate(() => S.orders.map(o => o.id).filter(i => /^AF-2/.test(i)).sort());
    check('S11c the admin holds only the open and unsettled orders', JSON.stringify(ids) === JSON.stringify(['AF-2003', 'AF-2005']), ids);
    await page.click('nav.nav button:has-text("المالية")'); await page.waitForTimeout(500);
    ids = await page.evaluate(() => S.orders.map(o => o.id).filter(i => /^AF-2/.test(i)).sort());
    check('S11d المالية loads the finished orders too', JSON.stringify(ids) === JSON.stringify(['AF-2001', 'AF-2002', 'AF-2003', 'AF-2004', 'AF-2005']), ids);
    const ndl = await page.evaluate(() => S.orders.filter(o => o.status === 'delivered').length);
    check('S11e month figures count the finished deliveries', ndl >= 3 && (await page.locator('.tile:has-text("تم التسليم")').innerText()).includes(String(ndl)), [ndl, await page.locator('.tile:has-text("تم التسليم")').innerText()]);
    await page.click('button.ghost[data-k="s1"]'); await page.click('#ay'); await page.waitForTimeout(500);
    s = await F(page);
    check('S11f undoing a settlement brings the order back to the live list', s.docs['orders/AF-2001'].ar === '' && s.docs['orders/AF-2001'].sp === undefined, [s.docs['orders/AF-2001'].ar, s.docs['orders/AF-2001'].sp]);
    // automatic backups (ready() starts them 3 s after opening)
    await page.waitForTimeout(3500);
    s = await F(page);
    const cfgB = Object.keys(s.docs).filter(k => /^backups\/cfg-\d\d$/.test(k)), fullB = Object.keys(s.docs).filter(k => /^backups\/full-\d$/.test(k));
    check('S11g the price list is backed up', cfgB.length === 1 && s.docs[cfgB[0]].zones.length > 50, cfgB);
    const allO = Object.keys(s.docs).filter(k => /^orders\//.test(k) && !s.docs[k].ar.startsWith('20')).length;
    check('S11h the whole month is backed up, with every order', fullB.length === 1 && s.docs[fullB[0]].n === allO && s.docs[fullB[0] + '-0'].orders.length === allO && s.docs[fullB[0]].users.length === 3, fullB.map(k => s.docs[k].n));
    check('S11i the time of the full backup is kept in the config', s.docs['meta/config'].bka > 0);
    // restore the prices from the daily backup after they get damaged
    await page.evaluate(() => { S.zones = S.zones.slice(0, 2); save(); }); await page.waitForTimeout(300);
    await page.click('nav.nav button:has-text("المستخدمون")'); await page.waitForTimeout(300);
    await page.click('button:has-text("النسخ التلقائية")'); await page.waitForSelector('#bkl .urow', { timeout: 4000 });
    check('S11j the backups sheet lists the full and the price backups', (await page.locator('#bkl .urow').count()) === 2);
    await page.click('#bkl button:text-is("استرجاع")'); await page.click('#ay'); await page.waitForTimeout(400);
    s = await F(page);
    check('S11k prices restored from the daily backup', s.docs['meta/config'].zones.length > 50, s.docs['meta/config'].zones.length);
    check('S11l no page errors', page.errs.length === 0, page.errs);
    await ctx.close();
    // the store still sees its finished orders of the month
    const st = await newPage(browser, baseSeed({ docs }));
    await login(st.page, 'store1', 'store123'); await st.page.waitForTimeout(400);
    const sids = await st.page.evaluate(() => S.orders.map(o => o.id).filter(i => /^AF-2/.test(i)).sort());
    check('S11m the store sees its live and finished orders', JSON.stringify(sids) === JSON.stringify(['AF-2001', 'AF-2002', 'AF-2003', 'AF-2004', 'AF-2005']), sids);
    await st.ctx.close();
    // rules not published yet: backups fail quietly and the admin is told
    const nb = await newPage(browser, baseSeed({ docs }));
    await nb.page.evaluate(() => { window.__fake.opts.noBackups = true; });
    await login(nb.page, 'admin', 'secret123'); await nb.page.waitForTimeout(3800);
    await nb.page.click('nav.nav button:has-text("المستخدمون")'); await nb.page.waitForTimeout(300);
    check('S11n backups blocked by old rules: a warning, no crash', (await nb.page.locator('text=النسخ التلقائية متوقفة').count()) === 1 && nb.page.errs.length === 0, nb.page.errs);
    await nb.ctx.close();
  }

  // S12: proof of delivery photo in the cloud: the driver saves it, the order is marked, the store sees it; old photos go at month close
  {
    const T0 = Date.now() - 3600e3;
    const ord = (id, x) => Object.assign({ id, store: 'store1', cust: 'زبون ' + id, phone: '0915550000', addr: 'طرابلس', map: '', note: '', zone: 'center', zname: 'وسط البلاد', cod: 100, fee: 15, comm: 5, drv: 10, status: 'out', driver: 'driver1', ar: '', ts: T0, log: [{ s: 'created', t: T0 }] }, x);
    const docs = { 'orders/AF-3001': ord('AF-3001'), 'pod/AF-0999': { id: 'AF-0999', t: T0 - 90 * 864e5, m: '2020-01', img: 'data:image/jpeg;base64,old' } };
    const dv = await newPage(browser, baseSeed({ docs }));
    await login(dv.page, 'driver1', 'drv123'); await dv.page.waitForTimeout(300);
    const photo = await dv.page.screenshot({ clip: { x: 0, y: 0, width: 240, height: 180 } });
    if (await dv.page.locator('.tkm:has-text("AF-3001")').count()) await dv.page.click('.tkm:has-text("AF-3001") button'); await dv.page.click('.tk:has-text("AF-3001") button:has-text("تم التسليم")'); await dv.page.waitForSelector('#podok');
    await dv.page.setInputFiles('.sheet input[type=file]', { name: 'p.png', mimeType: 'image/png', buffer: photo });
    await dv.page.waitForSelector('#podp img', { timeout: 4000 }); await dv.page.click('#podok'); await dv.page.waitForTimeout(700);
    let s = await F(dv.page);
    check('S12a the driver saves the photo in pod/ and the order is delivered with pod', s.docs['pod/AF-3001'] && s.docs['pod/AF-3001'].img.startsWith('data:image/jpeg') && s.docs['pod/AF-3001'].by === 'driver1' && s.docs['orders/AF-3001'].status === 'delivered' && s.docs['orders/AF-3001'].pod > 0, [!!s.docs['pod/AF-3001'], s.docs['orders/AF-3001'].status]);
    check('S12b the photo is not stored inside the order', !('img' in s.docs['orders/AF-3001']));
    check('S12c no page errors (driver)', dv.page.errs.length === 0, dv.page.errs);
    const state = s.docs; await dv.ctx.close();
    const sp = await newPage(browser, baseSeed({ docs: state }));
    await login(sp.page, 'store1', 'store123'); await sp.page.waitForTimeout(300);
    await sp.page.evaluate(() => showOrder('AF-3001')); await sp.page.click('.sheet summary:has-text("صورة التسليم")');
    await sp.page.waitForSelector('.podv img', { timeout: 4000 }).catch(() => {});
    check('S12d the store sees the photo of its order', (await sp.page.locator('.podv img').count()) === 1);
    await sp.ctx.close();
    // month close by the admin removes photos older than the month being closed
    const ad = await newPage(browser, baseSeed({ docs: state }));
    await login(ad.page, 'admin', 'secret123'); await ad.page.waitForTimeout(300);
    await ad.page.evaluate(() => podClean(S.period)); await ad.page.waitForTimeout(400);
    s = await F(ad.page);
    check('S12e month close removes old photos and keeps this month\'s', !s.docs['pod/AF-0999'] && !!s.docs['pod/AF-3001']);
    await ad.ctx.close();
  }

  // S13: a store or driver reads only its own account; names and phones come on its orders; closed months open read only
  {
    const T0 = Date.now() - 3600e3, OLDT = T0 - 40 * 864e5;
    const ord = (id, x) => Object.assign({ id, store: 'store1', cust: 'زبون ' + id, phone: '0915550000', addr: 'طرابلس', map: '', note: '', zone: 'center', zname: 'وسط البلاد', cod: 100, fee: 15, comm: 5, drv: 10, status: 'out', driver: 'driver1', ar: '', ts: T0, log: [{ s: 'created', t: T0 }, { s: 'assigned', d: 'driver1', t: T0 }] }, x);
    const docs = {
      'users/store9': { name: 'متجر سري', role: 'store', uid: 'u9', ph: '0919999999' },
      'orders/AF-4001': ord('AF-4001'),
      'orders/AF-0101': ord('AF-0101', { ar: '2026-10', status: 'delivered', cod: 250, sp: OLDT, dp: OLDT, ts: OLDT }),
      'orders/AF-0102': ord('AF-0102', { ar: '2026-10', status: 'returned', reason: 'الزبون رفض', comm: null, drv: null, ts: OLDT }),
      'orders/AF-0099': ord('AF-0099', { ar: '2026-09', status: 'delivered', sp: OLDT, dp: OLDT, ts: OLDT }),
      'archive/2026-10-1': { k: '2026-10-1', t: OLDT, label: '2026-10', date: '31/10/2026', total: 2, delivered: 1, returned: 1, cancelled: 0, cod: 250, fees: 15, comm: 5, drv: 10, bz: {}, dp: {} }
    };
    const ad = await newPage(browser, baseSeed({ docs })); const p = ad.page;
    await login(p, 'admin', 'secret123'); await p.waitForTimeout(600);
    let s = await F(p); const o = s.docs['orders/AF-4001'];
    check('S13a the admin writes the store and driver names and phones on the order', o.snm === s.docs['users/store1'].name && o.sph === s.docs['users/store1'].ph && o.dnm === s.docs['users/driver1'].name && o.dph === s.docs['users/driver1'].ph, [o.snm, o.sph, o.dnm, o.dph]);
    const w1 = await p.evaluate(() => { render(); return S.orders.reduce((n, x) => n + stamp(x), 0); });
    check('S13b nothing is rewritten when the names did not change', w1 === 0, w1);
    await p.click('nav.nav button:has-text("الأرشيف")'); await p.waitForTimeout(300); await p.click('.amenu:has-text("تقارير الأشهر")');
    await p.click('button[data-l="2026-10"]'); await p.waitForSelector('#ool .oc', { timeout: 4000 });
    const ids = await p.locator('#ool .oc').evaluateAll(a => a.map(e => e.dataset.oid).sort());
    check('S13c a closed month opens with its own orders only', JSON.stringify(ids) === JSON.stringify(['AF-0101', 'AF-0102']), ids);
    await p.fill('#oq', '0102'); await p.waitForTimeout(100);
    check('S13d search inside the closed month', (await p.locator('#ool .oc').count()) === 1);
    await p.fill('#oq', ''); await p.click('.chp[data-f="delivered"]'); await p.waitForTimeout(100);
    check('S13e filter inside the closed month', (await p.locator('#ool .oc').count()) === 1);
    await p.click('#ool .oc'); await p.waitForSelector('.sheet .tl');
    const sh = await p.locator('.sheet').innerText();
    check('S13f the order opens read only, with amounts and history', sh.includes('AF-0101') && sh.includes('250') && sh.includes('للاطلاع فقط') && (await p.locator('.sheet input, .sheet select').count()) === 0, sh.slice(0, 120));
    await p.evaluate(() => { closeSheet(); openArch('rep'); });
    await p.fill('#ofc', '0099'); await p.click('button:has-text("بحث")'); await p.waitForSelector('.sheet .tl', { timeout: 4000 });
    check('S13g an order is found by code in any closed month', (await p.locator('.sheet').innerText()).includes('AF-0099'));
    await p.evaluate(() => { closeSheet(); render(); save(); }); await p.waitForTimeout(300);
    s = await F(p);
    check('S13h browsing closed months changes nothing', s.docs['orders/AF-0101'].ar === '2026-10' && !(await p.evaluate(() => S.orders.some(x => x.id === 'AF-0101'))));
    // the delivered sheet reaches into closed months
    await p.evaluate(() => { window.print = () => {}; T = 'orders'; render(); printSheet('driver'); }); await p.selectOption('#pdr', 'driver1'); await p.selectOption('#pty', 'dl');
    await p.fill('#pf', await p.evaluate(() => ymdv(Date.now() - 80 * 864e5)));
    await p.evaluate(() => { S.archive[0].label = '2026-10'; const f = document.getElementById('pf'); if (f.value > '2026-10-01') f.value = '2026-10-01'; });
    await p.click('.sheet button.pri:has-text("طباعة")'); await p.waitForTimeout(500);
    const dvs = await p.locator('#prt .dsh').innerText();
    check('S13m the delivered sheet includes a closed month', dvs.includes('AF-0101') && !dvs.includes('AF-0102') && !dvs.includes('AF-4001'), dvs.slice(0, 90));
    check('S13i no page errors (admin)', p.errs.length === 0, p.errs);
    const state = s.docs; await ad.ctx.close();
    for (const [u, pw, other] of [['store1', 'store123', 'driver1'], ['driver1', 'drv123', 'store1']]) {
      const x = await newPage(browser, baseSeed({ docs: state })); await login(x.page, u, pw); await x.page.waitForTimeout(500);
      const r = await x.page.evaluate(async (u) => ({ us: S.users.map(a => a.u), leak: JSON.stringify(S).includes('0919999999'),
        list: await DB.collection('users').get().then(() => 'read', () => 'denied'), one: await DB.doc('users/store9').get().then(() => 'read', () => 'denied'), own: await DB.doc('users/' + u).get().then(() => 'read', () => 'denied') }), u);
      check('S13j ' + u + ' holds only its own account and is denied the others', JSON.stringify(r.us) === JSON.stringify([u]) && !r.leak && r.list === 'denied' && r.one === 'denied' && r.own === 'read', r);
      const nm = await x.page.evaluate(o => [un(o), uph(o), msgFor(findO('AF-4001')), lblHtml(findO('AF-4001'))], other);
      const want = state['users/' + other];
      check('S13k ' + u + ' still sees the name and phone of ' + other + ', also on the label and message', nm[0] === want.name && nm[1] === want.ph && nm[2].includes(want.ph) && nm[3].includes(want.ph), nm.slice(0, 2));
      check('S13l no page errors (' + u + ')', x.page.errs.length === 0, x.page.errs);
      await x.ctx.close();
    }
  }

  { // S14: a driver whose only order is delivered and settled with him (the store still waits for its cash) can be deleted
    const x = await newPage(browser, baseSeed({ docs: {
      'users/driver9': { name: 'محمود', role: 'driver', uid: 'u9', ph: '0921000009' }, 'logins/driver9': { v: 1 },
      'orders/AF-1050': { id: 'AF-1050', store: 'store1', cust: 'زبون', phone: '0912345678', addr: 'طرابلس', map: '', note: '', zone: 'sub', zname: 'ضواحي طرابلس', cod: 813, fee: 25, comm: 25, drv: 0, status: 'delivered', driver: 'driver9', ar: '', ts: now, dp: now, log: [{ s: 'created', t: now }] } } }));
    await login(x.page, 'admin', 'secret123'); await x.page.waitForTimeout(500);
    await x.page.evaluate(() => { T = 'users'; render(); }); await x.page.waitForTimeout(500);
    await x.page.evaluate(() => delUser('driver9')); await x.page.waitForSelector('#ay', { timeout: 3000 }); await x.page.click('#ay'); await x.page.waitForTimeout(500);
    const s9 = await F(x.page), o9 = s9.docs['orders/AF-1050'];
    check('S14 the account is deleted, its order keeps the name, status and settlement', !s9.docs['users/driver9'] && o9.dnm === 'محمود' && o9.status === 'delivered' && o9.dp === now && o9.driver === 'driver9', o9);
    check('S14b the name still shows, and no page errors', await x.page.evaluate(() => un('driver9')) === 'محمود' && x.page.errs.length === 0, x.page.errs);
    await x.ctx.close();
  }

  { // S15: the warehouse employee
    const O = (i, st, x) => Object.assign({ id: 'AF-' + i, store: 'store1', cust: 'زبون ' + i, phone: '09123400' + (i % 100 + 10), addr: 'طرابلس', map: '', note: '', zone: 'sub', zname: 'ضواحي طرابلس', cod: 80, fee: 25, comm: 5, drv: 20, status: st, driver: /request|pending/.test(st) ? '' : 'driver1', ar: '', ts: now, log: [{ s: 'created', t: now }] }, x);
    const docs = { 'users/hassan': { name: 'حسن', role: 'staff', uid: 'uH', ph: '' }, 'logins/hassan': { v: 1 }, 'meta/counter': { next: 1100 } };
    [O(1031, 'request'), O(1032, 'request'), O(1033, 'failed', { reason: 'لا يرد' }), O(1034, 'atoffice'), O(1035, 'cancelled', { prev: 'out' }), O(1036, 'delivered'), O(1037, 'delivered', { ar: 'd' })].forEach(o => docs['orders/' + o.id] = o);
    const seed = baseSeed({ docs }); seed.accounts.push({ email: 'hassan.1@' + D, uid: 'uH', pw: 'hassan123' });
    const x = await newPage(browser, seed), p = x.page; await login(p, 'hassan', 'hassan123');
    const doc = async id => (await F(p)).docs['orders/' + id], last = o => o.log[o.log.length - 1];
    const yes = async () => { await p.waitForSelector('#ay', { timeout: 3000 }); await p.click('#ay'); await p.waitForTimeout(250); };
    const txt = await p.locator('#app').innerText();
    check('S15 the employee lands on the orders, with no other tab', await p.locator('.qa').count() === 1 && await p.locator('nav.nav').count() === 0 && !/المالية|الأسعار|المستخدمون|الأرشيف/.test(txt) && !txt.includes('رقم هاتفك مطلوب'));
    check('S15b no deliver or fail button on his cards', await p.locator('#ol button:has-text("تم التسليم"), #ol button:has-text("فشل")').count() === 0 && await p.locator('#ol .oc').count() > 3);
    await p.evaluate(() => accept('AF-1031')); await p.waitForTimeout(200);
    let o = await doc('AF-1031'); check('S15c accepts a request, signed with his name', o.status === 'pending' && last(o).by === 'hassan' && o.comm === 5, last(o));
    await p.evaluate(() => assign('AF-1031', 'driver1')); await p.waitForTimeout(200);
    o = await doc('AF-1031'); check('S15d gives it to a driver, with the names the driver needs', o.status === 'out' && o.driver === 'driver1' && o.dnm === 'أحمد' && o.snm === 'متجر النور', o);
    await p.evaluate(() => { scanSheet(); scMode('drv'); SC.d = 'driver1'; onScan('AF-1032'); }); await p.waitForTimeout(200);
    o = await doc('AF-1032'); check('S15e a scan accepts and assigns in one step', o.status === 'out' && o.log.filter(e => e.by === 'hassan').length === 2);
    await p.evaluate(() => { closeSheet(); atOffice('AF-1033'); }); await yes(); check('S15f receives a return', (await doc('AF-1033')).status === 'atoffice');
    await p.evaluate(() => toStore('AF-1034')); await yes(); check('S15g hands a return to its store', (await doc('AF-1034')).status === 'returned');
    await p.evaluate(() => toStore('AF-1035')); await yes(); check('S15h hands back a cancelled parcel', typeof (await doc('AF-1035')).back === 'number');
    await p.evaluate(() => assign('AF-1031', '')); await p.waitForTimeout(200); check('S15i takes a parcel back from a driver', (await doc('AF-1031')).status === 'pending');
    await p.evaluate(() => { adminOrderSheet(); const s = (i, v) => { document.getElementById(i).value = v; }; s('ac', 'زبون جديد'); s('ap', '0917776655'); s('aa', 'شارع النصر'); adminAddOrder(); }); await p.waitForTimeout(500);
    o = await doc('AF-1100'); check('S15j adds an order for a store at the zone price, without a commission', !!o && o.status === 'pending' && o.fee === (await F(p)).docs['meta/config'].fees[o.zone] && o.comm === null && o.log[0].by === 'hassan', o);
    await p.evaluate(() => showOrder('AF-1032')); const sh = await p.locator('.sheet').innerText();
    check('S15k the order sheet hides money and admin tools, and names who did what', !/عمولة|حصة المندوب|تسوية|تصحيح الحالة|إلغاء الطلب|حذف الطلب|زيادة على/.test(sh) && sh.includes('بواسطة حسن'), sh.slice(0, 80));
    await p.evaluate(() => { closeSheet(); printSheet('driver'); }); check('S15l the delivered sheet with its money is not offered', await p.locator('#pty option').count() === 1); await p.evaluate(() => closeSheet());
    // around the screens: the functions and the database itself refuse
    const before = JSON.stringify((await F(p)).docs);
    await p.evaluate(() => { setStatus('AF-1032', 'delivered'); setComm('AF-1032'); setExtra('AF-1032'); cancelSheet('AF-1032'); pickUp('AF-1031'); renameSheet('store1'); });
    const tr = await p.evaluate(async () => { const no = async f => { try { await f(); return 'WRITTEN'; } catch (e) { return e.code; } }, by = [{ s: 'x', by: 'hassan', t: 1 }], w = (p, d) => no(() => DB.doc(p).update(d));
      return { deliver: await w('orders/AF-1032', { status: 'delivered', log: by }), cod: await w('orders/AF-1032', { cod: 1, log: by }), comm: await w('orders/AF-1032', { comm: 0, log: by }), cancel: await w('orders/AF-1032', { status: 'cancelled', log: by }), unsigned: await w('orders/AF-1031', { status: 'out', driver: 'driver1', log: [{ s: 'assigned', t: 1 }] }),
        toStoreAcc: await w('orders/AF-1031', { status: 'out', driver: 'store1', log: by }), delivered: await w('orders/AF-1036', { status: 'out', log: by }), price: await w('meta/config', { live: 0 }), role: await w('users/hassan', { role: 'admin' }), del: await no(() => DB.doc('orders/AF-1031').delete()), setl: await no(() => DB.doc('setl/x').set({ u: 'store1' })), user: await no(() => DB.doc('users/z').set({ role: 'admin' })) }; });
    check('S15m delivering, money, cancelling, deleting, prices, accounts and unsigned steps are all refused', Object.values(tr).every(v => v === 'permission-denied') && JSON.stringify((await F(p)).docs) === before, tr);
    check('S15n no page errors', p.errs.length === 0, p.errs);
    await x.ctx.close();
    // the admin adds an employee without a phone
    const ad = await newPage(browser, baseSeed({ docs: { 'orders/AF-1031': O(1031, 'pending', { log: [{ s: 'accepted', t: now, by: 'gone1' }] }) } })); await login(ad.page, 'admin', 'secret123'); await tab(ad.page, 'المستخدمون');
    await ad.page.selectOption('#ur', 'staff'); const seen = await ad.page.locator('#urn').isVisible();
    await ad.page.fill('#un', 'حسن'); await ad.page.fill('#uu', 'hassan'); await ad.page.fill('#up', 'hassan123'); await ad.page.click('button[onclick="addUser()"]'); await ad.page.waitForTimeout(900);
    const u = (await F(ad.page)).docs['users/hassan'];
    check('S16 the admin adds a warehouse employee, phone optional', seen && !!u && u.role === 'staff' && (await ad.page.locator('main').innerText()).includes('موظف مخزن'), u);
    await ad.page.evaluate(() => showOrder('AF-1031')); check('S16b a step by a deleted employee still shows his username', (await ad.page.locator('.sheet').innerText()).includes('بواسطة gone1') && ad.page.errs.length === 0, ad.page.errs);
    await ad.ctx.close();
  }

  // S17: the office shares move out of meta/config, which stores and drivers can read, into meta/oc
  {
    const zs = () => [{ id: 'center', name: 'وسط البلاد', fee: 15, fixed: 1, oc: 4 }, { id: 'sub', name: 'ضواحي طرابلس', fee: 25, fixed: 1 }];
    const cfg = zones => ({ zones, fees: { center: 15, sub: 25 }, period, closedFor: '', bk: 0, live: 1, zv: 99 });
    const pub = d => d['meta/config'].zones.filter(z => 'oc' in z).length;
    const a = await newPage(browser, baseSeed({ docs: { 'meta/config': cfg(zs()) } })), p = a.page; await login(p, 'admin', 'secret123');
    let d = (await F(p)).docs;
    check('S17 the shares are moved to the admin-only document', pub(d) === 0 && JSON.stringify(d['meta/oc']) === '{"m":{"center":4}}', d['meta/oc']);
    check('S17b the admin still sees them and they still apply', await p.evaluate(() => zoneOc({ zone: 'center' })) === 4 && d['orders/AF-1004'].comm === 4, d['orders/AF-1004'].comm);
    await p.evaluate(() => { ocSheet('sub'); document.getElementById('ocx').value = '7'; }); await p.click('.sheet button:has-text("حفظ")'); await p.waitForTimeout(250);
    d = (await F(p)).docs; check('S17c a new share is saved there only', pub(d) === 0 && d['meta/oc'].m.sub === 7, d['meta/oc']);
    await p.evaluate(() => { ocSheet('center'); document.getElementById('ocx').value = ''; }); await p.click('.sheet button:has-text("حفظ")'); await p.waitForTimeout(250);
    d = (await F(p)).docs; check('S17d a cleared share stays cleared', !('center' in d['meta/oc'].m) && await p.evaluate(() => zoneOc({ zone: 'center' })) === null, d['meta/oc']);
    await tab(p, 'الطلبات'); await p.click('.cmpb'); await p.waitForTimeout(150);
    check('S18 the short list shows every order and opens it', await p.locator('.ocm').count() > 0 && await p.locator('#ol .oc:not(.ocm)').count() === 0);
    await p.click('.ocm .lnk'); check('S18b the order opens from the short list', await p.locator('.sheet .code').count() === 1); await p.evaluate(() => closeSheet());
    await p.reload(); await login(p, 'admin', 'secret123').catch(() => {}); check('S18c the choice is remembered', await p.locator('.ocm').count() > 0);
    await tab(p, 'المستخدمون'); check('S18d delete is not in the list, it is inside edit', await p.locator('.udel').count() === 0); await p.evaluate(() => renameSheet('store1')); check('S18e', await p.locator('.sheet .udel').count() === 1); await p.evaluate(() => closeSheet());
    await p.waitForTimeout(3200); const n = d && (await F(p)).writes.length; await p.waitForTimeout(400); check('S17e it settles, no endless writing', (await F(p)).writes.length === n && p.errs.length === 0, p.errs);
    await a.ctx.close();
    // the new page before the new rules are published: everything goes on as before
    const b = await newPage(browser, baseSeed({ docs: { 'meta/config': cfg(zs()) } })), q = b.page; await q.evaluate(() => { window.__fake.opts.noOc = true; }); await login(q, 'admin', 'secret123');
    await q.evaluate(() => { ocSheet('sub'); document.getElementById('ocx').value = '7'; }); await q.click('.sheet button:has-text("حفظ")'); await q.waitForTimeout(250);
    d = (await F(q)).docs; check('S17f with the old rules the shares stay in the price list and saving works', pub(d) === 2 && !d['meta/oc'] && await q.locator('nav.nav').count() === 1 && q.errs.length === 0, q.errs);
    await b.ctx.close();
    const c = await newPage(browser, baseSeed({ docs: { 'meta/oc': { m: { center: 4 } } } })); await login(c.page, 'driver1', 'drv123');
    check('S17g a driver cannot read the shares', await c.page.evaluate(() => DB.doc('meta/oc').get().then(() => 'READ', e => e.code)) === 'permission-denied');
    // a step the driver's phone has not seen is kept when he delivers
    await c.page.evaluate(() => { window.__fake.DBS['orders/AF-1001'].log.push({ s: 'told', t: 5, by: 'hassan' }); const o = findO('AF-1001'); o.status = 'delivered'; lg(o, { s: 'delivered', by: 'driver' }); save(); }); await c.page.waitForTimeout(250);
    const lgs = (await F(c.page)).docs['orders/AF-1001'].log.map(e => e.s).join();
    check('S17h delivering adds to the log and keeps steps the phone had not seen', lgs === 'created,assigned,told,delivered', lgs);
    await c.ctx.close();
  }

  { // S30: an older version on another device keeps undoing our automatic change: we must stop answering
    const x = await newPage(browser, baseSeed({ docs: { 'orders/AF-1060': { id: 'AF-1060', store: 'store1', cust: 'ز', phone: '0912345678', addr: 'ط', map: '', note: '', zone: 'sub', zname: 'ضواحي طرابلس', cod: 80, fee: 25, comm: 25, drv: 0, pk: 1, sp: now, status: 'delivered', driver: '', ar: '', ts: now, log: [{ s: 'created', t: now }] } } }));
    await login(x.page, 'admin', 'secret123'); await tab(x.page, 'المالية');
    const n = await x.page.evaluate(async () => { let c = 0; for (let i = 0; i < 25; i++) { await new Promise(r => setTimeout(r, 60)); if (window.__fake.DBS['orders/AF-1060'].ar === 'd') { c++; await DB.doc('orders/AF-1060').update({ ar: '' }); } } return c; });
    check('S30 an automatic change that is undone again and again is dropped after two tries', n === 2, n);
    check('S30b the quota message is in plain Arabic', await x.page.evaluate(() => fbErr({ code: 'resource-exhausted' }).includes('حصة Firebase')) && x.page.errs.length === 0, x.page.errs);
    await x.ctx.close();
  }

  { // S40: quick entry, distribution, late reminder, customer record, tracking link
    const Z = [{ id: 'gh', name: 'غدامس', city: 'غدامس', fee: 20, oc: 20 }, { id: 'dj', name: 'درج', city: 'درج', fee: 20, oc: 20 }];
    const O = (i, st, x) => Object.assign({ id: 'AF-' + i, store: 'store1', cust: 'زبون ' + i, phone: '09177000' + (i % 100), addr: 'درج', map: '', note: '', zone: 'dj', zname: 'درج', cod: 100, fee: 20, comm: 20, drv: 0, status: st, driver: /request|pending/.test(st) ? '' : 'driver1', ar: '', ts: now, log: [{ s: 'created', t: now }].concat(/request|pending/.test(st) ? [] : [{ s: 'assigned', d: 'driver1', t: now }]) }, x);
    const mk = (extra, o2) => { const d = { 'meta/config': { zones: Z, fees: { gh: 20, dj: 20 }, period: new Date(now).toISOString().slice(0, 7), closedFor: '', bk: now, bka: now, live: 1, zv: 5 }, 'meta/counter': { next: 1300 }, 'users/hassan': { name: 'حسن', role: 'staff', uid: 'uH', ph: '' }, 'logins/hassan': { v: 1 }, 'users/driver2': { name: 'خالد', role: 'driver', uid: 'uD2', ph: '0921000009' }, 'logins/driver2': { v: 1 } };
      extra.forEach(o => d['orders/' + o.id] = o); const s = baseSeed(Object.assign({ docs: d }, o2)); s.tell = 1; s.accounts.push({ email: 'hassan.1@' + D, uid: 'uH', pw: 'hassan123' }); return s; };
    const old = 9 * 864e5;
    const seed = mk([O(1250, 'pending', { cust: '5104223' }), O(1251, 'out', { log: [{ s: 'created', t: now - old }, { s: 'assigned', d: 'driver1', t: now - old }] }),
      O(1240, 'returned', { ar: '2026-11', phone: '0911206048', reason: 'رفض الاستلام' }), O(1241, 'returned', { ar: 'd', phone: '+218911206048', reason: 'رفض الاستلام' })]);
    const x = await newPage(browser, seed), p = x.page; await login(p, 'admin', 'secret123'); await p.waitForTimeout(500);
    const yes = async () => { await p.waitForSelector('#ay', { timeout: 3000 }); await p.click('#ay'); await p.waitForTimeout(300); };
    await p.evaluate(() => adminOrderSheet()); await p.click('.seg2 button:has-text("عدة طلبات")');
    await p.selectOption('#qzc', 'غدامس'); await p.fill('#qx', 'المسافر');
    await p.evaluate(() => { const i = document.querySelector('#qr input'), dt = new DataTransfer(); dt.setData('text', '5105769\t0911206048\t0\nالنورس 5109452 0920532260 غدامس 1,794 د.ل\n5130672 09135998371 875\nسطر بدون رقم'); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
    const rows = await p.evaluate(() => QD.r.filter(r => r.join('')));
    check('S40 a pasted list becomes rows: code, phone, amount', JSON.stringify(rows) === JSON.stringify([['5105769', '0911206048', '0'], ['النورس 5109452', '0920532260', '1794'], ['5130672', '09135998371', '875']]), rows);
    await p.click('button:has-text("مراجعة قبل الحفظ")'); await p.waitForTimeout(300);
    const n1 = await p.evaluate(() => [...document.querySelectorAll('.qn:not([hidden])')].map(e => e.parentElement.className + ': ' + e.textContent));
    check('S41 the 11-digit phone is refused and the customer who refused twice is flagged', n1.length === 2 && n1[0].includes('qw') && n1[0].includes('لم يتسلّم 2') && n1[1].includes('qb') && n1[1].includes('11'), n1);
    check('S41b nothing is saved while a row is wrong', !(await F(p)).docs['orders/AF-1300']);
    await p.fill('[data-r="2"][data-k="1"]', '٠٩١٣٥٩٨٣٧١'); await p.fill('[data-r="1"][data-k="0"]', '5109452');
    await p.evaluate(() => { closeSheet(); quickSheet(); }); check('S42 closing the sheet keeps the list', await p.inputValue('[data-r="0"][data-k="0"]') === '5105769' && await p.inputValue('#qx') === 'المسافر');
    await p.click('button:has-text("مراجعة قبل الحفظ")'); await p.waitForTimeout(300); await p.click('button:has-text("حفظ 3 طلب")'); await p.waitForTimeout(500);
    let f = await F(p); const a0 = f.docs['orders/AF-1300'], a2 = f.docs['orders/AF-1302'];
    check('S43 the list is saved in order with its price and commission', f.docs['meta/counter'].next === 1303 && a0.cust === 'المسافر 5105769' && a0.cod === 0 && a0.fee === 20 && a0.comm === 20 && a0.status === 'pending' && a0.snm === 'متجر النور' && a2.phone === '0913598371' && a2.cod === 875 && a2.zname === 'غدامس', [a0, a2]);
    await p.evaluate(() => { quickSheet(); QD.r = [['5105769', '0911206048', '0']]; qKeep(); quickSheet(); }); await p.click('button:has-text("مراجعة قبل الحفظ")'); await p.waitForTimeout(300);
    check('S43b the same code cannot be entered twice', (await p.locator('.qb .qn').innerText()).includes('AF-1300')); await p.evaluate(() => { QD.r = []; qKeep(); closeSheet(); });
    // distribution, one parcel left out
    await p.evaluate(() => distSheet()); await p.selectOption('.dsel[data-c="غدامس"]', 'driver1'); await p.selectOption('.dsel[data-c="درج"]', 'driver2');
    await p.evaluate(() => { document.querySelector('input[value="AF-1301"]').checked = false; distGo(); }); await p.waitForTimeout(500); f = await F(p);
    const g = i => f.docs['orders/AF-' + i], tk = g(1300).tk, tr = f.docs['track/' + tk];
    check('S44 each city goes to its driver, the unticked parcel stays', g(1300).driver === 'driver1' && g(1302).driver === 'driver1' && g(1250).driver === 'driver2' && g(1301).status === 'pending' && g(1300).status === 'out');
    check('S44b the cities remember their drivers', JSON.stringify(f.docs['meta/config'].cd) === '{"غدامس":"driver1","درج":"driver2"}' || (f.docs['meta/config'].cd['غدامس'] === 'driver1' && f.docs['meta/config'].cd['درج'] === 'driver2'), f.docs['meta/config'].cd);
    check('S45 a tracking page is written, without the customer\'s name, address or amount', /^[A-Za-z0-9]{20}$/.test(tk) && !!tr && tr.st === 'out' && tr.dn === 'أحمد' && Object.keys(tr).sort().join() === 'c,dn,dp,id,st,t', tr);
    check('S45b orders already with a driver get their link too', !!g(1251).tk && !!f.docs['track/' + g(1251).tk]);
    check('S45c the customer message carries the link', await p.evaluate(tk => decodeURIComponent(wa(findO('AF-1300'))).includes('t.html#' + tk), tk));
    const lu = await p.evaluate(() => { setF('late'); return [...document.querySelectorAll('.wait a')].map(a => [a.innerText.trim(), decodeURIComponent(a.href)]); });
    check('S46 the late reminder opens WhatsApp to the driver with the codes', lu.length === 1 && lu[0][0].includes('(1)') && lu[0][1].includes('wa.me/2189') && lu[0][1].includes('1251') && lu[0][1].includes('9 أيام'), lu);
    await p.evaluate(() => { setF(''); showOrder('AF-1301'); }); await p.waitForTimeout(200); check('S47 no page errors for the admin', p.errs.length === 0, p.errs); await p.evaluate(() => closeSheet());
    const docs2 = (await F(p)).docs; await x.ctx.close();
    // the driver finishes an order: the page follows; he cannot touch another one
    const dv = await newPage(browser, Object.assign(mk([]), { docs: docs2 })); await login(dv.page, 'driver1', 'drv123').catch(() => {}); await dv.page.waitForTimeout(600);
    if (await dv.page.evaluate(() => !!U)) {
      await dv.page.evaluate(() => { const o = findO('AF-1300'); o.status = 'delivered'; lg(o, { s: 'delivered' }); save(); }); await dv.page.waitForTimeout(400); const f2 = await F(dv.page);
      check('S48 when the driver delivers, the tracking page says so', f2.docs['orders/AF-1300'].status === 'delivered' && f2.docs['track/' + tk].st === 'delivered', f2.docs['track/' + tk]);
      const no = await dv.page.evaluate(async t => { try { await DB.doc('track/' + t).set({ id: 'AF-1250', st: 'delivered', dn: '', dp: '', c: '', t: 1 }); return 'WRITTEN'; } catch (e) { return e.code; } }, docs2['orders/AF-1250'].tk);
      check('S48b another driver\'s page is refused', no === 'permission-denied', no);
    } else check('S48 driver sign-in in test', false);
    await dv.ctx.close();
    // employee: one order at a time, and distribution
    const e = await newPage(browser, mk([O(1250, 'pending')])); await login(e.page, 'hassan', 'hassan123'); await e.page.waitForTimeout(500);
    await e.page.evaluate(() => { quickSheet(); QD.z = 'gh'; QD.r = [['A1', '0911206048', '5'], ['A2', '0911206049', '6']]; qKeep(); quickSheet(); }); await e.page.click('button:has-text("مراجعة قبل الحفظ")'); await e.page.waitForTimeout(200); await e.page.click('button:has-text("حفظ 2 طلب")'); await e.page.waitForTimeout(700);
    await e.page.evaluate(() => { distSheet(); document.querySelectorAll('.dsel').forEach(s => s.value = 'driver1'); distGo(); }); await e.page.waitForTimeout(500); const fe = (await F(e.page)).docs;
    check('S49 the employee enters a list and distributes it', fe['orders/AF-1301'].driver === 'driver1' && fe['orders/AF-1250'].status === 'out' && !!fe['track/' + fe['orders/AF-1300'].tk] && e.page.errs.length === 0, e.page.errs);
    await e.ctx.close();
    // before the new rules are published: everything works, only the link is missing
    const nr = await newPage(browser, mk([O(1250, 'pending')])); await nr.page.evaluate(() => { window.__fake.opts.noTrack = true; }); await login(nr.page, 'admin', 'secret123'); await nr.page.waitForTimeout(500);
    await nr.page.evaluate(() => { distSheet(); document.querySelector('.dsel').value = 'driver1'; distGo(); }); await nr.page.waitForTimeout(400); const fn = (await F(nr.page)).docs['orders/AF-1250'];
    check('S50 with the old rules orders are still saved, without a link', fn.status === 'out' && !fn.tk && nr.page.errs.length === 0, fn);
    await nr.ctx.close();
    // the default: no customer messages, no tracking pages
    const sd = mk([O(1250, 'pending')]); delete sd.tell; const df = await newPage(browser, sd); await login(df.page, 'admin', 'secret123'); await df.page.waitForTimeout(500);
    await df.page.evaluate(() => { distSheet(); document.querySelector('.dsel').value = 'driver1'; distGo(); }); await df.page.waitForTimeout(400);
    check('S53 no «notify the customer» buttons and no tracking page by default', !(await df.page.locator('#app').innerText()).includes('تبليغ') && !Object.keys((await F(df.page)).docs).some(k => k.startsWith('track/')) && (await F(df.page)).docs['orders/AF-1250'].status === 'out' && df.page.errs.length === 0, df.page.errs);
    await df.ctx.close();
    // a failed save keeps the list
    const q = await newPage(browser, mk([])); await login(q.page, 'admin', 'secret123'); await q.page.waitForTimeout(400);
    await q.page.evaluate(() => { quickSheet(); QD.r = [['A1', '0911206048', '5']]; qKeep(); quickSheet(); DB.runTransaction = () => Promise.reject({ code: 'resource-exhausted' }); }); await q.page.click('button:has-text("مراجعة قبل الحفظ")'); await q.page.waitForTimeout(200); await q.page.click('button:has-text("حفظ 1 طلب")'); await q.page.waitForTimeout(400);
    check('S51 when the quota is used up the list stays on the device', await q.page.inputValue('[data-r="0"][data-k="0"]') === 'A1' && JSON.parse(await q.page.evaluate(() => localStorage.getItem('af_qd'))).r[0][0] === 'A1');
    await q.ctx.close();
    // the customer's page itself
    const c = await (await browser.newContext({ locale: 'ar' })).newPage(); let st = 'out'; const ce = []; c.on('pageerror', e => ce.push(e.message));
    await c.route(/^https?:/, r => /firestore\.googleapis/.test(r.request().url()) ? (/BBBB/.test(r.request().url()) ? r.fulfill({ status: 404, body: '{}' }) : r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ fields: { id: { stringValue: 'AF-1300' }, st: { stringValue: st }, dn: { stringValue: '<img src=x onerror=alert(1)>سالم' }, dp: { stringValue: '0913639687' }, c: { stringValue: 'درج' }, t: { integerValue: String(now) } } }) })) : r.abort());
    const tp = 'file://' + require('path').resolve(__dirname, '../t.html'); await c.goto(tp + '#' + 'A'.repeat(20)); await c.waitForTimeout(300); const t1 = await c.locator('main').innerText();
    st = 'delivered'; await c.click('#r'); await c.waitForTimeout(300); const t2 = await c.locator('main').innerText(); await c.goto('about:blank'); await c.goto(tp + '#' + 'B'.repeat(20)); await c.waitForTimeout(300); const t3 = await c.locator('main').innerText(); await c.goto('about:blank'); await c.goto(tp + '#bad'); const t4 = await c.locator('main').innerText();
    check('S52 the customer page shows the state, the driver, and clear messages for a bad or expired link', t1.includes('طلبك مع المندوب') && t1.includes('سالم') && t1.includes('<img') && t2.includes('تم تسليم طلبك') && t3.includes('لا توجد متابعة') && t4.includes('الرابط غير صحيح') && !ce.length, ce);
    await c.context().close();
  }

  await browser.close();
  results.forEach(r => console.log(r));
  console.log(failures ? failures + ' FAILED' : 'ALL CLOUD CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
