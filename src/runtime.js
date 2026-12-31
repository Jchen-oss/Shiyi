// Host phase is a snapshot, separate from the lifecycle of a durable follow-up.
const phaseInfo = {
  'waiting-permission': [
    'open',
    '等待授权',
    '回到原会话，核对并处理权限请求。',
  ],
  'waiting-answer': ['open', '等待回答', '回到原会话回答问题，AI 才能继续。'],
  provisioning: ['working', '准备中', 'Cindy 正在准备执行环境。'],
  running: ['working', '运行中', 'AI 正在执行，结束后再核对交付结果。'],
  errored: ['watch', '执行出错', '回到原会话查看错误和重试条件。'],
  'usage-limit': ['watch', '额度受限', '额度限制影响了执行，请查看原任务。'],
  finished: [null, '本轮结束', ''],
  idle: [null, '空闲', ''],
  unknown: [null, '状态未核实', ''],
};
function normalize(t = {}) {
  const p = String(t.phase || '').replaceAll('_', '-');
  if (t.waitingKind === 'permission' || p === 'waiting-permission')
    return 'waiting-permission';
  if (t.waitingKind === 'answer' || p === 'waiting-answer')
    return 'waiting-answer';
  if (p === 'usage-limit') return p;
  if (t.errored || p === 'error') return 'errored';
  if (p === 'completed' || p === 'done') return 'finished';
  return Object.hasOwn(phaseInfo, p) ? p : 'unknown';
}
function taskKey(id, group) {
  const parts = String(id).split('::');
  return (
    parts.at(-1) +
    '@' +
    (group.local || group.deviceId === 'local'
      ? 'local'
      : parts.length > 1
        ? parts[0]
        : group.deviceId || 'local')
  );
}
function nativeState(t, now) {
  const until =
    typeof t.snoozedUntil === 'number'
      ? t.snoozedUntil
      : dateOf(t.snoozedUntil);
  return {
    phase: normalize(t),
    snoozed: until > now || (!until && t.section === 'snoozed'),
    following: !!t.following,
    unread: !!t.unread,
    checked: now,
  };
}
async function taskPages(scope, view, states, report) {
  const args = {
    device: scope,
    scope: 'all',
    view,
    limit: 100,
  };
  const first = await history('list_tasks', args);
  for (const g of first.groups || [first]) {
    if (g.ok === false || g.available === false) continue;
    const seen = new Set();
    let page = g;
    while (page) {
      if (!Array.isArray(page.tasks)) throw Error('PHASE');
      for (const t of page.tasks) {
        if (!t.id || t.archived) continue;
        const key = taskKey(t.id, scope === 'local' ? { local: true } : g),
          state = nativeState(t, report.start);
        if (view === 'snoozed') state.snoozed = true;
        states.set(key, state);
      }
      if (!page.hasMore) break;
      if (!page.nextCursor || seen.has(page.nextCursor)) throw Error('PHASE');
      seen.add(page.nextCursor);
      const p = await history('list_tasks', {
        ...args,
        device: scope === 'local' ? 'local' : g.deviceId || scope,
        cursor: page.nextCursor,
      });
      page =
        p.groups?.find((x) => x.deviceId === g.deviceId) || p.groups?.[0] || p;
    }
  }
}
async function runtimeFor(jobs, report) {
  const states = new Map();
  report.phases = {};
  report.fallback = 0;
  report.unverified = 0;
  report.paused = 0;
  report.direct = 0;
  report.listGaps = [];
  const active = jobs.filter((j) => !j.archived);
  if (active.length)
    for (const view of ['all', 'snoozed']) {
      try {
        await taskPages(report.scope, view, states, report);
      } catch {
        report.listGaps.push(view);
      }
    }
  // Only request single-task summaries for uncovered sessions. Never persist
  // previews, pending prompts, model routes, permission arguments or errors.
  for (let n = 0; n < active.length; n += 4) {
    await Promise.all(
      active.slice(n, n + 4).map(async (j) => {
        const found = states.get(j.key);
        if (found?.snoozed || (found && found.phase !== 'unknown')) return;
        try {
          const digest = await history('get_task_digest', { session_id: j.id });
          const detail = nativeState(digest, report.start);
          if (detail.phase !== 'unknown') {
            states.set(j.key, {
              ...found,
              ...detail,
              following: !!(detail.following || found?.following),
            });
            report.fallback++;
          }
        } catch {
          /* no phase cannot be interpreted as a successful turn */
        }
      }),
    );
  }
  const live = {};
  for (const j of jobs) {
    const state = j.archived
      ? { archived: true, phase: null, checked: report.start }
      : states.get(j.key) || { phase: 'unknown', checked: report.start };
    live[j.key] = state;
    if (j.archived) {
      j.defer = true;
      report.archived++;
      continue;
    }
    const phase = state.phase;
    report.phases[phase] = (report.phases[phase] || 0) + 1;

    if (state.snoozed) report.paused++;
    else if (phase === 'unknown') report.unverified++;
    const [bucket, label, action] = phaseInfo[phase];
    if (state.snoozed || bucket || phase === 'unknown') {
      j.defer = true;
      if (!state.snoozed && bucket) {
        report.direct++;
        state.card = {
          owner:
            bucket === 'open' ? 'me' : bucket === 'working' ? 'ai' : 'system',
          id: 'native-' + j.key,
          native: true,
          status: bucket,
          phase,
          stage: phase,
          label,
          title: j.title,
          at: j.at || report.start,
          action,
          project: j.device,
          quote: '来自 Cindy 会话运行状态，未交给模型分析。',
          sources: [toSource(j, { at: j.at || report.start, id: '' })],
        };
      }
    }
  }
  return live;
}
function projectBoard(db) {
  const items = [],
    live = db.live || {};
  for (const s of Object.values(live)) if (s.card) items.push(s.card);
  for (const row of db.items) {
    const state = live[row.sources[0]?.key],
      active = state?.card;
    const mutable = ['open', 'review'].includes(row.status);
    // Hide an old suggestion while the source is live, never close or delete it.
    if (mutable && active) continue;
    let status = row.status;
    if (mutable && (state?.archived ?? row.sources[0]?.archived))
      status = 'archived';
    else if (mutable && state?.snoozed) status = 'snoozed';
    else if (mutable && !row.manual && state?.phase === 'unknown')
      status = 'unverified';
    else if (mutable && !row.manual && row.route) status = row.route;
    const sources = row.sources.map((s) =>
      live[s.key] ? { ...s, archived: !!live[s.key].archived } : s,
    );
    const research = row.research && !row.duty;
    const promoted = research && row.manual && row.status === 'open';
    items.push({
      ...row,
      ...(research
        ? {
            stage: promoted ? 'advance' : 'research',
            label: promoted ? '调研转入' : row.research.label,
            quote: row.research.question,
            contextEvidence: row.research.question,
            action: promoted
              ? '继续调研「' + row.title + '」，明确下一步。'
              : row.research.summary,
            ...(promoted
              ? { owner: 'me', why: '你已将这项调研转为待办。' }
              : {}),
          }
        : {}),
      ...(row.duty
        ? {
            ...row.dutyView,
            quote: row.duty.quote,
            contextEvidence: row.duty.quote,
            role: row.duty.role,
          }
        : {}),
      sources,
      status,
      archived: !!sources[0]?.archived,
      phase: state?.phase ?? null,
      snoozed: !!state?.snoozed,
      following: !!state?.following,
      recordStatus: row.status,
    });
  }
  return items.sort(
    (a, b) => Number(!!b.native) - Number(!!a.native) || b.at - a.at,
  );
}
function distribution(db) {
  const result = {};
  for (const x of projectBoard(db))
    result[x.status] = (result[x.status] || 0) + 1;
  return result;
}
// Each unarchived conversation counts once. A missing scan cannot prove closure.
function sessionSummary(db, jobs) {
  const summary = {
    mine: 0,
    external: 0,
    working: 0,
    ideas: 0,
    check: 0,
    quiet: 0,
    paused: 0,
    unknown: 0,
  };
  const states = new Map();
  for (const row of projectBoard(db)) {
    const key = row.sources[0]?.key;
    if (!states.has(key)) states.set(key, new Set());
    states
      .get(key)
      .add(
        row.status === 'waiting' && row.owner !== 'other'
          ? 'unassigned'
          : row.status,
      );
  }
  for (const j of jobs) {
    if (j.archived) continue;
    const live = db.live[j.key],
      roles = states.get(j.key) || new Set();
    if (live?.snoozed) summary.paused++;
    else if (
      live?.phase === 'unknown' ||
      (!live?.card &&
        (db.index[j.key]?.since !== 0 ||
          db.index[j.key]?.stamp !== j.stamp ||
          db.index[j.key]?.reviewed !== REVIEW_VERSION))
    )
      summary.unknown++;
    else if (roles.has('open')) summary.mine++;
    else if (roles.has('working')) summary.working++;
    else if (roles.has('waiting')) summary.external++;
    else if (['watch', 'problem', 'unassigned'].some((x) => roles.has(x)))
      summary.check++;
    else if (roles.has('ideas')) summary.ideas++;
    else summary.quiet++;
  }
  return summary;
}
