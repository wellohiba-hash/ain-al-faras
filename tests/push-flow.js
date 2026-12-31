// Notifications while the app is closed: registering a phone, signing out, what the service is told after each save, and the real service worker.
// Usage: node tests/push-flow.js index.html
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
const http = require('http'), ROOT = path.dirname(APP);
// the browser's push parts and the service are played here; PU is switched on after sign-in
const MOCK = () => { window.__sent = []; window.__sub = null; window.__n = 0;
  const mk = () => { const e = 'https://fcm.googleapis.com/e' + (++window.__n); return window.__sub = { endpoint: e, toJSON: () => ({ endpoint: e, keys: { p256dh: 'P', auth: 'A' } }), unsubscribe: async () => { window.__sub = null; return true; } }; };
  const reg = { pushManager: { getSubscription: async () => window.__sub, subscribe: async () => mk() }, showNotification: async () => {} };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(reg), getRegistration: async () => reg, register: async () => reg } });
  window.PushManager = function () {}; window.Notification = { permission: 'granted', requestPermission: async () => 'granted' };
  const F0 = window.fetch; window.fetch = async (u, o) => { u = String(u); if (!u.startsWith('https://w.test')) return F0(u, o); if (u.endsWith('/key')) return Response.json({ k: window.__key || 'BAAA' }); window.__sent.push(Object.assign(JSON.parse(o.body), { by: o.headers.authorization })); return Response.json({ ok: 1 }); }; };
