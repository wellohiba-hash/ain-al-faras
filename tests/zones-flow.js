// Zones: Tripoli prices are editable, the store and admin pickers use two boxes
// (city, then area), and a city outside Tripoli is one zone with one price.
// Usage: node tests/zones-flow.js <path to a local copy of index.html>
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
  const optTexts = (sel) => page.$$eval(sel + ' option', els => els.map(e => e.textContent.trim()));
  const optVals = (sel) => page.$$eval(sel + ' option', els => els.map(e => e.value));
  const areaHidden = (p) => page.locator('#' + p + 'w').evaluate(el => el.hidden);
  const feeText = () => page.locator('#fp').innerText();

  // 1. store form: the first box lists Tripoli first, then the other cities
  await login('store1', '1234');
  const cityVals = await optVals('#czc');
  check('store form: city box lists Tripoli first, then Misrata, then the PDF towns', cityVals.length === 60 && cityVals[0] === 'طرابلس' && cityVals[1] === 'مصراتة' && cityVals.includes('الزاوية') && cityVals.includes('غدامس'), [cityVals.length, cityVals.slice(0, 4)]);
  check('store form: Tripoli selected, its two areas shown', !(await areaHidden('cz')) && JSON.stringify(await optVals('#cz')) === JSON.stringify(['center', 'sub']), [await areaHidden('cz'), await optVals('#cz')]);
  await page.selectOption('#czc', 'مصراتة');
  check('store form: a city outside Tripoli hides the area box', (await areaHidden('cz')) && (await page.inputValue('#cz')) === 'x1', await page.inputValue('#cz'));
  check('store form: fee summary follows the city price (45)', /45/.test(await feeText()), await feeText());
  await page.selectOption('#czc', 'طرابلس');
  await page.selectOption('#cz', 'sub');
  check('store form: Tripoli area sub gives 25', /25/.test(await feeText()), await feeText());
  await page.fill('#cn', 'علي الفيتوري'); await page.fill('#cp', '0912345678'); await page.fill('#ca', 'طرابلس - حي الأندلس'); await page.fill('#cc', '120');
  await page.click('form.card button[type=submit]'); await page.waitForTimeout(250);
  let s = await st();
  const first = s.orders.find(o => o.cust === 'علي الفيتوري');
  check('store order stores zone sub and fee 25', first && first.zone === 'sub' && first.fee === 25, first && [first.zone, first.fee]);

  // 2. store: a city outside Tripoli is saved with its own zone and fee
  await tab('طلب جديد');
  await page.selectOption('#czc', 'مصراتة');
  await page.fill('#cn', 'مصراتي'); await page.fill('#cp', '0918887766'); await page.fill('#ca', 'مصراتة - الشارع الرئيسي'); await page.fill('#cc', '0');
  await page.click('form.card button[type=submit]'); await page.waitForTimeout(250);
  s = await st();
  const mis = s.orders.find(o => o.cust === 'مصراتي');
  check('store order to Misrata saved as zone x1 fee 45', mis && mis.zone === 'x1' && mis.fee === 45, mis && [mis.zone, mis.fee]);

  // 3. store: a repeat customer prefills the city and the area
  await tab('طلب جديد');
  await page.fill('#cn', 'مصراتي'); await page.waitForTimeout(100);
  check('repeat customer restores city مصراتة', (await page.inputValue('#czc')) === 'مصراتة' && (await page.inputValue('#cz')) === 'x1', [await page.inputValue('#czc'), await page.inputValue('#cz')]);
  await logout();

  // 4. admin: Tripoli prices are editable like any other zone
  await login('admin', 'admin123');
  await tab('الأسعار');
  check('Prices: Tripoli areas have editable price inputs', (await page.locator('#zcenter').count()) === 1 && (await page.locator('#zsub').count()) === 1);
  check('Prices: no zone is marked fixed', (await page.locator('text=ثابتة').count()) === 0);
  await page.fill('#zcenter', '18');
  await page.click('button[data-id="center"]'); await page.waitForTimeout(150);
  s = await st();
  check('Prices: Tripoli centre saved as 18', s.zones.find(z => z.id === 'center').fee === 18, s.zones.find(z => z.id === 'center').fee);
  await page.waitForTimeout(2700);

  // 5. admin: add a Tripoli area, and a city with no city given
  await page.fill('#zn', 'طريق المطار'); await page.fill('#zcy', 'طرابلس'); await page.fill('#zf', '20');
  await page.click('button:has-text("إضافة")'); await page.waitForTimeout(150);
  await page.fill('#zn', 'جنزور'); await page.fill('#zf', '30');
  await page.click('button:has-text("إضافة")'); await page.waitForTimeout(150);
  s = await st();
  const airport = s.zones.find(z => z.name === 'طريق المطار');
  const janzour = s.zones.find(z => z.name === 'جنزور');
  check('added Tripoli area belongs to طرابلس', airport && airport.city === 'طرابلس' && airport.fee === 20, airport);
  check('added city without city name is its own city', janzour && janzour.city === 'جنزور' && janzour.fee === 30, janzour);
  await logout();

  // 6. store: the new area appears under Tripoli, the new city as its own entry
  await login('store1', '1234');
  await tab('طلب جديد');
  check('store form: Tripoli now has three areas', JSON.stringify(await optTexts('#cz')) === JSON.stringify(['وسط البلاد — 18 د.ل', 'ضواحي طرابلس — 25 د.ل', 'طريق المطار — 20 د.ل']), await optTexts('#cz'));
  check('store form: a single-area city shows its price in the city box', (await optTexts('#czc')).includes('جنزور — 30 د.ل'), await optTexts('#czc'));
  await page.selectOption('#czc', 'طرابلس'); await page.selectOption('#cz', 'center');
  check('store form: centre now costs 18', /18/.test(await feeText()), await feeText());
  await logout();

  // 7. admin: new order and edit both use the two boxes
  await login('admin', 'admin123');
  await tab('الطلبات');
  await page.click('button:has-text("طلب جديد لمتجر")'); await page.waitForSelector('#ac');
  check('admin new order: all cities listed, Tripoli opens with its areas', (await optVals('#azc')).length === 61 && (await areaHidden('az')) === false && (await optVals('#az')).length === 3, [(await optVals('#azc')).length, await optVals('#az')]);
  await page.selectOption('#azc', 'مصراتة');
  check('admin new order: Misrata hides the area box, zone x1', (await areaHidden('az')) === true && (await page.inputValue('#az')) === 'x1', await page.inputValue('#az'));
  await page.selectOption('#azc', 'الزاوية');
  check('admin new order: Zawiya resolves to zone x2', (await page.inputValue('#az')) === 'x2', await page.inputValue('#az'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);

  const misOrder = (await st()).orders.find(o => o.cust === 'مصراتي');
  await page.click('article[data-oid="' + misOrder.id + '"] .lnk'); await page.waitForSelector('.sheet');
  await page.click('.sheet button:has-text("تعديل")'); await page.waitForSelector('#e4c');
  check('admin edit: city box shows Misrata for its order', (await page.inputValue('#e4c')) === 'مصراتة' && (await page.inputValue('#e4')) === 'x1', [await page.inputValue('#e4c'), await page.inputValue('#e4')]);
  await page.selectOption('#e4c', 'الزاوية');
  await page.click('.sheet button:has-text("حفظ التعديل")'); await page.waitForTimeout(200);
  s = await st();
  const moved = s.orders.find(o => o.id === misOrder.id);
  check('admin edit: order moved to Zawiya at the PDF price 20, commission reset', moved.zone === 'x2' && moved.fee === 20 && moved.comm === null, [moved.zone, moved.fee, moved.comm]);
  await page.waitForTimeout(2700);

  // 8. a zone list saved before the PDF prices gets the towns once; a town the admin deletes stays deleted
  {
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' });
    const p2 = await ctx2.newPage();
    const errs2 = [];
    p2.on('pageerror', e => errs2.push('PAGEERROR ' + e.message));
    await p2.goto(FILE);
    await p2.evaluate(() => {
      const old = seed();
      old.zones = [old.zones[0], old.zones[1], { id: 'x2', name: 'الزاوية', city: 'الزاوية', fee: 35 }];
      delete old.zv;
      localStorage.setItem('af_v1', JSON.stringify(old));
    });
    await p2.reload(); await p2.waitForTimeout(150);
    let t = await p2.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
    check('old zone list: PDF towns added, Zawiya at 20, version stamped', t.zv === 1 && t.zones.length > 50 && t.zones.find(z => z.id === 'x2').fee === 20, [t.zv, t.zones.length, t.zones.find(z => z.id === 'x2').fee]);
    await p2.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('af_v1'));
      d.zones = d.zones.filter(z => z.name !== 'هراوة');
      localStorage.setItem('af_v1', JSON.stringify(d));
    });
    await p2.reload(); await p2.waitForTimeout(150);
    t = await p2.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
    check('a deleted PDF town stays deleted after reload', !t.zones.some(z => z.name === 'هراوة'), t.zones.length);
    check('old zone list: no page errors', errs2.length === 0, errs2);
    await ctx2.close();
  }

  check('no page errors', errors.length === 0, errors);
  await browser.close();
  console.log(errors.length ? '\nFAILURES: ' + errors.length : '\nZONES PASSED');
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
