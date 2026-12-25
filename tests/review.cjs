const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm');
const code = fs.readFileSync('shiyi/main.js', 'utf8');
function setup(patch = {}) {
  const box = vm.createContext({ cindy: { onHostMessage() {} } });
  vm.runInContext(
    code +
      ';globalThis.api={reconcile,collectFacts,contextFor,focusDecision,change,merge,emptyState,projectKey};',
    box,
  );
  const a = box.api,
    d = a.emptyState();
  const r = {
    id: 'sy-1',
    status: 'open',
    rev: 0,
    stage: 'waiting',
    at: 10,
    pr: '42',
    workspace: 'alpha',
    repo: 'a/alpha',
    title: 'PR #42 待评审',
    action: '等待批准后合并',
    quote: '等待管理员批准，后台继续跟进。',
    sources: [{ key: 'a', messageId: '0' }],
    ...patch,
  };
  d.items.push(r);
  const ingest = (text, extra = {}, at = 20, role = 'assistant') => {
    const doc = {
      key: 'b',
      title: '其他会话',
      projectKey: 'alpha',
      messages: [{ text, role, id: '1', at, links: {} }],
      ...extra,
    };
    a.collectFacts(d, doc);
    a.reconcile(d);
  };
  return { a, d, r, ingest };
}
test('same workspace, different title and phase, PR merged', () => {
  const { r, ingest } = setup();
  ingest('另，PR #42 已在 GitHub 合并，本地 main 尚未同步。');
  assert.equal(r.status, 'completed');
  assert.equal(r.sources.length, 2);
  assert.match(r.resolution, /GitHub/);
});
test('same PR number in different repository stays unclosed', () => {
  const { r, ingest } = setup();
  ingest('PR #42 已合入 main。', { projectKey: 'beta' });
  assert.equal(r.status, 'review');
});
test('merge proof is not proof of installation, release or acceptance', () => {
  for (const w of ['部署', '发版', '验收', '上线', '安装']) {
    const { r, ingest } = setup({
      action: '合并后' + w,
      quote: '等你确认后发布。',
    });
    ingest('PR #42 已合并。');
    assert.equal(r.status, 'open');
  }
});
test('negative, planned, ambiguous and stale evidence cannot close', () => {
  for (const msg of [
    'PR #42 已经合并了吗？',
    '如果 PR #42 已合并就部署。',
    'PR #42 尚未合并。',
    'PR #42 已经合并？',
    'PR #42 与 #43 已合并。',
    'PR #42 预计已合并。',
  ]) {
    const { r, ingest } = setup();
    ingest(msg);
    assert.notEqual(r.status, 'completed', msg);
  }
  const { r, ingest } = setup();
  ingest('PR #42 已合入。', {}, 9);
  assert.notEqual(r.status, 'completed');
});
test('later named report closes first-run only, not a data discrepancy', () => {
  for (const validation of [false, true]) {
    const { r, ingest } = setup({
      title: '平台升级日报首次运行',
      action: validation ? '核对数据异常' : '等待首次执行',
      quote: '如果今天没有结果请检查',
    });
    ingest('升级日报 · 12-24 10:00 升级率 82%', { title: '平台升级日报' });
    assert.equal(r.status, validation ? 'review' : 'completed');
  }
});
test('named ticket with close evidence, reject unrelated ticket', () => {
  const { r, ingest } = setup({
    ticket: 'IT-34',
    title: 'IT-34 关单',
    action: '转派并关单',
    quote: '待转派并关单',
  });
  ingest('IT-35 已关闭。');
  assert.equal(r.status, 'open');
  ingest('IT-34 已关单。');
  assert.equal(r.status, 'completed');
});
test('a condition in the same message does not suppress an explicit check', () => {
  const { r, a, d } = setup({
    quote: '分组只剩 5 台，一旦更新',
    title: '确认设备范围',
  });
  a.contextFor(r, {
    title: '分组',
    messages: [
      {
        role: 'assistant',
        id: '0',
        text: '分组只剩 5 台，一旦更新就发通知。恢复前先确认分组。',
      },
    ],
  });
  a.reconcile(d);
  assert.equal(r.status, 'open');
});
test('manual restoration wins over automatic filtering', () => {
  const { r, a, d, ingest } = setup();
  a.reconcile(d);
  assert.equal(r.status, 'review');
  a.change(d, r.id, 'open');
  ingest('PR #42 已合并。');
  assert.equal(r.status, 'open');
});
test('no fixed quota: 60 explicit confirmations all remain visible', () => {
  const { a, d, r } = setup();
  d.items = Array.from({ length: 60 }, (_, i) => ({
    ...r,
    id: 'i' + i,
    quote: '等你确认后再发。',
  }));
  a.reconcile(d);
  assert.equal(d.items.filter((x) => x.status === 'open').length, 60);
});
test('user approval and acceptance outrank suggestions', () => {
  const { a, r } = setup();
  for (const quote of [
    '建议你先改一下。',
    '如果今天没出结果，请你在后台看一下。',
    '我认为应该继续讨论',
    '已通过，等待管理员手动合并。',
    '本地提交，尚未推送。',
  ])
    assert.ok(a.focusDecision({ ...r, quote }));
  for (const quote of [
    '同事已复现，后面待测试验证',
    '等我确认',
    '上线前仍需验收',
    '还有一项需要你决定',
    '失败页仍待核实',
  ])
    assert.equal(a.focusDecision({ ...r, quote }), '');
});
test('project worktrees preserve host project namespace', () => {
  const { a } = setup();
  assert.equal(a.projectKey('/work/Alpha/.cindy-worktrees/staging'), 'alpha');
  assert.equal(a.projectKey('/home/self/workspace'), '');
});
