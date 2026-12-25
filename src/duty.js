// Match the participant from the speaker's perspective. A query, a possible
// assignment, or a list of people involved does not establish ownership.
const dutyPending =
  /待(?:确认|认领|提交|交付|处理|补充|填写|回填|验收|审批|完成|整改|核实|核对|执行|跟进)|(?:尚未|还未|未|还没|仍需|还需|需要)(?:完成|填写|填报|提交|补齐|补充|回填|交付|处理|确认|验收|审批|核实|核对|整改|提供|准备|执行|跟进)|仍为空|未填(?:写)?/;
const dutyUncertain =
  /建议|假设|已遮蔽|假定|待指派|未确定|不归|不由|已不|不属于|仅供参考|尚不|待定|原负责人|原主办人|拟指派|能否|可否|是否应|能不能|请你负责|请你主办|让你负责|让你主办|愿意|若由|若你|若我|请列出|列出我|查看我|查一下|有没有|举例|示例|比如|例如|如果|一旦|假如|可能|拟由|可以由|考虑|要不要|是不是|是否|哪些|哪几|谁来|看看|查下|看下|帮我查|请查|曾经|之前|原来|原本|原由|过去|上次|此前|计划由|不确定|暂定|应该由|无需|不用|不必|不再|并非|不是|并未|尚未分配|尚未指派|未分配|未指派|并不|[?？]|吗[。！ ]*$/;
