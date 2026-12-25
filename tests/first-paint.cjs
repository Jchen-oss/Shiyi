const { chromium } = require('../.qa/node_modules/playwright-core');
const fs = require('node:fs'),
  assert = require('node:assert/strict');
const base = 'https://shiyi.test/';
const read = (name) => fs.readFileSync('shiyi/' + name, 'utf8');
const colors = { dark: 'rgb(237, 241, 244)', light: 'rgb(21, 30, 39)' };
async function test(b, surface, os, host) {
  const ctx = await b.newContext({ colorScheme: os });
  try {
    const p = await ctx.newPage();
    p.setDefaultTimeout(3000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => {
      const f = r.request().url().slice(base.length);
      if (f === 'wake') return r.fulfill({ status: 503 });
      if (
        ![
          'desktop.css',
          'desktop.js',
          'workbench.html',
          'panel.html',
          'nav.svg',
          'ui/page.html',
        ].includes(f)
      )
        return r.abort();
      let body = read(f);
      if (f === 'ui/page.html')
        body = body.replace(
          "import('@modelcontextprotocol/ext-apps')",
          'Promise.resolve({App:window.MockApp})',
        );
      return r.fulfill({
        contentType: {
          html: 'text/html',
          css: 'text/css',
          js: 'application/javascript',
          svg: 'image/svg+xml',
        }[f.split('.').pop()],
        body,
      });
    });
    await p.addInitScript(
      ({ scheme, chat }) => {
        window.framesSeen = [];
        window.MockApp = class {
          async connect() {
            await new Promise((resolve) => setTimeout(resolve, 180));
          }
          getHostContext() {
            return { theme: scheme };
          }
          getHostCapabilities() {
            return { serverTools: true };
          }
        };
        document.addEventListener('DOMContentLoaded', () => {
          // Adopted stylesheets, like Electron insertCSS, do not trigger DOM mutations.
          if (!chat && scheme)
            setTimeout(() => {
              const sheet = new CSSStyleSheet();
              sheet.replaceSync(':root{color-scheme:' + scheme + '}');
              document.adoptedStyleSheets = [sheet];
            }, 180);
        });
        function sample() {
          if (document.body) {
            const style = getComputedStyle(document.body);
            if (style.visibility === 'visible')
              window.framesSeen.push(style.color);
            else if (style.backgroundColor !== 'rgba(0, 0, 0, 0)')
              window.framesSeen.push('opaque pending canvas');
          }
          requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      },
      { scheme: host, chat: surface === 'ui/page.html' },
    );
    await p.goto(base + surface);
    await p.waitForFunction(() => window.framesSeen.length >= 4);
    const frames = await p.evaluate(() => window.framesSeen);
    assert.deepEqual(
      [...new Set(frames)],
      [colors[host || os]],
      surface + ' ' + os + ' → ' + host,
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      surface,
      os,
      '→',
      host || 'system',
      frames.length,
      'frames',
    );
  } finally {
    await ctx.close();
  }
}
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const surface of ['workbench.html', 'panel.html', 'ui/page.html']) {
      await test(b, surface, 'light', 'dark');
      await test(b, surface, 'dark', 'light');
    }
    await test(b, 'workbench.html', 'light', null);
    await test(b, 'panel.html', 'dark', null);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
