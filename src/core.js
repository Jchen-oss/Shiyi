const statuses = ['open', 'review', 'completed', 'ignored'];
const DAY = 86400000;
function clean(s, n = 200) {
  return String(s ?? '')
    .replace(
      /-----BEGIN[^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END[^\n]*PRIVATE KEY-----|$)/gi,
      '[已遮蔽]',
    )
    .replace(
      /(?:密码|口令|令牌|密钥|验证码|校验码|动态码|(?:password|passwd|passphrase|token|secret|api[-_ ]?key|authorization|cookie|otp|verification[ _-]?code)\b)(?:["'\x60 \t]*(?:是|为|用|[:：=])|[ \t]+|(?=\d))[ \t]*(?:"[^"\r\n]*"|'[^'\r\n]*'|\x60[^\x60\r\n]*\x60|[^\r\n。；，]+)/gi,
      '[已遮蔽]',
    )
    .replace(/\b\d{4,8}[ \t]*(?:是|为|is)[^\r\n。；，]{0,24}(?:验证码|校验码|动态码|verification code|otp)/gi,
      '[已遮蔽]',
    )
    .replace(
      /(?:Bearer\s+|gh[pousr]_|github_pat_|sk-|xox[baprs]-)[\w.~+\/-]{5,}/gi,
      '[已遮蔽]',
    )
    .replace(/https?:\/\/[^\s)\]]+/g, '[链接]')
    .replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi, '[邮箱]')
    .replace(/\b1[3-9]\d{9}\b/g, '[手机]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[地址]')
    .replace(/\b[A-Za-z0-9_+-]{36,}\b/g, '[已遮蔽]')
    .replace(/[\s\u200b]+/g, ' ')
    .trim()
    .slice(0, n);
}
function messageText(v) {
  if (Array.isArray(v)) return v.map(messageText).join(' ');
  if (v && typeof v === 'object') return messageText(v.text ?? v.content ?? '');
  if (typeof v !== 'string') return '';
  if (/^\s*[\[{]/.test(v))
    try {
      return messageText(JSON.parse(v));
    } catch {}
  return v
    .replace(
      /<environment_context>[\s\S]*?<\/environment_context>|<cindy-host-image-references>[\s\S]*?<\/cindy-host-image-references>/g,
      '',
    )
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^\[客户端说明\][\s\S]*?不要只回一个路径。/, '');
}
function excerpt(v, n) {
  const s = clean(messageText(v), 100000);
  return s.length <= n
    ? s
    : s.slice(0, Math.floor(n * 0.38)) + ' … ' + s.slice(-Math.floor(n * 0.58));
}
function emptyState() {
  return {
    schema: 1,
    rev: 0,
    index: {},
    items: [],
    facts: [],
    report: null,
    next: 1,
  };
}
const safeUrl = (s) =>
  typeof s === 'string' &&
  /^cindy:\/\/session\/[\w-]+(?:\?[\w%=&.-]+)?$/.test(s)
    ? s
    : '';
function dateOf(s) {
  return Date.parse(s) || 0;
}
const norm = (s) => s.toLowerCase().replace(/[\s\p{P}]/gu, '');
const validText = (s, n) => (typeof s === 'string' ? clean(s, n) : '');
function toSource(d, m) {
  return {
    key: d.key,
    session: d.id,
    device: d.device,
    title: d.title,
    archived: d.archived,
    url: d.url,
    at: m.at,
    messageId: m.id,
  };
}
function refs(text) {
  return [
    ...new Set(
      [
        ...text.matchAll(
          /\b[a-z][a-z\d_.-]*\/[\w.-]+#\d+|\b[A-Z][A-Z0-9]{1,12}-\d+\b|#\d{1,8}\b/g,
        ),
      ].map((m) => m[0].toLowerCase()),
    ),
  ];
}
function extract(doc, output) {
  if (!Array.isArray(output.events) || output.events.length > 12)
    throw new Error('MODEL');
  const list = [];
  for (const e of output.events) {
    const msg = doc.messages[e?.line],
      quote = validText(e?.quote, 140);
    if (
      !msg ||
      !Number.isInteger(e.line) ||
      quote.length < 4 ||
      !msg.text.includes(quote) ||
      quote.includes('[已遮蔽]')
    )
      throw new Error('MODEL');
    const title = validText(e.title, 56),
      project = validText(e.project, 32),
      stage = e.stage;
    if (
      !title ||
      !['verify', 'confirm', 'advance', 'waiting'].includes(stage) ||
      !['open', 'done'].includes(e.state)
    )
      throw new Error('MODEL');
    if (
      e.state === 'open' &&
      /如果(你)?(需要|愿意)|要不要我|需要我|我(还)?可以帮|如有需要/.test(quote)
    )
      continue;
    if (e.state === 'done') {
      if (
        stage === 'verify' &&
        /(?:合并|合入|单元测试|CI.{0,5}通过)/.test(quote) &&
        !/真机.{0,8}(?:通过|成功)|已验收|验收通过/.test(quote)
      )
        continue;
      if (
        /未完成|未合并|未合入|等待|尚未|准备|预计|计划|暂未|还没|待验证|待验收|是否|[?？]/.test(
          quote,
        )
      )
        continue;
      if (
        !/已|通过|解决|结案|完成|成功|关闭|不用再|无需再|取消|合入|合并|确认完|closed|merged|verified/i.test(
          quote,
        )
      )
        continue;
      if (
        stage === 'verify' &&
        !/验收|测试通过|验证通过|实测|真机确认|复测|verified/i.test(quote)
      )
        continue;
    }
    const action = validText(e.action, 100);
    if (e.state === 'open' && !action) throw new Error('MODEL');
    const key = validText(e.ref, 72).toLowerCase();
    const seen = refs(
      doc.title + ' ' + doc.messages.map((m) => m.text).join(' '),
    );
    const ref =
      key && seen.includes(key) && (!key.startsWith('#') || project) ? key : '';
    if (
      e.state === 'done' &&
      ref &&
      seen.length > 1 &&
      !quote.toLowerCase().includes(ref)
    )
      continue;
    const source = toSource(doc, msg);
    if (
      e.state === 'done' &&
      stage === 'verify' &&
      /真机|实机/.test(title) &&
      !/真机.{0,12}(?:通过|成功)|已验收|验收通过/.test(quote)
    )
      continue;
    list.push({
      title,
      project,
      ref,
      stage,
      action,
      quote,
      source,
      role: msg.role,
      at: msg.at,
      state: e.state,
    });
  }
  return list;
}
function sameTopic(a, b) {
  if (a.stage !== b.stage) return false;
  const common =
    a.sources?.some((s) => s.key === b.source.key) ||
    a.source?.key === b.source.key;
  const project = a.project && b.project && norm(a.project) === norm(b.project);
  if (a.ref && b.ref) {
    if (a.ref !== b.ref) return false;
    if (a.repo && b.repo && a.repo !== b.repo) return false;
    if (
      a.workspace &&
      b.workspace &&
      a.workspace !== b.workspace &&
      !(a.repo && a.repo === b.repo)
    )
      return false;
    if (a.stage === 'advance' && norm(a.title) !== norm(b.title)) {
      const mergeStep = (x) =>
        /合并|合入|等待批准|等待评审/.test(x.title + ' ' + x.action) &&
        !/部署|上线|发版|发布|联调|验收/.test(x.title + ' ' + x.action);
      if (!mergeStep(a) || !mergeStep(b)) return false;
    }
    if (!a.ref.startsWith('#') || project) {
      if (
        ['verify', 'waiting', 'confirm'].includes(a.stage) &&
        norm(a.title) !== norm(b.title)
      )
        return false;
      return true;
    }
  }
  return Boolean((common || project) && norm(a.title) === norm(b.title));
}
function addSource(row, src) {
  row.sources = [
    src,
    ...row.sources.filter(
      (x) => x.key !== src.key || x.messageId !== src.messageId,
    ),
  ].slice(0, 10);
}
// Later evidence wins, even when the host returns sessions newest-first.
function merge(db, events) {
  for (const e of events.sort((a, b) => a.at - b.at)) {
    let row = db.items.find((x) => sameTopic(x, e));
    if (e.state === 'done') {
      if (row?.sources[0]?.archived) continue;
      if (
        row?.duty &&
        /初稿|草稿|导出|查询|整理好|整理完|生成清单|生成报告|部分|建议/.test(
          e.quote,
        )
      )
        continue;
      if (!row && !e.ref) continue;
      if (!db.facts.some((f) => sameTopic(f, e) && f.at >= e.at)) {
        db.facts = db.facts.filter((f) => !sameTopic(f, e));
        db.facts.push(e);
      }
      if (
        row &&
        !row.manual &&
        ['open', 'review'].includes(row.status) &&
        row.at < e.at
      ) {
        row.status = 'completed';
        row.resolution = e.quote;
        row.reason = '';
        row.at = e.at;
        addSource(row, e.source);
        row.rev++;
      }
      continue;
    }
    if (!row)
      row = db.items.find(
        (x) =>
          x.stage === e.stage &&
          x.quote === e.quote &&
          x.sources.some(
            (s) => s.key === e.source.key && s.messageId === e.source.messageId,
          ),
      );
    if (row?.manual) continue;
    if (!row) {
      row = { id: 'sy-' + db.next++, status: 'open', sources: [], rev: 0 };
      db.items.push(row);
    }
    if (!row.at || row.at <= e.at) {
      if (
        !row.sources.some(
          (x) => x.key === e.source.key && x.messageId === e.source.messageId,
        ) ||
        !row.at
      ) {
        const { source, state, ...data } = e;
        Object.assign(row, data, {
          status: 'open',
          resolution: '',
          reason: '',
          closureKind: '',
          explicitCheck: !!data.explicitCheck,
          contextEvidence: data.contextEvidence || '',
        });
        row.rev++;
        addSource(row, source);
      }
    } else if (!row.sources.some((x) => x.key === e.source.key))
      row.sources = row.sources.concat(e.source).slice(0, 10);
    const done = db.facts.find((f) => sameTopic(f, e) && f.at > row.at);
    if (done && !row.manual) {
      row.status = 'completed';
      row.resolution = done.quote;
      row.at = done.at;
      addSource(row, done.source);
    }
  }
}
function board(db) {
  const items = projectBoard(db),
    featured = pickFeatured(db, items);
  const active = new Set();
  for (const x of items) {
    const key = x.sources[0]?.key,
      state = db.live?.[key];
    if (
      state &&
      !state.archived &&
      !state.snoozed &&
      state.phase !== 'unknown' &&
      ['open', 'waiting', 'watch', 'ideas', 'working'].includes(x.status)
    )
      active.add(key);
  }
  return {
    rev: db.rev,
    scanScope: db.scanScope === 'all' ? 'all' : 'local',
    report: db.report,
    items,
    featured,
    overview: { active: active.size, featured: featured.length },
  };
}
function change(db, id, status, rev) {
  const row = db.items.find((x) => x.id === id);
  if (id?.startsWith('native-')) throw new Error('NATIVE');
  if (
    row &&
    status === 'open' &&
    row.research &&
    (db.live?.[row.sources[0]?.key]?.card ||
      db.live?.[row.sources[0]?.key]?.snoozed ||
      db.live?.[row.sources[0]?.key]?.phase === 'unknown')
  )
    throw new Error('STALE');
  if (row && status === 'auto') {
    if (rev !== row.rev) throw new Error('STALE');
    row.manual = false;
    row.status = 'open';
    row.rev++;
    reconcile(db);
    return;
  }
  if (row?.sources[0]?.archived && status === 'open')
    throw new Error('ARCHIVED');
  if (!row || !statuses.includes(status)) throw new Error('ITEM');
  if (
    row.status === status &&
    (row.manual || !row.route || row.route === status)
  )
    return;
  if (rev !== undefined && row.rev !== rev) throw new Error('STALE');
  row.status = status;
  row.manual = true;
  delete row.route;
  delete row.owner;
  delete row.why;
  row.reason = status === 'review' ? '手动移回备选' : '';
  row.resolution = '';
  row.rev++;
}
