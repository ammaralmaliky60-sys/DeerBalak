const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const first = await context.newPage();
  const second = await context.newPage();
  const failures = [];
  for (const page of [first, second]) page.on('pageerror', error => failures.push(error.message));
  const url = process.argv[2] || 'http://127.0.0.1:8765/DeerBalak/';
  try {
    for (const page of [first, second]) {
      await page.goto(url);
      await page.getByText('حدّد ميزانيتك للبدء', { exact: true }).waitFor();
    }
    async function budget(page, value) {
      await page.locator('#budget-input').fill(value);
      await page.locator('#budget-form button').click();
      await page.waitForFunction(() => document.body.getAttribute('aria-busy') !== 'true');
    }
    async function add(page, name, price, quantity = '١') {
      await page.locator('#item-name').fill(name);
      await page.locator('#item-price').fill(price);
      await page.locator('#item-quantity').fill(quantity);
      await page.locator('#item-form button').click();
      await page.waitForFunction(() => document.querySelector('#item-name').value === '');
    }
    await budget(first, '10000');
    await second.getByText('أنت ضمن الميزانية المحددة', { exact: true }).waitFor();
    await Promise.all([add(first, 'حليب', '٢٥٠٠', '٠٫٥'), budget(second, '20000')]);
    await first.locator('#total-budget').getByText('20,000', { exact: true }).waitFor();
    await second.locator('#total-spent').getByText('1,250', { exact: true }).waitFor();
    await Promise.all([add(first, 'رز', '1000'), add(second, 'حليب', '2000')]);
    await first.locator('#cart-count').getByText('3', { exact: true }).waitFor();
    await second.locator('#cart-count').getByText('3', { exact: true }).waitFor();
    await add(first, 'تجاوز', '20000');
    await first.locator('#warning-dialog').waitFor();
    await first.locator('#close-warning').click();
    await add(first, 'مادة أخرى', '500');
    assert.equal(await first.locator('#warning-dialog').isVisible(), false);
    assert.equal(await first.locator('#balance-title').innerText(), 'تجاوزت الميزانية بمقدار');
    assert.equal(await first.locator('#remaining').innerText(), '4,750');
    await first.reload();
    await first.locator('#cart-count').getByText('5', { exact: true }).waitFor();
    await first.locator('#finish-round').click();
    await first.locator('#confirm-dialog button[value=confirm]').click();
    await first.locator('#history-list summary').waitFor();
    assert.equal(await first.locator('#total-budget').innerText(), '20,000');
    assert.equal(await first.locator('#cart-count').innerText(), '0');
    const duplicate = { id: 'same', name: 'حليب', price: 1000, quantityMilli: 1000 };
    await first.locator('#import-data').setInputFiles({
      name: 'invalid.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ budget: 1, items: [duplicate, duplicate], history: [] }))
    });
    await first.locator('#flash').getByText('ملف النسخة الاحتياطية غير صالح.', { exact: true }).waitFor();
    assert.equal(await first.locator('#total-budget').innerText(), '20,000');
    await first.locator('#history-list summary').click();
    await first.getByRole('button', { name: 'حذف الجولة', exact: true }).click();
    await first.locator('#confirm-dialog button[value=cancel]').click();
    assert.equal(await first.locator('#history-list summary').count(), 1);
    await first.evaluate(() => navigator.serviceWorker.ready);
    await first.reload();
    await context.setOffline(true);
    await first.reload();
    await first.locator('#history-list summary').waitFor();
    await add(first, 'دون اتصال', '1000');
    await first.reload();
    await first.locator('#total-spent').getByText('1,000', { exact: true }).waitFor();
    await context.setOffline(false);
    await first.locator('#history-list summary').click();
    await first.getByRole('button', { name: 'حذف الجولة', exact: true }).click();
    await first.locator('#confirm-dialog button[value=confirm]').click();
    await first.locator('#history-empty').waitFor();
    await first.reload();
    await first.locator('#history-empty').waitFor();
    for (const width of [320, 390, 1366]) {
      await first.setViewportSize({ width, height: 900 });
      assert.ok(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.deepEqual(failures, []);
    console.log('PASS: concurrent writes, Arabic quantities, duplicate names, invalid import, crossing warning, history deletion/cancel, persistent budget, offline reload/save and responsive layout.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
