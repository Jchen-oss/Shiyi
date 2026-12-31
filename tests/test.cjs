const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm');
const source = fs.readFileSync('shiyi/main.js', 'utf8');
const now = Date.now(),
  iso = (hours = 0) => new Date(now - hours * 3600000).toISOString();
function fixture() {
  const ctx = {
    calls: [],
    data: null,
    modelCalls: 0,
    historyCalls: 0,
    stored: 0,
  };
  const s = {
    id: 'r::one',
    title: 'DemoApp #101',
    sessionUrl: 'cindy://session/one?device=r',
    status: 'active',
    lastActivityAt: iso(2),
    messageCount: 2,
  };
  ctx.sessions = [s];
  ctx.rows = {
    one: [
      {
        role: 'user',
        id: 'm',
        createdAt: iso(2),
        content: { text: '修复后请做真机测试，等待验收。' },
      },
    ],
  };
  ctx.event = {
    title: '切网验收',
    project: 'DemoApp',
    ref: '#101',
    state: 'open',
    stage: 'verify',
    action: '在真机测试',
    line: 0,
    quote: '等待验收',
  };
  const cindy = {
    onHostMessage: (f) => (ctx.handler = f),
    host: {
      call: async (_, op, args) => {
        ctx.calls.push({ op, args });
        let d;
        if (op === 'list_tasks') {
          if (ctx.broken) return { isError: true };
          const tasks =
            args.view === 'snoozed' ? ctx.snoozed || [] : ctx.tasks || [];
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ groups: [{ deviceId: 'r', tasks }] }),
              },
            ],
          };
        }
        if (op === 'get_task_digest')
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ phase: ctx.digest || 'idle' }),
              },
            ],
          };
        if (op === 'list_sessions') {
          if (ctx.noHistory) return { isError: true };
          const group = {
            ok: true,
            deviceId: 'r',
            deviceName: 'Mini',
            sessions: ctx.sessions,
            hasMore: false,
          };
          if (ctx.page && !args.cursor) {
            group.hasMore = true;
            group.nextCursor = 'next';
            group.sessions = [];
          }
          d =
            args.device === 'local'
              ? { ...group, local: true }
              : {
                  groups: [
                    group,
                    ...(args.cursor
                      ? []
                      : [{ ok: false, deviceName: 'Offline' }]),
                  ],
                };
        } else {
          ctx.historyCalls++;
          const id = args.session_ids[0].split('::').pop();
          if (ctx.fail === id) throw Error('unavailable');
          d = { messages: ctx.rows[id] };
        }
        return { content: [{ type: 'text', text: JSON.stringify(d) }] };
      },
    },
    send: async (m) => {
      if (m.type === 'tool-result') {
        ctx.result = m.result;
        return;
      }
      if (m.type === 'fs-request') {
        assert.equal(m.root, 'data');
        if (m.op === 'read')
          return ctx.data === null
            ? { ok: false, errorCode: 'NOT_FOUND' }
            : { ok: true, content: ctx.data };
        if (ctx.writeFail) return { ok: false };
        ctx.data = m.content;
        ctx.stored++;
        return { ok: true };
      }
      if (m.kind === 'oneshot_text') {
        ctx.modelCalls++;
        ctx.prompt = m.prompt;
        if (ctx.retryQuote && m.prompt.includes('本次使用编号证据')) {
          const { quote, ...event } = ctx.event;
          return {
            ok: true,
            text: JSON.stringify({ results: [{ i: 0, events: [event] }] }),
          };
        }
        if (ctx.noModel) return { ok: false, errorCode: 'NO_CANDIDATE' };
        if (ctx.bad) return { ok: true, text: '{}' };
        const docs = JSON.parse(m.prompt.split('\n').at(-1));
        return {
          ok: true,
          text: JSON.stringify({
            results: docs.map((doc) => ({
              i: doc.i,
              events: ctx.events ?? [ctx.event],
            })),
          }),
        };
      }
      return {};
    },
  };
  const sandbox = vm.createContext({ cindy });
  vm.runInContext(
    source +
      ';globalThis.api={pickFeatured,clean,merge,emptyState,extract,sameTopic,change,safeUrl,messageText};',
    sandbox,
  );
  ctx.api = sandbox.api;
  ctx.run = async (tool, args = {}) => {
    await ctx.handler({ type: 'tool-call', callId: 'c', tool, args });
    return ctx.result;
  };
  return ctx;
}
test('active, remote, pagination and offline disclosure', async () => {
  const c = fixture();
  c.page = true;
  const r = (await c.run('refresh_board', { scope: 'all' })).structuredContent;
  assert.equal(r.items[0].sources[0].url, c.sessions[0].sessionUrl);
  assert.equal(r.report.archived, 0);
  assert.equal(r.report.offline[0], 'Offline');
});
test('unchanged scan makes zero new model and message calls', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  await c.run('scan_sessions');
  assert.equal(c.historyCalls, 1);
  assert.equal(c.modelCalls, 1);
});
test('a new message refreshes without duplicating a topic', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  c.sessions[0].messageCount++;
  const r = await c.run('refresh_board');
  assert.equal(r.structuredContent.items.length, 1);
  assert.equal(c.modelCalls, 2);
});
test('full scan analyzes old messages and never adds a date filter to discovery or phases', async () => {
  const c = fixture();
  c.rows.one[0].createdAt = iso(140 * 24);
  c.sessions[0].lastActivityAt = iso(140 * 24);
  const r = (await c.run('refresh_board')).structuredContent;
  assert.equal(r.items.length, 1);
  assert.equal(c.modelCalls, 1);
  assert.ok(
    c.calls.every(
      (x) => !('from' in x.args) && !('active_within_minutes' in x.args),
    ),
  );
  assert.equal(r.report.coverage.analyzed, 1);
});
test('offline items remain available but cannot be featured without verified status', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  c.sessions = [];
  const b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.items.length, 1);
  assert.equal(b.featured.length, 0);
});
test('manual completion and ignore persist, recovery works', async () => {
  for (const op of ['complete', 'ignore']) {
    const c = fixture();
    await c.run('scan_sessions');
    await c.run(op + '_followup', { id: 'sy-1' });
    c.sessions[0].messageCount++;
    const r = (await c.run('refresh_board')).structuredContent;
    assert.notEqual(r.items[0].status, 'open');
    await c.run('restore_followup', { id: 'sy-1' });
    assert.equal(JSON.parse(c.data).items[0].status, 'open');
  }
});
test('reject stale edit and stale erase', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  const before = c.data;
  assert.ok(
    (await c.run('change_item', { id: 'sy-1', status: 'ignored', rev: 99 }))
      .isError,
  );
  assert.ok(
    (await c.run('clear_board', { confirm: 'CLEAR', rev: 99 })).isError,
  );
  assert.equal(c.data, before);
});
test('erase persists and old card cannot reuse item ID', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  await c.run('clear_board', { confirm: 'CLEAR', rev: JSON.parse(c.data).rev });
  assert.equal(JSON.parse(c.data).items.length, 0);
  await c.run('scan_sessions');
  assert.equal(JSON.parse(c.data).items[0].id, 'sy-2');
});
test('PR merge cannot close verification, later verification can', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  const db = JSON.parse(c.data),
    e = {
      ...c.event,
      ref: '#101',
      source: { key: 'b', messageId: 'yes' },
      state: 'done',
      at: now,
      quote: 'PR 已合入',
    };
  c.api.merge(db, [{ ...e, stage: 'advance' }]);
  assert.equal(db.items[0].status, 'open');
  c.api.merge(db, [{ ...e, quote: '已验收通过' }]);
  assert.equal(db.items[0].status, 'completed');
});
test('newer completion wins over late import of older evidence', () => {
  const c = fixture(),
    db = c.api.emptyState(),
    source = { key: 'test', messageId: 'a' },
    a = { ...c.event, source, at: 1 };
  c.api.merge(db, [
    { ...a, state: 'done', source: { key: 'other', messageId: 'b' }, at: 3 },
  ]);
  c.api.merge(db, [a]);
  assert.equal(db.items[0].status, 'completed');
});
test('different projects with the same PR number are separate', () => {
  const c = fixture(),
    db = c.api.emptyState(),
    a = { ...c.event, source: { key: 'a' }, at: 1 };
  c.api.merge(db, [a, { ...a, project: 'Other', source: { key: 'b' } }]);
  assert.equal(db.items.length, 2);
});
test('fabricated quote is rejected and retried', async () => {
  const c = fixture();
  c.event.quote = '原文不存在';
  const d = (await c.run('refresh_board')).structuredContent;
  assert.equal(d.report.failed, 1);
  assert.equal(d.items.length, 0);
  c.event.quote = '等待验收';
  await c.run('scan_sessions');
  assert.equal(c.modelCalls, 3);
});
test('model unavailable is explicit, no fake empty success', async () => {
  const c = fixture();
  c.noModel = true;
  const r = await c.run('refresh_board');
  assert.equal(r.structuredContent.report.issue, 'NO_CANDIDATE');
});
test('malformed output is not cached', async () => {
  const c = fixture();
  c.bad = true;
  await c.run('scan_sessions');
  c.bad = false;
  await c.run('scan_sessions');
  assert.equal(c.modelCalls, 3);
});
test('interrupted history and failed writes keep previous data', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  const prev = c.data;
  c.noHistory = true;
  assert.ok((await c.run('scan_sessions')).isError);
  assert.equal(prev, c.data);
  c.writeFail = true;
  assert.ok((await c.run('complete_followup', { id: 'sy-1' })).isError);
  assert.equal(prev, c.data);
});
test('corrupt storage is never silently overwritten', async () => {
  const c = fixture();
  c.data = '{';
  assert.ok((await c.run('refresh_board')).isError);
  assert.equal(c.stored, 0);
});
test('remove credentials, email, network addresses, reject unsafe links', async () => {
  const c = fixture();
  c.rows.one[0].content.text +=
    ' token=example-fake123 test@example.org 192.168.1.1';
  await c.run('scan_sessions');
  assert.doesNotMatch(c.prompt, /example-fake|test@example|192\.168/);
  assert.equal(c.api.safeUrl('javascript:bad()'), '');
});
test('card stores counts only and app reads current board', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  const r = await c.run('open_view');
  assert.deepEqual(Object.keys(r._meta), ['count']);
  assert.equal((await c.run('read_board')).structuredContent.items[0].status, 'watch');
  assert.equal(
    JSON.parse((await c.run('list_followups')).content[0].text).total,
    0,
  );
  assert.equal(
    JSON.parse(
      (await c.run('list_followups', { status: 'watch' })).content[0].text,
    ).total,
    1,
  );
});
test('re-read after a failed remote session, offline scans keep saved items', async () => {
  const c = fixture();
  c.fail = 'one';
  const first = (await c.run('refresh_board')).structuredContent;
  assert.equal(first.report.failed, 1);
  c.fail = '';
  await c.run('scan_sessions');
  assert.equal(JSON.parse(c.data).items.length, 1);
});
test('untrusted model cannot mark a merge as proof of device verification', async () => {
  const c = fixture();
  const e = { ...c.event, state: 'done', quote: 'PR 已合入' };
  assert.equal(
    c.api.extract(
      { title: 'DemoApp #101', messages: [{ text: 'PR 已合入' }] },
      { events: [e] },
    ).length,
    0,
  );
});
test('a model suggestion is not a commitment', () => {
  const c = fixture();
  const e = { ...c.event, quote: '要不要我继续' };
  assert.equal(
    c.api.extract(
      { title: 'DemoApp #101', messages: [{ text: e.quote }] },
      { events: [e] },
    ).length,
    0,
  );
});
test('same ticket, independent acceptance criteria remain separate', () => {
  const c = fixture(),
    db = c.api.emptyState(),
    a = { ...c.event, source: { key: 'a' }, at: 1 };
  c.api.merge(db, [a, { ...a, title: '账号登录验收', source: { key: 'b' } }]);
  assert.equal(db.items.length, 2);
});
test('only current session hints reach the model', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  c.sessions[0].messageCount++;
  await c.run('scan_sessions');
  assert.match(c.prompt, /"previous":\[\{"title":"切网验收"/);
  c.sessions[0].id = 'r::other';
  c.rows.other = c.rows.one;
  await c.run('scan_sessions');
  assert.doesNotMatch(c.prompt, /切网验收/);
});
for (const [phase, status] of Object.entries({
  'waiting-permission': 'open',
  'waiting-answer': 'open',
  errored: 'watch',
  'usage-limit': 'watch',
  provisioning: 'working',
  running: 'working',
})) {
  test(
    'native phase routes without history or inference: ' + phase,
    async () => {
      const c = fixture();
      c.tasks = [{ id: 'r::one', phase }];
      const d = (await c.run('refresh_board')).structuredContent;
      assert.equal(d.items[0].status, status);
      assert.equal(d.items[0].phase, phase);
      assert.equal(d.items[0].native, true);
      assert.equal(c.modelCalls, 0);
      assert.equal(c.historyCalls, 0);
      assert.ok(
        (await c.run('complete_followup', { id: d.items[0].id })).isError,
      );
    },
  );
}
test('archive overrides a cached item, even with no current activity, and unarchive rechecks', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  c.sessions[0].status = 'archived';
  c.sessions[0].messageCount = 0;
  const s = (await c.run('refresh_board')).structuredContent;
  assert.equal(s.report.archived, 1);
  assert.equal(s.items[0].status, 'archived');
  assert.equal(s.items[0].phase, null);
  assert.notEqual(s.items[0].recordStatus, 'completed');
  assert.equal(c.historyCalls, 1);
  assert.equal(c.modelCalls, 1);
  assert.equal(
    JSON.parse((await c.run('list_followups')).content[0].text).total,
    0,
  );
  const original = c.sessions;
  c.sessions = [];
  await c.run('scan_sessions');
  assert.equal(
    (await c.run('read_board')).structuredContent.items[0].status,
    'archived',
  );
  c.sessions = original;
  c.sessions[0].status = 'active';
  c.sessions[0].messageCount = 2;
  const a = (await c.run('refresh_board')).structuredContent;
  assert.equal(a.items[0].status, 'watch');
  assert.equal(a.items.length, 1);
  assert.equal(c.historyCalls, 2);
});
test('archived-only window reads zero messages', async () => {
  const c = fixture();
  c.sessions[0].status = 'archived';
  const d = (await c.run('refresh_board')).structuredContent;
  assert.equal(d.items.length, 0);
  assert.equal(c.modelCalls, 0);
  assert.equal(c.historyCalls, 0);
  assert.equal(d.report.remaining, 0);
});
test('runtime refresh on unchanged stamps suppresses stale work, then revisits it', async () => {
  const c = fixture();
  c.tasks = [{ id: 'r::one', phase: 'completed' }];
  let d = (await c.run('refresh_board')).structuredContent;
  assert.equal(d.items[0].phase, 'finished');
  assert.equal(d.items[0].status, 'watch');
  c.tasks[0].phase = 'running';
  d = (await c.run('refresh_board')).structuredContent;
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].status, 'working');
  assert.equal(c.modelCalls, 1);
  c.tasks[0].phase = 'idle';
  d = (await c.run('refresh_board')).structuredContent;
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].status, 'watch');
  assert.equal(c.modelCalls, 2);
});
test('unread and pinned are not pending answers, snoozing suppresses a pending answer', async () => {
  const c = fixture();
  c.tasks = [{ id: 'r::one', phase: 'idle', pinned: true, unread: true }];
  await c.run('scan_sessions');
  c.snoozed = [{ id: 'r::one', phase: 'waiting-answer' }];
  const b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.items[0].status, 'snoozed');
  assert.equal(c.modelCalls, 1);
});
test('unavailable states use safe fallback, never assume success', async () => {
  const c = fixture();
  c.broken = true;
  c.digest = 'anything-else';
  const b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.report.unverified, 1);
  assert.equal(c.modelCalls, 0);
  assert.equal(c.historyCalls, 0);
  c.digest = 'usage-limit';
  const d = (await c.run('refresh_board')).structuredContent;
  assert.equal(d.items[0].status, 'watch');
  assert.equal(d.report.fallback, 1);
});
test('a personal commitment is actionable even though its source turn ended', async () => {
  const c = fixture();
  c.rows.one[0].content.text = '发版前我来做真机测试，等待验收。';
  c.event.quote = '我来做真机测试';
  const b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.items[0].status, 'open');
  assert.equal(b.items[0].owner, 'me');
});
test('monitoring evidence stays outside my actions', async () => {
  const c = fixture();
  c.rows.one[0].role = 'assistant';
  c.rows.one[0].content.text = '失败页仍待核实。';
  c.event.quote = '失败页仍待核实';
  const b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.items[0].status, 'watch');
  assert.equal(b.items[0].owner, 'monitor');
});
test('a personal review promise does not adopt a separate report suggestion', async () => {
  const c = fixture();
  c.rows.one = [
    {
      role: 'assistant',
      id: 'a',
      createdAt: iso(1),
      content: '建议正式开启自动加组。',
    },
    {
      role: 'user',
      id: 'u',
      createdAt: iso(3),
      content: '自动加组数据我来核对是否准确。',
    },
  ];
  c.event = {
    ...c.event,
    line: 1,
    quote: '建议正式开启自动加组',
    title: '自动加组建议',
  };
  const b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.items[0].status, 'review');
});
test('explicit third-party handoff and idea capture do not become user actions', async () => {
  for (const [quote, status] of [
    ['等待同事反馈测试结果', 'waiting'],
    ['先讨论一下可行性', 'ideas'],
  ]) {
    const c = fixture();
    c.rows.one[0].content.text = quote;
    c.event.quote = quote;
    assert.equal(
      (await c.run('refresh_board')).structuredContent.items[0].status,
      status,
    );
  }
});
test('archiving preserves manually ignored state across scans', async () => {
  const c = fixture();
  await c.run('scan_sessions');
  await c.run('ignore_followup', { id: 'sy-1' });
  c.sessions[0].status = 'archived';
  let b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.items[0].status, 'ignored');
  assert.ok(b.items[0].archived);
  c.sessions[0].status = 'active';
  b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.items[0].status, 'ignored');
});

