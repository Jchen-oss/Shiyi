const $ = (id) => document.getElementById(id);
const names = {
  featured: '精选推荐',
  archived: '归档事项',
  open: '等我处理',
  waiting: '等待反馈',
  watch: '需要关注',
  problem: '异常',
  working: '进行中',
  ideas: '调研与想法',
  snoozed: '稍后处理',
  unverified: '状态未核实',
  review: '备选',
  completed: '已完成',
  ignored: '已忽略',
};
const tips = {
  featured: '精选从五类中选出，最多 6 个会话。点分类查看全部事项。',
  archived: '只列出拾遗曾记录的事项。全部归档会话数见扫描概览。',
  open: '等待你操作、你已承诺的事，以及明确由你负责的未完成工作。',
  waiting: '下一步等他人回复、审批或验收。',
  watch: '异常、风险和责任未定的验收，需要再看一眼。',
  problem: '运行出错或额度受限，请回原会话处理。',
  working: '准备中或运行中的任务，暂不生成新待办。',
  snoozed: '来源会话已稍后处理。',
  ideas: '回到原会话接着聊，或转为自己的待办。',
  unverified: '暂未拿到运行状态，保留上次记录。',
  review: '弱证据和可选建议，可手动加入跟进。',
  ignored: '你已忽略的事项。',
  completed: '你已完成或找到了完成证据的事项。',
};
const types = {
  verify: '等待验收',
  advance: '等待推进',
  confirm: '等我确认',
  waiting: '等人反馈',
};
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  e.textContent = text ?? '';
  if (cls) e.className = cls;
  return e;
};
const btn = (text, fn, cls) => {
  const e = el('button', text, cls);
  e.onclick = fn;
  return e;
};
let app,
  controller,
  ready = false,
  busy = false,
  tab = 'featured',
  limit = 15,
  db = null;
const when = (ms) =>
  new Date(ms).toLocaleDateString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
  });
