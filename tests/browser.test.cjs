const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { createReadStream } = require('node:fs');
const { stat, readFile } = require('node:fs/promises');
const path = require('node:path');
const sampleItems = require('./fixtures.json');

const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let browser, server, url;

test.before(async () => {
  // Serve under a project path to catch deployment bugs hidden at the origin root.
  server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const relative = pathname.slice('/demo/'.length) || 'index.html';
    const file = path.resolve(root, relative);
    try {
      if (!pathname.startsWith('/demo/') || !file.startsWith(root + path.sep) || !(await stat(file)).isFile()) {
        throw new Error('Not found');
      }
      response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  url = 'http://127.0.0.1:' + server.address().port + '/demo/';
  browser = await chromium.launch(process.env.START_CHROMIUM ? { executablePath: process.env.START_CHROMIUM } : {});
});

test.after(async () => {
  await browser?.close();
  await new Promise(resolve => server?.close(resolve));
});

async function fixture(t, options, seed = true) {
  const context = await browser.newContext(options);
  t.after(() => context.close());
  await context.route(/^https:\/\//, route => route.abort());
  if (seed) await context.addInitScript(items => {
    const key = 'start:config:' + location.pathname;
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify({ version: 1, settings: {}, items }));
    }
  }, sampleItems);
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole('heading', { name: 'Shortcuts' }).waitFor();
  return { context, page };
}

async function touchDrag(cdp, from, to, fraction = .5) {
  await from.scrollIntoViewIfNeeded();
  const start = await from.boundingBox();
  const end = await to.boundingBox();
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  const targetX = end.x + end.width * fraction;
  const targetY = end.y + end.height / 2;
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [{ x, y }]);
  for (let i = 1; i <= 9; i++) {
    await send('touchMove', [{ x: x + (targetX - x) * i / 9, y: y + (targetY - y) * i / 9 }]);
  }
  await send('touchEnd', []);
}

test('tablet touch reorders and nests folders, then drops onto Home', async t => {
  const { context, page } = await fixture(t, { viewport: { width: 800, height: 1000 }, isMobile: true, hasTouch: true });
  const card = id => page.locator('.card[data-id="' + id + '"]');
  await card('reading').getByRole('link', { name: 'Articles' }).waitFor();
  await page.getByRole('button', { name: 'Organize' }).tap();
  const cdp = await context.newCDPSession(page);
  const readingRow = card('reading').locator(':scope > .item-row');
  const grip = page.getByRole('button', { name: 'Move Reference', exact: true });
  await touchDrag(cdp, grip, readingRow, .12);
  await page.locator('#grid > .card').first().and(card('reference')).waitFor({ timeout: 4000 });
  await touchDrag(cdp, grip, readingRow);
  await card('reading').getByRole('heading', { name: 'Reference', exact: true }).waitFor({ timeout: 4000 });
  await touchDrag(cdp, grip, page.getByRole('link', { name: 'Start home', exact: true }));
  await page.locator('#grid > .card').and(card('reference')).waitFor({ timeout: 4000 });
});

test('touch scrolling from a tile leaves the order and folder unchanged', async t => {
  const { context, page } = await fixture(t, { viewport: { width: 390, height: 520 }, isMobile: true, hasTouch: true });
  await page.getByRole('button', { name: 'Organize' }).tap();
  const { x, y, height } = await page.locator('.card[data-id="media"]').boundingBox();
  const startY = Math.min(508, y + height - 12);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + 12, y: startY }] });
  for (const distance of [25, 56, 87, 122, 159]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 12, y: startY - distance }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => window.scrollY > 20);
  assert.equal(await page.locator('.card[data-id]').first().getAttribute('data-id'), 'reading');
  assert.equal(new URL(page.url()).hash, '');
});