const on = async p => { await p.evaluate(MOCK); await p.evaluate(async () => { PU = 'https://w.test'; await pushOn(); render(); }); await p.waitForTimeout(100); return p; };
const sent = p => p.evaluate(() => { const l = window.__sent.splice(0); return l; });
(async () => {
  const b = await chromium.launch(), jobs = [];
  const job = f => jobs.push(f().catch(e => check('CRASH ' + e.message.slice(0, 300), false)));
  job(async () => {
    const d = await on(await open(b, seed([1, 2, 3].map(i => G(i, { snm: 'النور', sph: '0911000001' }))), 'driver1')); let r = await raw(d), v = Object.values(r['push/driver1'].d);
    check('A1 the phone is registered under its own user', r['push/driver1'].r === 'user' && v.length === 1 && v[0].e.includes('/e1') && v[0].p === 'P', r['push/driver1']);
    await d.evaluate(() => pushOn()); check('A2 not again on every opening', await d.evaluate(() => window.__n) === 1);
    await d.evaluate(() => pxSheet('AF-1')); await d.fill('#pxn', 'القميص'); await d.fill('#pxv', '60'); await d.click('.sheet .btn.pri.big'); await d.waitForTimeout(250); let l = await sent(d);
    check('A3 a request tells the service once, without any text', l.length === 1 && l[0].k === 'px' && l[0].id === 'AF-1' && l[0].by === 'Bearer tok-driver1' && Object.keys(l[0]).sort().join() === 'by,id,k,n', l);
    const wa = await d.locator('.pxw').getAttribute('href'); check('A4 the WhatsApp reminder goes to the store with the amounts', wa.startsWith('https://wa.me/218911000001?text=') && decodeURIComponent(wa).includes('60 د.ل بدل 100'), wa);
    await d.evaluate(() => { chSheet('AF-2'); }); await d.fill('#chx', 'سلام'); await d.press('#chx', 'Enter'); await d.waitForTimeout(150); await d.evaluate(() => { closeSheet(); render(); called('AF-3', 'c'); }); await d.waitForTimeout(150); l = await sent(d); check('A5 a message does; a call attempt does not', l.map(x => x.k).join() === 'ms', l);
    await d.evaluate(() => podSheet('AF-3')); await d.click('#podok'); await d.waitForTimeout(250); l = await sent(d); check('A6 a delivery does', l.map(x => x.k + x.id).join() === 'doneAF-3', l);
    await d.evaluate(() => out()); await d.waitForSelector('.lform'); check('A7 signing out stops this phone', await d.evaluate(() => window.__sub === null && !localStorage.getItem('af_pu')) && !d.errs.length, d.errs);
  });
  job(async () => {
    const s = await on(await open(b, seed([G(1, { snm: 'النور', sph: '0911000001', px: { k: 'less', v: 80, n: 'خدش', t: AT + 9, f: AT, a: '' } }), O(5, { status: 'failed', driver: 'driver1', reason: 'x', log: OUT.log.concat({ s: 'failed', t: now }) })]), 'store1'));
    await s.click('.pxs .btn.ok'); await yes(s); let l = await sent(s); check('B1 the answer', l.map(x => x.k).join() === 'pxa', l);
    await s.evaluate(() => { const o = findO('AF-5'); o.rq = { a: 'again', f: lt(o, 'failed'), t: Date.now(), n: '' }; lg(o, { s: 'rq', r: 'x' }); save(); }); await s.waitForTimeout(200); l = await sent(s); check('B2 a decision', l.map(x => x.k).join() === 'rq', l);
    // someone else signs in on the same phone
    await s.evaluate(async () => { localStorage.setItem('af_pu', 'other|BAAA|user|x'); await pushOn(); }); const r = await raw(s); check('B3 another user\'s subscription is dropped, a new one is made', await s.evaluate(() => window.__n) === 2 && Object.values(r['push/store1'].d)[0].e.endsWith('/e2') && !s.errs.length, s.errs);
    // six phones: the oldest leaves
    await s.evaluate(async () => { const D = window.__fake.DBS['push/store1'].d; for (let i = 0; i < 5; i++) D['z' + i] = { e: 'x', p: 'P', a: 'A', t: i + 1 }; localStorage.removeItem('af_pu'); await pushOn(); }); const k = Object.keys((await raw(s))['push/store1'].d); check('B4 five phones at most, the newest stay', k.length === 5 && !k.includes('z0'), k);
  });
  job(async () => {
    const a = await on(await open(b, seed([1, 2, 3].map(i => O(i, { comm: 4, drv: 11 }))), 'admin')); check('C1 the office is registered as the office', (await raw(a))['push/admin'].r === 'office');
    await a.evaluate(() => { S.orders.forEach(o => { o.status = 'out'; o.driver = 'driver1'; lg(o, { s: 'assigned', d: 'driver1' }); }); save(); }); await a.waitForTimeout(250); const l = await sent(a); check('C2 three tasks to one driver are one notice', l.length === 1 && l[0].k === 'assign' && l[0].n === 3, l);
    await a.evaluate(() => { findO('AF-1').note = 'x'; save(); }); await a.waitForTimeout(150); check('C3 an ordinary edit tells nobody', !(await sent(a)).length);
    await a.evaluate(() => showAccount()); check('C4 the account page offers a trial', await a.locator('button:has-text("تجربة")').count() === 1); await a.click('button:has-text("تجربة")'); await a.waitForTimeout(200); check('C5 and asks for it', (await sent(a))[0].k === 'test' && !a.errs.length, a.errs);
  });
  job(async () => {
    const o = await open(b, seed([G(1)]), 'driver1'); await o.evaluate(MOCK); await o.evaluate(async () => { PU = ''; await pushOn(); chSheet('AF-1'); }); await o.fill('#chx', 'سلام'); await o.press('#chx', 'Enter'); await o.waitForTimeout(200);
    check('D1 with no address nothing is registered or sent', !(await sent(o)).length && !(await raw(o))['push/driver1'] && !o.errs.length);
    await o.evaluate(() => { PU = 'https://down.test'; }); await o.evaluate(() => pushOn()); await o.evaluate(() => podSheet('AF-1')); await o.click('#podok'); await o.waitForTimeout(250); check('D2 when the service is down the work goes on', (await raw(o))['orders/AF-1'].status === 'delivered' && !o.errs.length, o.errs);
  });
  // the real service worker of the app, in a real browser
  job(async () => {
    const T = { '.js': 'application/javascript', '.html': 'text/html', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
    const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/blank') { r.setHeader('content-type', 'text/html'); return r.end('<p>x'); } f = path.join(ROOT, f === '/' ? 'index.html' : path.normalize(f)); fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[path.extname(f)] || 'text/plain'); r.end(d); }); }).listen(0, '127.0.0.1'); await new Promise(f => srv.once('listening', f));
    const B = await chromium.launch({ channel: undefined, args: ['--headless=new'] }), at = 'http://127.0.0.1:' + srv.address().port, c = await B.newContext(); await c.grantPermissions(['notifications'], { origin: at }); const p = await c.newPage(); await p.goto(at + '/blank');
    await p.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    const cdp = await c.newCDPSession(p); let reg = ''; cdp.on('ServiceWorker.workerRegistrationUpdated', e => { if (e.registrations[0]) reg = e.registrations[0].registrationId; }); await cdp.send('ServiceWorker.enable'); await p.waitForTimeout(300);
    const deliver = m => cdp.send('ServiceWorker.deliverPushMessage', { origin: at, registrationId: reg, data: JSON.stringify(m) });
    // this hidden browser draws no notices, so the worker's own call is written down instead
    const w = c.serviceWorkers()[0]; await w.evaluate(() => { self.__n = []; self.registration.showNotification = async (t, o) => { self.__n.push(t + '|' + o.body + '|' + o.tag); }; });
    const shown = () => w.evaluate(() => self.__n.slice());
    await deliver({ t: 'رسالة', b: 'والتطبيق مفتوح', g: 'AF-1' }); await p.waitForTimeout(300); const s1 = await shown(); await deliver({ t: 'طلب شحن جديد', b: 'متجر النور', g: 'AF-2', a: 1 }); await p.waitForTimeout(300); const s2 = await shown();
    check('S1 open on the screen: no double notice; the office always gets it', !s1.length && s2.join() === 'طلب شحن جديد|متجر النور|AF-2', [reg, s1, s2]);
    await p.goto('about:blank'); await deliver({ t: 'تم تسليم طلبك', b: 'مريم', g: 'AF-3' }); await new Promise(f => setTimeout(f, 300)); const s3 = await shown(); check('S2 with the app closed it is shown', s3.slice(-1)[0] === 'تم تسليم طلبك|مريم|AF-3', s3);
    await B.close(); srv.close();
  });
  await Promise.all(jobs); await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL PUSH CHECKS PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