function note(s = '', err = false) {
  $('status').textContent = s;
  $('status').className = err ? 'error' : '';
}
function block(on) {
  busy = on;
  for (const e of document.querySelectorAll('button,select,input'))
    if (e.id !== 'retry' && !e.closest('.replyBox')) e.disabled = on || !ready;
  $('progress').hidden = !on;
}
function update(value) {
  if (!Array.isArray(value?.items)) throw Error('未收到列表，请重新读取。');
  db = value;
  const currentIds = new Set(db.items.map(x => x.id));
  for (const id of editors.keys()) if (!currentIds.has(id)) editors.delete(id);
  $('scope').value = db.scanScope === 'all' ? 'all' : 'local';
  const r = db.report;
  if (r) {
    const parts = [
      (r.end
        ? when(r.end) +
          ' ' +
          new Date(r.end).toLocaleTimeString('zh-CN', {
            hour: '2-digit',
            minute: '2-digit',
          })
        : '上次扫描中断') +
        ' · ' +
        r.online.length +
        ' 台在线',
      (r.allDates ? '不限日期' : '旧版限时扫描，请重新扫描') +
        ' · 已排除 ' +
        r.archived +
        ' 个归档会话',
    ];
    if (r.coverage) {
      const c = r.coverage;
      parts.push(
        '正文分析 ' +
          c.analyzed +
          ' 个，其中新分析 ' +
          r.read +
          ' 个、复用 ' +
          r.cached +
          ' 个。',
      );
      parts.push(
        '按运行状态直接分类 ' +
          c.native +
          ' 个，稍后处理 ' +
          c.paused +
          ' 个。',
      );
      if (c.empty || c.filtered)
        parts.push(
          '无可分析文本 ' +
            c.empty +
            ' 个，工具自身或系统整理 ' +
            c.filtered +
            ' 个。',
        );
      if (c.unknown)
        parts.push('尚未核实 ' + c.unknown + ' 个，不计入已分析。');
      if (r.failed)
        parts.push(
          '其中历史读取失败 ' +
            r.historyFailed +
            ' 个，模型分析失败 ' +
            r.modelFailed +
            ' 个。',
        );
    }
    if (r.phases)
      parts.push(
        '原生状态 · 执行中 ' +
          ((r.phases.running || 0) + (r.phases.provisioning || 0)) +
          '，等交互 ' +
          ((r.phases['waiting-answer'] || 0) +
            (r.phases['waiting-permission'] || 0)) +
          '，异常 ' +
          ((r.phases.errored || 0) + (r.phases['usage-limit'] || 0)),
      );
    if (r.unverified)
      parts.push('运行状态未核实 ' + r.unverified + ' 个，未发给模型。');
    if (r.paused) parts.push('稍后处理 ' + r.paused + ' 个，已暂缓。');
    if (r.rechecked) parts.push('已用新规则复核 ' + r.rechecked + ' 个会话');
    if (r.offline.length)
      parts.push('离线，保留旧记录：' + r.offline.join('、'));
    if (r.partial.length) parts.push('仅部分读取：' + r.partial.join('、'));
    if (r.failed || r.remaining)
      parts.push(
        '失败 ' +
          r.failed +
          '，未处理 ' +
          (r.remaining || 0) +
          '。再次扫描可补查。',
      );
    for (const f of r.failures || [])
      parts.push(f.device + ' · ' + f.title + '（' + f.reason + '）');
    if (r.issue === 'NO_CANDIDATE')
      parts.push('没有可用的轻量模型，请检查 Cindy 的模型配置。');
    if (r.issue === 'MODEL') parts.push('模型返回异常，请稍后重试。');
    const lines = [];
    if (r.coverage) {
      const c = r.coverage;
      lines.push(
        '上次扫描 ' +
          parts[0] +
          (r.offline.length ? ' · ' + r.offline.length + ' 台离线' : ''),
      );
      lines.push(
        '共 ' +
          r.total +
          ' 个会话 · 已归档 ' +
          r.archived +
          ' · 未归档 ' +
          c.total,
      );
      const detail = [
        ['正文分析', c.analyzed],
        ['按状态分类', c.native],
        ['系统过滤', c.filtered],
        ['无正文', c.empty],
        ['暂缓', c.paused],
        ['待核实', c.unknown],
      ];
      lines.push(
        '未归档中，' +
          detail
            .filter(([, n]) => n > 0)
            .map(([k, n]) => k + ' ' + n)
            .join(' · '),
      );
      if (!c.total) lines.pop();
    } else
      lines.push(
        r.allDates
          ? '扫描未完成，重新扫描可继续'
          : '旧版扫描，请重新扫描全部会话',
      );
    $('report').replaceChildren(...lines.map((t) => el('div', t)));
    $('scanInfo').hidden = false;
    $('scanInfo').open = !!(
      r.coverage?.unknown ||
      r.failed ||
      r.remaining ||
      r.issue ||
      r.partial.length ||
      !r.end
    );
    $('scanDetail').replaceChildren(...parts.map((p) => el('div', p)));
  } else {
    $('scanInfo').hidden = true;
    $('report').textContent = '只扫描未归档会话，归档后停止跟进。';
  }
  $('sure').hidden = true;
  render();
}
async function go(s, row) {
  if (document.documentElement.dataset.surface) {
    if (s?.key && row && s.session) {
      try {
        const r = await sourceRequest('open_source', { id:row.id, key:s.key, rev:db.rev });
        if (r?.opened) return;
      } catch {}
    }
    const detail = $('item-' + row.id)?.closest('article')?.querySelector('.detail');
    if (!detail) return;
    detail.querySelector('.lookup')?.remove();
    const lookup = el('div', '', 'lookup');
    lookup.append(el('span', '暂时无法打开，请在' + (s?.device || '本机') + '搜索以下标题。'));
    const title = el('input');
    title.readOnly = true;
    title.value = s?.title || '未命名会话';
    title.setAttribute('aria-label', '原会话标题');
    title.className = 'copyTitle';
    const copy = btn(
      '复制标题',
      async () => {
        title.select();
        try {
          if (navigator.clipboard?.writeText)
            await navigator.clipboard.writeText(title.value);
          else if (!document.execCommand('copy')) throw Error();
          copy.textContent = '已复制';
        } catch {
          title.focus();
          title.select();
          copy.textContent = '请按系统复制键';
        }
      },
      'outline',
    );
    lookup.append(title, copy, btn('收起', () => lookup.remove(), 'quiet'));
    detail.append(lookup);
    title.focus();
    title.select();
    return;
  }
  if (!s?.url) {
    note(
      '没有可用链接，请在 Cindy 搜索「' + (s?.title || '原会话') + '」。',
      true,
    );
    return;
  }
  try {
    const r = await app.openLink({ url: s.url });
    if (r?.isError || r?.ok === false) throw Error();
  } catch {
    note(
      '无法在当前端打开，请在 ' + s.device + ' 查找「' + s.title + '」。',
      true,
    );
  }
}
const glyphs = {
  featured: 'M12 3l2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9Z',
  open: 'M20 12a8 8 0 1 1-4-7 M9 11l3 3 9-10',
  waiting: 'M21 11a9 9 0 1 1-9-9 M12 7v5l3 2 M16 3h5v5',
  watch:
    'M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3z M12 9v5 M12 17h.01',
  ideas:
    'M9 17v-1.5C9 14 5 12 5 8a7 7 0 1 1 14 0c0 4-4 6-4 7.5V17z M10 21h4 M12 17v-6',
  working: 'M2 12h5l3-9 4 18 3-9h5',
  archived: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
  review: 'M4 5h16v14H4z M4 13h5l1 2h4l1-2h5',
  completed: 'M4 12l4 4 10-10 M12 16l2 2 8-9',
  ignored:
    'M2 2l20 20 M6 6C3 8 2 12 2 12s4 7 10 7c2 0 3.5-.6 5-1.4 M10 5.3A9 9 0 0 1 12 5c6 0 10 7 10 7s-.8 1.7-2.3 3.4 M9.8 9.8a3 3 0 0 0 4.4 4.4',
  snoozed: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 7v5l3 2',
  unverified:
    'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M9 9a3 3 0 1 1 4.5 2.6Q12 12 12 14 M12 17h.1',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0 M15.5 15.5L21 21',
  refresh: 'M20 10a8 8 0 1 0-1 6M20 4v6h-6',
  scan: 'M3 8V5a2 2 0 0 1 2-2h3 M16 3h3a2 2 0 0 1 2 2v3 M3 16v3a2 2 0 0 0 2 2h3 M16 21h3a2 2 0 0 0 2-2v-3 M3 12h18',
  monitor: 'M3 4h18v13H3z M8 21h8 M12 17v4',
  right: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  menu: 'M3 6h18M3 12h18M3 18h18',
  close: 'M5 5l14 14M19 5L5 19',
  shield: 'M12 2l8 3v7q0 6-8 10-8-4-8-10V5zM9 12l2 2 4-4',
  sort: 'M7 4v16m-4-4 4 4 4-4 M14 6h8 M14 11h6 M14 16h4',
  info: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M12 11v5 M12 7.5v.2',
  enter: 'M6 18 18 6M7 6h11v11',
  check: 'M4 12l5 5L20 6',
  dots: 'M4 12h.1M12 12h.1M20 12h.1',
  answer:
    'M21 12a9 9 0 1 1-16.6 4.8L3 21l4.2-1.4A9 9 0 0 0 21 12M8 10h8M8 14h5',
  work: 'M8 7V4h8v3 M3 7h18v13H3zM3 12q9 4 18 0 M12 12v3',
  quote: 'M4 6h6v6l-4 6H4l2-6H4z M14 6h6v6l-4 6h-2l2-6h-2z',
};
function svgNode(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}
function glyph(k) {
  const n = svgNode('svg', {
    viewBox: '0 0 24 24',
    class: 'ico',
    'aria-hidden': true,
  });
  n.append(svgNode('path', { d: glyphs[k] || glyphs.review }));
  return n;
}
for (const e of document.querySelectorAll('[data-icon]'))
  e.prepend(glyph(e.dataset.icon));
