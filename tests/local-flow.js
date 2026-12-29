const { chromium } = require('playwright');
const FILE = 'file://' + process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, locale: 'ar' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_INTERNET|ERR_NAME/.test(m.text())) errors.push('CONSOLE ' + m.text()); });
  await page.goto(FILE);
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
  const toastTxt = async () => { try { return await page.locator('.toast').first().innerText({ timeout: 2000 }); } catch (e) { return ''; } };
  const log = (...a) => console.log(...a);
  const check = (name, cond, extra) => { log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); if (!cond) errors.push('FAILED: ' + name); };
  const login = async (u, p) => {
    await page.evaluate(() => { if (window.out) { try { localStorage.removeItem('af_u'); } catch (e) {} } });
    await page.fill('#lu', u); await page.fill('#lp', p);
    await page.click('.lform button[type=submit]');
    await page.waitForSelector('nav.nav', { timeout: 5000 });
  };
  const logout = async () => {
    await page.click('button.me'); await page.click('.sheet button:has-text("تسجيل الخروج")');
    await page.waitForSelector('.lform', { timeout: 5000 });
  };
  const confirmAsk = async () => { await page.click('.sheet #ay'); await page.waitForTimeout(150); };
  const tab = async (label) => { await page.click('nav.nav button:has-text("' + label + '")'); await page.waitForTimeout(120); };
  const openDelivered = async () => { await tab('الأرشيف'); await page.click('.amenu:has-text("الطلبات المسلّمة")'); await page.waitForTimeout(100); await page.click('.oc .lnk'); await page.waitForSelector('.sheet'); };
  const orders = async () => (await st()).orders;

  // 1. store creates an order
  await login('store1', '1234'); await page.click('nav.nav button:has-text("طلب جديد")');
  await page.fill('#cn', 'علي الفيتوري'); await page.fill('#cp', '0912345678'); await page.fill('#ca', 'طرابلس - حي الأندلس'); await page.fill('#cc', '120');
  await page.click('form.card button[type=submit]');
  await page.waitForTimeout(200);
  let o = await orders();
  check('store creates shipping request AF-1001', o.length === 1 && o[0].id === 'AF-1001' && o[0].status === 'request', o.map(x => x.id + ':' + x.status));
  await logout();

  // 2. admin accepts the request into the warehouse, then assigns a driver (sends it out)
  await login('admin', 'admin123');
  await page.click('.oc .lnk');
  await page.waitForSelector('.sheet');
  check('a request has no driver picker before it is accepted', (await page.locator('#sa').count()) === 0);
  await page.click('.sheet button:has-text("قبول الطلب وإدخاله المخزن")'); await page.waitForTimeout(150);
  o = await orders();
  check('accepted request moves to the warehouse (pending)', o[0].status === 'pending' && o[0].log.some(e => e.s === 'accepted'), o[0].status);
  await page.click('.oc .lnk'); await page.waitForSelector('.sheet');
  await page.selectOption('#sa', 'driver1');
  await page.waitForTimeout(150);
  o = await orders();
  check('admin assigns driver -> out', o[0].status === 'out' && o[0].driver === 'driver1', o[0].status);

  // 3. admin cancels an order in transit (out)
  await page.click('.oc .lnk'); await page.waitForSelector('.sheet');
  check('cancel button visible for admin on out order', await page.locator('.sheet button:has-text("إلغاء الطلب")').count() === 1);
  await page.click('.sheet button:has-text("إلغاء الطلب")');
  await page.waitForSelector('.sheet #cy');
  check('confirm disabled before reason', await page.locator('#cy').isDisabled());
  await page.click('.sheet .chp:has-text("طلب مكرر")');
  await page.click('#cy'); await page.waitForTimeout(150);
  o = await orders();
  check('cancelled with reason', o[0].status === 'cancelled' && o[0].cr === 'طلب مكرر', [o[0].status, o[0].cr]);
  check('cancel is logged in timeline', o[0].log.some(e => e.s === 'cancelled' && e.r === 'طلب مكرر'));
  check('toast after cancel', (await toastTxt()).includes('أُلغي الطلب AF-1001'), await toastTxt());
  await page.waitForTimeout(2700);

  // 4. driver no longer sees the cancelled task
  await logout(); await login('driver1', '1234');
  check('driver task list hides cancelled order', await page.locator('.tk').count() === 0);
  await logout();

  // 5. admin restores (driver still set -> back on the road)
  await login('admin', 'admin123');
  await page.click('.oc .lnk'); await page.waitForSelector('.sheet');
  await page.click('.sheet button:has-text("إعادة الطلب")'); await confirmAsk();
  o = await orders();
  check('restore -> out with driver', o[0].status === 'out' && o[0].driver === 'driver1' && !o[0].cr, [o[0].status, o[0].cr]);

  // 6. admin corrects status to delivered from the sheet, then sets commission
  await page.click('.oc .lnk'); await page.waitForSelector('.sheet');
  await page.selectOption('#ss', 'delivered'); await page.waitForTimeout(200);
  await confirmAsk();
  o = await orders();
  check('status correction -> delivered', o[0].status === 'delivered', o[0].status);
  await openDelivered();
  await page.fill('#cmx', '5'); await page.click('.sheet button[onclick^="setComm"]'); await page.waitForTimeout(150);
  o = await orders();
  check('commission 5 -> driver gets 10 (fee 15)', o[0].comm === 5 && o[0].drv === 10, [o[0].comm, o[0].drv]);
  await page.waitForTimeout(2700);

  // 7. delivered+unsettled can still be cancelled; but a settled one cannot
  await openDelivered();
  check('delivered unsettled: cancel allowed', await page.locator('.sheet button:has-text("إلغاء الطلب")').count() === 1);
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);

  // 8. settle with driver, then undo the settlement
  await tab('المالية');
  await page.click('button[data-u="driver1"]'); await confirmAsk(); await page.waitForTimeout(450);
  check('after settling with the driver, the app offers his statement', (await page.locator('.sheet .ask').innerText()).includes('للمندوب'));
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('.sheet #ay'); await page.waitForTimeout(200);
  const dsh = await page.locator('#prt .dsh').innerText();
  check('driver statement: title, the delivered order with the amount for the office, signatures', dsh.includes('كشف تسوية المندوب') && dsh.includes('للمكتب') && dsh.includes('توقيع المندوب') && dsh.includes('توقيع المكتب'), dsh.slice(0, 160));
  await page.evaluate(() => { document.getElementById('prt').innerHTML = ''; });
  o = await orders();
  check('driver settled -> dp set', !!o[0].dp, o[0].dp);
  // the delivered order now lives in the archive tab
  await openDelivered();
  check('settled order cannot be cancelled or status-changed', (await page.locator('.sheet button:has-text("إلغاء الطلب")').count()) === 0 && (await page.locator('#ss').count()) === 0);
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  await page.waitForTimeout(2700);
  await tab('المالية');
  await page.click('.urow button:has-text("تراجع")'); await confirmAsk();
  o = await orders();
  check('undo settlement clears dp and removes record', !o[0].dp && (await st()).setl.length === 0, [o[0].dp, (await st()).setl.length]);

  // 9. admin creates an order for a store, then edits it
  await tab('الطلبات');
  await page.click('button:has-text("طلب جديد")');
  await page.waitForSelector('#ac');
  await page.fill('#ac', 'سالم البرعصي'); await page.fill('#ap', '0918887766'); await page.fill('#aa', 'الزاوية - شارع الجمهورية'); await page.fill('#acc', '60');
  await page.selectOption('#as', 'store1');
  await page.click('.sheet button:has-text("إنشاء الطلب")'); await page.waitForTimeout(200);
  o = await orders();
  const a2 = o.find(x => x.cust === 'سالم البرعصي');
  check('admin creates order for store1', a2 && a2.store === 'store1' && a2.status === 'pending' && a2.id === 'AF-1002', a2 && [a2.id, a2.store]);
  await page.click('.oc .lnk'); await page.waitForSelector('.sheet');
  await page.click('.sheet button:has-text("تعديل")'); await page.waitForSelector('#e1');
  await page.fill('#e1', 'سالم البرعصي (محدّث)'); await page.click('.sheet button:has-text("حفظ التعديل")'); await page.waitForTimeout(150);
  o = await orders();
  check('admin edits pending order', o.find(x => x.id === 'AF-1002').cust.includes('محدّث'));
  await page.waitForTimeout(2700);

  // 10. duplicate warning for a store with the same open phone
  await logout(); await login('store1', '1234'); await page.click('nav.nav button:has-text("طلب جديد")');
  await page.fill('#cn', 'سالم البرعصي'); await page.fill('#cp', '0918887766'); await page.fill('#ca', 'الزاوية'); await page.fill('#cc', '0');
  await page.click('form.card button[type=submit]'); await page.waitForTimeout(200);
  check('duplicate-phone warning shown', await page.locator('.sheet #ay').count() === 1);
  await confirmAsk(); await page.waitForTimeout(200);
  o = await orders();
  check('store confirms duplicate -> AF-1003', o.some(x => x.id === 'AF-1003'), o.map(x => x.id));
  await page.waitForTimeout(2700);
  await logout();

  // 11. admin cancels AF-1003 and exports CSV, then closes the month
  await login('admin', 'admin123');
  await page.click('.oc[data-oid="AF-1003"] .lnk'); await page.waitForSelector('.sheet');
  await page.click('.sheet button:has-text("إلغاء الطلب")'); await page.click('.sheet .chp:has-text("خطأ في الإدخال")'); await page.click('#cy'); await page.waitForTimeout(150);
  o = await orders();
  check('AF-1003 cancelled', o.find(x => x.id === 'AF-1003').status === 'cancelled');
  await page.waitForTimeout(2700);
  await tab('المالية');
  check('cancelled tile present', (await page.locator('.tile').allInnerTexts()).some(t => t.includes('ملغاة')));
  const dl = page.waitForEvent('download');
  await page.click('button:has-text("تنزيل الكشف")');
  const d = await dl;
  const csv = require('fs').readFileSync(await d.path(), 'utf8');
  check('CSV has BOM and Arabic header', csv.charCodeAt(0) === 0xFEFF && csv.includes('الكود') && csv.includes('الحالة'), csv.slice(0, 80));
  check('CSV lists cancelled status', csv.includes('ملغي'));
  await page.waitForTimeout(2700);

  // 12. rename a store
  await tab('المستخدمون');
  await page.click('button[aria-label="تعديل بيانات متجر النور"]');
  await page.fill('#rn', 'متجر النور الجديد'); await page.click('.sheet button:has-text("حفظ")'); await page.waitForTimeout(150);
  check('user renamed', (await st()).users.some(u => u.name === 'متجر النور الجديد'));
  await page.waitForTimeout(2700);

  // 13. monthly close archives the cancelled orders with a count
  await tab('المالية');
  await page.click('button:has-text("إغلاق الشهر الآن")'); await confirmAsk(); await page.waitForTimeout(200);
  const s2 = await st();
  check('archive records cancelled count', s2.archive.length === 1 && s2.archive[0].cancelled === 1 && s2.archive[0].total === 1, s2.archive.map(a => [a.cancelled, a.total]));
  check('cancelled orders left the open list', !s2.orders.some(x => x.status === 'cancelled'), s2.orders.map(x => x.id + ':' + x.status));
  await tab('الأرشيف'); await page.click('.amenu:has-text("تقارير الأشهر")'); await page.waitForTimeout(100);
  check('archive view shows ملغاة', (await page.locator('.kv').first().innerText()).includes('ملغاة'));
  const arc = (await st()).archive[0];
  check('month report carries a per-driver summary (empty here: the only finished order had no driver)', arc.dp && typeof arc.dp === 'object' && Object.keys(arc.dp).length === 0, arc.dp);

  check('no page errors', errors.length === 0, errors);
  await browser.close();
  console.log(errors.length ? 'DONE WITH ERRORS' : 'ALL PASSED');
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