function workCase(...lines) {
  const c = fixture();
  c.sessions[0].title = '季度盘点';
  c.events = [];
  c.rows.one = lines
    .map((s, i) => ({
      role: typeof s === 'string' ? 'assistant' : 'user',
      content: typeof s === 'string' ? s : s.user,
      id: 'q' + i,
      createdAt: iso(lines.length - i),
    }))
    .reverse();
  c.view = async () => (await c.run('refresh_board')).structuredContent;
  return c;
}
test('a completed query with an empty extraction still yields one primary assignment from a long table', async () => {
  const c = workCase(
    { user: '帮我查一下分工' },
    '[资产盘点分工表](https://example.org/table)\n你协办的 3 项\n' +
      '记录\n'.repeat(300) +
      '你主办的 **8 项均尚未填写资产编号**，主要需要梳理以下字段：\n' +
      '列\n'.repeat(150),
    { user: '要准备哪些资料' },
    '我已完成初稿。建议你先整理样例。',
  );
  const b = await c.view();
  assert.equal(b.items.length, 1);
  const x = b.items[0];
  assert.equal(x.status, 'open');
  assert.equal(x.owner, 'me');
  assert.match(x.title, /资产盘点.*8 项/);
  assert.match(x.action, /资产编号.*3 项协办/);
  assert.match(x.quote, /主办的 8 项均尚未填写/);
  assert.equal(x.duty.id, 'q1');
  assert.ok(!c.prompt.includes('8 项均'));
  assert.equal((await c.view()).items.length, 1);
  assert.equal(c.modelCalls, 1);
});
test('version migration reuses the old suggestion, and leaves a manual ignore intact', async () => {
  const c = workCase(
    '[运维季度盘点分工表](https://example.org/table)\n你主办的 6 项均尚未填写设备型号。',
    '我建议你先准备资料。',
  );
  c.events = [
    {
      ...c.event,
      stage: 'advance',
      ref: '',
      title: '准备设备资料',
      project: '运维季度盘点',
      quote: '我建议你先准备资料',
      line: 1,
    },
  ];
  await c.view();
  const d = JSON.parse(c.data);
  const row = d.items[0];
  delete row.duty;
  delete row.dutyView;
  row.status = 'review';
  row.sources = row.sources.filter((s) => s.messageId === 'q1');
  Object.values(d.index)[0].reviewed = 3;
  c.data = JSON.stringify(d);
  const b = await c.view();
  assert.equal(b.report.rechecked, 1);
  assert.equal(c.modelCalls, 1);
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0].id, 'sy-1');
  assert.equal(b.items[0].status, 'open');
  assert.match(b.items[0].quote, /尚未填写/);
  await c.run('ignore_followup', { id: 'sy-1' });
  c.sessions[0].messageCount++;
  const after = await c.view();
  assert.deepEqual(
    Array.from(after.items, (x) => x.status),
    ['ignored'],
  );
});
test('ownership follows the speaker, and explicit record fields bind to their own task', async () => {
  for (const q of [
    '工单 OPS-123 已指派给你，状态：待处理。',
    '负责人：你\n状态：待提交',
    '经办人是你，表单仍需回填。',
    { user: '我负责预算表，尚未提交。' },
    '你是该任务的责任人，尚未完成。',
    '由你牵头的项目验收待确认。',
  ]) {
    const b = await workCase(q).view();
    assert.equal(b.items[0]?.status, 'open', JSON.stringify(q));
  }
});
test('suggestions, assumed or former ownership, different rows and assistant promises are insufficient', async () => {
  for (const q of [
    '你协办的 3 项待确认。',
    '你被抄送，任务待处理。',
    '建议由你负责，待提交。',
    '你负责的资料已全部提交，其他同事的还未提交。',
    '你负责设备数据。财务负责的预算待提交。',
    '我负责核实，尚未提交。',
    '这项分配给你的同事，待确认。',
    '你的团队负责预算，尚未提交。',
    '你负责的部门尚未提交材料。',
    '如果由你负责，仍需填写。',
    '负责人是你吗？状态：待处理。',
    '你主办的 0 项待确认。',
    '你负责数据核实。',
    '你负责数据，等待客户确认。',
    '不是由你负责，尚未提交。',
    '你负责查询，财务负责的报表待提交。',
    '原本由你负责的表格未填写。',
    '已分配给你们，待确认。',
    '你负责的任务没有未完成项。',
    '你主办的任务均已完成。',
    '你主办的 3 项已交付。另有 5 项待提交。',
    { user: '帮我看下我负责哪些待确认事项？' },
    { user: '你负责整理，待提交。' },
  ]) {
    const b = await workCase(q).view();
    assert.equal(b.items.length, 0, JSON.stringify(q));
  }
});
test('query wording in an extracted event is not a personal promise', async () => {
  const c = workCase({ user: '帮我查看我负责哪些待确认的事项？' });
  c.events = [{ ...c.event, quote: '我负责哪些待确认的事项' }];
  assert.equal((await c.view()).items[0].status, 'review');
});
test('same-ticket transfer or completion supersedes responsibility but a draft, partial delivery or unrelated ticket does not', async () => {
  for (const [reply, status] of [
    ['OPS-123 已转派给其他人。', 'review'],
    ['OPS-123 已完成。', 'completed'],
    ['OPS-123 已完成初稿。', 'open'],
    ['OPS-124 已完成。', 'open'],
    ['OPS-123 已完成部分工作。', 'open'],
    ['OPS-123 已完成吗？', 'open'],
  ]) {
    const c = workCase('工单 OPS-123 已指派给你，状态：待处理。');
    await c.view();
    c.rows.one.unshift({
      id: 'later',
      role: 'assistant',
      createdAt: iso(0),
      content: reply,
    });
    c.sessions[0].messageCount++;
    const b = await c.view();
    assert.equal(b.items.length, 1);
    assert.equal(b.items[0].status, status, reply);
  }
});
test('different owners and stages keep separate evidence when multiple items share a source', async () => {
  const c = workCase(
    'OPS-11 已指派给你，待提交。OPS-12 已指派给你，待交付。OPS-13 分配给别人，待确认。',
  );
  const b = await c.view();
  assert.equal(b.items.length, 2);
  assert.equal(new Set(b.items.map((x) => x.ticket)).size, 2);
});
test('archiving pauses the assignment without reading it again', async () => {
  const c = workCase('你主办的 4 项尚未填写。');
  await c.view();
  c.sessions[0].status = 'archived';
  const b = await c.view();
  assert.equal(b.items[0].status, 'archived');
  assert.equal(c.historyCalls, 1);
  assert.equal(c.modelCalls, 1);
});
test('table records use the same row for the owner and its pending status', async () => {
  const c = workCase(
    '| 事项 | 主办人 | 协办人 | 状态 |\n|---|---|---|---|\n| 资产台账 | 你 | 甲 | 待提交 |\n| 项目清单 | 甲 | 你 | 待处理 |\n| 采购合同 | 你 | 乙 | 已完成 |',
  );
  const b = await c.view();
  assert.equal(b.items.length, 1);
  assert.match(b.items[0].title, /资产台账/);
  assert.match(b.items[0].duty.header, /主办人/);
  assert.equal(b.items[0].status, 'open');
});
test('a mock assignment table and an ambiguous first person do not confer responsibility', async () => {
  for (const heading of ['示例分工\n', '']) {
    const c = workCase(
      heading +
        '| 事项 | 负责人 | 状态 |\n|---|---|---|\n| 项目盘点 | ' +
        (heading ? '你' : '我') +
        ' | 待确认 |',
    );
    assert.equal((await c.view()).items.length, 0);
  }
});
test('an unrelated completion, or completing a fraction of an assigned batch leaves the duty open', async () => {
  for (const q of [
    '这份周报已完成。',
    '你主办的 8 项已完成 2 项。',
    '我已经整理好清单。',
  ]) {
    const c = workCase('你主办的 8 项尚未填写。', q);
    assert.equal((await c.view()).items[0]?.status, 'open', q);
  }
});
test('the session summary counts a conversation only once, excludes archives and distinguishes read failures', async () => {
  const c = workCase('OPS-11 已指派给你，待处理。OPS-12 已指派给你，待提交。');
  const b = await c.view();
  assert.equal(b.items.length, 2);
  assert.equal(b.report.bySession.mine, 1);
  c.sessions[0].status = 'archived';
  assert.equal(
    Object.values((await c.view()).report.bySession).reduce((x, y) => x + y, 0),
    0,
  );
  c.sessions[0].status = 'active';
  c.fail = 'one';
  assert.equal((await c.view()).report.bySession.unknown, 1);
});
test('verified closure from a second session needs the exact ticket and a compatible stage', async () => {
  for (const [status, ref, expect] of [
    ['待处理', 'OPS-13', 'completed'],
    ['待处理', 'OPS-135', 'open'],
    ['待验收', 'OPS-13', 'open'],
  ]) {
    const c = workCase('OPS-13 已指派给你，状态：' + status + '。');
    c.sessions.push({ ...c.sessions[0], id: 'r::two', title: '工单进展' });
    c.rows.two = [
      {
        id: 'r2',
        createdAt: iso(0),
        role: 'assistant',
        content: ref + ' 已关闭。',
      },
    ];
    const b = await c.view();
    assert.equal(b.items[0].status, expect);
  }
});