const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '—');
function arc(total, picked, other) {
  const graph = svgNode('svg', { viewBox: '0 0 280 248', 'aria-hidden': true });
  const n = Math.min(360, total || 0),
    bands = Math.max(1, Math.ceil(n / 100));
  const start = 139,
    span = 262;
  const take = total
    ? Math.max(picked > 0 ? 1 : 0, Math.round((picked * n) / total))
    : 0;
  const next = total ? Math.round((other * n) / total) : 0;
  let j = 0;
  for (let layer = 0; layer < bands; layer++) {
    const per = Math.floor(n / bands) + (layer < n % bands ? 1 : 0);
    const r = 132 - (54 * layer) / bands,
      ri = r - 54 / bands + 4;
    for (let k = 0; k < per; k++, j++) {
      const theta = ((start + (span * (k + 0.5)) / per) * Math.PI) / 180;
      const pt = (d) => [140 + Math.cos(theta) * d, 140 + Math.sin(theta) * d];
      const [x1, y1] = pt(ri),
        [x2, y2] = pt(r);
      const ix =
        (j - Math.floor(Math.ceil(n / bands) / 2) + Math.floor(take / 2) + n) %
        n;
      graph.append(
        svgNode('line', {
          x1,
          y1,
          x2,
          y2,
          stroke:
            ix < take
              ? 'var(--teal)'
              : ix < take + next
                ? 'var(--silver)'
                : 'var(--mark)',
          'stroke-width': Math.min(3.5, r * 0.025 + 0.25),
          'stroke-linecap': 'round',
        }),
      );
    }
  }
  return graph;
}
function overview(active, picks) {
  const rep = db?.report,
    c = rep?.coverage;
  const n = c?.total,
    stats = db?.overview;
  const total = Math.min(n || 0, stats?.active ?? countSessions(active));
  const selected = Math.min(total, stats?.featured ?? picks.length);
  const others = Math.max(0, total - selected);
  $('total').textContent = fmt(n);
  const graph = arc(n, selected, others);
  $('graph').replaceChildren(graph);
  $('miniGraph').replaceChildren(graph.cloneNode(true));
  $('miniTotal').textContent = c ? fmt(n) + ' 个未归档会话' : '尚未扫描';
  $('miniText').textContent = c
    ? '本次分类 ' + fmt(total) + ' 个会话 · 精选 ' + fmt(selected) + ' 个'
    : '扫描后查看精选推荐';
  const stamp = rep?.end
    ? when(rep.end) +
      ' ' +
      new Date(rep.end).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '';
  $('date').textContent = stamp ? '上次扫描 ' + stamp : '尚未扫描';
  $('last').textContent = stamp || '暂无记录';
  $('machines').textContent = rep
    ? rep.online.length + ' 台设备在线'
    : '扫描设备';
  $('when').textContent = rep?.offline?.length
    ? rep.offline.length + ' 台离线'
    : rep?.partial?.length
      ? '部分读取'
      : rep?.failed
        ? '待补查'
        : rep?.end
          ? '扫描完成'
          : '尚未扫描';
  const line = (s, v, cls = '') => {
    const a = el('div', s, cls);
    a.append(el('b', fmt(v)));
    return a;
  };
  $('legend').replaceChildren(
    line('精选推荐', c ? selected : null),
    line('其他分类会话', c ? others : null),
    line('其余未归档会话', c ? n - total : null),
  );
  const meter = el('div', '', 'meter');
  for (const v of [rep?.archived, n]) {
    const i = el('i');
    i.style.flex = String(v || 0);
    meter.append(i);
  }
  $('overviewData').replaceChildren(
    el('div', '会话范围', 'subhead'),
    line('全部会话', rep?.total, 'line main'),
    meter,
    line('已归档', rep?.archived, 'line'),
    line('未归档', n, 'line'),
    el('hr'),
    line('正文分析', c?.analyzed, 'line'),
    line('按状态分类', c?.native, 'line'),
    line('系统过滤', c?.filtered, 'line'),
  );
  for (const [label, v] of [
    ['暂无正文', c?.empty],
    ['已暂缓', c?.paused],
    ['待核实', c?.unknown],
  ])
    if (v) $('overviewData').append(line(label, v, 'line'));
  $('caution').textContent =
    rep &&
    (!rep.end ||
      rep.failed ||
      rep.partial.length ||
      rep.offline.length ||
      c?.unknown)
      ? '部分会话暂未核实，查看扫描详情'
      : '';
  $('caution').hidden = !$('caution').textContent;
}

