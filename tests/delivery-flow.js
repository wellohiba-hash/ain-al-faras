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
  if (await page.locator('.tkm:has-text("AF-1005")').count()) await page.click('.tkm:has-text("AF-1005") button'); await page.click('.tk:has-text("AF-1005") button:has-text("تم التسليم")'); await page.waitForSelector('#podok');
  await page.setInputFiles('.sheet input[type=file]', { name: 'p.png', mimeType: 'image/png', buffer: photo });
  await page.waitForSelector('#podp img', { timeout: 4000 });
  await page.click('#podok'); await page.waitForTimeout(200);
  let d = await st(); let o5 = d.orders.find(o => o.id === 'AF-1005');
  check('delivered with a photo: order marked, photo kept small', o5.status === 'delivered' && o5.pod > 0 && d.pod && d.pod['AF-1005'].startsWith('data:image/jpeg') && d.pod['AF-1005'].length < 300000, [o5.status, o5.pod, d.pod && d.pod['AF-1005'].length]);
  if (await page.locator('.tkm:has-text("AF-1006")').count()) await page.click('.tkm:has-text("AF-1006") button'); await page.click('.tk:has-text("AF-1006") button:has-text("تم التسليم")'); await page.waitForSelector('#podok');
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
  if (await page.locator('.tkm:has-text("AF-1004")').count()) await page.click('.tkm:has-text("AF-1004") button'); await page.click('.tk:has-text("AF-1004") button:has-text("تم التسليم")'); await page.waitForSelector('#podok');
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

  // 5. printing by date and time: only the orders in the minutes chosen; «من آخر طباعة» picks up after the last print
  {
    const q = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' })).newPage();
    q.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
    await q.goto(FILE);
    await q.evaluate(() => { const d = seed(), z = d.zones[0], day = new Date(); day.setHours(0, 0, 0, 0); const at = (h, m) => day.getTime() + (h * 60 + m) * 60000;
      const mk = (n, t, st, drv, asg) => ({ id: 'AF-' + n, store: 'store1', cust: 'زبون ' + n, phone: '0915550' + n, addr: 'طرابلس', map: '', note: '', zone: z.id, zname: z.name, cod: 50, fee: 15, comm: 5, drv: 10, status: st, driver: drv || '', ar: '', ts: t, log: [{ s: 'created', t }].concat(asg ? [{ s: 'assigned', d: drv, t: asg }] : []) });
      d.orders = [mk(2001, at(9, 0), 'pending'), mk(2002, at(12, 30), 'pending'), mk(2003, at(15, 45), 'pending'), mk(2004, at(8, 0), 'out', 'driver1', at(10, 5)), mk(2005, at(8, 0), 'out', 'driver1', at(16, 20))];
      d.next = 2006; localStorage.setItem('af_v1', JSON.stringify(d)); });
    await q.reload(); await q.fill('#lu', 'admin'); await q.fill('#lp', 'admin123'); await q.click('.lform button[type=submit]'); await q.waitForSelector('nav.nav');
    await q.evaluate(() => { window.print = () => {}; });
    await q.click('nav.nav button:has-text("الطلبات")');
    await q.click('button:has-text("طباعة البوالص")'); await q.waitForSelector('#pfh');
    check('print dialog has a time next to each date (00:00 to 23:59)', (await q.inputValue('#pfh')) === '00:00' && (await q.inputValue('#pth')) === '23:59');
    check('no «من آخر طباعة» before the first print', (await q.locator('button:has-text("من آخر طباعة")').count()) === 0);
    await q.fill('#pfh', '12:00'); await q.fill('#pth', '15:45'); await q.click('.sheet button.pri:has-text("طباعة")'); await q.waitForTimeout(200);
    const ids = await q.locator('#prt .lbl .lb-co b').allInnerTexts();
    check('labels from 12:00 to 15:45: the 12:30 and 15:45 orders only', JSON.stringify(ids.sort()) === JSON.stringify(['AF-2002', 'AF-2003']), ids);
    await q.evaluate(() => { document.getElementById('prt').innerHTML = ''; });
    await q.click('button:has-text("طباعة البوالص")'); await q.waitForSelector('#pfh');
    check('after a print: «من آخر طباعة» shows its time', (await q.locator('button:has-text("من آخر طباعة")').innerText()).includes(await q.evaluate(() => hmv(lastP('labels')))));
    await q.evaluate(() => { localStorage.setItem('af_lp_labels', String(findO('AF-2002').ts + 60000)); closeSheet(); printSheet('labels'); });
    await q.click('button:has-text("من آخر طباعة")'); await q.waitForTimeout(100);
    check('«من آخر طباعة» fills the start with the last print time', (await q.inputValue('#pfh')) === '12:31' && (await q.inputValue('#pth')) === '23:59', [await q.inputValue('#pfh'), await q.inputValue('#pth')]);
    await q.click('.sheet button.pri:has-text("طباعة")'); await q.waitForTimeout(200);
    check('then only the orders after it are printed', JSON.stringify(await q.locator('#prt .lbl .lb-co b').allInnerTexts()) === JSON.stringify(['AF-2003']));
    await q.evaluate(() => { document.getElementById('prt').innerHTML = ''; });
    // driver sheet: by the time each order was handed to him; the header and a column show the times
    await q.click('button:has-text("طباعة البوالص")'); await q.click('.sheet .chp:has-text("كشف المندوب")'); await q.waitForSelector('#pfh');
    await q.selectOption('#pdr', 'driver1'); await q.fill('#pfh', '16:00'); await q.click('.sheet button.pri:has-text("طباعة")'); await q.waitForTimeout(200);
    const dsh = await q.locator('#prt .dsh').innerText();
    check('driver sheet from 16:00: only the order handed over at 16:20, and no time on each order', dsh.includes('AF-2005') && !dsh.includes('AF-2004') && !dsh.includes('16:20') && !dsh.includes('وقت الاستلام'), dsh.slice(0, 260));
    check('driver sheet header shows the times of the range', dsh.includes('16:00') && dsh.includes('23:59'));
    // delivered sheet: only what he delivered, by delivery time, with his pay and the office amount
    await q.evaluate(() => { document.getElementById('prt').innerHTML = ''; const n = Date.now(), y = n - 2 * 864e5, z = S.zones[0];
      const mk = (id, t, x) => Object.assign({ id, store: 'store1', cust: 'زبون ' + id, phone: '0915550', addr: '', map: '', note: '', zone: z.id, zname: z.name, cod: 100, fee: 15, comm: 5, drv: 10, status: 'delivered', driver: 'driver1', ar: '', ts: y, log: [{ s: 'created', t: y }, { s: 'assigned', d: 'driver1', t: y }, { s: 'delivered', t }] }, x);
      S.orders.push(mk('AF-2101', n), mk('AF-2102', n, { dp: n, sp: n, cod: 60 }), mk('AF-2103', y), mk('AF-2104', n, { driver: 'driver2' }), mk('AF-2105', n, { comm: null, drv: null, cod: 40 })); save(); printSheet('driver'); });
    check('the sheet opens on «مع المندوب», second choice «تم التسليم»', JSON.stringify(await q.locator('#pty option').allInnerTexts()) === JSON.stringify(['مع المندوب', 'تم التسليم']) && (await q.inputValue('#pty')) === 'all');
    await q.evaluate(() => { findO('AF-2004').log[1].t -= 3 * 864e5; pkind(); });
    await q.click('#phd'); check('«كل اللي معاه توا» starts the range at the oldest parcel with him', (await q.inputValue('#pf')) === await q.evaluate(() => ymdv(asgT(findO('AF-2004')))));
    await q.evaluate(() => { closeSheet(); printSheet('driver'); });
    await q.selectOption('#pdr', 'driver1'); await q.selectOption('#pty', 'dl');
    check('last print is kept per driver and per kind', (await q.locator('#plp button').count()) === 0);
    await q.click('.sheet button.pri:has-text("طباعة")'); await q.waitForTimeout(200);
    const dv = await q.locator('#prt .dsh').innerText(), ft = await q.locator('#prt tfoot td').evaluateAll(t => t.map(x => x.textContent));
    check('delivered sheet: what he delivered today, settled or not; not other days, drivers or states', ['AF-2101', 'AF-2102', 'AF-2105'].every(i => dv.includes(i)) && !/AF-2103|AF-2104|AF-2004|AF-2005/.test(dv), dv.slice(0, 80));
    check('delivered sheet totals: collected 200, pay 20, office 140 (no-commission order left out and noted)', JSON.stringify(ft.slice(0, 4)) === JSON.stringify(['المجموع', '200', '20', '140']) && dv.includes('بدون عمولة'), ft);
  }
  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); console.log('DELIVERY FAILED'); process.exit(1); }
  console.log('DELIVERY PASSED'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
