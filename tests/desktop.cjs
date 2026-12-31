const { chromium } = require('../.qa/node_modules/playwright-core'),
  assert = require('node:assert/strict'),
  fs = require('node:fs');
const manifest = require('../shiyi/ghost.json');
const base = 'https://shiyi.test/';
const src = (f) => fs.readFileSync('shiyi/' + f, 'utf8');
async function start() {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const ctx = await b.newContext({ colorScheme: 'dark' });
    const errors = [];
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
    await ctx.route('**/*', (r) => {
      const url = r.request().url();
      if (!url.startsWith(base)) return r.abort();
      const file = url.slice(base.length);
      if (file === 'wake') return r.fulfill({ json: { state: 'running' } });
      if (file === 'logic')
        return r.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><body></body>',
        });
      if (
        ![
          'nav.svg',
          'desktop.css',
          'desktop.js',
          'panel.html',
          'workbench.html',
        ].includes(file)
      )
        return r.abort();
      return r.fulfill({
        contentType: file.endsWith('css')
          ? 'text/css'
          : file.endsWith('js')
            ? 'application/javascript'
            : file.endsWith('.svg')
              ? 'image/svg+xml'
              : 'text/html',
        body: src(file),
      });
    });
    const logic = await ctx.newPage();
    await logic.goto(base + 'logic');
    await logic.evaluate(require('./mock.cjs'));
    await logic.evaluate(() => {
      const db = {
        ...window.state,
        schema: 1,
        facts: [],
        live: {},
        index: {},
        next: 20,
      };
      for (const x of db.items) {
        x.sources = structuredClone(x.sources);
        const s = x.sources[0];
        s.key = s.key || x.id + '@' + (x.id === '6' ? 'mini' : 'local');
        s.url = 'cindy://session/' + x.id;
        if (x.id === '6') s.session = 'mini::6';
        db.live[s.key] = {
          phase: 'idle',
          checkedText: true,
          archived: !!s.archived,
        };
        if (x.native) db.live[s.key].card = x;
        if (x.id === '6') {
          x.research.question = x.quote;
          x.route = 'ideas';
          x.status = 'review';
        }
      }
      db.items = db.items.filter((x) => !x.native);
      let data = JSON.stringify(db);
      window.sent = [];
      window.cindy = {
        observe:{openSession:async a=>{window.opened=a;return {opened:true}}},
        host:{call:async (_,name,a)=>{
          window.sent.push({name,...a});
          return {content:[{type:'text',text:JSON.stringify({ok:true,target_session_id:a.target_session_id,wake_kind:'resumed'})}]};
        }},
        onHostMessage(fn) {
          window.handle = fn;
        },
        send: async (m) => {
          if (m.type === 'tool-result') window.lastResult = m.result;
          if (m.type === 'fs-request') {
            if (m.op === 'write') data = m.content;
            return { ok: true, content: data };
          }
        },
      };
    });
    await logic.addScriptTag({ content: src('main.js') });
    const pages = [];
    for (const [file, width] of [
      [manifest.mainView.html, 1366],
      [manifest.panel.html, 372],
    ]) {
      const p = await ctx.newPage();
      p.setDefaultTimeout(4500);
      await p.setViewportSize({ width, height: 860 });
      await p.goto(base + file);
      await p.waitForSelector('article');
      pages.push(p);
      assert.equal(await p.locator('#total').textContent(), '35');
      assert.equal(await p.locator('#count').textContent(), '2');
      assert.equal(await p.locator('.expanded').count(), width > 760 ? 1 : 0);
      for (const mode of ['dark', 'light', 'dark']) {
        await p.addStyleTag({ content: ':root {color-scheme:' + mode + '}' });
        await p.waitForFunction(
          (light) =>
            document.documentElement.classList.contains('light') === light,
          mode === 'light',
        );
        assert.equal(
          await p.locator('#title').evaluate((e) => getComputedStyle(e).color),
          mode === 'dark' ? 'rgb(237, 241, 244)' : 'rgb(21, 30, 39)',
        );
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      console.log(file, width, 'dark/light/dark verified');
    }
    const [w, p] = pages;
    // Resize a mounted page across every breakpoint and beyond the old width limit.
    for (const width of [
      320, 440, 760, 761, 1024, 1050, 1051, 1279, 1280, 1440, 1660, 1661, 2010,
      2560, 3440, 1366,
    ]) {
      await w.setViewportSize({ width, height: 920 });
      const result = await w.evaluate(() => {
        const rect = (selector) =>
          document.querySelector(selector).getBoundingClientRect();
        const root = document.documentElement,
          a = rect('.app'),
          nav = rect('#sidebar'),
          table = rect('.column'),
          stats = rect('#overview'),
          area = rect('.work');
        return {
          full:
            a.left === 0 &&
            Math.abs(a.right - root.clientWidth) < 1 &&
            a.height >= innerHeight,
          nav: innerWidth <= 760 || nav.left === 0,
          right:
            innerWidth <= 1050 || Math.abs(stats.right - root.clientWidth) < 1,
          adjacent:
            innerWidth <= 1050 ||
            (Math.abs(table.left - nav.right) < 1 &&
              Math.abs(table.right - stats.left) < 1 &&
              Math.abs(stats.top - area.top) < 1 &&
              Math.abs(table.top - stats.top) < 1 &&
              stats.bottom >= innerHeight - 1),
          overflow: root.scrollWidth > root.clientWidth + 1,
          fits:
            rect('#scan').right <= root.clientWidth &&
            rect('#order').right <= table.right + 1,
        };
      });
      assert.deepEqual(
        result,
        {
          full: true,
          nav: true,
          right: true,
          adjacent: true,
          overflow: false,
          fits: true,
        },
        'workbench ' + width + ' ' + JSON.stringify(result),
      );
    }
    console.log('PASS workbench 320–3440px, flush edges, responsive columns');
    await logic.evaluate(() =>
      window.handle({
        type: 'tool-call',
        tool: 'desktop_status',
        callId: 'check',
      }),
    );
    const check = JSON.parse(
      await logic.evaluate(() => window.lastResult.content[0].text),
    );
    assert.equal(check.views.length, 2);
    assert.ok(
      check.views.every(
        (v) =>
          v.ready &&
          v.unarchived === 35 &&
          !v.overflow &&
          !v.leftInset &&
          !v.rightInset,
      ),
    );
    await p.click('#item-6');
    await p.getByText('继续调研', { exact: true }).click();
    await logic.waitForFunction(()=>window.opened?.sessionId==='6');
    assert.deepEqual(await logic.evaluate(()=>window.opened),{sessionId:'6',deviceId:'mini'});
    await p.getByText('回复原会话',{exact:true}).click();
    assert.ok(await p.getByRole('button',{name:'发送',exact:true}).isDisabled());
    await p.waitForFunction(()=>document.activeElement.tagName==='TEXTAREA');
    assert.equal(await p.locator('dialog').count(),0);
    assert.equal(await p.locator('.expanded .buttons').isVisible(),false);
    await p.keyboard.type('/test');
    await p.keyboard.press('Enter');
    assert.equal(await p.locator('textarea').inputValue(),'/test\n');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('textarea').count(),0);
    await p.getByText('回复原会话',{exact:true}).click();
    await p.locator('textarea').fill('继续跟进这条调研');
    await p.locator('.expanded').screenshot({path:'.qa/inline-panel.png'});
    for(const width of [280,320,372]) {
      await p.setViewportSize({width,height:700});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    await p.getByRole('button',{name:'发送',exact:true}).click();
    await p.waitForSelector('.replyReceipt');
    assert.deepEqual(await logic.evaluate(()=>window.sent),[{name:'send_to_session',target_session_id:'mini::6',message:'继续跟进这条调研'}]);
    await logic.evaluate(()=>{window.cindy.observe.openSession=async()=>{throw Error('REMOTE_UNAVAILABLE')}});
    await p.getByText('继续调研', { exact: true }).click();
    assert.equal(
      await p.locator('.copyTitle').inputValue(),
      '对象存储选型讨论',
    );
    await p.locator('.lookup .quiet').click();
    await p.getByText('转为待办', { exact: true }).click();
    await w.waitForFunction(
      () =>
        document.querySelector('[data-tab=open] .badge').textContent === '3',
    );
    await p.click('#status button');
    await w.waitForFunction(
      () =>
        document.querySelector('[data-tab=open] .badge').textContent === '2',
    );
    for (const width of [280, 320, 360, 440, 650, 840]) {
      await p.setViewportSize({ width, height: 700 });
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        'overflow ' + width,
      );
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS live channel, counters, source lookup, promotion + undo and responsive layout',
    );
  } finally {
    await b.close();
  }
}
start().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