let expanded,
  latest = false;
function card(x) {
  const a = el('article', '', 'entry'),
    study = x.status === 'ideas',
    isAlarm = x.status === 'watch';
  a.dataset.stage = x.stage;
  const row = btn(
    '',
    () => {
      expanded = expanded === x.id ? null : x.id;
      render();
      document.getElementById('item-' + x.id)?.focus({ preventScroll: true });
    },
    'row',
  );
  row.id = 'item-' + x.id;
  row.setAttribute('aria-expanded', String(expanded === x.id));
  const icon = el('span', '', 'railmark' + (isAlarm ? ' alert' : ''));
  icon.append(
    glyph(x.phase === 'waiting-answer' ? 'answer' : x.duty ? 'work' : x.status),
  );
  const mid = el('span'),
    info = el('span', '', 'info'),
    tail = el('span', '', 'flex tail');
  const reason =
    tab === 'featured' ? db.featured?.find((f) => f.id === x.id)?.reason : '';
  const meta = [
    x.label || types[x.stage] || names[x.status],
    reason || x.project || names[x.status],
  ];
  info.append(el('span', meta[0]));
  if (meta[1] && meta[1] !== meta[0])
    info.append(el('i'), document.createTextNode(meta[1]));
  mid.append(el('span', x.title, 't'), info);
  tail.append(el('time', when(x.at)), glyph('down'));
  row.append(icon, mid, tail);
  a.append(row);
  if (expanded !== x.id) return a;
  a.classList.add('expanded');
  const detail = el('div', '', 'detail');
  detail.append(el('p', x.action));
  if (x.duty && x.duty.quote) {
    const q = el('div', '', 'quote');
    q.append(glyph('quote'), el('span', x.duty.quote));
    detail.append(q);
  }
  const details = el('details', '', 'evidence');
  const summary = el(
    'summary',
    (study
      ? '查看调研问题'
      : x.status === 'completed'
        ? '完成依据'
        : '查看依据') +
      ' · ' +
      x.sources.length +
      ' 条来源',
  );
  summary.prepend(glyph('right'));
  details.append(summary);
  if (!x.duty?.quote || x.duty?.header)
    details.append(
      el(
        'blockquote',
        (x.duty?.header ? x.duty.header + ' / ' : '') +
          (x.contextEvidence || x.quote || ''),
      ),
    );
  if (x.research && !study && !x.duty)
    details.append(el('p', x.research.summary));
  if (x.dutyEnd && !x.resolution)
    details.append(el('blockquote', x.dutyEnd.quote));
  if (!x.duty && x.owner === 'me' && x.commitment?.quote)
    details.append(el('blockquote', x.commitment.quote));
  if (x.why && !x.reason) details.append(el('p', x.why));
  if (x.reason) details.append(el('p', '收进备选的原因 · ' + x.reason));
  if (x.resolution) details.append(el('p', '完成依据 · ' + x.resolution));
  for (const s of x.sources)
    details.append(
      btn(
        s.title + ' · ' + s.device + (s.archived ? ' · 已归档' : ''),
        () => go(s, x),
        'source',
      ),
    );
  const actions = el('div', '', 'buttons');
  if (study && !x.archived && !x.native) {
    actions.append(
      btn('继续调研', () => go(x.sources[0], x), 'primary'),
      btn('转为待办', () => move(x, 'open'), 'link'),
      btn('忽略', () => move(x, 'ignored'), 'quiet'),
    );
    return finish();
  }
  actions.append(
    btn(
      document.documentElement.dataset.surface ? '打开原会话' : '回到会话',
      () => go(x.sources[0], x),
      'link',
    ),
  );
  if (
    x.native ||
    x.status === 'archived' ||
    x.status === 'snoozed' ||
    x.status === 'unverified' ||
    x.archived
  ) {
    return finish();
  }
  if (
    ['review', 'waiting', 'watch', 'ideas', 'unverified', 'snoozed'].includes(
      x.status,
    )
  )
    actions.append(
      btn('加入跟进', () => move(x, 'open')),
      btn('忽略', () => move(x, 'ignored'), 'quiet'),
    );
  else if (x.status === 'open')
    actions.append(
      btn('已完成', () => move(x, 'completed')),
      btn('忽略', () => move(x, 'ignored'), 'quiet'),
    );
  else actions.append(btn('恢复跟进', () => move(x, 'open')));
  return finish();
  function finish() {
    for (const b of actions.children) {
      if (b.textContent.startsWith('回到会话') || b.textContent === '继续调研')
        b.append(glyph('enter'));
      if (b.textContent === '已完成') b.prepend(glyph('check'));
    }
    detail.append(details, actions);
    if (x.sources.some(s => s.key && s.session && !s.archived)) {
      const reply = btn('回复原会话', () => mountReply(x, detail, actions, reply, true), 'link');
      reply.setAttribute('aria-expanded', 'false');
      actions.firstElementChild.after(reply);
      mountReply(x, detail, actions, reply);
    }
    a.append(detail);
    return a;
  }
}
const primaryTabs = ['open', 'waiting', 'watch', 'ideas', 'working'];
function countSessions(items) {
  return new Set(
    items.map((x) => x.sources?.[0]?.key || x.sources?.[0]?.url || x.id),
  ).size;
}
function render() {
  const all = db?.items || [],
    word = $('search').value.trim().toLowerCase(),
    type = $('type').value;
  const byId = new Map(all.map((x) => [x.id, x]));
  const picks = (db?.featured || []).map((f) => byId.get(f.id)).filter(Boolean);

  const active = all.filter((x) => primaryTabs.includes(x.status));
  $('scopeTotals').textContent = db
    ? '五类共 ' +
      countSessions(active) +
      ' 个会话 · ' +
      active.length +
      ' 条事项'
    : '分类按会话计数';
  overview(active, picks);
  for (const b of document.querySelectorAll('[data-tab]')) {
    const t = b.dataset.tab,
      members = all.filter((x) => x.status === t);
    const n =
      t === 'featured'
        ? picks.length
        : primaryTabs.includes(t)
          ? countSessions(members)
          : members.length;
    b.setAttribute('aria-pressed', String(tab === t));
    b.hidden = !n && ['snoozed', 'unverified'].includes(t) && tab !== t;
    const badge = el('span', db ? fmt(n) : '—', 'badge');
    if (t === 'featured') badge.id = 'count';
    b.replaceChildren(glyph(t), el('span', names[t]), badge);
  }
  $('tabs').replaceChildren(
    ...primaryTabs.map((k) => {
      const b = btn(names[k], () => selectTab(k), tab === k ? 'active' : '');
      b.prepend(
        el(
          'span',
          db ? fmt(countSessions(all.filter((x) => x.status === k))) : '—',
        ),
      );
      return b;
    }),
  );
  const members = all.filter((x) => x.status === tab);

  $('title').textContent = names[tab];
  $('headingCount').textContent = db
    ? fmt(tab === 'featured' ? picks.length : members.length)
    : '';
  if (tab === 'featured')
    $('tip').textContent = db
      ? '从 ' +
        fmt(db.overview?.active ?? countSessions(active)) +
        ' 个分类会话中选出，' +
        (latest ? '按最近更新排序' : '按下一步行动排序')
      : '扫描后查看需要跟进的会话';
  else if (primaryTabs.includes(tab))
    $('tip').textContent =
      countSessions(members) + ' 个会话 · ' + members.length + ' 条事项';
  else $('tip').textContent = tips[tab].replace(/。$/, '');
  $('order').lastElementChild.textContent = latest
    ? '时间优先'
    : tab === 'featured'
      ? '推荐顺序'
      : '默认顺序';
  $('type').hidden = tab === 'featured' || tab === 'ideas' || tab === 'working';
  $('search').placeholder =
    tab === 'ideas' ? '搜索调研、想法或原话' : '搜索事项、项目或原话';
  const rows = (tab === 'featured' ? picks : all).filter(
    (x) =>
      (tab === 'featured' || x.status === tab) &&
      (!type || x.stage === type) &&
      (!word ||
        [x.title, x.action, x.project, x.quote]
          .join(' ')
          .toLowerCase()
          .includes(word)),
  );
  if (latest) rows.sort((a, b) => b.at - a.at);
  if (
    expanded === undefined ||
    (expanded !== null && !rows.some((x) => x.id === expanded))
  )
    expanded =
      document.documentElement.dataset.surface === 'panel'
        ? null
        : (rows.find((x) => x.duty && x.status === 'open') || rows[0])?.id;
  if (word || type) $('headingCount').textContent = fmt(rows.length);
  $('order').setAttribute(
    'aria-label',
    latest ? '按默认顺序排列' : '按最近更新排列',
  );
  $('order').setAttribute('aria-pressed', String(latest));
  const writing = document.activeElement?.matches('.replyBox textarea');
  const cursor = writing && [document.activeElement.selectionStart, document.activeElement.selectionEnd];
  const activeRow = writing && document.activeElement.closest('article').querySelector('.row').id;
  $('list').replaceChildren(...rows.slice(0, limit).map(card));
  if (writing) {
    const input = $(activeRow)?.closest('article')?.querySelector('.replyBox textarea');
    input?.focus({preventScroll:true});
    input?.setSelectionRange(...cursor);
  }
  $('more').hidden = rows.length <= limit;
  if (!rows.length) {
    const e = el('div', '', 'empty');
    const [a, b] = !db
      ? ['从上次停下的地方继续', '读取已保存的列表，或点「扫描会话」开始。']
      : word || type
        ? ['没有匹配的记录', '换个关键词或类型试试。']
        : tab === 'featured'
          ? !db.report
            ? ['查看全部未归档会话', '点击「扫描会话」开始分析。']
            : !db.report.allDates
              ? ['首次全量扫描', '请点「扫描会话」更新推荐。']
              : [
                  '暂时没有精选推荐',
                  '可按分类查看其他事项，或在扫描详情中核对覆盖情况。',
                ]
          : tab !== 'open'
            ? ['暂无' + names[tab] + '事项', '可以切换其他分类。']
            : !db.report
              ? ['找回还没做完的事', '选择设备，点「扫描会话」。']
              : db.report.failed ||
                  db.report.remaining ||
                  !db.report.end ||
                  db.report.partial.length ||
                  db.report.offline.length
                ? ['暂时没有待跟进事项', '部分会话未分析，详见扫描详情。']
                : ['暂时没有待跟进事项', '新的对话有进展后，再来扫描。'];
    e.append(el('b', a), el('span', b));
    $('list').append(e);
  }
}
async function call(name, args = {}, label = '正在读取…') {
  if (!ready || busy) return null;
  note(label);
  $('progress').removeAttribute('value');
  block(true);
  try {
    const timeout = name === 'read_board' ? 30000 : 1800000;
    const r = await app.callServerTool(
      { name, arguments: args },
      {
        timeout,
        maxTotalTimeout: timeout,
        signal: controller.signal,
        onprogress: (p) => {
          if (p.total) {
            $('progress').max = p.total;
            $('progress').value = p.progress;
          }
          note(p.message || label);
        },
      },
    );
    if (r.isError)
      throw Error(
        r.content?.find((x) => x.type === 'text')?.text || '操作未完成。',
      );
    update(r.structuredContent);
    note();
    return db;
  } catch (e) {
    note((e.message || '未完成') + ' 请点「读取列表」核对后重试。', true);
    return null;
  } finally {
    block(false);
    if (typeof syncIfNeeded === 'function') queueMicrotask(syncIfNeeded);
  }
}
async function move(row, status) {
  const d = await call(
    'change_item',
    { id: row.id, rev: row.rev, status },
    '正在保存…',
  );
  if (!d) return;
  const after = d.items.find((x) => x.id === row.id);
  if (
    (row.status === 'ideas' && status === 'open') ||
    (status === 'auto' && after?.status === 'ideas')
  ) {
    tab = after?.status || 'open';
    expanded = after?.id;
    $('type').value = '';
    $('search').value = '';
    limit = 15;
    render();
  }
  note(
    status === 'auto' ? '已恢复自动判断' : '已移至「' + names[status] + '」',
  );
  if (after && status !== 'auto') {
    const undo =
      !row.manual && (row.route || row.status === 'ideas')
        ? 'auto'
        : row.status;
    $('status').append(btn('撤销', () => move(after, undo)));
    $('status').scrollIntoView({ block: 'nearest' });
  }
}
$('reload').onclick = () => call('read_board');
$('scan').onclick = () => {
  $('confirm').hidden = false;
  $('start').focus();
  $('confirm').scrollIntoView({ block: 'nearest' });
};
$('cancel').onclick = () => {
  $('confirm').hidden = true;
};
$('start').onclick = async () => {
  $('confirm').hidden = true;
  const d = await call(
    'refresh_board',
    { scope: $('scope').value },
    '正在读取会话，请保持页面打开…',
  );
  if (d) {
    tab = 'featured';
    expanded = undefined;
    latest = false;
    $('search').value = '';
    $('type').value = '';
    render();
  }
};
$('clear').onclick = () => {
  $('sure').hidden = false;
};
$('keep').onclick = () => {
  $('sure').hidden = true;
};
$('erase').onclick = async () => {
  if (!db) return note('请先读取列表。', true);
  $('infoPane').hidden = true;
  await call('clear_board', { confirm: 'CLEAR', rev: db.rev }, '正在清空…');
};
$('more').onclick = () => {
  limit += 15;
  render();
};

