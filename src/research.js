// Research is a conversation bookmark. It is never an implicit user commitment.
const exploreWords =
  /调研|选型|头脑风暴|脑暴|有(?:什么|啥|哪些)想法|可行性|先讨论|仅讨论|探索一下|技术路线|思路有哪些|有哪些思路|设计思路|产品构思|构想|先不实施|先不开发|先确定方案|对比.{0,20}(?:架构|方案|优劣|优缺点|成本|利弊|差异)|(?:方案|架构).{0,18}(?:对比|比较|怎么选|优劣|可行|优缺点)|(?:有|给|出|查|看|总结|梳理|设计|推荐|提供|研究|评估|聊聊|讨论|分析|完整|最佳|替代|几种|什么|哪些|可选).{0,22}(?:方案|架构设计)|建议如何部署|怎么设计|有哪些替代|怎么选型|如何选型|如何设计|有没有更好的办法|brainstorm|trade[- ]?offs/i;
const decided =
  /不再(?:做|继续|考虑|调研|跟进)|放弃(?:这个|该|此)?(?:想法|项目|方向|方案)|不做了|不用(?:再)?(?:继续|调研|跟进)|取消(?:调研|这个方案|这个项目)|到此为止|已经决定|已定稿|已拍板|确定采用|决定采用|就选|选定了|就用这个|就按.{0,18}(?:做|实施|改|开发|部署|执行)|(?:开始|直接|现在|立即|帮我|去|请)(?:按.{0,12})?(?:落地|实施|开发|部署|安装|改代码|写代码|动手|执行|实现)|(?:已|已经)(?:完成部署|上线|实施完成|部署完成|安装成功|开发完成|完成实施|完成开发)/;
