// Archive → «بدون تسوية مع المتجر»: delivered orders whose money has not gone to the store yet,
// grouped by store with the amount due and a settle button; the finance tab links to it.
// Usage: node tests/unsettled-flow.js <path to a local copy of index.html>
const { chromium } = require('playwright');
const FILE = 'file://' + process.argv[2];
const errors = [];
const check = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); if (!cond) errors.push('FAILED: ' + name); };
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' })).newPage();
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await page.goto(FILE);
  await page.evaluate(() => {
    const d = seed(), now = Date.now(), z = d.zones[0];
    const mk = (n, store, cod, fee, st, extra) => Object.assign({ id: 'AF-' + n, store, cust: 'زبون ' + n, phone: '09100000' + n, addr: 'طرابلس', map: '', note: '', zone: z.id, zname: z.name, cod, fee, comm: 5, drv: fee - 5, status: st, driver: 'driver1', ar: '', ts: now - n * 1000, log: [{ s: 'created', t: now - n * 1000 }] }, extra || {});
    d.orders = [mk(1001, 'store1', 120, 15, 'delivered'), mk(1002, 'store1', 80, 15, 'delivered'), mk(1003, 'store2', 200, 20, 'delivered'),
      mk(1004, 'store1', 50, 15, 'delivered', { sp: now - 500 }), mk(1005, 'store2', 70, 15, 'out'), mk(1006, 'store2', 0, 15, 'delivered'),
      // parcels handed back to store1 before the settlement (on the statement) and one store2 return (not on store1's statement)
      mk(1007, 'store1', 90, 15, 'returned', { comm: null, drv: null, reason: 'الزبون رفض الاستلام', log: [{ s: 'created', t: now - 9000 }, { s: 'returned', t: now - 300 }] }),
      mk(1008, 'store1', 60, 15, 'cancelled', { comm: null, drv: null, prev: 'pending', back: now - 200 }),
      mk(1009, 'store2', 40, 15, 'returned', { comm: null, drv: null, log: [{ s: 'created', t: now - 9000 }, { s: 'returned', t: now - 100 }] })];
    d.next = 1010; localStorage.setItem('af_v1', JSON.stringify(d));
  });
  await page.reload();
  await page.fill('#lu', 'admin'); await page.fill('#lp', 'admin123'); await page.click('.lform button[type=submit]'); await page.waitForSelector('nav.nav');
  await page.click('nav.nav button:has-text("الأرشيف")'); await page.waitForTimeout(150);
  const item = page.locator('.amenu:has-text("بدون تسوية مع المتجر")');
  check('archive menu has the new item with the count of unsettled delivered orders', (await item.locator('.am-n').innerText()) === '4', await item.innerText());
  check('the item shows stores and the total due to them', (await item.innerText()).includes('2 متجر') && (await item.innerText()).includes('335'), await item.innerText());
  await item.click(); await page.waitForTimeout(150);
  check('lists exactly the delivered orders not settled with the store', JSON.stringify((await page.locator('#ol .oc').evaluateAll(a => a.map(e => e.dataset.oid))).sort()) === JSON.stringify(['AF-1001', 'AF-1002', 'AF-1003', 'AF-1006']));
  const rows = await page.locator('.urow').allInnerTexts();
  check('one row per store with its amount (store1 170, store2 165) and its oldest date', rows.every(r => /أقدمها \d{2}\/\d{2}\/\d{4}/.test(r)) && rows.length === 2 && rows.some(r => r.includes('متجر النور') && r.includes('170') && r.includes('2 طلبية')) && rows.some(r => r.includes('متجر الأناقة') && r.includes('165')), rows);
  await page.click('.nsb:has-text("متجر النور")'); await page.waitForTimeout(150);
  check('tapping a store shows only its orders', JSON.stringify((await page.locator('#ol .oc').evaluateAll(a => a.map(e => e.dataset.oid))).sort()) === JSON.stringify(['AF-1001', 'AF-1002']));
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('.urow:has-text("متجر النور") button:has-text("تسوية")'); await page.click('#ay'); await page.waitForTimeout(600);
  check('after settling, the app offers to print the statement', (await page.locator('.sheet .ask').innerText()).includes('كشف التسوية'));
  await page.click('#ay'); await page.waitForTimeout(200);
  const sheet = await page.locator('#prt .dsh').innerText();
  check('statement: store name and phone', sheet.includes('كشف تسوية المتجر: متجر النور') && sheet.includes('0911000001'), sheet.slice(0, 120));
  const rows1 = await page.locator('#prt .dsh table').first().locator('tbody tr').allInnerTexts();
  check('statement: the two delivered orders of this settlement, not the one settled before', rows1.length === 2 && rows1.some(r => r.includes('AF-1001') && r.includes('120') && r.includes('105')) && rows1.some(r => r.includes('AF-1002') && r.includes('65')) && !sheet.includes('AF-1004'), rows1);
  check('statement: totals collected 200, fees 30, paid to the store 170', JSON.stringify(await page.locator('#prt .dsh tfoot td').evaluateAll(t => t.map(x => x.textContent))) === JSON.stringify(['المجموع', '200', '30', '170']) && sheet.includes('المبلغ المدفوع للمتجر'), await page.locator('#prt .dsh tfoot').innerText());
  const rows2 = await page.locator('#prt .dsh table').nth(1).locator('tbody tr').allInnerTexts();
  check('statement: the returned and the cancelled parcel handed back, with the reason; not the other store\'s', rows2.length === 2 && rows2.some(r => r.includes('AF-1007') && r.includes('راجع') && r.includes('الزبون رفض')) && rows2.some(r => r.includes('AF-1008') && r.includes('ملغي')) && !sheet.includes('AF-1009'), rows2);
  check('statement: signature lines', sheet.includes('توقيع المتجر') && sheet.includes('توقيع المكتب'));
  await page.evaluate(() => { document.getElementById('prt').innerHTML = ''; });
  const d = await page.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
  check('settling from here marks the store paid', d.orders.filter(o => o.store === 'store1' && o.status === 'delivered').every(o => o.sp) && d.setl[0].amt === 170, d.setl[0]);
  check('the store leaves the list after settling', (await page.locator('.urow').count()) === 1 && (await page.locator('#ol .oc').count()) === 2);
  // finance tab: «عرض الطلبيات» opens the list for that store
  await page.click('nav.nav button:has-text("المالية")'); await page.waitForTimeout(150);
  await page.click('.nsl'); await page.waitForTimeout(150);
  check('finance link opens the store\'s unsettled orders', (await page.locator('h1').innerText()).includes('بدون تسوية') && JSON.stringify((await page.locator('#ol .oc').evaluateAll(a => a.map(e => e.dataset.oid))).sort()) === JSON.stringify(['AF-1003', 'AF-1006']));
  await page.click('.urow button:has-text("تسوية")'); await page.click('#ay'); await page.waitForTimeout(600);
  await page.click('#an'); await page.waitForTimeout(150);
  check('when all are settled, the view says so', (await page.locator('text=كل الطلبيات المسلّمة متسوّية').count()) === 1);
  // the statement again later, from «آخر التسويات» in المالية; and the store prints its own
  await page.click('nav.nav button:has-text("المالية")'); await page.waitForTimeout(150);
  check('آخر التسويات: each settlement has a «كشف» button', (await page.locator('button[aria-label="طباعة كشف التسوية"]').count()) === 2);
  await page.click('.urow:has-text("متجر الأناقة") button[aria-label="طباعة كشف التسوية"]'); await page.waitForTimeout(200);
  const s2 = await page.locator('#prt .dsh').innerText();
  check('reprint: store2 statement with its own orders and return', s2.includes('كشف تسوية المتجر: متجر الأناقة') && s2.includes('AF-1003') && s2.includes('AF-1006') && s2.includes('AF-1009') && !s2.includes('AF-1001'), s2.slice(0, 200));
  await page.evaluate(() => { document.getElementById('prt').innerHTML = ''; });
  await page.click('button.me'); await page.click('.sheet button:has-text("تسجيل الخروج")'); await page.waitForSelector('.lform');
  await page.fill('#lu', 'store1'); await page.fill('#lp', '1234'); await page.click('.lform button[type=submit]'); await page.waitForSelector('nav.nav');
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('nav.nav button:has-text("حسابي")').catch(() => {}); await page.waitForTimeout(150);
  const sb = page.locator('button[aria-label="طباعة كشف التسوية"]');
  if (!(await sb.count())) { const tabs = await page.locator('nav.nav button').allInnerTexts(); for (const t of tabs) { await page.click('nav.nav button:has-text("' + t.trim().split('\n').pop() + '")'); await page.waitForTimeout(100); if (await sb.count()) break; } }
  check('the store finds its settlement with a «كشف» button', (await sb.count()) === 1);
  await sb.first().click(); await page.waitForTimeout(200);
  check('the store prints its own statement', (await page.locator('#prt .dsh').innerText()).includes('AF-1001'));

  // long lists: 100 cards at a time, «عرض المزيد» adds 100, search still finds anything; a narrow phone never scrolls sideways
  {
    const q = await (await browser.newContext({ viewport: { width: 360, height: 740 }, locale: 'ar' })).newPage();
    q.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
    await q.goto(FILE);
    await q.evaluate(() => { const d = seed(), now = Date.now(), z = d.zones[0]; d.orders = [];
      for (let i = 0; i < 250; i++) d.orders.push({ id: 'AF-' + (1001 + i), store: 'store1', cust: 'زبون باسم طويل جداً جداً للتجربة رقم ' + i, phone: '0912345678', addr: 'طرابلس - شارع طويل جداً قرب المسجد والصيدلية والمدرسة', map: '', note: '', zone: z.id, zname: z.name, cod: 100, fee: 15, comm: 5, drv: 10, status: 'delivered', driver: 'driver1', ar: '', ts: now - i * 60000, log: [{ s: 'created', t: now - i * 60000 }] });
      d.next = 1251; localStorage.setItem('af_v1', JSON.stringify(d)); });
    await q.reload(); await q.fill('#lu', 'admin'); await q.fill('#lp', 'admin123'); await q.click('.lform button[type=submit]'); await q.waitForSelector('nav.nav');
    await q.click('nav.nav button:has-text("الأرشيف")'); await q.click('.amenu:has-text("الطلبيات المسلّمة")'); await q.waitForTimeout(150);
    const n1 = await q.locator('#ol .oc').count(), btn = await q.locator('button.more').innerText();
    await q.click('button.more'); await q.waitForTimeout(100); const n2 = await q.locator('#ol .oc').count();
    await q.fill('#q', 'رقم 249'); await q.waitForTimeout(150); const n3 = await q.locator('#ol .oc').count();
    check('long lists show 100 at a time, with how many are left', n1 === 100 && btn.includes('150'), [n1, btn]);
    check('«عرض المزيد» adds 100 more', n2 === 200, n2);
    check('search still finds an order past the first 100', n3 === 1, n3);
    const sw = await q.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    check('long names and addresses do not push a 360px screen sideways', sw[0] <= sw[1], sw);
  }
  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); console.log('UNSETTLED FAILED'); process.exit(1); }
  console.log('UNSETTLED PASSED'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
