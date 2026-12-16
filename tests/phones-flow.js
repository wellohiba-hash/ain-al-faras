// Phone numbers of stores and drivers: required on new accounts, missing ones block new orders / assignments
// until added (by the admin or by the account itself), and both numbers reach the customer on the label and message.
// Usage: node tests/phones-flow.js <path to a local copy of index.html>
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
  const user = async (u) => (await st()).users.find(a => a.u === u);
  const check = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); if (!cond) errors.push('FAILED: ' + name); };
  const toastTxt = async () => (await page.locator('#toast, .toast').allInnerTexts()).join(' ');
  const login = async (u, p) => { await page.fill('#lu', u); await page.fill('#lp', p); await page.click('.lform button[type=submit]'); await page.waitForSelector('nav.nav', { timeout: 5000 }); };
  const logout = async () => { await page.click('button.me'); await page.click('.sheet button:has-text("تسجيل الخروج")'); await page.waitForSelector('.lform', { timeout: 5000 }); };
  const tab = async (label) => { await page.click('nav.nav button:has-text("' + label + '")'); await page.waitForTimeout(120); };
  await page.evaluate(() => { window.print = () => {}; });

  // old accounts from before this change have no phone
  await login('admin', 'admin123');
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('af_v1')); s.users.forEach(u => { if (u.u === 'store2' || u.u === 'driver2') delete u.ph; }); localStorage.setItem('af_v1', JSON.stringify(s)); });
  await page.reload(); await page.waitForSelector('nav.nav');
  await page.evaluate(() => { window.print = () => {}; });

  // 1. adding an account needs a valid phone
  await tab('المستخدمون');
  check('two old accounts are flagged without a phone', (await page.locator('.noph').count()) === 2);
  await page.fill('#un', 'متجر الريم'); await page.selectOption('#ur', 'store'); await page.fill('#uu', 'store3'); await page.fill('#up', '1234');
  await page.click('button:has-text("إضافة")'); await page.waitForTimeout(150);
  check('account without a phone is refused', !(await user('store3')) && /إجباري/.test(await toastTxt()), await toastTxt());
  await page.fill('#uf', '12ab'); await page.click('button:has-text("إضافة")'); await page.waitForTimeout(150);
  check('a wrong phone is refused', !(await user('store3')));
  await page.fill('#uf', '0913334445'); await page.click('button:has-text("إضافة")'); await page.waitForTimeout(150);
  check('account is added with its phone', (await user('store3'))?.ph === '0913334445');
  check('phone shows under the name in the list', (await page.locator('.urow:has-text("متجر الريم")').innerText()).includes('0913334445'));

  // 2. admin edit sheet: the phone cannot be emptied
  await page.click('button[aria-label="تعديل بيانات متجر النور"]'); await page.fill('#rph', ''); await page.click('.sheet button:has-text("حفظ")'); await page.waitForTimeout(150);
  check('admin cannot clear a phone', (await user('store1')).ph === '0911000001');
  await page.fill('#rph', '0911000009'); await page.click('.sheet button:has-text("حفظ")'); await page.waitForTimeout(150);
  check('admin changes a phone', (await user('store1')).ph === '0911000009');

  // 3. a store without a phone cannot get new orders; a driver without a phone cannot be assigned
  await tab('الطلبات');
  await page.click('button:has-text("طلب جديد لمتجر")'); await page.waitForSelector('.sheet #as');
  check('store list marks the store without a phone', (await page.locator('#as option:has-text("(بدون رقم)")').count()) === 1);
  const fillAdm = async (store, cust, ph) => { await page.selectOption('#as', store); await page.fill('#ac', cust); await page.fill('#ap', ph); await page.fill('#aa', 'طرابلس - قرجي'); await page.click('.sheet button:has-text("إنشاء الطلب")'); await page.waitForTimeout(250); };
  await fillAdm('store2', 'زبون أ', '0914440001');
  check('order for a store without a phone is refused', (await st()).orders.length === 0, await toastTxt());
  await fillAdm('store1', 'سالم', '0914440002');
  let o = (await st()).orders[0];
  check('order for a store with a phone is created', o && o.status === 'pending');
  await page.click('#ol .oc .lnk'); await page.waitForSelector('.sheet #sa');
  check('driver list marks the driver without a phone', (await page.locator('#sa option:has-text("(بدون رقم)")').count()) === 1);
  await page.selectOption('#sa', 'driver2'); await page.waitForTimeout(250);
  o = (await st()).orders[0];
  check('driver without a phone cannot be assigned', o.status === 'pending' && !o.driver, await toastTxt());
  await page.selectOption('.sheet #sa', 'driver1'); await page.waitForTimeout(250);
  o = (await st()).orders[0];
  check('driver with a phone is assigned', o.status === 'out' && o.driver === 'driver1');

  // 4. the customer sees both numbers: label, ready message, and the contacts in the order sheet
  await page.click('#ol .oc .lnk'); await page.waitForSelector('.sheet .ctc');
  const ctc = await page.locator('.sheet .ctc').innerText();
  check('order sheet lists the store and driver phones', ctc.includes('0911000009') && ctc.includes('0911000003'), ctc);
  check('phones in the order sheet are call links', (await page.locator('.sheet .ctc a[href="tel:0911000009"]').count()) === 1 && (await page.locator('.sheet .ctc a[href="tel:0911000003"]').count()) === 1);
  const msg = await page.inputValue('.sheet #msg');
  check('ready message carries the driver and store numbers', msg.includes('رقم المندوب: 0911000003') && msg.includes('رقم المتجر: 0911000009'), msg);
  check('WhatsApp link carries the numbers', decodeURIComponent(await page.locator('.sheet .acts a:has-text("واتساب")').getAttribute('href')).includes('0911000003'));
  await page.click('.sheet button:has-text("طباعة البوليصة")'); await page.waitForTimeout(150);
  const lbl = await page.locator('#prt .lbl').innerText();
  check('label shows the store phone', lbl.includes('0911000009'), lbl);
  check('label shows the driver and his phone', lbl.includes('المندوب') && lbl.includes('أحمد') && lbl.includes('0911000003'));
  await page.evaluate(() => { const e = document.getElementById('prt'); if (e) e.innerHTML = ''; });
  await page.keyboard.press('Escape').catch(() => {});
  await page.goto(FILE); await page.waitForSelector('nav.nav');
  await logout();

  // 5. the store without a phone sees the required card and cannot send orders until it adds one
  await login('store2', '1234');
  check('required phone card shows', (await page.locator('.phreq').count()) === 1);
  await tab('طلب جديد');
  await page.fill('#cn', 'زبون ب'); await page.fill('#cp', '0914440003'); await page.fill('#ca', 'طرابلس'); await page.fill('#cc', '0');
  await page.click('form.card button[type=submit]'); await page.waitForTimeout(250);
  check('store without a phone cannot send an order', (await st()).orders.length === 1, await toastTxt());
  await page.fill('#myph0', '09'); await page.click('.phreq button'); await page.waitForTimeout(150);
  check('a short number is refused', !(await user('store2')).ph);
  await page.fill('#myph0', '0925556667'); await page.click('.phreq button'); await page.waitForTimeout(200);
  check('store saves its own phone and the card goes away', (await user('store2')).ph === '0925556667' && (await page.locator('.phreq').count()) === 0);
  await tab('طلب جديد');
  await page.fill('#cn', 'زبون ب'); await page.fill('#cp', '0914440003'); await page.fill('#ca', 'طرابلس'); await page.fill('#cc', '0');
  await page.click('form.card button[type=submit]'); await page.waitForTimeout(250);
  check('then the order goes through', (await st()).orders.length === 2);
  await logout();

  // 6. a driver changes his phone from the account sheet
  await login('driver2', '1234');
  check('driver without a phone sees the required card', (await page.locator('.phreq').count()) === 1);
  await page.click('button.me'); await page.fill('.sheet #myph', '0927778889'); await page.click('.sheet button:has-text("حفظ")'); await page.waitForTimeout(200);
  check('driver saves his phone from حسابي', (await user('driver2')).ph === '0927778889' && (await page.locator('.phreq').count()) === 0);
  await logout();
  await login('admin', 'admin123'); await tab('المستخدمون');
  check('no account is left without a phone', (await page.locator('.noph').count()) === 0);

  await browser.close();
  if (errors.length) { console.log(errors.join('\n')); console.log('PHONES FAILED'); process.exit(1); }
  console.log('PHONES PASSED'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