const studyQuestion = { user: '帮我调研对象存储选型，比较各方案的运维成本。' };
const studyAnswer = '独立部署更适合按团队分摊成本。集中部署便于统一审计。';
test('finished research is recovered without an event, shown with evidence and counted once', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  c.sessions[0].title = '存储选型';
  const b = await c.view();
  assert.equal(b.report.bySession.ideas, 1);
  assert.equal(b.report.bySession.mine, 0);
  assert.equal(b.report.bySession.quiet, 0);
  const r = b.items[0];
  assert.equal(r.status, 'ideas');
  assert.equal(r.stage, 'research');
  assert.equal(r.owner, 'none');
  assert.match(r.action, /独立部署/);
  assert.equal(r.quote, studyQuestion.user);
  const result = JSON.parse(
    (await c.run('list_followups', { status: 'ideas' })).content[0].text,
  );
  assert.equal(result.items[0].sessionUrl, c.sessions[0].sessionUrl);
  assert.equal((await c.view()).items.length, 1);
  assert.equal(c.modelCalls, 1);
});
test('convert, rescan and undo retain the original research ID, link and notes', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  const orig = (await c.view()).items[0];
  const move = async (x, status) =>
    c.run('change_item', { id: x.id, status, rev: x.rev });
  const b = (await move(orig, 'open')).structuredContent;
  const item = b.items[0];
  assert.equal(item.id, orig.id);
  assert.equal(item.status, 'open');
  assert.equal(item.owner, 'me');
  assert.equal(item.manual, true);
  assert.equal(item.stage, 'advance');
  assert.equal(item.sources[0].url, orig.sources[0].url);
  assert.equal((await move(orig, 'ignored')).isError, true);
  c.sessions[0].messageCount++;
  const d = await c.view();
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].status, 'open');
  assert.equal(d.report.bySession.mine, 1);
  assert.equal(d.report.bySession.ideas, 0);
  const back = (await move(item, 'auto')).structuredContent.items[0];
  assert.equal(back.status, 'ideas');
  assert.equal(back.action, orig.action);
  assert.equal(back.manual, false);
});
test('a user decision closes research. A later unrelated version lookup does not become a finding', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  await c.view();
  c.rows.one.unshift({
    id: 'done',
    createdAt: iso(0),
    role: 'user',
    content: '确定采用第一套方案，开始实施。',
  });
  c.sessions[0].messageCount++;
  const b = await c.view();
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0].status, 'completed');
  assert.match(b.items[0].resolution, /确定采用/);
  const a = workCase(
    studyQuestion,
    studyAnswer,
    { user: '最新版本号是多少？' },
    '目前最新版本为 7.8.0，建议用最新版本安装。',
  );
  assert.match((await a.view()).items[0].action, /独立部署/);
});
test('a version lookup, an assistant suggestion, a refusal or a discarded idea never seeds research', async () => {
  for (const lines of [
    [{ user: '查一下示例应用最新版本' }, '当前版本 2.2，建议升级。'],
    [
      { user: '今天有没有更新？' },
      '建议调研一下下一步方案，探索对比各种存储方案。',
    ],
    [studyQuestion, '我先查一下选型方案和相关的成本。'],
    [studyQuestion, '无法访问该资料，请先授权后再进行下一步调研。'],
    [studyQuestion, studyAnswer, { user: '这个先不做了，不再跟进。' }],
    [
      { user: '帮我直接实施这个方案' },
      '已按约定完成实施和部署，方案使用本地存储。',
    ],
    [{ user: '打开拾遗，看看调研类方案' }, '可以考虑调研以下几种方案。'],
  ])
    assert.equal(
      (await workCase(...lines).view()).items.length,
      0,
      JSON.stringify(lines),
    );
});
test('research recovers from cached sessions with no previous item and leaves ignores untouched', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  await c.view();
  const d = JSON.parse(c.data);
  d.items = [];
  Object.values(d.index)[0].reviewed = 4;
  c.data = JSON.stringify(d);
  const b = await c.view();
  assert.equal(c.modelCalls, 1);
  assert.equal(b.report.rechecked, 1);
  assert.equal(b.items[0].status, 'ideas');
  await c.run('ignore_followup', { id: b.items[0].id });
  c.sessions[0].messageCount++;
  const after = await c.view();
  assert.equal(after.items.length, 1);
  assert.equal(after.items[0].status, 'ignored');
});
test('an archived research card is read-only and unarchiving restores it', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  await c.view();
  c.sessions[0].status = 'archived';
  const b = await c.view();
  assert.equal(b.items[0].status, 'archived');
  assert.equal(c.historyCalls, 1);
  assert.equal(
    (
      await c.run('change_item', {
        id: b.items[0].id,
        rev: b.items[0].rev,
        status: 'open',
      })
    ).isError,
    true,
  );
  c.sessions[0].status = 'active';
  const d = await c.view();
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].status, 'ideas');
});
test('one research topic reuses a weak legacy suggestion rather than turning a recommendation into a task', async () => {
  const c = workCase(
    { user: '建议如何部署这个代理服务？' },
    '现阶段由项目组自己部署更合理，后续可以根据实际使用成本做调整。',
  );
  c.events = [
    {
      ...c.event,
      line: 1,
      title: '代理服务部署方案',
      stage: 'advance',
      quote: '现阶段由项目组自己部署更合理',
    },
  ];
  const b = await c.view();
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0].status, 'ideas');
  assert.equal(b.items[0].id, 'sy-1');
});
test('a primary assignment beats an optional research bookmark', async () => {
  const c = workCase(studyQuestion, studyAnswer + '你主办的 3 项均尚未填写。');
  const b = await c.view();
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0].status, 'open');
  assert.equal(b.report.bySession.ideas, 0);
});
test('brainstorming is separate from a named third-party dependency and a native exception', async () => {
  const c = workCase(
    { user: '我们头脑风暴一下有哪些想法' },
    '可以用按周回顾的办法，也可以做成每日简报。',
  );
  assert.equal((await c.view()).items[0].label, '头脑风暴');
  c.tasks = [{ id: 'r::one', phase: 'errored' }];
  const b = await c.view();
  assert.equal(b.items.length, 1);
  assert.equal(b.items[0].status, 'watch');
  assert.equal(b.report.bySession.check, 1);
  const r = JSON.parse(
    (await c.run('list_followups', { status: 'problem' })).content[0].text,
  );
  assert.equal(r.total, 1);
  const other = workCase('等待同事反馈测试结果');
  other.events = [{ ...other.event, quote: '等待同事反馈测试结果' }];
  assert.equal((await other.view()).report.bySession.external, 1);
});
test('research uses a substantive conclusion instead of quoting an acknowledgement', async () => {
  const c = workCase(
    { user: '先确定方案' },
    '先确定方案，暂不继续修改代码。建议采用混合架构，保留已有流程。',
  );
  assert.equal(
    (await c.view()).items[0].action,
    '建议采用混合架构，保留已有流程。',
  );
});
test('a stale idea cannot be promoted over a live host task', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  const row = (await c.view()).items[0];
  c.tasks = [{ id: 'r::one', phase: 'running' }];
  await c.view();
  assert.ok(
    (await c.run('change_item', { id: row.id, rev: row.rev, status: 'open' }))
      .isError,
  );
});
test('the first all-time run does not trust a previous limited-window analysis', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  await c.view();
  const d = JSON.parse(c.data);
  d.items = [];
  Object.values(d.index)[0].since = now - 7 * 86400000;
  c.data = JSON.stringify(d);
  const b = await c.view();
  assert.equal(c.modelCalls, 2);
  assert.equal(b.items[0].status, 'ideas');
  const next = await c.view();
  assert.equal(next.report.cached, 1);
  assert.equal(next.report.models, 0);
  assert.equal(next.report.coverage.total, 1);
});
test('all unarchived sessions count, including older hidden metadata, but deleted and archived text never reach analysis', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  c.sessions[0].hiddenAt = iso(3);
  c.sessions.push(
    { ...c.sessions[0], id: 'r::old', status: 'archived' },
    { ...c.sessions[0], id: 'r::deleted', status: 'deleted' },
  );
  const b = await c.view();
  assert.equal(b.report.archived, 1);
  assert.equal(b.report.coverage.total, 1);
  assert.equal(c.historyCalls, 1);
  assert.equal(b.report.coverage.analyzed, 1);
});
test('a stale result after an update failure is excluded from recommendations until a successful refresh', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  assert.equal((await c.view()).featured.length, 1);
  c.sessions[0].messageCount++;
  c.fail = 'one';
  const b = await c.view();
  assert.equal(b.featured.length, 0);
  assert.equal(b.report.coverage.unknown, 1);
  assert.equal(b.report.coverage.analyzed, 0);
  assert.equal(b.report.historyFailed, 1);
  c.fail = null;
  assert.equal((await c.view()).featured.length, 1);
});
test('a failed model, an empty session and a filtered system session are accounted separately', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  c.bad = true;
  const b = await c.view();
  assert.equal(b.report.modelFailed, 1);
  assert.equal(b.report.coverage.unknown, 1);
  assert.equal(b.featured.length, 0);
  const e = workCase();
  assert.equal((await e.view()).report.coverage.empty, 1);
  assert.equal((await e.view()).report.coverage.analyzed, 0);
  const f = workCase({ user: '打开拾遗' });
  assert.equal((await f.view()).report.coverage.filtered, 1);
  assert.equal((await f.view()).report.coverage.filtered, 1);
});
test('featured ranking prioritizes ownership, deduplicates by source, caps at six, and never deletes the other cards', () => {
  const c = fixture(),
    db = { live: {}, report: { allDates: true } };
  const add = (id, status, patch = {}) => {
    db.live[id] = { phase: 'finished', checkedText: true };
    return {
      id,
      status,
      at: now,
      owner: 'me',
      sources: [{ key: id }],
      ...patch,
    };
  };
  const items = [
    add('research', 'ideas', { research: { summary: '建议采用独立部署方案' } }),
    add('duty', 'open', { duty: {} }),
    add('dup', 'open', { sources: [{ key: 'duty' }] }),
    add('wait', 'open', { native: true, phase: 'waiting-answer' }),
    add('manual', 'open', { manual: true }),
    add('watch', 'watch', { owner: 'monitor', title: '生产环境告警' }),
    add('late', 'waiting', { owner: 'other', at: now - 5 * 86400000 }),
  ];
  const picks = c.api.pickFeatured(db, items);
  assert.equal(items.length, 7);
  assert.deepEqual(
    Array.from(picks, (x) => x.id),
    ['wait', 'manual', 'duty', 'watch', 'late', 'research'],
  );
  items.push(add('another', 'open', { commitment: {} }));
  assert.equal(c.api.pickFeatured(db, items).length, 6);
  assert.ok(picks.every((p) => p.reason));
});
test('no filler for quiet sessions, temporary alerts, archived, snoozed or running sources', () => {
  const c = fixture(),
    d = { live: {}, report: { allDates: true } };
  const items = [
    'working',
    'review',
    'ignored',
    'completed',
    'archived',
    'watch',
    'waiting',
    'ideas',
    'open',
    'open',
  ].map((status, i) => {
    d.live[i] = {
      phase: 'finished',
      checkedText: true,
      archived: i === 8,
      snoozed: i === 9,
    };
    return {
      id: String(i),
      status,
      at: now - 80 * 86400000,
      owner:
        status === 'waiting' ? 'other' : status === 'watch' ? 'monitor' : 'me',
      title: '失败',
      sources: [{ key: String(i) }],
    };
  });
  assert.equal(c.api.pickFeatured(d, items).length, 0);
});
test('featured list, open view, change, undo, and five filters agree', async () => {
  const c = workCase(studyQuestion, studyAnswer);
  const b = await c.view();
  const list = async (status) =>
    JSON.parse(
      (await c.run('list_followups', status ? { status } : {})).content[0].text,
    );
  const first = await list();
  assert.equal(first.total, 1);
  assert.equal(first.items[0].id, b.featured[0].id);
  assert.ok(first.items[0].recommendation);
  assert.equal((await list('ideas')).total, 1);
  assert.equal((await list('open')).total, 0);
  assert.equal(
    (await c.run('read_board')).structuredContent.featured[0].id,
    first.items[0].id,
  );
  const x = b.items[0];
  const res = await c.run('change_item', {
    id: x.id,
    status: 'ignored',
    rev: x.rev,
  });
  assert.equal(res.structuredContent.featured.length, 0);
  const undo = await c.run('change_item', {
    id: x.id,
    status: 'auto',
    rev: res.structuredContent.items[0].rev,
  });
  assert.equal(undo.structuredContent.featured.length, 1);
});
test('an invalid model quote is recoverable only from a real numbered excerpt', async () => {
  const c = fixture();
  c.event.quote = '凭空生成的内容';
  c.retryQuote = true;
  const b = (await c.run('refresh_board')).structuredContent;
  assert.equal(b.report.failed, 0);
  assert.equal(b.report.retries, 1);
  assert.equal(b.items[0].quote, c.rows.one[0].content.text);
});
test('a query scope or planned assignment cannot create a duty', async () => {
  for (const q of [
    '本次查的是你负责或报告、未完成或近期更新的工单。',
    '我会先核对未提交改动，再把记录指派给你。',
  ]) {
    const b = await workCase(q).view();
    assert.equal(b.items.length, 0, q);
  }
});
test('a fulfilled confirmation does not transfer to an optional follow-up', async () => {
  const c = workCase(
    { user: '请整理需求，等我确认。' },
    { user: '确认提交，如果可以就加签。' },
    '需求已提交。你把对方的用户名发给我，我马上补上指派。',
  );
  c.events = [
    { ...c.event, line: 2, quote: '你把对方的用户名发给我', title: '提交需求' },
  ];
  assert.equal((await c.view()).items[0].status, 'review');
});
test('followups list reports distinct source sessions and all individual items separately', async () => {
  const c = workCase('OPS-11 已指派给你，待提交。OPS-12 已指派给你，待交付。');
  await c.view();
  const list = JSON.parse(
    (await c.run('list_followups', { status: 'open' })).content[0].text,
  );
  assert.equal(list.total, 2);
  assert.equal(list.sessionCount, 1);
  assert.equal(list.items.length, 2);
});