function closeSide() {
  $('sidebar').classList.remove('open');
  $('back').classList.remove('show');
}
function selectTab(t) {
  if (busy) return;
  tab = tab === t ? 'featured' : t;
  expanded = undefined;
  latest = false;
  limit = 15;
  $('search').value = '';
  $('type').value = '';
  closeSide();
  render();
  window.scrollTo(0, 0);
}
for (const b of document.querySelectorAll('[data-tab]'))
  b.onclick = () => selectTab(b.dataset.tab);
$('search').oninput = $('type').onchange = () => {
  limit = 15;
  expanded = undefined;
  render();
};
$('menu').onclick = () => {
  $('sidebar').classList.add('open');
  $('back').classList.add('show');
  $('closeSide').focus();
};
$('closeSide').onclick = $('back').onclick = closeSide;
function focusSearch() {
  if (matchMedia('(max-width:760px)').matches)
    document.querySelector('.search').classList.add('shown');
  $('search').focus();
}
$('find').onclick = () => {
  const s = document.querySelector('.search');
  if (!s.classList.contains('shown')) return focusSearch();
  s.classList.remove('shown');
  $('search').value = '';
  render();
};
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing || e.target.closest?.('.replyBox')) return;
  if (e.key === 'Escape' && !$('infoPane').hidden) {
    $('infoPane').hidden = true;
    return;
  }
  if (e.key === 'Escape') {
    closeSide();
    document.querySelector('.search').classList.remove('shown');
    $('search').value = '';
    render();
  }
  if (
    e.key === '/' &&
    !e.ctrlKey &&
    !e.metaKey &&
    document.activeElement !== $('search')
  ) {
    e.preventDefault();
    focusSearch();
  }
});
function showInfo(title, text, privacy = false) {
  closeSide();
  $('modalTitle').textContent = title;
  $('message').textContent = text;
  $('privacyOps').hidden = !privacy;
  $('sure').hidden = true;
  $('infoPane').hidden = false;
  $('infoPane').scrollIntoView({block:'nearest'});
}
$('dismiss').onclick = () => $('infoPane').hidden = true;
$('privacy').onclick = () =>
  showInfo(
    '数据与隐私',
    '仅分析 Cindy 的未归档会话，归档后不再读取正文。扫描会将部分遮蔽的片段交给配置的模型，可能消耗额度。索引、摘要与依据保存在执行电脑。扫描不会修改原会话。点击发送后，输入的消息会交给所选会话处理。恢复归档后请重新扫描。',
    true,
  );
