const { chromium } = require('../.qa/node_modules/playwright-core'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const pageSrc = fs
  .readFileSync('shiyi/ui/page.html', 'utf8')
  .replace(
    "import('@modelcontextprotocol/ext-apps')",
    'Promise.resolve({App:window.MockApp})',
  );
async function browserTest() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [width, theme] of [
      [320, 'light'],
      [390, 'light'],
      [390, 'dark'],
      [900, 'light'],
      [1440, 'dark'],
      [1440, 'light'],
    ]) {
      const p = await browser.newPage({
        viewport: { width, height: 920 },
        colorScheme: theme,
      });
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.setDefaultTimeout(2800);
      await p.evaluate(require('./mock.cjs'));
      await p.setContent(pageSrc);
      await p.waitForSelector('article', { timeout: 4000 });
      assert.equal(await p.locator('article').count(), 2);
      assert.equal(
        await p.locator('#featured').getAttribute('aria-pressed'),
        'true',
      );

      const click = async (selector) => p.locator(selector).click();
      const sidebar = async (selector) => {
        if (width <= 760) await click('#menu');
        await click(selector);
      };
      const choose = async (key) => sidebar('[data-tab=' + key + ']');
      const fits = async () =>
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          width + 'px overflow',
        );
      const action = async (name) =>
        p
          .locator('article.expanded')
          .getByRole('button', { name, exact: true })
          .click();
      const undo = async () => click('#status button');
      assert.equal(await p.locator('#graph line').count(), 35);
      assert.equal(
        await p.locator('#graph line[stroke="var(--teal)"]').count(),
        2,
      );
      assert.equal(await p.locator('.expanded .buttons button').count(), 3);
      assert.equal(await p.locator('#total').textContent(), '35');
      assert.equal(
        await p.locator('html').evaluate((e) => e.classList.contains('light')),
        theme === 'light',
      );
      await fits();
      await p.screenshot({
        path: '.qa/demo-' + width + '-' + theme + '.png',
        fullPage: true,
      });
      await click('.evidence summary');
      assert.match(
        await p.locator('article blockquote').innerText(),
        /负责人.*测试机/,
      );
      for (const next of ['dark', 'light', theme]) {
        await p.evaluate(
          (theme) => window.mock.onhostcontextchanged({ theme }),
          next,
        );
        assert.equal(
          await p
            .locator('html')
            .evaluate((e) => e.classList.contains('light')),
          next === 'light',
        );
        assert.equal(
          await p.locator('.expanded .row').getAttribute('id'),
          'item-2',
        );
        assert.equal(
          await p.locator('.evidence').evaluate((e) => e.open),
          true,
        );
      }
      await click('#order');
      assert.equal(
        await p.locator('#order').getAttribute('aria-pressed'),
        'true',
      );
      assert.match(
        await p.locator('#report').textContent(),
        /共 48 个会话 · 已归档 13 · 未归档 35/,
      );
      assert.equal(
        await p.locator('[data-tab=watch] .badge').textContent(),
        '1',
      );
      assert.match(
        await p.locator('#scopeTotals').textContent(),
        /5 个会话 · 6 条事项/,
      );
      if (width <= 760) await p.locator('#tabs button').nth(2).click();
      else await choose('watch');
      assert.equal(await p.locator('article').count(), 2);
      assert.match(await p.locator('#tip').innerText(), /1 个会话 · 2 条事项/);
      await choose('archived');
      assert.equal(await p.locator('article').count(), 1);
      assert.equal(await p.locator('article .buttons button').count(), 1);
      assert.deepEqual(
        await p.locator('nav button span:not(.badge)').allTextContents(),
        ['等我处理', '等待反馈', '需要关注', '调研与想法', '进行中'],
      );
      await choose('ideas');
      assert.equal(await p.locator('article').count(), 1);
      assert.equal(await p.locator('#type').isVisible(), false);
      await fits();
      await p.screenshot({
        path: '.qa/study-' + width + '-' + theme + '.png',
        fullPage: true,
      });
      await p.getByRole('button', { name: '继续调研', exact: true }).click();
      assert.equal(
        await p.evaluate(() => window.opened),
        'cindy://session/research?device=mini',
      );
      assert.equal(
        await p.evaluate(
          () => window.state.items.find((x) => x.id === '6').rev,
        ),
        4,
      );
      await p.getByRole('button', { name: '转为待办', exact: true }).click();
      assert.equal(
        await p.locator('[data-tab=open]').getAttribute('aria-pressed'),
        'true',
      );
      assert.equal(
        await p.locator('[data-tab=open] .badge').textContent(),
        '3',
      );
      await p.getByText('撤销', { exact: true }).click();
      assert.equal(
        await p.locator('[data-tab=ideas]').getAttribute('aria-pressed'),
        'true',
      );
      assert.equal(await p.locator('#count').textContent(), '2');

      await choose('working');
      assert.equal(await p.locator('article .buttons button').count(), 1);
      await choose('review');
      await action('加入跟进');
      await choose('open');
      assert.equal(await p.locator('article').count(), 3);
      await undo();
      assert.equal(await p.locator('article').count(), 2);
      if ((await p.locator('#item-1').getAttribute('aria-expanded')) !== 'true')
        await click('#item-1');
      await click('.evidence summary');
      await p.locator('.source').first().click();
      assert.equal(
        await p.evaluate(() => window.opened),
        'cindy://session/one',
      );
      await action('回复原会话');
      await p.locator('.replyBox textarea').fill('第一个来源的草稿');
      await p.locator('.replyBox select').selectOption('two@remote');
      assert.equal(await p.locator('.replyBox textarea').inputValue(),'');
      await fits();
      assert.equal(await p.locator('dialog').count(),0);
      await p.locator('.replyBox textarea').fill('只回复第二个来源');
      await p.locator('.replyBox select').selectOption('one@local');
      assert.equal(await p.locator('.replyBox textarea').inputValue(),'第一个来源的草稿');
      await p.locator('.replyBox select').selectOption('two@remote');
      await p.locator('article.expanded').screenshot({path:'.qa/inline-'+width+'-'+theme+'.png'});
      await p.locator('.replyBox textarea').press('Control+Enter');
      await p.waitForSelector('.replyReceipt');
      assert.deepEqual(await p.evaluate(()=>window.replies),[{id:'1',rev:1,key:'two@remote',message:'只回复第二个来源'}]);
      await action('已完成');
      assert.equal(await p.locator('article').count(), 1);
      await undo();
      assert.equal(await p.locator('article').count(), 2);
      await action('忽略');
      await choose('ignored');
      await action('恢复跟进');
      await choose('open');
      if (width <= 760) await click('#find');
      else await p.keyboard.press('/');
      await p.fill('#search', '测试机');
      assert.equal(await p.locator('article').count(), 1);
      assert.equal(await p.locator('#headingCount').textContent(), '1');
      await fits();
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('article').count(), 2);
      assert.equal(await p.locator('#days').count(), 0);
      await p.click('#scan');
      await fits();
      await p.click('#start');
      assert.deepEqual(await p.evaluate(() => window.scanned), {
        scope: 'local',
      });
      assert.equal(
        await p.locator('#featured').getAttribute('aria-pressed'),
        'true',
      );
      await sidebar('#privacy');
      await p.click('#clear');
      await p.click('#erase');
      assert.equal(await p.locator('article').count(), 0);
      assert.deepEqual(errors, []);
      console.log('PASS', width, theme);
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
browserTest().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