test('0.1.3 masks credentials in session titles and model excerpts', async () => {
  const c = fixture();
  c.sessions[0].title = '登录问题 验证码 123456';
  c.rows.one[0].content.text +=
    ' 密码：测试口令甲乙，密码：Test!demo123，password: abc@def!xyz，验证码为 654321，OTP: 802918，987654 是你的验证码。';
  await c.run('scan_sessions');
  assert.equal(c.modelCalls, 1);
  assert.doesNotMatch(c.prompt, /测试口令甲乙|demo123|abc@def|xyz|123456|654321|802918|987654/);
  assert.match(c.prompt, /已遮蔽/);
});
test('0.1.3 chat and UI share scope, clear resets it and cards omit content', async () => {
  const c = fixture();
  const devices = () => c.calls.filter(x => x.op === 'list_sessions').map(x => x.args.device);
  await c.run('scan_sessions');
  await c.run('refresh_board', { scope: 'all' });
  await c.run('scan_sessions');
  assert.equal((await c.run('read_board')).structuredContent.scanScope, 'all');
  await c.run('scan_sessions', { scope: 'local' });
  await c.run('refresh_board');
  const b = (await c.run('refresh_board', { scope: 'all' })).structuredContent;
  const card = await c.run('open_view');
  assert.doesNotMatch(JSON.stringify(card), /DemoApp|等待验收|切网验收|sources|quote|sessionUrl|r::one/);
  await c.run('clear_board', { rev: b.rev, confirm: 'CLEAR' });
  const cleared = (await c.run('read_board')).structuredContent;
  assert.equal(cleared.items.length, 0);
  assert.equal(cleared.scanScope, 'local');
  await c.run('scan_sessions');
  assert.deepEqual(devices(), ['local','all','all','local','local','all','local']);
});
test('0.1.3 upgrade ignores legacy all-device report and keeps local on failure', async () => {
  const c = fixture();
  await c.run('scan_sessions', {scope: 'all'});
  const legacy = JSON.parse(c.data);
  delete legacy.scanScope;
  c.data = JSON.stringify(legacy);
  assert.equal((await c.run('read_board')).structuredContent.scanScope, 'local');
  await c.run('scan_sessions');
  assert.equal(c.calls.filter(x => x.op === 'list_sessions').at(-1).args.device, 'local');
  await c.run('refresh_board', {scope: 'all'});
  c.noHistory = true;
  await c.run('refresh_board', {scope: 'local'});
  assert.equal(JSON.parse(c.data).scanScope, 'local');
});

