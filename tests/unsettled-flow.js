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
      mk(1004, 'store1', 50, 15, 'delivered', { sp: now - 500 }), mk(1005, 'store2', 70, 15, 'out'), mk(1006, 'store2', 0, 15, 'delivered')];
    d.next = 1007; localStorage.setItem('af_v1', JSON.stringify(d));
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
  await page.click('.urow:has-text("متجر النور") button:has-text("تسوية")'); await page.click('#ay'); await page.waitForTimeout(200);
  const d = await page.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
  check('settling from here marks the store paid', d.orders.filter(o => o.store === 'store1' && o.status === 'delivered').every(o => o.sp) && d.setl[0].amt === 170, d.setl[0]);
  check('the store leaves the list after settling', (await page.locator('.urow').count()) === 1 && (await page.locator('#ol .oc').count()) === 2);
  // finance tab: «عرض الطلبيات» opens the list for that store
  await page.click('nav.nav button:has-text("المالية")'); await page.waitForTimeout(150);
  await page.click('.nsl'); await page.waitForTimeout(150);
  check('finance link opens the store\'s unsettled orders', (await page.locator('h1').innerText()).includes('بدون تسوية') && JSON.stringify((await page.locator('#ol .oc').evaluateAll(a => a.map(e => e.dataset.oid))).sort()) === JSON.stringify(['AF-1003', 'AF-1006']));
  await page.click('.urow button:has-text("تسوية")'); await page.click('#ay'); await page.waitForTimeout(200);
  check('when all are settled, the view says so', (await page.locator('text=كل الطلبيات المسلّمة متسوّية').count()) === 1);
  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); console.log('UNSETTLED FAILED'); process.exit(1); }
  console.log('UNSETTLED PASSED'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
