// Delivery settings: the cash limit for drivers (warning card, confirmation before a new order, driver notice, scan note)
// and the proof-of-delivery photo (driver photographs the parcel; the admin and the store see it; it can be made required).
// Usage: node tests/delivery-flow.js <path to a local copy of index.html>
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
    const mk = (n, cod, st, drv, x) => Object.assign({ id: 'AF-' + n, store: 'store1', cust: 'زبون ' + n, phone: '0915550' + n, addr: 'طرابلس', map: '', note: '', zone: z.id, zname: z.name, cod, fee: 15, comm: 5, drv: 10, status: st, driver: drv || '', ar: '', ts: now - n, log: [{ s: 'created', t: now - n }] }, x || {});
    d.orders = [mk(1001, 700, 'delivered', 'driver1'), mk(1002, 450, 'delivered', 'driver1'), mk(1003, 300, 'delivered', 'driver1', { dp: now - 50 }),
      mk(1004, 120, 'pending'), mk(1005, 90, 'out', 'driver1'), mk(1006, 60, 'out', 'driver1'), mk(1007, 80, 'pending')];
    d.next = 1008; localStorage.setItem('af_v1', JSON.stringify(d));
  });
  await page.reload();
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
  const login = async (u, p) => { await page.fill('#lu', u); await page.fill('#lp', p); await page.click('.lform button[type=submit]'); await page.waitForSelector('nav.nav'); };
  const logout = async () => { await page.evaluate(() => closeSheet()); await page.click('button.me'); await page.click('.sheet button:has-text("تسجيل الخروج")'); await page.waitForSelector('.lform'); };
  const tab = async (l) => { await page.click('nav.nav button:has-text("' + l + '")'); await page.waitForTimeout(120); };

  // 1. settings: cash limit 1000 and the photo
  await login('admin', 'admin123');
  await tab('الطلبات');
  check('no cash warning before a limit is set', (await page.locator('.cashw').count()) === 0);
  await tab('المستخدمون');
  await page.fill('#cmax', '1000'); await page.click('button:has-text("حفظ الإعدادات")'); await page.waitForTimeout(150);
  check('cash limit saved', (await st()).cashMax === 1000);
  await tab('الطلبات');
  const cw = await page.locator('.cashw').innerText();
  check('warning card: driver1 holds 1,150 (settled 300 not counted), over the 1,000 limit', cw.includes('أحمد') && cw.includes('1,150') && !cw.includes('محمد'), cw);
  // a new order for driver1 asks first; cancelling leaves it waiting, confirming assigns it
  await page.click('.oc[data-oid="AF-1004"] .lnk'); await page.waitForSelector('#sa');
  await page.selectOption('#sa', 'driver1'); await page.waitForTimeout(150);
  check('assigning to a driver over the limit asks first', (await page.locator('.sheet .ask').innerText()).includes('1,150'), await page.locator('.sheet .ask').innerText());
  await page.click('#an'); await page.waitForTimeout(100);
  check('cancel: the order stays in the warehouse', (await st()).orders.find(o => o.id === 'AF-1004').status === 'pending');
  await page.click('.oc[data-oid="AF-1004"] .lnk'); await page.waitForSelector('#sa');
  await page.selectOption('#sa', 'driver1'); await page.waitForTimeout(150); await page.click('#ay'); await page.waitForTimeout(150);
  check('confirm: the order goes to the driver', (await st()).orders.find(o => o.id === 'AF-1004').driver === 'driver1');
  // a driver under the limit is not asked
  await page.click('.oc[data-oid="AF-1007"] .lnk'); await page.waitForSelector('#sa');
  await page.selectOption('#sa', 'driver2'); await page.waitForTimeout(150);
  check('a driver under the limit is assigned straight away', (await st()).orders.find(o => o.id === 'AF-1007').driver === 'driver2' && (await page.locator('.sheet .ask').count()) === 0);
  await logout();

  // 2. driver: sees his cash notice; delivers with a photo
  await login('driver1', '1234');
  check('driver sees how much cash he holds and the limit', (await page.locator('.phreq').innerText()).includes('1,150'), await page.locator('.phreq').innerText());
  const photo = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 220 } });
  await page.click('.tk:has-text("AF-1005") button:has-text("تم التسليم")'); await page.waitForSelector('#podok');
  await page.setInputFiles('.sheet input[type=file]', { name: 'p.png', mimeType: 'image/png', buffer: photo });
  await page.waitForSelector('#podp img', { timeout: 4000 });
  await page.click('#podok'); await page.waitForTimeout(200);
  let d = await st(); let o5 = d.orders.find(o => o.id === 'AF-1005');
  check('delivered with a photo: order marked, photo kept small', o5.status === 'delivered' && o5.pod > 0 && d.pod && d.pod['AF-1005'].startsWith('data:image/jpeg') && d.pod['AF-1005'].length < 300000, [o5.status, o5.pod, d.pod && d.pod['AF-1005'].length]);
  await page.click('.tk:has-text("AF-1006") button:has-text("تم التسليم")'); await page.waitForSelector('#podok');
  await page.click('#podok'); await page.waitForTimeout(200);
  d = await st();
  check('the photo is optional by default', d.orders.find(o => o.id === 'AF-1006').status === 'delivered' && !d.orders.find(o => o.id === 'AF-1006').pod);
  await logout();

  // 3. admin and store see the photo; making it required blocks a delivery without one
  await login('admin', 'admin123');
  await page.evaluate(() => showOrder('AF-1005'));
  await page.click('.sheet summary:has-text("صورة التسليم")'); await page.waitForSelector('.podv img', { timeout: 3000 });
  check('admin sees the delivery photo in the order', (await page.locator('.podv img').count()) === 1);
  await page.evaluate(() => closeSheet());
  check('no photo section on an order delivered without one', await page.evaluate(() => { showOrder('AF-1006'); const n = document.querySelectorAll('.sheet summary').length && [...document.querySelectorAll('.sheet summary')].some(s => s.textContent.includes('صورة التسليم')); closeSheet(); return !n; }));
  await tab('المستخدمون'); await page.check('#preq'); await page.click('button:has-text("حفظ الإعدادات")'); await page.waitForTimeout(150);
  check('photo required saved', (await st()).podReq === true);
  await logout();
  await login('store1', '1234');
  await page.evaluate(() => showOrder('AF-1005'));
  await page.click('.sheet summary:has-text("صورة التسليم")'); await page.waitForSelector('.podv img', { timeout: 3000 });
  check('the store sees the delivery photo of its order', (await page.locator('.podv img').count()) === 1);
  await logout();
  await login('driver1', '1234');
  await page.click('.tk:has-text("AF-1004") button:has-text("تم التسليم")'); await page.waitForSelector('#podok');
  check('required: the sheet says so', (await page.locator('.sheet').innerText()).includes('الصورة إجبارية'));
  await page.click('#podok'); await page.waitForTimeout(200);
  check('required: no delivery without a photo', (await st()).orders.find(o => o.id === 'AF-1004').status === 'out');
  await logout();

  // 4. scanning «تسليم لمندوب» still assigns, with the cash note
  await login('admin', 'admin123'); await tab('الطلبات');
  await page.evaluate(() => { const o = findO('AF-1007'); o.driver = ''; o.status = 'pending'; save(); render(); });
  await page.click('button:has-text("مسح الباركود")'); await page.click('.scm .chp:has-text("تسليم لمندوب")'); await page.selectOption('#scd', 'driver1');
  await page.fill('#scin', 'AF-1007'); await page.press('#scin', 'Enter'); await page.waitForTimeout(200);
  check('scan to a driver over the limit: assigned, with a warning', (await page.locator('.scr').first().innerText()).includes('تنبيه') && (await st()).orders.find(o => o.id === 'AF-1007').driver === 'driver1', await page.locator('.scr').first().innerText());
  await page.evaluate(() => closeSheet());
  // settling clears the warning
  await page.click('.cashw button:has-text("تسوية")'); await page.click('#ay'); await page.waitForTimeout(500); await page.click('#an').catch(() => {}); await page.waitForTimeout(100);
  await tab('الطلبات');
  check('after settling, the cash warning goes away', (await page.locator('.cashw').count()) === 0);
  // deleting an order removes its photo
  await page.evaluate(() => { S.pod = S.pod || {}; S.pod['AF-1007'] = 'data:image/jpeg;base64,xx'; findO('AF-1007').pod = Date.now(); save(); });
  await page.evaluate(() => { const o = findO('AF-1007'); o.status = 'pending'; o.driver = ''; save(); delOrder('AF-1007'); }); await page.click('#ay'); await page.waitForTimeout(150);
  d = await st();
  check('deleting an order deletes its photo', !d.orders.some(o => o.id === 'AF-1007') && !(d.pod || {})['AF-1007']);

  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); console.log('DELIVERY FAILED'); process.exit(1); }
  console.log('DELIVERY PASSED'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