$('devices').onclick = () =>
  showInfo(
    '扫描设备',
    db?.report
      ? [
          '上次在线 · ' + db.report.online.join('、'),
          db.report.offline.length
            ? '离线 · ' + db.report.offline.join('、')
            : '',
          '离线设备保留旧记录，不进入本次推荐。',
        ]
          .filter(Boolean)
          .join('\n')
      : '暂无扫描记录',
  );
$('how').onclick = () =>
  showInfo(
    '会话分布',
    '每个未归档会话只计一次。精选包含在五类中，同一会话可有多条事项。图中青绿色表示精选，浅色刻度表示其他分类会话。超过 360 个会话时按比例显示。扫描概览的归档数量包含全部归档会话，历史事项只保留拾遗记录过的条目。',
  );
$('miniOverview').onclick = () =>
  $('overview').scrollIntoView({ block: 'start' });
$('caution').onclick = () => {
  $('scanInfo').open = true;
  $('scanInfo').scrollIntoView({ block: 'center' });
};
$('order').onclick = () => {
  latest = !latest;
  render();
};
const systemScheme = matchMedia('(prefers-color-scheme: light)');
let hostScheme;
function theme(change) {
  const ctx = app?.getHostContext?.() || {};
  const supplied = change?.theme ?? ctx.theme;
  if (['dark', 'light'].includes(supplied)) hostScheme = supplied;
  else if (change?.theme) hostScheme = undefined;
  const light = hostScheme ? hostScheme === 'light' : systemScheme.matches;
  document.documentElement.classList.toggle('light', light);
  document.documentElement.style.colorScheme = light ? 'light' : 'dark';
  document.documentElement.classList.add('theme-ready');
}
// A slow or unavailable chat bridge must not hide connection errors.
setTimeout(() => {
  if (!document.documentElement.classList.contains('theme-ready')) theme();
}, 600);
systemScheme.addEventListener('change', () => {
  if (!hostScheme) theme();
});
async function connect() {
  $('retry').hidden = true;
  ready = false;
  block(false);
  note('正在连接 Cindy…');
  try {
    controller?.abort();
    if (app) await Promise.resolve(app.close()).catch(() => {});
    const { App } = await import('@modelcontextprotocol/ext-apps');
    controller = new AbortController();
    app = new App({ name: '拾遗', version: '{{VERSION}}' }, {}, { autoResize: true });
    app.onhostcontextchanged = theme;
    app.onteardown = async () => {
      controller.abort();
      return {};
    };
    // Ignore legacy snapshots. Always read current data on connection.
    app.ontoolresult = () => {};
    await app.connect(undefined, { timeout: 10000, maxTotalTimeout: 10000 });
    if (!app.getHostCapabilities()?.serverTools) throw Error();
    ready = true;
    theme();
    block(false);
    if (!busy) await call('read_board');
  } catch {
    theme();
    note('连接失败，请确认执行电脑在线并检查 Cindy 版本。', true);
    $('retry').hidden = false;
  }
}
$('retry').onclick = connect;
render();
connect();