test('source actions validate current board, split remote IDs and reject stale or unrelated sends', async () => {
  const c = fixture();
  await c.run('scan_sessions', { scope:'all' });
  const db = JSON.parse(c.data), row = db.items[0], key = row.sources[0].key;
  const args = {id:row.id, rev:db.rev, key, message:'  hello  '};
  const calls = [];
  const ctx = vm.createContext({cindy:{
    onHostMessage(){},
    observe:{openSession:async a=>{calls.push(a);return {opened:true}}},
    host:{call:async (server,name,a)=>{
      calls.push({server,name,...a});
      return {content:[{type:'text',text:JSON.stringify({ok:true,target_session_id:a.target_session_id,wake_kind:'queued'})}]};
    }},
  }});
  vm.runInContext(source+';globalThis.act=sessionAction',ctx);
  const act = (name, a=args) => ctx.act(db,name,a);
  assert.equal((await act('open_source')).structuredContent.opened,true);
  assert.deepEqual({...calls[0]}, {sessionId:'one',deviceId:'r'});
  assert.equal((await act('reply_source')).structuredContent.queued,true);
  assert.deepEqual(calls[1],{server:'cindy_helper',name:'send_to_session',target_session_id:'r::one',message:'hello'});
  for(const patch of [{key:'other@local'},{rev:-1},{message:'  '},{message:'x'.repeat(4001)}])
    await assert.rejects(act('reply_source',{...args,...patch}));
  db.live[key].archived=true;
  await assert.rejects(act('reply_source'),/ARCHIVED/);
  assert.equal(calls.length,2);
});
