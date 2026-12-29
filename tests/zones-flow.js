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
  await login('store1', '1234'); await page.click('nav.nav button:has-text("طلب جديد")');
  const tid = (n) => page.evaluate(n => S.zones.find(z => z.name === n).id, n);
  const OLD = await tid('المدينة القديمة'), JAN = await tid('جنزور'), SAW = await tid('السواني');
  const cityVals = await optVals('#czc');
  check('store form: city box lists Tripoli first, then Misrata, Benghazi, Gharyan and Zliten groups, then the PDF towns', cityVals.length === 73 && ['بنغازي', 'غريان', 'زليتن', 'الخمس', 'الأصابعة'].every(c => cityVals.includes(c)) && cityVals[0] === 'طرابلس' && cityVals[1] === 'مصراتة' && cityVals.includes('الزاوية') && cityVals.includes('غدامس'), [cityVals.length, cityVals.slice(0, 4)]);
  const triTexts = await optTexts('#cz');
  check('store form: Tripoli selected, its 47 areas shown in alphabetical order, the old two blocks gone', !(await areaHidden('cz')) && triTexts.length === 47 && triTexts[0].startsWith('أبوسليم') && !triTexts.some(t => /وسط البلاد|ضواحي طرابلس/.test(t)), [await areaHidden('cz'), triTexts.length, triTexts.slice(0, 3)]);
  check('store form: areas show their fees (centre 10, middle 15, edge 20, far 25)', triTexts.includes('الظهرة — 10 د.ل') && triTexts.includes('قرقارش — 15 د.ل') && triTexts.includes('جنزور — 20 د.ل') && triTexts.includes('السواني — 25 د.ل'), triTexts.slice(0, 6));
  await page.selectOption('#czc', 'مصراتة');
  check('store form: a city outside Tripoli hides the area box', (await areaHidden('cz')) && (await page.inputValue('#cz')) === 'x1', await page.inputValue('#cz'));
  check('store form: fee summary follows the city price (Misrata 20)', /20/.test(await feeText()), await feeText());
  await page.selectOption('#czc', 'طرابلس');
  await page.selectOption('#cz', SAW);
  check('store form: Tripoli area السواني gives 25', /25/.test(await feeText()), await feeText());
  await page.fill('#cn', 'علي الفيتوري'); await page.fill('#cp', '0912345678'); await page.fill('#ca', 'طرابلس - حي الأندلس'); await page.fill('#cc', '120');
  await page.click('form.card button[type=submit]'); await page.waitForTimeout(250);
  let s = await st();
  const first = s.orders.find(o => o.cust === 'علي الفيتوري');
  check('store order stores zone السواني and fee 25', first && first.zone === SAW && first.zname === 'السواني' && first.fee === 25, first && [first.zone, first.fee]);

  // 2. store: a city outside Tripoli is saved with its own zone and fee
  await tab('طلب جديد');
  await page.selectOption('#czc', 'مصراتة');
  await page.fill('#cn', 'مصراتي'); await page.fill('#cp', '0918887766'); await page.fill('#ca', 'مصراتة - الشارع الرئيسي'); await page.fill('#cc', '0');
  await page.click('form.card button[type=submit]'); await page.waitForTimeout(250);
  s = await st();
  const mis = s.orders.find(o => o.cust === 'مصراتي');
  check('store order to Misrata saved as zone x1 fee 20', mis && mis.zone === 'x1' && mis.fee === 20, mis && [mis.zone, mis.fee]);

  // 3. store: a repeat customer prefills the city and the area
  await tab('طلب جديد');
  await page.fill('#cn', 'مصراتي'); await page.waitForTimeout(100);
  check('repeat customer restores city مصراتة', (await page.inputValue('#czc')) === 'مصراتة' && (await page.inputValue('#cz')) === 'x1', [await page.inputValue('#czc'), await page.inputValue('#cz')]);
  await logout();

  // 4. admin: Tripoli prices are editable like any other zone
  await login('admin', 'admin123');
  await tab('الأسعار');
  check('Prices: Tripoli areas have editable price inputs', (await page.locator('#z' + OLD).count()) === 1 && (await page.locator('#z' + JAN).count()) === 1);
  check('Prices: no zone price is locked', (await page.locator('.zc input[disabled]').count()) === 0);
  await page.evaluate(() => document.querySelectorAll('.zgrp').forEach(g => { g.open = true; }));
  await page.fill('#z' + OLD, '18');
  await page.click('button.pri[data-id="' + OLD + '"]'); await page.waitForTimeout(150);
  s = await st();
  check('Prices: المدينة القديمة saved as 18', s.zones.find(z => z.id === OLD).fee === 18, s.zones.find(z => z.id === OLD).fee);
  await page.waitForTimeout(2700);

  // 5. admin: add a Tripoli area, and a city with no city given
  await page.fill('#zn', 'النجيلة'); await page.fill('#zcy', 'طرابلس'); await page.fill('#zf', '20');
  await page.click('button:has-text("إضافة")'); await page.waitForTimeout(150);
  await page.fill('#zn', 'الكفرة الجديدة'); await page.fill('#zf', '30');
  await page.click('button:has-text("إضافة")'); await page.waitForTimeout(150);
  s = await st();
  const airport = s.zones.find(z => z.name === 'النجيلة');
  const janzour = s.zones.find(z => z.name === 'الكفرة الجديدة');
  check('added Tripoli area belongs to طرابلس', airport && airport.city === 'طرابلس' && airport.fee === 20, airport);
  check('added city without city name is its own city', janzour && janzour.city === 'الكفرة الجديدة' && janzour.fee === 30, janzour);
  await logout();

  // 6. store: the new area appears under Tripoli, the new city as its own entry
  await login('store1', '1234'); await page.click('nav.nav button:has-text("طلب جديد")');
  await tab('طلب جديد');
  const t2 = await optTexts('#cz');
  check('store form: Tripoli now has 48 areas, with the new one and the new price', t2.length === 48 && t2.includes('النجيلة — 20 د.ل') && t2.includes('المدينة القديمة — 18 د.ل'), [t2.length]);
  check('store form: a single-area city shows its price in the city box', (await optTexts('#czc')).includes('الكفرة الجديدة — 30 د.ل') && (await optTexts('#czc')).includes('غريان — 30 د.ل') && (await optTexts('#czc')).includes('اجدابيا — 30 د.ل'), await optTexts('#czc'));
  await page.selectOption('#czc', 'طرابلس'); await page.selectOption('#cz', OLD);
  check('store form: المدينة القديمة now costs 18', /18/.test(await feeText()), await feeText());
  await logout();

  // 7. admin: new order and edit both use the two boxes
  await login('admin', 'admin123');
  await tab('الطلبات');
  await page.click('button:has-text("طلب جديد")'); await page.waitForSelector('#ac');
  check('admin new order: all cities listed, Tripoli opens with its areas', (await optVals('#azc')).length === 74 && (await areaHidden('az')) === false && (await optVals('#az')).length === 48, [(await optVals('#azc')).length, await optVals('#az')]);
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
      old.zones = [{ id: 'center', name: 'وسط البلاد', city: 'طرابلس', fee: 15 }, { id: 'sub', name: 'ضواحي طرابلس', city: 'طرابلس', fee: 25 }, { id: 'x2', name: 'الزاوية', city: 'الزاوية', fee: 35 }];
      delete old.zv;
      localStorage.setItem('af_v1', JSON.stringify(old));
    });
    await p2.reload(); await p2.waitForTimeout(150);
    let t = await p2.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
    check('old zone list: the two old Tripoli blocks are gone, the 47 areas are in', !t.zones.some(z => z.id === 'center' || z.id === 'sub') && t.zones.filter(z => z.city === 'طرابلس').length === 47, t.zones.filter(z => z.city === 'طرابلس').length);
    check('old zone list: PDF towns added, Zawiya at 20, version stamped', t.zv === 5 && t.zones.length > 50 && t.zones.find(z => z.id === 'x2').fee === 20, [t.zv, t.zones.length, t.zones.find(z => z.id === 'x2').fee]);
    await p2.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('af_v1'));
      d.zones = d.zones.filter(z => z.name !== 'هراوة');
      localStorage.setItem('af_v1', JSON.stringify(d));
    });
    await p2.reload(); await p2.waitForTimeout(150);
    t = await p2.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
    check('a deleted PDF town stays deleted after reload', !t.zones.some(z => z.name === 'هراوة'), t.zones.length);
    // a version-2 list where the admin already typed a Tripoli area: kept at its price, not added twice
    await p2.evaluate(() => {
      const d = seed(); d.zv = 2;
      d.zones = [{ id: 'center', name: 'وسط البلاد', city: 'طرابلس', fee: 15 }, { id: 'x99', name: 'جنزور', city: 'طرابلس', fee: 30 }].concat(d.zones.filter(z => z.city !== 'طرابلس'));
      localStorage.setItem('af_v1', JSON.stringify(d));
    });
    await p2.reload(); await p2.waitForTimeout(150);
    t = await p2.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
    const jz = t.zones.filter(z => z.name === 'جنزور');
    check('v2 list: an area the admin already has keeps its price and is not doubled', jz.length === 1 && jz[0].fee === 30 && jz[0].id === 'x99' && t.zones.filter(z => z.city === 'طرابلس').length === 47 && !t.zones.some(z => z.id === 'center'), [jz, t.zones.filter(z => z.city === 'طرابلس').length]);
    await p2.evaluate(() => {
      const d = seed(); d.zv = 3;
      d.zones = d.zones.filter(z => !/^e\d+$/.test(z.id)).map(z => z.id === 'x1' ? Object.assign({}, z, { fee: 45 }) : z).concat([{ id: 'x77', name: 'بنغازي', city: 'بنغازي', fee: 50 }]);
      localStorage.setItem('af_v1', JSON.stringify(d));
    });
    await p2.reload(); await p2.waitForTimeout(150);
    t = await p2.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
    const fz = n => t.zones.filter(z => z.name === n);
    check('v3 list: Misrata goes to 20, the three groups get their fees', t.zv === 5 && fz('مصراتة')[0].fee === 20 && fz('غريان')[0].fee === 30 && fz('كاباو')[0].fee === 30 && fz('زليتن')[0].fee === 20 && fz('قصر خيار')[0].fee === 20 && fz('اجدابيا')[0].fee === 30, [fz('مصراتة'), fz('غريان')]);
    check('v3 list: a Benghazi the admin typed takes 30 and is not doubled', fz('بنغازي').length === 1 && fz('بنغازي')[0].id === 'x77' && fz('بنغازي')[0].fee === 30, fz('بنغازي'));
    // a v4 list (Benghazi group at 25, the admin set Misrata to 22): the group goes to 30, nothing else changes
    await p2.evaluate(() => {
      const d = seed(); d.zv = 4;
      d.zones.forEach(z => { if (['بنغازي', 'اجدابيا', 'البريقة', 'بشر', 'رأس لانوف'].includes(z.name)) z.fee = 25; if (z.name === 'مصراتة') z.fee = 22; });
      localStorage.setItem('af_v1', JSON.stringify(d));
    });
    await p2.reload(); await p2.waitForTimeout(150);
    t = await p2.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
    const g5 = ['بنغازي', 'اجدابيا', 'البريقة', 'بشر', 'رأس لانوف'].map(n => t.zones.find(z => z.name === n).fee);
    check('v4 list: the Benghazi group goes to 30, other prices kept', t.zv === 5 && g5.every(f => f === 30) && t.zones.find(z => z.name === 'مصراتة').fee === 22 && t.zones.find(z => z.name === 'غريان').fee === 30, [t.zv, g5]);
    check('old zone list: no page errors', errs2.length === 0, errs2);
    await ctx2.close();
  }

  // fixed office share: Daraj and Ghadames 20 د.ل on every new order; the size surcharge adds on top
  {
    const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar' });
    const p3 = await ctx3.newPage(); const errs3 = [];
    p3.on('pageerror', e => errs3.push(e.message));
    await p3.goto(FILE);
    // a list already at version 1, where the admin changed Daraj's price: the upgrade keeps the price and adds the share
    await p3.evaluate(() => { const d = seed(); d.zv = 1; d.zones.forEach(z => { delete z.oc; if (z.name === 'درج') z.fee = 35; }); localStorage.setItem('af_v1', JSON.stringify(d)); });
    await p3.reload(); await p3.waitForTimeout(150);
    const S3 = () => p3.evaluate(() => JSON.parse(localStorage.getItem('af_v1')));
    let d = await S3();
    const zd = d.zones.find(z => z.name === 'درج'), zg = d.zones.find(z => z.name === 'غدامس');
    check('upgrade: Daraj and Ghadames get a fixed 20 share, prices kept', d.zv === 5 && zd.oc === 20 && zg.oc === 20 && zd.fee === 35, [d.zv, zd, zg]);
    check('upgrade: other towns have no fixed share', d.zones.filter(z => z.oc != null).length === 2);
    const lg3 = async (u, pw) => { await p3.fill('#lu', u); await p3.fill('#lp', pw); await p3.click('.lform button[type=submit]'); await p3.waitForSelector('nav.nav'); };
    const out3 = async () => { await p3.click('button.me'); await p3.click('.sheet button:has-text("تسجيل الخروج")'); await p3.waitForSelector('.lform'); };
    const order = async (city, cust) => {
      await p3.click('nav.nav button:has-text("طلب جديد")'); await p3.waitForTimeout(100);
      await p3.fill('#cn', cust); await p3.fill('#cp', '0914440' + String(Math.floor(Math.random() * 900 + 100)));
      await p3.fill('#ca', city); await p3.selectOption('#czc', city);
      await p3.fill('#cc', '100'); await p3.click('form.card button[type=submit]'); await p3.waitForTimeout(250);
    };
    await lg3('store1', '1234');
    await order('درج', 'زبون درج'); await order('غدامس', 'زبون غدامس'); await order('طرابلس', 'زبون طرابلس');
    d = await S3();
    check('store orders arrive without a commission (the store never sets it)', d.orders.length === 3 && d.orders.every(o => o.comm == null), d.orders.map(o => [o.zname, o.comm]));
    await out3(); await lg3('admin', 'admin123');
    d = await S3();
    const od = d.orders.find(o => o.zname === 'درج'), og = d.orders.find(o => o.zname === 'غدامس'), ot = d.orders.find(o => o.zname !== 'درج' && o.zname !== 'غدامس');
    check('Daraj order: office 20, driver gets the rest', od.comm === 20 && od.drv === 15 && od.fee === 35, [od.fee, od.comm, od.drv]);
    check('Ghadames order: office 20', og.comm === 20 && og.drv === og.fee - 20, [og.fee, og.comm, og.drv]);
    check('Tripoli order: commission still typed by hand', ot.comm == null);
    // size surcharge on the Daraj order: fee and office share both rise by 10
    await p3.evaluate(id => showOrder(id), od.id); await p3.fill('#exx', '10'); await p3.click('button[onclick^="setExtra"]'); await p3.waitForTimeout(150);
    let o = (await S3()).orders.find(x => x.id === od.id);
    check('surcharge adds to the fixed share', o.fee === 45 && o.comm === 30 && o.drv === 15, [o.fee, o.comm, o.drv]);
    // a share the admin changes by hand stays
    await p3.evaluate(id => { accept(id); showOrder(id); }, og.id); await p3.fill('#cmx', '12'); await p3.click('button[onclick^="setComm"]'); await p3.waitForTimeout(150);
    await p3.evaluate(() => render()); o = (await S3()).orders.find(x => x.id === og.id);
    check('a share typed by hand is kept', o.comm === 12, o.comm);
    // prices tab: the share shows and can be changed or removed
    await p3.click('nav.nav button:has-text("الأسعار")'); await p3.waitForTimeout(100);
    await p3.evaluate(() => document.querySelectorAll('.zgrp').forEach(g => { g.open = true; }));
    check('prices tab shows the fixed share', (await p3.locator('.zc:has-text("درج") .oc').innerText()).includes('20'));
    await p3.click('.zc:has-text("درج") .oc'); await p3.fill('#ocx', ''); await p3.click('.sheet button:has-text("حفظ")'); await p3.waitForTimeout(100);
    await p3.click('.zc:has-text("غدامس") .oc'); await p3.fill('#ocx', '25'); await p3.click('.sheet button:has-text("حفظ")'); await p3.waitForTimeout(100);
    d = await S3();
    check('share removed for Daraj and changed for Ghadames', d.zones.find(z => z.name === 'درج').oc === undefined && d.zones.find(z => z.name === 'غدامس').oc === 25);
    check('fixed share: no page errors', errs3.length === 0, errs3);
    await ctx3.close();
  }

  check('no page errors', errors.length === 0, errors);
  await browser.close();
  console.log(errors.length ? '\nFAILURES: ' + errors.length : '\nZONES PASSED');
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