function researchRequest(s) {
  if (
    !s ||
    /^(?:\[UI_ACTION_TRIGGER\]|使用 PR 技能|每天|定时|\/pr\b)|拾遗|会话列表|调研报告发给|查看.{0,10}(?:文档|文件|报告)内容|翻译|不要调研|不需要调研|已确认采用/.test(
      s,
    )
  )
    return false;
  if (
    /(?:版本号|最新版本|几点|当前状态|哪个版本|什么版本|天气|汇率|现价|联系方式)/.test(
      s,
    ) &&
    !/选型|方案|优缺点|对比/.test(s)
  )
    return false;
  if (decided.test(s) && !/先不(?:实施|开发|执行)|只(?:讨论|调研)/.test(s))
    return false;
  return exploreWords.test(s);
}
function researchFinding(m) {
  if (m.role !== 'assistant') return '';
  const parts = m.text
    .replace(/\[([^\]]{1,80})\]\(\[链接\]\)/g, '$1')
    .replace(/[*#\x60]/g, '')
    .split(/(?<=[。！？])| … /);
  const good = parts
    .map((p) => p.trim())
    .filter(
      (p) =>
        p.length >= 10 &&
        !/^(?:我先|我来|我会|接下来我|正在|稍等|我再|我准备|让我|我去|先确定方案|先讨论方案|先不修改|先不动代码|好的，先|收到，先)|已遮蔽|无法读取|未能访问|没有权限|无法访问|没有拿到|请先授权|请先登录|工具调用失败|^\||\|---|^错误|^抱歉/.test(
          p,
        ),
    );
  const line =
    good.find((p) =>
      /建议采用|更适合|推荐使用|更合理|主要差异|主要区别|首选|优先考虑|可选方案|结论是|核心优势|建议优先/.test(
        p,
      ),
    ) ||
    good.find((p) =>
      /建议|结论|适合|优先|相比|优势|优点|缺点|成本|可行|取舍|推荐|更合理|可选|权衡|思路|可以用|分为|优劣|更好|可采用|限制|风险|路线|架构|方案/.test(
        p,
      ),
    ) ||
    good.find((p) => p.length >= 22);
  return line ? line.slice(0, 126) + (line.length > 126 ? '…' : '') : '';
}
function applyResearch(db, doc, since) {
  if (/拾遗|跟进列表|^\[Schedule\]|日报|周报|巡检/.test(doc.title)) return;
  const rows = db.items.filter((r) => r.sources[0]?.key === doc.key);
  const previous = rows.find((r) => r.research);
  if (previous?.manual || previous?.duty) return;
  let question,
    answer,
    summary,
    ending,
    collecting = false;
  for (const m of doc.messages) {
    if (m.at < since) continue;
    if (m.role === 'user' && researchRequest(m.text)) {
      question = m;
      answer = summary = ending = null;
      collecting = true;
      continue;
    }
    if (
      (m.role === 'user' &&
        decided.test(m.text) &&
        !/先不实施|先不开发|是否|要不要|能否|[?？]/.test(m.text)) ||
      (m.role === 'assistant' &&
        /^(?:已经|已)(?:按.{0,12})?(?:上线|部署完成|安装成功|完成实施|完成开发)/.test(
          m.text,
        ))
    ) {
      if (m.role === 'user' && /^(?:另外|顺便|另一个|换个话题)/.test(m.text)) {
        collecting = false;
        continue;
      }
      ending = m;
      question = answer = summary = null;
      continue;
    }
    if (m.role === 'user' && question) {
      collecting =
        /^(?:那|如果|这样|这么|还有|换成|那么|这个|这种|继续|再对比|这两|这几)/.test(
          m.text,
        ) && !/版本号|最新版本|天气|联系方式|现在几点|查一下/.test(m.text);
      continue;
    }
    if (collecting && question && m.role === 'assistant') {
      const finding = researchFinding(m);
      if (finding) {
        answer = m;
        summary = finding;
      }
    }
  }
  if (
    ending &&
    previous &&
    ending.at >= previous.at &&
    !previous.research.closed
  ) {
    previous.research.closed = true;
    previous.resolution = clean(ending.text, 120);
    previous.status = 'completed';
    previous.at = ending.at;
    previous.why = '调研已结束或已进入实施阶段';
    previous.reason = '';
    previous.rev++;
    addSource(previous, toSource(doc, ending));
    return;
  }
  if (!question || !answer || !summary || question.text.includes('[已遮蔽]'))
    return;
  // Never repurpose a manual decision, a duty or an active action as an idea.
  const related = rows.filter(
    (r) =>
      !r.research &&
      (r.sources.some(
        (s) => s.messageId === answer.id || s.messageId === question.id,
      ) ||
        norm(r.title) === norm(doc.title) ||
        /调研|选型|方案|想法|架构|头脑风暴/.test(r.title)),
  );
  if (
    related.some(
      (r) => r.manual || (r.status === 'completed' && r.at >= question.at),
    )
  )
    return;
  if (
    rows.some(
      (r) =>
        !r.research &&
        r.status === 'open' &&
        (r.duty || r.manual || r.route === 'open' || r.route === 'waiting'),
    )
  )
    return;
  let row =
    previous ||
    related.find((r) => r.route === 'ideas') ||
    related.find((r) => r.status === 'review' && !r.duty && !r.dutyEnd);
  if (row?.status === 'completed' && row.at >= question.at) return;
  const label = /头脑风暴|脑暴|想法|构思|构想/.test(question.text)
    ? '头脑风暴'
    : /选型|对比|怎么选|比较|取舍|优缺点/.test(question.text)
      ? '方案对比'
      : '方案调研';
  const data = {
    question: clean(
      question.text.replace(/^\[链接\]\s+/, '') || question.text,
      150,
    ),
    summary,
    label,
    questionId: question.id,
    answerId: answer.id,
  };
  if (!row) {
    row = {
      id: 'sy-' + db.next++,
      rev: 0,
      title: doc.title,
      action: summary,
      quote: data.question,
      role: 'user',
      stage: 'research',
      sources: [],
      project: '',
      ref: '',
      at: answer.at,
    };
    db.items.push(row);
  }
  if (JSON.stringify(row.research) === JSON.stringify(data)) return;
  row.research = data;
  row.at = Math.max(row.at, answer.at);
  row.status = 'open';
  row.resolution = '';
  row.reason = '';
  row.rev++;
  addSource(row, toSource(doc, answer));
}
