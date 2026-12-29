// Customer pickup from the office, late orders, delivered orders without a driver, hand-corrected statuses, settlement re-check, CSV.
const { chromium } = require('playwright');
const APP = process.argv[2];
let bad = 0;
const check = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? ' :: ' + JSON.stringify(x) : '')); if (!c) bad++; };
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/gstatic|googleapis/, r => r.abort());
  await p.goto('file://' + APP);
  await p.evaluate(() => {
    const d = seed(), n = Date.now(), D = 864e5, z = d.zones.find(q => q.oc == null) || d.zones[0];
    const mk = (i, st, x) => Object.assign({ id: 'AF-' + i, store: 'store1', cust: 'زبون ' + i, phone: '0912345678', addr: 'عنوان', map: '', note: '', zone: z.id, zname: z.name, cod: 100, fee: 20, comm: 5, drv: 15, status: st, driver: 'driver1', ar: '', ts: n - 10 * D, log: [{ s: 'created', t: n - 10 * D }, { s: 'assigned', d: 'driver1', t: n - 5 * D }] }, x);
    d.orders = [mk(1001, 'pending', { driver: '' }), mk(1002, 'out'), mk(1003, 'out'), mk(1004, 'failed', { reason: 'لا يرد' }), mk(1005, 'atoffice'), mk(1006, 'delivered', { driver: '' }),
      mk(1007, 'out', { log: [{ s: 'created', t: n - 10 * D }, { s: 'assigned', d: 'driver1', t: n - D }] }), mk(1008, 'pending', { driver: '', cust: '=HYPERLINK("http://x","y")', phone: '+218912345678' })];
    d.next = 1009; localStorage.setItem('af_v1', JSON.stringify(d));
  });
  await p.reload(); await p.fill('#lu', 'admin'); await p.fill('#lp', 'admin123'); await p.click('.lform button[type=submit]'); await p.waitForSelector('nav.nav');
  await p.evaluate(() => { window.print = () => {}; });
  const yes = async () => { await p.waitForSelector('#ay'); await p.click('#ay'); await p.waitForTimeout(80); };
  const get = i => p.evaluate(i => { const o = findO('AF-' + i); return [o.status, o.driver, o.comm, o.drv, !!o.pk]; }, i);

  check('O1 only orders kept 3 days or more are late', JSON.stringify(await p.evaluate(() => S.orders.filter(isLate).map(o => o.id))) === '["AF-1002","AF-1003"]');
  await p.evaluate(() => setF('late'));
  check('O2 the late filter lists them', await p.locator('#ol .oc').count() === 2 && (await p.locator('#ol').innerText()).includes('5 أيام'));
  await p.evaluate(() => setF(''));
  await p.evaluate(() => pickUp('AF-1001')); await yes();
  check('O3 pickup from the office: no driver, whole fee to the office', JSON.stringify(await get(1001)) === JSON.stringify(['delivered', '', 20, 0, true]), await get(1001));
  check('O4 a delivered order without a driver is flagged', await p.evaluate(() => noDrvSec().includes('AF-1006') && !noDrvSec().includes('AF-1001')));
  await p.evaluate(() => setDrv('AF-1006', 'driver1')); await yes();
  check('O5 naming its driver puts the cash in his account', JSON.stringify(await get(1006)) === JSON.stringify(['delivered', 'driver1', 5, 15, false]) && await p.evaluate(() => held('driver1')) === 100);

  await p.evaluate(() => setStatus('AF-1002', 'delivered')); await yes();
  await p.evaluate(() => setStatus('AF-1004', 'atoffice')); await yes();
  await p.evaluate(() => setStatus('AF-1005', 'returned')); await yes();
  await p.evaluate(() => { const t = ymdv(Date.now()); printDelivered('driver1', rng(t, t), S.orders); }); await p.waitForTimeout(60);
  check('O6 an order set to delivered by hand is on today\'s delivered sheet', (await p.locator('#prt').innerText()).includes('AF-1002'));

  // the data changes while the confirmation is open: nothing is recorded
  await p.evaluate(() => { settle('store', 'store1'); });
  await p.waitForSelector('#ay'); await p.evaluate(() => { findO('AF-1002').cod = 90; }); await p.click('#ay'); await p.waitForTimeout(80);
  check('O7 a settlement whose amount changed meanwhile is refused', await p.evaluate(() => !(S.setl || []).length && !S.orders.some(o => o.sp)));
  await p.evaluate(() => { closeSheet(); findO('AF-1002').cod = 100; settle('store', 'store1'); }); await yes();
  const st = await p.evaluate(() => S.setl[0]);
  check('O8 the store gets cod minus fee of its three delivered orders', st.amt === 240 && st.n === 3, st);
  await p.waitForTimeout(450); await yes(); await p.waitForTimeout(100);
  const sh = await p.locator('#prt').innerText();
  check('O9 the statement lists the return corrected by hand', sh.includes('AF-1005') && sh.includes('AF-1001'));
  await p.evaluate(() => settle('driver', 'driver1')); await yes();
  const dv = await p.evaluate(() => S.setl[0]);
  check('O10 the driver pays for his two orders only, not the pickup', dv.amt === 170 && dv.n === 2, dv);
  await p.waitForTimeout(450); await yes(); await p.waitForTimeout(100);
  check('O11 his statement lists the return brought to the office', (await p.locator('#prt').innerText()).includes('AF-1004'));
  check('O12 a settled pickup counts as finished', await p.evaluate(() => finOrd(findO('AF-1001'))));
  const csv = await p.evaluate(() => { let t = ''; const f = saveFile; saveFile = (n, x) => { t = x; }; exportCsv(); saveFile = f; return t; });
  check('O13 a name that starts like a formula is exported as text, phones stay as typed', csv.includes("'=HYPERLINK") && csv.includes('+218912345678') && !csv.includes("'+218") && csv.includes('استلام من المكتب'));
  // layout: orders start high on a phone, a repeated city is written once, the label carries the company and fits its paper
  const v = await p.evaluate(() => { closeSheet(); T = 'orders'; F = ''; findO('AF-1003').addr = ' ' + znm(findO('AF-1003')); render(); window.scrollTo(0, 0);
    return { top: Math.round(document.querySelector('#ol .oc').getBoundingClientRect().top), addr: document.querySelector('[data-oid="AF-1003"] .addr').innerText.trim(), z: znm(findO('AF-1003')), back: document.querySelectorAll('.wait .btn').length, wide: document.documentElement.scrollWidth <= 390 }; });
  check('O19 the first order starts in the top 45% of a phone screen, and nothing overflows', v.top < 380 && v.wide, v);
  check('O20 a city typed again as the address is shown once', v.addr === v.z);
  await p.evaluate(() => printNow(lblHtml(findO('AF-1003')))); await p.emulateMedia({ media: 'print' }); await p.setViewportSize({ width: 359, height: 520 });
  const lb = await p.evaluate(() => { const l = document.querySelector('#prt .lbl'), h = l.querySelector('.lb-h'); return { t: h.innerText, fit: h.scrollWidth <= h.clientWidth && l.scrollWidth <= l.clientWidth && l.offsetHeight < 520, city: l.querySelector('.lb-to').innerText.split(znm(findO('AF-1003'))).length - 1 }; });
  check('O21 the label shows the company name and phone, fits, and names the city once', lb.t.includes('شركة عين الفرس') && lb.t.includes('0910022099') && lb.fit && lb.city === 1, lb);
  const lg = await p.evaluate(() => { const o = Object.assign({}, findO('AF-1003'), { cust: 'عبدالرحمن محمد الترهوني القماطي المصراتي', cod: 12500, addr: 'شارع الجمهورية، قرب صيدلية الشفاء، العمارة الثالثة، الدور الرابع، الشقة رقم 12، بجانب مدرسة النصر', note: 'الاتصال قبل الوصول بنصف ساعة، والطرد قابل للكسر، ولا يُسلّم إلا لصاحبة الطلب نفسها' }); printNow(lblHtml(o)); const l = document.querySelector('#prt .lbl'); return [l.offsetHeight, l.scrollWidth - l.clientWidth]; });
  check('O25 a long name, address and note still fit one label', lg[0] < 520 && lg[1] <= 0, lg);
  await p.emulateMedia({ media: 'screen' }); await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => { T = 'zones'; render(); });
  check('O22 the price list comes before the commission tool', await p.evaluate(() => !!(document.getElementById('zgs').compareDocumentPosition(document.getElementById('bulk')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  await p.setViewportSize({ width: 360, height: 740 }); await p.evaluate(() => { T = 'fin'; render(); });
  const fx = await p.evaluate(() => ({ stl: [...document.querySelectorAll('.stl')].every(r => r.scrollWidth <= r.clientWidth && r.querySelector('.ut').offsetWidth >= 90), w: [...document.querySelectorAll('.stl')].map(r => [r.scrollWidth, r.clientWidth, r.querySelector('.ut').offsetWidth, r.offsetHeight]), n: document.querySelectorAll('.stl').length, tb: [...document.querySelectorAll('main .tb')].map(e => e.scrollWidth - e.clientWidth) }));
  check('O23 on a 360px phone past settlements keep their shape and the finance tables show every column', fx.stl && fx.n > 0 && fx.tb.every(x => x <= 0), fx);
  await p.evaluate(() => printSetl(S.setl[0].k)); 
  check('O24 a settlement sheet carries the company name and phone', await p.evaluate(() => { const t = document.querySelector('#prt .lb-h').textContent; return t.includes('شركة عين الفرس') && t.includes('0910022099'); }));
  await p.setViewportSize({ width: 390, height: 844 });
  // the store filter
  const pf = await p.evaluate(() => { const keep = S.orders.slice(), o = findO('AF-1003'); const c = (id, x) => Object.assign(JSON.parse(JSON.stringify(o)), { id }, x);
    S.orders.push(c('AF-1901', { store: 'store2', status: 'pending', driver: '' }), c('AF-1902', { store: 'store2', status: 'out', driver: 'driver1' })); T = 'orders'; F = ''; FO = 1; render();
    const ids = () => [...document.querySelectorAll('#ol .oc')].map(e => e.dataset.oid).sort().join(), sel = document.getElementById('fst'), r = {};
    sel.value = 'store2'; sel.onchange(); r.store = ids(); r.count = document.querySelector('.chips .chp b').textContent;
    DF = 'driver1'; render(); r.both = ids(); r.kept = document.getElementById('fst').value; tab('orders'); r.reset = PF === '' && DF === '';
    r.wide = document.documentElement.scrollWidth <= innerWidth; tab('arch'); openArch('dl'); r.arch = !!document.getElementById('fst'); PF = 'store2'; render(); r.archN = document.querySelectorAll('#ol .oc').length; tab('orders'); S.orders = keep; render(); return r; });
  check('O25 the store filter lists one store, updates the counts, works with the driver filter and in the archive', pf.store === 'AF-1901,AF-1902' && pf.count === '2' && pf.both === 'AF-1902' && pf.kept === 'store2' && pf.reset && pf.wide && pf.arch && pf.archN === 0, pf);
  // a store with one prepaid order owes its delivery: shown as a minus amount
  const ng = await p.evaluate(() => { const keep = [S.orders, S.setl], n = Date.now(); S.orders = [Object.assign(JSON.parse(JSON.stringify(findO('AF-1003'))), { id: 'AF-1950', store: 'store2', cod: 0, fee: 20, comm: 20, drv: 0, status: 'delivered', driver: '', pk: 1, sp: undefined })]; S.setl = [{ k: 'n1', t: n, role: 'store', u: 'store2', name: 'م', amt: -20, n: 1 }];
    const d = document.createElement('div'); d.innerHTML = dueSec(); const a = d.querySelector('.amt'); const h = document.createElement('div'); h.innerHTML = setlHtml(); const r = { due: a.textContent, red: a.classList.contains('neg'), who: d.textContent.includes('عليه للمكتب'), past: h.querySelector('.amt').textContent }; S.orders = keep[0]; S.setl = keep[1]; return r; });
  check('O26 a store that owes the office shows a minus amount before and after settling', ng.due === '−20 د.ل' && ng.red && ng.who && ng.past === '−20 د.ل', ng);
  // deleting an account: open work stops it, finished orders do not
  await p.evaluate(() => { delUser('driver1'); });
  check('O15 a driver who still holds parcels cannot be deleted, and the order is named', await p.locator('#ay').count() === 0 && await p.evaluate(() => !!usr('driver1') && document.body.innerText.includes('AF-1003')));
  await p.evaluate(() => { S.orders = S.orders.filter(o => o.status !== 'out'); const o = findO('AF-1002'), v = o.dp; delete o.dp; delUser('driver1'); o.dp = v; });
  check('O16 nor one with unsettled cash', await p.locator('#ay').count() === 0);
  await p.evaluate(() => { const n = usr('driver1').name; window.__n = n; delUser('driver1'); }); await yes();
  const g = await p.evaluate(() => { T = 'fin'; render(); return { gone: !usr('driver1'), name: un('driver1') === window.__n, table: document.querySelector('main').innerText.split('حسب المندوب')[1].includes(window.__n), flag: S.orders.filter(noDrv).length }; });
  check('O17 with only finished orders he is deleted, and his name and totals stay', g.gone && g.name && g.table && g.flag === 0, g);
  await p.evaluate(() => unsettle(S.setl.find(x => x.role === 'driver').k));
  check('O18 a deleted driver\'s settlement cannot be undone', await p.locator('#ay').count() === 0);
  check('O14 no page errors', errs.length === 0, errs);
  await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL OFFICE CHECKS PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