test('creates and edits nested shortcuts and restores the complete backup', async t => {
  const { page } = await fixture(t);
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Organize').click();
  await button('Add to Tools').click();
  await button('New folder').click();
  await page.getByLabel('Name', { exact: true }).fill('Projects');
  await button('Save').click();
  await button('Add to Projects').click();
  await button('New shortcut').click();
  await page.getByLabel('Name', { exact: true }).fill('Example');
  await page.getByLabel('Website address').fill('example.org/docs');
  const png = path.join(root, 'assets', 'icon-192.png');
  await page.getByLabel('Custom icon').setInputFiles(png);
  await button('Save').click();
  await page.getByRole('link', { name: 'Example', exact: true }).waitFor();
  await button('Options for Example').click();
  await button('Edit').click();
  await page.getByLabel('Name', { exact: true }).fill('Documentation');
  await button('Save').click();
  await page.reload();
  const link = page.getByRole('link', { name: 'Documentation' });
  await link.waitFor();
  assert.equal(await link.getAttribute('href'), 'https://example.org/docs');

  await button('Organize').click();
  await button('Settings').click();
  await page.getByLabel('Theme').selectOption('dark');
  await page.getByLabel('Background image').setInputFiles(png);
  await button('Save settings').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await button('Settings').click();
  const downloaded = page.waitForEvent('download');
  await button('Export JSON').click();
  const backup = await readFile(await (await downloaded).path());
  assert.match(JSON.parse(backup).settings.backgroundImage, /^data:image\//);

  await button('Restore defaults').click();
  await button('Restore defaults').click();
  await page.getByRole('heading', { name: 'Shortcuts' }).waitFor();
  assert.equal(await page.locator('.card[data-id]').count(), 0);
  await button('Settings').click();
  await button('Import JSON').click();
  const upload = page.getByLabel('Configuration file');
  await upload.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await button('Replace configuration').click();
  await page.getByText('This file is not a supported Start configuration.').waitFor();
  await upload.setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
  await button('Replace configuration').click();
  await link.waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await button('Options for Documentation').click();
  await button('Delete').click();
  await button('Delete').click();
  await link.waitFor({ state: 'detached' });
});

test('grid responds to phone, tablet portrait, tablet landscape and desktop widths', async t => {
  const { page } = await fixture(t);
  for (const [width, height, columns] of [[320, 700, 1], [768, 1024, 2], [1024, 768, 3], [1440, 900, 3]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(count => getComputedStyle(document.querySelector('#grid')).gridTemplateColumns.split(' ').length === count, columns);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
});

test('cached shell, stored edits and folders still work after going offline', async t => {
  const { context, page } = await fixture(t, undefined, false);
  assert.equal(await page.locator('.card[data-id]').count(), 0);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.getByRole('button', { name: 'Organize', exact: true }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'New folder', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Offline folder');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const folder = page.getByRole('heading', { name: 'Offline folder' });
  await folder.waitFor();
  await context.setOffline(true);
  await page.reload();
  await folder.waitFor();
});

test('open folder cards show titles and links while the toolbar stays icon-only', async t => {
  const { page } = await fixture(t, { viewport: { width: 800, height: 1000 } });
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  const add = page.getByRole('button', { name: 'Add', exact: true });
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  assert.equal(await page.locator('.topbar').innerText(), '');
  const reading = page.locator('#grid > [data-id="reading"]');
  const tools = page.locator('#grid > [data-id="tools"]');
  const link = reading.getByRole('link', { name: 'Articles' });
  assert.equal(await link.getAttribute('href'), 'https://example.org/articles');
  assert.ok((await link.boundingBox()).x > (await reading.getByRole('heading').boundingBox()).x);
  assert.ok((await reading.boundingBox()).height > (await tools.boundingBox()).height);
  const assertBrowseMode = async () => {
    assert.equal(await add.isVisible(), false);
    assert.equal(await settings.isVisible(), false);
    assert.equal(await page.locator('.card-tools').count(), 0);
    await reading.getByRole('heading').click({ button: 'right' });
    assert.equal(await page.getByRole('dialog').isVisible(), false);
    assert.ok(await link.isVisible());
  };
  await assertBrowseMode();
  await page.getByRole('button', { name: 'Organize', exact: true }).click();
  assert.ok((await add.boundingBox()).x > (await settings.boundingBox()).x);
  assert.ok(await page.getByRole('button', { name: 'Add to Reading', exact: true }).isVisible());
  assert.ok(await page.getByRole('button', { name: 'Options for Articles', exact: true }).isVisible());
  await reading.getByRole('heading').click({ button: 'right' });
  await page.getByRole('dialog', { name: 'Reading', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await add.click();
  for (const name of ['New shortcut', 'New folder']) {
    const choice = page.getByRole('button', { name, exact: true });
    assert.equal(await choice.innerText(), '');
    assert.equal(await choice.locator('svg').count(), 1);
  }
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await assertBrowseMode();
});