function assignmentNoise(s) {
  return /(?:查询条件|筛选条件|查的是|筛选的是|过滤条件|负责或报告|负责或创建|未完成或近|不限负责人)|(?:我会|我先|准备|打算|接下来|稍后|计划|将会|将要).{0,65}(?:指派|分配|交由|分派)给?[你您]/.test(
    s,
  );
}
function dutyOwner(role, s) {
  const who = role === 'user' ? '我' : '[你您]';
  return new RegExp(
    '(?:' +
      who +
      '(?:本人)?(?:是(?:该项|本项|这项工作|该任务|该工单)?(?:的)?(?:主办人|负责人|责任人|经办人|执行人)|主办(?!、|和)|主责|牵头|负责(?!人)|经办|承办)|(?:主办人?|主责人?|负责人|责任人|经办人|执行人|承办人|指派给|分配给|交由|分派给|owner)\\s*(?:是|为|[:：])?\\s*' +
      who +
      '(?!的|们|方|所在|同事|团队|部门|司))',
    'i',
  ).exec(s);
}
// Only unambiguous table headers establish the meaning of a short cell like “我”.
function dutyTable(lines, role) {
  const entries = new Map();
  const cells = (s) =>
    s
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((v) => v.trim());
  for (let i = 0; i + 1 < lines.length; i++) {
    if (
      !lines[i].includes('|') ||
      !lines[i + 1].includes('|') ||
      !cells(lines[i + 1]).every((v) => /^:?-{2,}:?$/.test(v))
    )
      continue;
    const head = cells(lines[i]);
    const who = head.findIndex((v) =>
      /^(?:主办人?|负责人|责任人|经办人|执行人|承办人|主责人?|owner)$/i.test(v),
    );
    const state = head.findIndex((v) =>
      /^(?:(?:认领|任务|处理|当前|工单|完成)?状态|进度)$/.test(v),
    );
    const subject = head.findIndex((v) =>
      /^(?:任务|任务名称|标题|事项|工作内容|工单号?|数据项|数据内容|交付物|项目)$/.test(
        v,
      ),
    );
    if (who < 0 || state < 0 || subject < 0) continue;
    const uncertain =
      dutyUncertain.test(lines[i - 1] || '') ||
      /拟议|草案|模拟|计划分工|样例/.test(lines[i - 1] || '');
    for (let j = i + 2; j < lines.length && lines[j].includes('|'); j++) {
      const row = cells(lines[j]);
      entries.set(j, null);
      if (
        uncertain ||
        row.length !== head.length ||
        !row[subject] ||
        !(role === 'user' ? /^我(?:本人)?$/ : /^(?:你|您)(?:本人)?$/).test(
          row[who],
        )
      )
        continue;
      entries.set(j, {
        subject: row[subject].slice(0, 32),
        state: row[state],
        header: lines[i],
      });
    }
  }
  return entries;
}
function dutyLines(content, m) {
  // Keep boundaries for rows and paragraphs before excerpt() drops the middle.
  const raw = messageText(content)
    .slice(0, 100000)
    .replace(
      /-----BEGIN[^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END[^\n]*PRIVATE KEY-----|$)/gi,
      '[已遮蔽]',
    );
  const out = [],
    lines = raw
      .replace(/[*#]+/g, '')
      .split(/(?<=[。！？?；;])|\n/)
      .map((s) => clean(s, 450))
      .filter(Boolean);
  const table = dutyTable(lines, m.role);
  const project = clean(
    raw.match(/\[([^\]\n]{2,44})(?:分工表|任务表|责任清单)\]\(/)?.[1] || '',
    40,
  );
  const helpers =
    m.role === 'assistant' ? [...raw.matchAll(/你协办的\s*(\d+)\s*项/g)] : [];
  for (let i = 0; i < lines.length; i++) {
    let s = lines[i];
    const cell = table.get(i);
    if (cell === null || /已遮蔽/.test(s) || assignmentNoise(s)) continue;
    if (
      cell &&
      !dutyUncertain.test(s) &&
      !/已完成|已交付|已取消|已转交|已办结|已关闭|已确认|已解决|无需|没有未|等待/.test(
        cell.state,
      )
    ) {
      const pending = cell.state.match(dutyPending)?.[0];
      if (pending)
        out.push({
          quote: s.slice(0, 200),
          header: cell.header,
          project,
          subject: cell.subject,
          pending,
          ticket: cell.subject.match(/\b[A-Z][A-Z\d]{1,10}-\d+\b/)?.[0] || '',
          role: m.role,
          at: m.at,
          id: m.id,
        });
      continue;
    }
    if (
      dutyUncertain.test(s) ||
      /[「“"『].*(你|您|我).*(负责|主办)|(?:你|我)负责的(?:人|团队|部门|同事)|(?:你|我)主办的(?:活动|会议)已结束/.test(
        s,
      )
    )
      continue;
    const owner = dutyOwner(m.role, s);
    const closed =
      /(?:已(?:经)?(?:全部|都|均)?(?:完成|提交|填完|填好|回填|交付|办结|关闭|取消|转交|转派|移交)|已改由|改由.+(?:负责|主办)|已确认完毕|已全部确认)/.test(
        s,
      );
    if (!owner && !closed) continue;
    if (
      owner &&
      !dutyPending.test(s) &&
      /^(?:(?:当前|认领|处理|任务)?状态\s*[:：]|(?:均|全部|目前|仍)?(?:待确认|尚未填写|尚未提交))/.test(
        lines[i + 1] || '',
      ) &&
      !dutyUncertain.test(lines[i + 1])
    )
      s += ' ' + lines[i + 1];
    const pending = dutyPending.exec(s);
    const ids = [...new Set(s.match(/\b[A-Z][A-Z\d]{1,10}-\d+\b/g) || [])];
    if (ids.length > 1) continue;
    const ticket = ids[0] || '';
    const count =
      s.match(/(?:主办|牵头|负责|承办|经办|主责)(?:的)?\s*(\d+)\s*项/)?.[1] ||
      '';
    if (
      closed &&
      !pending &&
      !/初稿|草稿|查询|整理|分析|建议|清单生成|报告生成|部分|其中|仅|预计|已(?:完成|提交|交付|回填|填完)\s*\d+\s*项|尚有|还剩|剩余|其余|其他任务|另外|准备|即将|计划|尚未|没有|还没/.test(
        s,
      ) &&
      (owner || cell || ticket || /^(?:这|该)(?:些|项|批|个|份)/.test(s))
    ) {
      out.push({
        closed: true,
        quote: s.slice(0, 150),
        ticket,
        count,
        at: m.at,
        id: m.id,
      });
      continue;
    }
    if (
      !owner ||
      !pending ||
      closed ||
      count === '0' ||
      /协办|协助|参与人|抄送|旁听|配合|等待|待对方|待他人|他人|同事|其他人|待管理员|他负责|她负责|由.{1,12}(?:团队|部门)负责|还没到|无需|未必|不需要|没有待|没有未|已确认|已办结|已解决|已撤销/.test(
        s,
      )
    )
      continue;
    const between = s.slice(
      Math.min(owner.index, pending.index),
      Math.max(owner.index, pending.index),
    );
    if (
      between.length > 70 ||
      /(?:另|其他|但|而|对方|客户|供应商|管理员|还有|其余|另外|已完成|已提交)|[，,][^，,]{1,15}(?:负责|主办|经办|审批|的任务)|(?:负责人|主办人|责任人|执行人)[:：].+[,，|].+(?:负责人|主办人|责任人)/.test(
        between,
      )
    )
      continue;
    const quote = s
      .slice(
        Math.max(0, Math.min(owner.index, pending.index) - 35),
        pending.index + pending[0].length + 45 > owner.index + owner[0].length
          ? pending.index + pending[0].length + 45
          : owner.index + owner[0].length + 15,
      )
      .replace(/[，,](?:主要|具体|例如|包括|如下).*$/, '')
      .replace(/[，。；,;]+$/, '');
    const subject = s
      .slice(
        owner.index + owner[0].length,
        pending.index > owner.index ? pending.index : undefined,
      )
      .replace(
        /^[的：: ]+|(?:当前|状态|目前|仍然|仍|均|全部|还|[，,：: |。])+$/g,
        '',
      )
      .trim();
    out.push({
      quote,
      project,
      ticket,
      count,
      helpers: count && helpers.length === 1 ? helpers[0][1] : '',
      pending: pending[0],
      subject: /^\d+\s*项$/.test(subject) ? '' : subject.slice(0, 32),
      role: m.role,
      at: m.at,
      id: m.id,
    });
  }
  return out.map((v, order) => ({ ...v, order }));
}
function dutyMatches(d, row) {
  if (row.duty) return row.duty.key === d.key;
  const text = norm([row.title, row.project, row.quote, row.action].join(' '));
  if (d.ticket)
    return (
      (row.ticket === d.ticket ||
        row.ref === d.ticket.toLowerCase() ||
        refs([row.quote, row.title].join(' ')).includes(
          d.ticket.toLowerCase(),
        )) &&
      !/部署|发版|上线|联调/.test(row.title)
    );
  const a = norm(row.quote),
    b = norm(d.quote);
  if (a.length >= 5 && (a.includes(b) || b.includes(a))) return true;
  if (
    d.subject &&
    norm(d.subject).length >= 3 &&
    text.includes(norm(d.subject))
  )
    return true;
  return !!(
    d.project &&
    norm(d.project).length >= 4 &&
    !d.subject &&
    text.includes(norm(d.project)) &&
    /准备|收集|梳理|整理|确认|回填|填写|补充|核实|提交/.test(row.title)
  );
}
function dutyPresentation(d, doc) {
  const scope = d.count
    ? d.count + ' 项主办工作'
    : d.subject || '本人负责的工作';
  const task = d.ticket || d.project || (d.subject ? '' : doc.title);
  const verb = /填|为空/.test(d.pending)
    ? '补填'
    : /提交/.test(d.pending)
      ? '提交'
      : /确认|认领/.test(d.pending)
        ? '确认'
        : /交付/.test(d.pending)
          ? '交付'
          : '处理';
  const field = d.quote.match(
    /(?:未填(?:写)?|需填写|待填写)([^，。；,：:| ]{2,18})/,
  )?.[1];
  return {
    title: clean(
      (task ? task + ' · ' : '') +
        (d.count ? scope : d.subject || '本人负责的工作') +
        '（' +
        d.pending +
        '）',
      80,
    ),
    action:
      verb +
      (d.count ? '你主办的 ' + d.count + ' 项' : scope) +
      (field ? (d.count ? '' : '的') + field : '') +
      '。' +
      (d.helpers ? '另有 ' + d.helpers + ' 项协办，仅作参考。' : ''),
    label: '工作分工',
  };
}
function applyDuties(db, doc, since) {
  if (/拾遗|跟进列表/.test(doc.title)) return;
  const byKey = new Map(),
    endings = [];
  for (const m of doc.messages)
    for (const d of m.assignments || []) {
      if (d.at < since) continue;
      if (d.closed) {
        endings.push(d);
        continue;
      }
      const key =
        d.ticket ||
        norm([d.project, d.subject || (!d.project ? d.quote : '')].join(' '));
      byKey.set(key, { ...d, key });
    }
  const rows = () => db.items.filter((x) => x.sources[0]?.key === doc.key);
  for (const x of rows()) {
    if (
      !x.manual &&
      x.duty &&
      assignmentNoise(x.duty.quote) &&
      ['open', 'review'].includes(x.status)
    ) {
      // Repair old automatic matches without modifying any manual choice.
      if (x.quote === x.duty.quote) {
        x.title = doc.title;
        x.action = '原文只说明查询范围或计划，尚未证实具体的未结分工。';
      }
      delete x.duty;
      delete x.dutyView;
      x.rev++;
    }
    if (x.duty && !byKey.has(x.duty.key)) byKey.set(x.duty.key, x.duty);
  }
  for (const d of byKey.values()) {
    const matches = rows().filter((x) => dutyMatches(d, x));
    const row =
      matches.find((x) => x.manual || x.duty?.key === d.key) || matches[0];
    if (row?.manual || row?.status === 'ignored') continue;
    const end = endings
      .filter(
        (e) =>
          (e.at > d.at ||
            (e.at === d.at && e.id === d.id && e.order > d.order)) &&
          (e.ticket || d.ticket
            ? !!d.ticket && d.ticket === e.ticket
            : (d.subject && e.quote.includes(d.subject)) ||
              (byKey.size === 1 &&
                ((d.count && d.count === e.count) ||
                  (/^(?:这|该)(?:些|项|批|个|份)(?:工作|任务|分工|数据|事项|表格|工单|资料)?(?:都|全部|均)?已/.test(
                    e.quote,
                  ) &&
                    (!d.count || /全部|均|都/.test(e.quote)))))),
      )
      .at(-1);
    if (end) {
      if (row?.dutyEnd?.at >= end.at) continue;
      if (row && ['review', 'open'].includes(row.status)) {
        const transfer = /取消|转交|转派|移交|改由/.test(end.quote);
        row.dutyEnd = end;
        const endMsg = doc.messages.find((m) => m.id === end.id);
        if (endMsg) addSource(row, toSource(doc, endMsg));
        row.at = end.at;
        row.rev++;
        if (!transfer) {
          row.status = 'completed';
          row.resolution = end.quote;
          row.reason = '';
          row.closureKind = 'duty';
        }
      }
      continue;
    }
    if (
      (row?.status === 'completed' && row.at >= d.at) ||
      row?.dutyEnd?.at >= d.at
    )
      continue;
    const msg = doc.messages.find((m) => m.id === d.id);
    if (!msg) continue;
    const display = dutyPresentation(d, doc);
    const target = row || {
      id: 'sy-' + db.next++,
      status: 'open',
      stage: 'advance',
      project: d.project,
      ref: d.ticket.toLowerCase(),
      ticket: d.ticket,
      title: display.title,
      action: display.action,
      quote: d.quote,
      role: d.role,
      at: d.at,
      sources: [toSource(doc, msg)],
      rev: 0,
    };
    if (!row) db.items.push(target);
    if (JSON.stringify(target.duty) !== JSON.stringify(d)) {
      target.duty = d;
      target.dutyView = display;
      target.rev++;
      delete target.dutyEnd;
      if (target.status === 'completed') {
        target.status = 'open';
        target.resolution = '';
        target.closureKind = '';
      }
      target.at = Math.max(target.at, d.at);
      if (!target.sources.some((s) => s.messageId === msg.id))
        addSource(target, toSource(doc, msg));
    }
  }
}
