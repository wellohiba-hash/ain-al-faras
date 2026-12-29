// Shipping requests: a store's order starts as طلب شحن, the admin accepts it into المخزن,
// a driver assignment makes it مع المندوب. The admin can deliver or fail any driver's order,
// and the orders search matches the city (with Arabic spelling tolerance).
// Usage: node tests/requests-flow.js <path to a local copy of index.html>
const { chromium } = require('playwright');
const FILE = 'file://' + process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_INTERNET|ERR_NAME|fonts\.g|gstatic/.test(m.text())) errors.push('CONSOLE ' + m.text()); });
  await page.goto(FILE);
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
  const byId = async (id) => (await st()).orders.find(o => o.id === id);
  const check = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); if (!cond) errors.push('FAILED: ' + name); };
  const login = async (u, p) => {
    await page.fill('#lu', u); await page.fill('#lp', p);
    await page.click('.lform button[type=submit]');
    await page.waitForSelector('nav.nav', { timeout: 5000 });
  };
  const logout = async () => {
    await page.click('button.me'); await page.click('.sheet button:has-text("تسجيل الخروج")');
    await page.waitForSelector('.lform', { timeout: 5000 });
  };
  const tab = async (label) => { await page.click('nav.nav button:has-text("' + label + '")'); await page.waitForTimeout(120); };
  const confirmAsk = async () => { await page.click('.sheet #ay'); await page.waitForTimeout(200); };
  const cards = () => page.locator('#ol .oc').count();
  const search = async (q) => { await page.fill('#q', q); await page.waitForTimeout(120); };
  const newOrder = async (cust, phone, addr, city) => {
    await tab('طلب جديد');
    if (city) await page.selectOption('#czc', city);
    await page.fill('#cn', cust); await page.fill('#cp', phone); await page.fill('#ca', addr); await page.fill('#cc', '0');
    await page.click('form.card button[type=submit]'); await page.waitForTimeout(250);
  };

  // 1. store sends four shipping requests
  await login('store1', '1234'); await page.click('nav.nav button:has-text("طلب جديد")');
  await newOrder('علي الفيتوري', '0912345678', 'طرابلس - حي الأندلس', 'طرابلس');
  await newOrder('مصراتي', '0918887766', 'مصراتة - الشارع الرئيسي', 'مصراتة');
  await newOrder('عبد السلام غدامسي', '0915550001', 'غدامس - السوق', 'غدامس');
  await newOrder('سالم الزاوي', '0915550002', 'الزاوية - شارع الجمهورية', 'الزاوية');
  let s = await st();
  check('store requests start as طلب شحن', s.orders.length === 4 && s.orders.every(o => o.status === 'request'), s.orders.map(o => o.id + ':' + o.status));
  await page.evaluate(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  await page.click('button:has-text("طباعة البوالص")'); await page.waitForSelector('.sheet #pf');
  check('print dialog asks for a from–to date, today by default', (await page.inputValue('.sheet #pf')) === (await page.inputValue('.sheet #pt')) && (await page.inputValue('.sheet #pf')).length === 10);
  await page.click('.sheet button.pri:has-text("طباعة")'); await page.waitForTimeout(150);
  check('store prints a label for each open order in its list', (await page.locator('#prt .lbl').count()) === 4 && (await page.evaluate(() => window.__printed)) === 1, await page.locator('#prt .lbl').count());
  check('store sees the request waiting for the admin', (await page.locator('#ol .oc').first().innerText()).includes('بانتظار قبول الإدارة'));
  await logout();

  // 2. admin: requests are counted and highlighted, nothing can be assigned yet
  await login('admin', 'admin123');
  await tab('الطلبات');
  check('nav dot counts the four requests', (await page.locator('nav.nav .dot').first().innerText()) === '4', await page.locator('nav.nav .dot').allInnerTexts());
  check('request chip shows 4', (await page.locator('.chp:has-text("طلب شحن")').innerText()).includes('4'));
  check('bulk accept button shows the count', (await page.locator('.need [data-w=request] b').innerText()) === '4');
  check('a request card has no driver picker', (await page.locator('select[aria-label^="تعيين مندوب"]').count()) === 0);
  check('admin sees a request accept button on the card', (await page.locator('#ol button:has-text("قبول الطلب")').count()) === 4);

  // 3. search: by city, spelling-tolerant, and by the Ghadames city
  await search('غدامس');
  check('search غدامس shows only the Ghadames order', (await cards()) === 1 && (await page.locator('#ol .oc').first().innerText()).includes('عبد السلام'), await cards());
  await search('مصراته');
  check('search مصراته (ه) finds مصراتة', (await cards()) === 1 && (await page.locator('#ol .oc').first().innerText()).includes('مصراتي'), await cards());
  await search('طرابلس');
  check('search طرابلس shows only the Tripoli order', (await cards()) === 1 && (await page.locator('#ol .oc').first().innerText()).includes('علي الفيتوري'), await cards());
  await search('0915550002');
  check('search by phone still works', (await cards()) === 1, await cards());
  await search('');
  check('empty search shows all four', (await cards()) === 4, await cards());

  // 4. bulk accept all four into the warehouse
  await page.click('.need [data-w=request]'); await confirmAsk();
  s = await st();
  check('bulk accept moves all requests to المخزن (pending)', s.orders.every(o => o.status === 'pending') && s.orders.every(o => o.log.some(e => e.s === 'accepted')), s.orders.map(o => o.status));
  check('no request left after bulk accept', (await page.locator('.need [data-w=request]').count()) === 0);

  // 5. assign: the warehouse order goes to a driver (مع المندوب)
  await page.selectOption('select[aria-label="تعيين مندوب للطلب AF-1001"]', 'driver1'); await page.waitForTimeout(200);
  await page.selectOption('select[aria-label="تعيين مندوب للطلب AF-1002"]', 'driver2'); await page.waitForTimeout(200);
  await page.selectOption('select[aria-label="تعيين مندوب للطلب AF-1003"]', 'driver1'); await page.waitForTimeout(200);
  s = await st();
  check('assigned orders are مع المندوب (out)', ['AF-1001', 'AF-1002', 'AF-1003'].every(id => s.orders.find(o => o.id === id).status === 'out'), s.orders.map(o => o.id + ':' + o.status + ':' + o.driver));

  // 6. admin delivers a driver's order from the orders list: filter by driver, press تم التسليم
  if (!await page.locator('.sfl').count()) await page.click('.fbt');
  await page.selectOption('select[aria-label="فلترة حسب المندوب"]', 'driver1'); await page.waitForTimeout(150);
  check('driver filter shows only driver1 orders', (await cards()) === 2, await cards());
  await page.click('article[data-oid="AF-1001"] button:has-text("تم التسليم")'); await confirmAsk();
  s = await st();
  check('admin delivers a driver order; logged as admin', (await byId('AF-1001')).status === 'delivered' && (await byId('AF-1001')).log.some(e => e.s === 'delivered' && e.by === 'admin'), (await byId('AF-1001')).status);
  check('a delivered order leaves the orders list', (await page.locator('#ol article[data-oid="AF-1001"]').count()) === 0);
  await tab('الأرشيف');
  check('archive opens on a menu: delivered, not settled with the store, returns, reports', (await page.locator('.amenu').count()) === 4 && (await page.locator('.amenu:has-text("الطلبات المسلّمة")').innerText()).includes('1'));
  await page.click('.amenu:has-text("الطلبات المسلّمة")'); await page.waitForTimeout(120);
  check('delivered list shows the delivered order', (await page.locator('#ol article[data-oid="AF-1001"]').count()) === 1 && (await cards()) === 1, await cards());
  await page.click('article[data-oid="AF-1001"] .lnk'); await page.waitForSelector('.sheet .tl');
  check('timeline says the admin delivered it', (await page.locator('.sheet .tl').innerText()).includes('تم التسليم (من الإدارة)'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  await page.click('button:has-text("رجوع للأرشيف")'); await page.waitForTimeout(100);
  check('back returns to the archive menu', (await page.locator('.amenu').count()) === 4);
  await tab('الطلبات');

  await page.evaluate(() => { window.print = () => {}; });
  await page.click('button:has-text("طباعة البوالص")'); await page.click('.sheet .chp:has-text("كشف المندوب")'); await page.waitForSelector('.sheet #pdr');
  await page.selectOption('.sheet #pdr', 'driver1'); await page.click('.sheet button.pri:has-text("طباعة")'); await page.waitForTimeout(150);
  check('driver sheet opens on «مع المندوب» and lists only what is still with him, with the amount to collect', (await page.locator('#prt .dsh tbody tr').count()) === 1 && (await page.locator('#prt .ds-tot').innerText()).includes('التحصيل المطلوب') && !(await page.locator('#prt .dsh').innerText()).includes('تم التسليم'));
  await page.click('button:has-text("طباعة البوالص")'); await page.click('.sheet .chp:has-text("كشف المندوب")'); await page.waitForSelector('.sheet #pdr');
  await page.selectOption('.sheet #pdr', 'driver1'); await page.fill('.sheet #pf', '2020-01-01'); await page.fill('.sheet #pt', '2020-01-02');
  await page.click('.sheet button.pri:has-text("طباعة")'); await page.waitForTimeout(150);
  check('a date range with no orders prints nothing', (await page.locator('.sheet #pdr').count()) === 1);
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  // 7. admin fails a driver's order from its sheet, with a reason
  await page.click('article[data-oid="AF-1003"] .lnk'); await page.waitForSelector('.sheet');
  await page.click('.sheet button:has-text("فشل التسليم")'); await page.waitForSelector('.sheet .chp');
  await page.click('.sheet .chp:has-text("الزبون لا يرد")'); await page.click('.sheet #fy'); await page.waitForTimeout(200);
  s = await st();
  check('admin fails a driver order with its reason', (await byId('AF-1003')).status === 'failed' && (await byId('AF-1003')).reason === 'الزبون لا يرد', [(await byId('AF-1003')).status, (await byId('AF-1003')).reason]);
  await page.selectOption('select[aria-label="فلترة حسب المندوب"]', ''); await page.waitForTimeout(120);
  await logout();

  // 8. the driver sees what was handed to them
  await login('driver2', '1234');
  check('driver2 tasks show the order assigned to them', (await page.locator('.tk').count()) === 1 && (await page.locator('.tk').first().innerText()).includes('مصراتي'), await page.locator('.tk').count());
  await logout();

  // 8b. size surcharge: a large parcel (Zawiya, fee 20) costs more; the increase goes to the office share
  await login('admin', 'admin123');
  await tab('الطلبات');
  const openSheet = async (id) => { await page.click('article[data-oid="' + id + '"] .lnk'); await page.waitForSelector('.sheet'); };
  await openSheet('AF-1004');
  await page.fill('#cmx', '5'); await page.click('.sheet button[onclick^="setComm"]'); await page.waitForTimeout(150);
  await openSheet('AF-1004');
  await page.fill('#exx', '10'); await page.click('.sheet button[onclick^="setExtra"]'); await page.waitForTimeout(150);
  let big = await byId('AF-1004');
  check('surcharge 10 raises the fee 20 -> 30, office 5 -> 15, driver stays 15', big.extra === 10 && big.fee === 30 && big.comm === 15 && big.drv === 15, [big.extra, big.fee, big.comm, big.drv]);
  await openSheet('AF-1004');
  check('sheet shows the surcharge row and timeline entry', (await page.locator('.sheet').innerText()).includes('منها زيادة بسبب الحجم') && (await page.locator('.sheet .tl').innerText()).includes('زيادة التوصيل بسبب الحجم'));
  await page.click('.sheet button:has-text("تعديل")'); await page.waitForSelector('#e4c');
  await page.selectOption('#e4c', 'مصراتة'); await page.click('.sheet button:has-text("حفظ التعديل")'); await page.waitForTimeout(150);
  big = await byId('AF-1004');
  check('zone change keeps the surcharge on top of the new price (Misrata 20 + 10)', big.fee === 30 && big.extra === 10 && big.comm === null, [big.fee, big.extra, big.comm]);
  await openSheet('AF-1004');
  await page.fill('#exx', '0'); await page.click('.sheet button[onclick^="setExtra"]'); await page.waitForTimeout(150);
  big = await byId('AF-1004');
  check('surcharge 0 removes it (fee back to 20)', big.fee === 20 && big.extra === 0, [big.fee, big.extra]);
  await logout();

  // 9. a request can be cancelled and restored to the requests
  await login('store1', '1234'); await page.click('nav.nav button:has-text("طلب جديد")');
  await newOrder('تجريبي', '0919999999', 'طرابلس - تجربة', 'طرابلس');
  await logout();
  await login('admin', 'admin123');
  await tab('الطلبات');
  await page.click('article[data-oid="AF-1005"] .lnk'); await page.waitForSelector('.sheet');
  await page.click('.sheet button:has-text("إلغاء الطلب")'); await page.waitForSelector('.sheet #cy');
  await page.click('.sheet .chp:has-text("طلب مكرر")'); await page.click('.sheet #cy'); await page.waitForTimeout(200);
  check('a rejected request is cancelled', (await byId('AF-1005')).status === 'cancelled');
  check('a rejected request leaves the orders list (nothing to hand back)', (await page.locator('#ol article[data-oid="AF-1005"]').count()) === 0);
  await tab('الأرشيف'); await page.click('.amenu:has-text("الرواجع")'); await page.waitForTimeout(120);
  check('it shows in the archive returns list', (await page.locator('article[data-oid="AF-1005"]').count()) === 1);
  await page.click('article[data-oid="AF-1005"] .lnk'); await page.waitForSelector('.sheet');
  await page.click('.sheet button:has-text("إعادة الطلب")'); await confirmAsk();
  check('restoring a rejected request returns it to طلب شحن', (await byId('AF-1005')).status === 'request', (await byId('AF-1005')).status);
  await tab('الطلبات');

  // 10. returned and cancelled parcels go back to the store
  const cancelIt = async (id) => {
    await page.click('article[data-oid="' + id + '"] .lnk'); await page.waitForSelector('.sheet');
    await page.click('.sheet button:has-text("إلغاء الطلب")'); await page.waitForSelector('.sheet #cy');
    await page.click('.sheet .chp:has-text("طلب مكرر")'); await page.click('.sheet #cy'); await page.waitForTimeout(200);
  };
  await cancelIt('AF-1004');
  await cancelIt('AF-1005');
  check('cancelled warehouse order waits to go back; a cancelled request does not', (await byId('AF-1004')).prev === 'pending' && (await byId('AF-1005')).prev === 'request');
  check('admin card offers handover for the cancelled parcel only', (await page.locator('article[data-oid="AF-1004"] button:has-text("سُلّم للمتجر")').count()) === 1 && (await page.locator('article[data-oid="AF-1005"] button:has-text("سُلّم للمتجر")').count()) === 0);
  check('الرواجع chip holds the failed return and the cancelled parcel', (await page.locator('.chp:has-text("الرواجع")').innerText()).includes('2'), await page.locator('.chp:has-text("الرواجع")').innerText());
  await logout();
  await login('store1', '1234'); await page.click('nav.nav button:has-text("طلب جديد")');
  await tab('طلباتي');
  await page.click('article[data-oid="AF-1004"] button:has-text("تأكيد استلام الطرد")'); await confirmAsk();
  check('store confirms it received the cancelled parcel', typeof (await byId('AF-1004')).back === 'number' && (await byId('AF-1004')).status === 'cancelled');
  check('store card then says the parcel was received', (await page.locator('article[data-oid="AF-1004"]').innerText()).includes('تم استلام الطرد'));
  await logout();
  await login('admin', 'admin123');
  await tab('الطلبات');
  await page.click('.chp:has-text("الرواجع")'); await page.waitForTimeout(100);
  await page.click('button:has-text("تسليم الرواجع (1)")'); await page.waitForSelector('.sheet');
  await page.click('.sheet button:has-text("تم تسليم الكل")'); await confirmAsk();
  check('bulk handover returns the failed parcel to the store', (await byId('AF-1003')).status === 'returned' && (await byId('AF-1003')).log.some(e => e.s === 'returned' && e.by === 'admin'), (await byId('AF-1003')).status);
  check('nothing left to hand back', (await page.locator('button:has-text("تسليم الرواجع للمتاجر")').count()) === 0);
  check('received return and cancelled parcel left the orders list', (await page.locator('#ol article[data-oid="AF-1003"]').count()) === 0 && (await page.locator('#ol article[data-oid="AF-1004"]').count()) === 0);
  await tab('الأرشيف'); await page.click('.amenu:has-text("الرواجع")'); await page.waitForTimeout(120);
  check('both are in the archive returns list', (await page.locator('article[data-oid="AF-1003"]').count()) === 1 && (await page.locator('article[data-oid="AF-1004"]').count()) === 1);
  await logout();

  check('no page errors', errors.length === 0, errors);
  await browser.close();
  console.log(errors.length ? '\nFAILURES: ' + errors.length : '\nREQUESTS PASSED');
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
