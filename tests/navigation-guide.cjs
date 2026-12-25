const { chromium } = require('../.qa/node_modules/playwright-core');
const fs = require('node:fs'),
  assert = require('node:assert/strict');
const path = 'https://shiyi.test/';
const read = (name) => fs.readFileSync('shiyi/' + name, 'utf8');
const manifest = JSON.parse(read('ghost.json'));
const files = [
  manifest.mainView.html,
  manifest.panel.html,
  'nav.svg',
  'desktop.css',
  'desktop.js',
];
async function main() {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const errors = [];
  try {
    const ctx = await b.newContext({
      colorScheme: 'light',
      deviceScaleFactor: 1.5,
    });
    ctx.setDefaultTimeout(3500);
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
    let prefs = { other: 'untouched' },
      puts = 0,
      failSave = false,
      reads = 0;
    await ctx.route('**/*', (route) => {
      const req = route.request();
      if (!req.url().startsWith(path)) return route.abort();
      const f = req.url().slice(path.length);
      if (f === 'logic')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><body></body>',
        });
      if (f === 'wake') return route.fulfill({ json: { state: 'running' } });
      if (f === 'kv') {
        if (req.method() === 'GET') {
          reads++;
          return route.fulfill({ json: prefs });
        }
        assert.equal(req.method(), 'PUT');
        if (failSave) return route.fulfill({ status: 503 });
        prefs = req.postDataJSON();
        puts++;
        return route.fulfill({ status: 204 });
      }
      if (!files.includes(f)) return route.abort();
      return route.fulfill({
        contentType: f.endsWith('.css')
          ? 'text/css'
          : f.endsWith('.js')
            ? 'application/javascript'
            : f.endsWith('.svg')
              ? 'image/svg+xml'
              : 'text/html',
        body: read(f),
      });
    });
    async function startHost(rev = 0) {
      const host = await ctx.newPage();
      await host.goto(path + 'logic');
      await host.evaluate((rev) => {
        const db = {
          schema: 1,
          items: [],
          facts: [],
          index: {},
          report: null,
          rev,
          next: 1,
        };
        window.cindy = {
          onHostMessage: (fn) => (window.handler = fn),
          send: async (m) => {
            if (m.type === 'fs-request' && m.op === 'read')
              return { ok: true, content: JSON.stringify(db) };
            if (m.type === 'tool-result') {
              window.lastResult = m.result;
              return;
            }
            throw Error('Unexpected write or external action');
          },
        };
      }, rev);
      await host.addScriptTag({ content: read('main.js') });
      return host;
    }
    const open = async (file, width, height = 830) => {
      const p = await ctx.newPage();
      await p.setViewportSize({ width, height });
      await p.goto(path + file);
      await p.waitForFunction(
        () =>
          document.querySelector('#scan:enabled') &&
          document.querySelector('#status').textContent === '',
      );
      return p;
    };
    const done = (p) => p.waitForFunction(() => guideChecked && !guidePending);
    const notShown = async (p) =>
      assert.equal(await p.isVisible('#pinGuide'), false);
    async function checkGuideLines(page, detail) {
      const lines = await page
        .locator('.pinLead :is(h2,p):visible')
        .evaluateAll((nodes) =>
          nodes.map((node) => [
            node.id,
            node.offsetHeight <=
              Math.ceil(parseFloat(getComputedStyle(node).lineHeight)),
            node.scrollWidth <= node.clientWidth,
          ]),
        );
      assert.deepEqual(lines, [
        ['pinTitle', true, true],
        [detail, true, true],
      ]);
    }
    async function checkNavStyle(page) {
      await checkGuideLines(page, 'pinSummary');
      const metrics = await page.evaluate(async () => {
        const icon = document.querySelector('.pinMark');
        await icon.decode();
        const style = (selector) =>
          getComputedStyle(document.querySelector(selector));
        const title = style('#pinTitle'),
          action = style('#pinHow');
        return [
          title.fontSize,
          title.fontWeight,
          title.lineHeight,
          style('.pinLead').columnGap,
          style('.pinGuide').paddingLeft,
          icon.width,
          icon.height,
          action.height,
          action.fontFamily === title.fontFamily,
          action.backgroundColor,
          document.querySelector('#pinGuide').scrollWidth <=
            document.querySelector('#pinGuide').clientWidth,
        ];
      });
      assert.deepEqual(metrics, [
        '14px',
        '400',
        '20px',
        '10px',
        '12px',
        15,
        15,
        '32px',
        true,
        'rgba(0, 0, 0, 0)',
        true,
      ]);
    }
    const work = manifest.mainView.html,
      side = manifest.panel.html;
    let host = await startHost();
    let panel = await open(side, 80, 80);
    await notShown(panel);
    assert.equal(reads, 0);
    let page = await open(work, 1380);
    await page.waitForSelector('#pinGuide');
    await done(page);
    assert.equal(puts, 1);
    assert.deepEqual(prefs, { other: 'untouched', navigationGuideSeen: true });
    await page.addStyleTag({ content: ':root{color-scheme:dark}' });
    await page.waitForFunction(
      () => document.documentElement.classList.contains('light') === false,
    );
    await checkNavStyle(page);
    await page.locator('#pinGuide').screenshot({ path: '.qa/pin-first.png' });
    await page.click('#pinLater');
    await notShown(page);
    await page.reload();
    await done(page);
    await notShown(page);
    await panel.setViewportSize({ width: 440, height: 840 });
    await done(panel);
    await notShown(panel);
    assert.equal(puts, 1);
    await page.close();
    await panel.close();
    await host.close();
    host = await startHost();
    page = await open(work, 1440);
    await done(page);
    await notShown(page);
    await page.click('#pinHelp');
    assert.equal(await page.isVisible('#pinSteps'), true);
    await checkGuideLines(page, 'pinSteps');
    assert.match(
      await page.locator('#pinSteps').innerText(),
      /更多[\s\S]*自定义[\s\S]*拾遗[\s\S]*完成/,
    );
    await page.click('#pinDone');
    await notShown(page);
    assert.equal(puts, 1);
    await page.close();
    console.log(
      'PASS hidden panel, first display, dismiss, reload, other surface, restart, help, preference preservation',
    );
    prefs = {};
    puts = 0;
    panel = await open(side, 390);
    await done(panel);
    await panel.waitForSelector('#pinGuide');
    await panel.addStyleTag({ content: ':root{color-scheme:light}' });
    await panel.waitForFunction(() =>
      document.documentElement.classList.contains('light'),
    );
    for (const width of [280, 320, 440, 390]) {
      await panel.setViewportSize({ width, height: 830 });
      await checkNavStyle(panel);
    }
    await panel.locator('#pinGuide').screenshot({ path: '.qa/pin-narrow.png' });
    await panel.click('#pinHow');
    await panel.locator('#pinGuide').screenshot({ path: '.qa/pin-steps.png' });
    for (const width of [280, 320, 390, 440, 760, 900, 1440]) {
      await panel.setViewportSize({ width, height: 800 });
      await checkGuideLines(panel, 'pinSteps');
      assert.ok(
        await panel.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        'guide overflow ' + width,
      );
    }
    await panel.click('#pinDone');
    await panel.reload();
    await done(panel);
    await notShown(panel);
    await panel.close();
    console.log('PASS panel-first, inline steps, 280–1440px, no repeat');
    prefs = {};
    puts = 0;
    const a = await open(work, 80, 80),
      bPanel = await open(side, 80, 80);
    await Promise.all([
      a.setViewportSize({ width: 1300, height: 850 }),
      bPanel.setViewportSize({ width: 400, height: 850 }),
    ]);
    await Promise.all([done(a), done(bPanel)]);
    assert.equal(puts, 1);
    assert.equal(
      Number(await a.isVisible('#pinGuide')) +
        Number(await bPanel.isVisible('#pinGuide')),
      1,
    );
    await a.close();
    await bPanel.close();
    prefs = {};
    failSave = true;
    page = await open(work, 1300);
    await done(page);
    await notShown(page);
    assert.equal(await page.isEnabled('#scan'), true);
    await page.close();
    await host.close();
    failSave = false;
    reads = 0;
    host = await startHost(123);
    page = await open(work, 1440);
    await notShown(page);
    assert.equal(reads, 0);
    await page.click('#pinHelp');
    await page.waitForSelector('#pinSteps');
    await page.click('#pinDone');
    await notShown(page);
    assert.ok(!read('ui/page.html').includes('id="pinGuide"'));
    assert.deepEqual(errors, []);
    console.log(
      'PASS simultaneous surfaces, preference storage error, existing users, chat isolation',
    );
  } finally {
    await b.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
