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
  await page.goto('file://' + APP);
  return { ctx, page };
}

async function login(page, u, p) {
  await page.waitForSelector('.lform', { timeout: 8000 });
  await page.fill('#lu', u); await page.fill('#lp', p);
  await page.click('.lform button[type=submit]');
  await page.waitForTimeout(900);
}
const F = (page) => page.evaluate(() => ({ docs: window.__fake.DBS, writes: window.__fake.writes }));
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
    check('S1b config gets the zones version and the PDF towns', cfg && cfg.zv === 3 && cfg.zones.length > 50 && cfg.fees.x2 === 20 && cfg.fees.h1 === undefined, cfg && [cfg.zv, cfg.zones.length, cfg.fees.x2]);
    check('S1b Daraj and Ghadames carry the fixed 20 office share', cfg && cfg.zones.find(z => z.name === 'درج').oc === 20 && cfg.zones.find(z => z.name === 'غدامس').oc === 20);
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
    s = await F(page);
    const setlKeys = Object.keys(s.docs).filter(k => k.indexOf('setl/') === 0);
    check('S6c settlement writes order dp and a setl record', !!s.docs['orders/AF-1002'].dp && setlKeys.length === 1, [s.docs['orders/AF-1002'].dp, setlKeys]);
    await page.click('.urow button:has-text("تراجع")'); await page.click('.sheet #ay'); await page.waitForTimeout(600);
    s = await F(page);
    const setlAfter = Object.keys(s.docs).filter(k => k.indexOf('setl/') === 0);
    check('S6d undo removes dp (FieldValue.delete) and the setl doc', s.docs['orders/AF-1002'].dp === undefined && setlAfter.length === 0, [s.docs['orders/AF-1002'].dp, setlAfter]);
    // admin creates an order for store1 (counter transaction)
    await tab(page, 'الطلبات');
    await page.click('button:has-text("طلب جديد لمتجر")'); await page.waitForSelector('#ac');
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

  await browser.close();
  results.forEach(r => console.log(r));
  console.log(failures ? failures + ' FAILED' : 'ALL CLOUD CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
