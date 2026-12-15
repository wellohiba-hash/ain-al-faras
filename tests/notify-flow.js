// Notifications and the drivers report. Three accounts open side by side on one device (local mode):
// the driver hears about an order handed to him, the store about its order delivered, the admin about nothing.
// Usage: node tests/notify-flow.js <path to a local copy of index.html>
const { chromium } = require('playwright');
const FILE = 'file://' + process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const check = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); if (!cond) errors.push('FAILED: ' + name); };
  // each account in its own browser (one sign-in per device); data moves between them like the cloud would
  const open = async () => { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' }); const p = await c.newPage(); p.on('pageerror', e => errors.push('PAGEERROR ' + e.message)); await p.goto(FILE); return p; };
  const login = async (p, u, pw) => { await p.fill('#lu', u); await p.fill('#lp', pw); await p.click('.lform button[type=submit]'); await p.waitForSelector('nav.nav'); };
  const tab = async (p, l) => { await p.click('nav.nav button:has-text("' + l + '")'); await p.waitForTimeout(120); };
  const nlog = (p) => p.evaluate(() => NLOG.slice());
  const sync = async (from, to) => { const d = await from.evaluate(() => localStorage.getItem('af_v1')); await to.evaluate(v => localStorage.setItem('af_v1', v), d); await to.reload(); await to.waitForSelector('nav.nav'); await to.waitForTimeout(150); };

  const store = await open(); await login(store, 'store1', '1234');
  const driver = await open(); await login(driver, 'driver1', '1234');
  const admin = await open(); await login(admin, 'admin', 'admin123');

  await tab(store, 'طلب جديد');
  await store.fill('#cn', 'محمد الورفلي'); await store.fill('#cp', '0912345678'); await store.fill('#ca', 'طرابلس - الأندلس'); await store.fill('#cc', '320');
  await store.click('form.card button[type=submit]'); await store.waitForTimeout(300);

  await sync(store, driver);
  await sync(store, admin);
  await tab(admin, 'الطلبات');
  await admin.click('button:has-text("قبول كل طلبات الشحن")'); await admin.click('.sheet #ay'); await admin.waitForTimeout(200);
  await admin.selectOption('select[aria-label="تعيين مندوب للطلب AF-1001"]', 'driver1'); await admin.waitForTimeout(200);
  await sync(admin, driver); await sync(admin, store);
  check('driver is told about the order handed to him', (await nlog(driver)).some(t => t.includes('طلب جديد معاك AF-1001')), await nlog(driver));
  check('store is not told when its order goes out', (await nlog(store)).length === 0, await nlog(store));

  await admin.click('article[data-oid="AF-1001"] button:has-text("تم التسليم")'); await admin.click('.sheet #ay'); await admin.waitForTimeout(200);
  await sync(admin, store);
  check('store is told its order was delivered', (await nlog(store)).some(t => t.includes('تم تسليم طلبك AF-1001')), await nlog(store));
  check('admin gets no notifications', (await nlog(admin)).length === 0, await nlog(admin));

  await sync(admin, driver);
  check('reopening the app does not repeat an old notification', (await nlog(driver)).length === 0, await nlog(driver));

  await driver.click('button.me'); await driver.waitForSelector('.sheet');
  check('account sheet shows the notification setting', (await driver.locator('.sheet').innerText()).includes('الإشعارات'));
  await driver.keyboard.press('Escape');

  // drivers report
  await tab(admin, 'المستخدمون');
  check('drivers report has a card per driver and a date range', (await admin.locator('#perf .perf').count()) === 2 && (await admin.locator('#rff').count()) === 1, await admin.locator('#perf .perf').count());
  const first = await admin.locator('#perf .perf').first().innerText();
  check('driver1 leads with 1 delivered at 100%', first.includes('أحمد') && first.includes('100%') && first.includes('320'), first.slice(0, 120));
  await admin.fill('#rff', '2020-01-01'); await admin.fill('#rft', '2020-01-31'); await admin.dispatchEvent('#rft', 'change'); await admin.waitForTimeout(150);
  check('an empty range shows no deliveries', !(await admin.locator('#perf').innerText()).includes('100%'));

  check('no page errors', errors.filter(e => e.startsWith('PAGEERROR')).length === 0, errors);
  await browser.close();
  const fails = errors.length;
  console.log(fails ? '\nFAILURES: ' + fails : '\nNOTIFY PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
