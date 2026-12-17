'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { once } = require('node:events');
const { chromium } = require(process.env.PORTFOLIO_PLAYWRIGHT_PATH || 'playwright');

const source = path.resolve(__dirname, '..');
const screens = path.resolve(source, '..', 'screens');
const scratch = path.join(source, '.data');

async function launchDemo(db) {
  const process = spawn('python', ['-m', 'portfolio', '--port', '0', '--db', db], {
    cwd: source,
    env: { ...global.process.env, PYTHONDONTWRITEBYTECODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const reader = readline.createInterface({ input: process.stdout });
  process.stderr.on('data', (data) => {
    if (!data.toString().startsWith('INFO ')) global.process.stderr.write(data);
  });
  let timer;
  try {
    const base = await Promise.race([
      once(reader, 'line').then(([line]) => line),
      once(process, 'exit').then(([code]) => { throw new Error(`Demo server exited: ${code}`); }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Demo server start timed out')), 10000);
      }),
    ]);
    assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
    return { base, process };
  } catch (error) {
    process.kill();
    throw error;
  } finally {
    clearTimeout(timer);
    reader.close();
  }
}

async function shot(page, folder, name) {
  const target = path.join(screens, folder);
  await fs.mkdir(target, { recursive: true });
  await page.screenshot({ path: path.join(target, name), animations: 'disabled', caret: 'hide' });
}

async function click(page, label) {
  await page.getByRole('button', { name: label, exact: true }).first().click();
}

async function open(page, origin, site, title) {
  await page.goto(`${origin}/${site}/`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
}

async function rental(page, origin) {
  await open(page, origin, 'rental', 'Инструменты для ремонта напрокат');
  await shot(page, '01-rental', '01-catalog.png');
  await click(page, 'Выбрать даты');
  await page.getByRole('dialog').getByRole('heading', { name: 'Забронировать инструмент' }).waitFor();
  await shot(page, '01-rental', '02-booking.png');
  await click(page, 'Забронировать');
  await page.getByText('Бронь создана', { exact: true }).waitFor();
  await page.reload({ waitUntil: 'networkidle' });
  await click(page, 'Мои брони');
  await page.getByText('Бронь создана', { exact: true }).waitFor();
}

async function market(page, origin) {
  await open(page, origin, 'market', 'Вещи от соседей');
  await shot(page, '02-market', '01-listings.png');
  const ads = [
    { title: 'Винтажное кресло', category: 'Мебель', district: 'Сокол', price: '5600', detail: 'Кресло с деревянными подлокотниками. Самовывоз.' },
    { title: 'Настольная лампа', category: 'Для дома', district: 'Динамо', price: '1600', detail: 'Небольшая лампа с матовым стеклом.' },
    { title: 'Полка для книг', category: 'Мебель', district: 'Аэропорт', price: '2400', detail: 'Три отделения для книг и журналов.' },
  ];
  for (const ad of ads) {
    await click(page, 'Подать объявление');
    const form = page.getByRole('dialog');
    await form.getByLabel('Название').fill(ad.title);
    await form.getByLabel('Категория').selectOption(ad.category);
    await form.getByLabel('Район').fill(ad.district);
    await form.getByLabel('Цена в рублях').fill(ad.price);
    await form.getByLabel('Описание').fill(ad.detail);
    await click(page, 'Опубликовать объявление');
    await page.getByRole('heading', { name: ad.title, exact: true }).waitFor();
  }
  await page.locator('.market-card').filter({ hasText: 'Полка для книг' })
    .getByRole('button', { name: 'Снять', exact: true }).click();
  await page.getByText('Снято', { exact: true }).waitFor();
  await shot(page, '02-market', '02-account.png');
}

async function workshops(page, origin) {
  await open(page, origin, 'workshops', 'Гончарный круг, графика и рисунок');
  await shot(page, '03-workshops', '01-schedule.png');
  await click(page, 'Записаться');
  await page.getByText('Вы записаны', { exact: true }).waitFor();
  await click(page, 'Расписание');
  await page.locator('.workshop-card').filter({ hasText: 'Акварельный городской скетч' })
    .getByRole('button', { name: 'Записаться', exact: true }).click();
  await page.getByRole('heading', { name: 'Мои записи', exact: true }).waitFor();
  assert.equal(await page.getByText('Вы записаны', { exact: true }).count(), 2);
  await shot(page, '03-workshops', '02-reservations.png');
}

async function repairs(page, origin) {
  await open(page, origin, 'repair', 'Заявки на ремонт');
  await shot(page, '04-repair', '01-journal.png');
  await click(page, 'Новая заявка');
  const form = page.getByRole('dialog');
  await form.getByLabel('Проблема').fill('Проверка охлаждения');
  await form.getByLabel('Устройство').fill('Ноутбук');
  await form.getByLabel('Имя клиента').fill('Алина С.');
  await click(page, 'Создать заявку');
  const ticket = page.getByRole('row').filter({ hasText: 'Проверка охлаждения' });
  await ticket.getByRole('button', { name: 'Принять', exact: true }).click();
  await ticket.getByText('В работе', { exact: true }).waitFor();
  await click(page, 'В работе');
  await shot(page, '04-repair', '02-in-progress.png');
}

async function wholesale(page, origin) {
  await open(page, origin, 'wholesale', 'Оптовый каталог и остатки');
  await shot(page, '05-wholesale', '01-catalog.png');
  await click(page, 'Загрузить прайс');
  const sample = 'sku;title;category;stock;price;unit\n' +
    'PL-101;Короб архивный А4;Упаковка;310;92;шт.\n' +
    'PL-099;Контейнер для хранения;Организация;46;275;шт.\n';
  await page.getByLabel('Файл CSV').setInputFiles({
    name: 'example.csv', mimeType: 'text/csv', buffer: Buffer.from(sample),
  });
  await click(page, 'Обновить каталог');
  await page.getByText('Контейнер для хранения', { exact: true }).waitFor();
  await page.getByText('310 шт.', { exact: true }).waitFor();
  await shot(page, '05-wholesale', '02-import.png');
  const data = await page.request.get(`${origin}/api/wholesale/export.csv`);
  assert.match(await data.text(), /PL-099;/);
}

async function main() {
  await fs.mkdir(scratch, { recursive: true });
  const db = path.join(scratch, `capture-${process.pid}.sqlite3`);
  const demo = await launchDemo(db);
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.PORTFOLIO_CHROME_PATH || undefined,
      headless: true,
      chromiumSandbox: true,
      timeout: 15000,
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    for (const capture of [rental, market, workshops, repairs, wholesale]) {
      await capture(page, demo.base);
      console.log(`Checked ${capture.name}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ['rental', 'market', 'workshops', 'repair', 'wholesale']) {
      await page.goto(`${demo.base}/${route}/`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { level: 1 }).waitFor();
      const overflowing = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      assert.equal(overflowing, false, `Horizontal overflow on the mobile ${route} page`);
    }
    assert.deepEqual(pageErrors, []);
    console.log('Checked mobile widths and 10 portfolio screenshots.');
  } finally {
    if (browser) await browser.close();
    if (demo.process.exitCode === null) {
      const exited = once(demo.process, 'exit');
      demo.process.kill();
      await exited;
    }
    for (const suffix of ['', '-wal', '-shm']) await fs.rm(db + suffix, { force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
