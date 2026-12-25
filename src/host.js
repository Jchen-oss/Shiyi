const errorText = {
  ARCHIVED: '来源会话已归档，请先取消归档再重新扫描。',
  NATIVE: '这是 Cindy 的运行状态，请回到原会话处理，拾遗不能代为关闭。',
  HISTORY: '无法读取会话。请检查插件历史权限与设备连接后重试。',
  STORAGE:
    '私有数据读写失败。为保护原有记录，已停止操作，请检查磁盘和插件权限。',
  ARGS: '扫描范围有误，请重新选择天数或设备。',
  ITEM: '找不到这条事项，请重新读取列表。',
  STALE: '这条记录已更新，请读取最新列表后重试。',
  BUSY: '拾遗正在处理另一项操作，请稍后重新读取。',
  CANCELLED: '已取消，本次已保存的进度会在下次扫描时复用。',
};
async function disk(op, extra = {}) {
  return cindy.send({
    type: 'fs-request',
    root: 'data',
    op,
    path: 'followups-v1.json',
    ...extra,
  });
}
async function loadDb() {
  try {
    const r = await disk('read');
    if (!r.ok && r.errorCode === 'NOT_FOUND') return emptyState();
    if (!r.ok) throw Error();
    const db = JSON.parse(r.content);
    if (
      db?.schema === 1 &&
      Array.isArray(db.items) &&
      Array.isArray(db.facts) &&
      db.index &&
      Number.isInteger(db.rev)
    )
      return db;
  } catch {}
  throw new Error('STORAGE');
}
async function persist(db) {
  db.rev++;
  try {
    const r = await disk('write', { content: JSON.stringify(db) });
    if (r.ok) {
      pendingRevision = db.rev;
      return;
    }
  } catch {}
  throw new Error('STORAGE');
}
function result(text, data) {
  return {
    content: [{ type: 'text', text }],
    ...(data ? { structuredContent: data } : {}),
  };
}
let locked = false,
  pendingRevision;
async function run(m) {
  const name = m.tool,
    args = m.args || {};
  const db = await loadDb();
  if (name === 'desktop_status')
    return result(JSON.stringify(await inspectDesktop(db)));
  if (name === 'open_view') {
    const dist = distribution(db);
    // Bound the saved card, including UTF-8 overhead. Full data stays in private storage.
    const view = board(db),
      n = view.featured.length;
    if (JSON.stringify(view).length > 160000)
      return {
        ...result('拾遗 · 精选推荐 ' + n + ' 件，打开后读取完整列表。'),
        _meta: { count: n },
      };
    return {
      ...result(
        '拾遗 · 精选推荐 ' +
          n +
          ' 件，调研与想法 ' +
          (dist.ideas || 0) +
          ' 件。打开卡片后可手动扫描。',
      ),
      _meta: { board: view },
    };
  }
  if (name === 'list_followups') {
    const view = board(db),
      selected = new Map(view.featured.map((x) => [x.id, x]));
    const list =
      !args.status || args.status === 'featured'
        ? view.featured.map((f) => view.items.find((x) => x.id === f.id))
        : view.items.filter((i) =>
            args.status === 'problem'
              ? i.native && ['errored', 'usage-limit'].includes(i.phase)
              : i.status === (args.status || 'open'),
          );
    const offset = args.offset || 0;
    return result(
      JSON.stringify({
        total: list.length,
        sessionCount: new Set(
          list.map((x) => x.sources[0]?.key || x.sources[0]?.url || x.id),
        ).size,
        items: list
          .slice(offset, offset + 20)
          .map(
            ({
              id,
              status,
              title,
              action,
              stage,
              sources,
              owner,
              phase,
              native,
              why,
              archived,
            }) => ({
              owner,
              phase,
              native,
              why,
              archived,
              id,
              title,
              action,
              stage,
              status,
              recommendation: selected.get(id)?.reason,
              sessionUrl: sources[0].url,
            }),
          ),
      }),
    );
  }
  if (name === 'get_followup') {
    const row =
      projectBoard(db).find((x) => x.id === args.id) ||
      db.items.find((x) => x.id === args.id);
    if (!row) throw new Error('ITEM');
    return result(JSON.stringify(row));
  }
  if (name === 'scan_sessions' || name === 'refresh_board') {
    const report = await scan(db, args, m.callId, m.desktopId);
    if (name === 'scan_sessions')
      return result(
        JSON.stringify({
          report,
          featured: board(db).featured.length,
          open: distribution(db).open || 0,
          counts: distribution(db),
          hint: '使用 list_followups 看结果，或 open_view 打开拾遗。',
        }),
      );
  } else if (name === 'clear_board') {
    if (args.confirm !== 'CLEAR' || args.rev !== db.rev)
      throw new Error('STALE');
    const fresh = emptyState();
    fresh.rev = db.rev;
    fresh.next = db.next;
    await persist(fresh);
    return result('已清空拾遗记录。', board(fresh));
  } else if (name !== 'read_board') {
    const state = {
      complete_followup: 'completed',
      ignore_followup: 'ignored',
      restore_followup: 'open',
      change_item: args.status,
    }[name];
    change(db, args.id, state, args.rev);
    await persist(db);
    if (name !== 'change_item')
      return result('已更新拾遗事项 ' + args.id + '，原会话不变。');
  }
  return result('拾遗列表已更新。', board(db));
}
async function execute(m) {
  let answer;
  if (locked) answer = { isError: true, ...result(errorText.BUSY) };
  else {
    locked = true;
    try {
      answer = await run(m);
    } catch (e) {
      answer = {
        isError: true,
        ...result(
          errorText[e.message] || '操作未完成，请重新读取列表并核对后重试。',
        ),
      };
    } finally {
      locked = false;
      if (pendingRevision !== undefined) {
        syncViews({ rev: pendingRevision });
        pendingRevision = undefined;
      }
    }
  }
  return answer;
}
cindy.onHostMessage(async (m) => {
  if (m.type !== 'tool-call') return;
  const answer = await execute(m);
  await cindy.send({
    type: 'tool-result',
    callId: m.callId,
    ok: true,
    result: answer,
  });
});
