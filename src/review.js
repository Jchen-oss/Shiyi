// The review pass is deterministic. An absent personal obligation is not
// completion. Keep those rows reversible, independently of user choices.
const REVIEW_VERSION = 7;
function focusDecision(row) {
  const q = row.quote || '',
    t = row.title || '',
    both = t + ' ' + q,
    kind = row.role;
  if (
    /(拾遗|跟进列表).{0,20}(扫描|实测|识别|插件|结果)/.test(both) ||
    /与档案内同项|^略$/.test(t)
  )
    return '扫描回顾或重复说明';
  if (row.explicitCheck) return '';
  if (
    /如果|假如|一旦|若(?:有|无|需|未|今天)|可选|可以考虑|建议|要不要|我认为|你回复.{0,6}开始|等你说|如需|可以直接回复/.test(
      q,
    )
  )
    return '条件尚未触发，或只是可选建议';
  if (
    /(?:后台|自动化).{0,10}跟进|自动核验|无需(?:你|再次|人工)|不需要你操作|无需追加|自动合入|等待仓库|等待管理员|管理员决策|已经由|指定会话正在/.test(
      q,
    )
  )
    return '已有流程在跟进，暂未要求你介入';
  if (
    /(?:已|成功|完成).{0,5}重连|重连成功|已恢复正常|已回传|回传给原任务|已有重试成功/.test(
      q,
    ) &&
    !/仍待|仍需/.test(q)
  )
    return '已有恢复或转交记录';
  if (
    /先不(?:做|改|实施|部署)|以后再说|先放着|暂不/.test(q) &&
    !/(等我|等你|待我|提醒)/.test(q)
  )
    return '暂缓事项没有明确的下一步';
  if (
    /等(?:我|你|您|用户)(?:来|本人)?(?:确认|决定|拍板|批准|回复|授权|验收|提供)|(?:需要|需|请)(?:你|您|用户|我)(?:本人)?(?:先|在|来|手动|确认|决定|选择|批准|审批|提供|补充|拍板|回复|授权|登录|操作|上传)|请(?:给我|发我|提供|上传|补充|在后台看一下)|待(?:我|你|用户)(?:确认|处理|批准)/.test(
      q,
    )
  )
    return '';
  if (
    /待(?:测试)?验证|等待(?:修复版本)?(?:真机)?(?:验收|实测|测试|验证)|(?:发版|发布|上线|合入)前.{0,10}(?:仍需|必须|还需)|(?:仍需|仍待|尚待).{0,6}(?:核实|核验|补齐|验收)|尚未完成.{0,6}验收|待转派.{0,12}关单/.test(
      q,
    )
  )
    return '';
  if (
    /(?:仅剩|只剩|骤降|突降|降到|减少|骤增).{0,8}\d+\s*(?:台|人|个|%)|\d+\s*→\s*\d+/.test(
      q,
    ) &&
    /确认|核对|核实|异常/.test(t)
  )
    return '';
  if (
    kind === 'user' &&
    /(?:提醒我|我(?:会|要|来|负责|答应)|记得|别忘了|等.{1,8}反馈|下周|明天|到时|之后再|待跟进|跟我确认)/.test(
      q,
    )
  )
    return '';
  if (
    /(?:被阻塞|无法继续|缺少权限|等待授权|仍未解决|等待你的|需手动审批)/.test(q)
  )
    return '';
  return '未找到需要你亲自处理的明确依据';
}
function projectKey(dir) {
  const name =
    String(dir || '')
      .split('/.cindy-worktrees/')[0]
      .split('/')
      .filter(Boolean)
      .pop() || '';
  return /^(?:[0-9a-f-]{30,}|workspace|p|dialogues|workspaces|src)$/i.test(name)
    ? ''
    : clean(name, 70).toLowerCase();
}
function prNumbers(s) {
  return [
    ...new Set(
      [...s.matchAll(/(?:\bPR\s*#?\s*|#)(\d{1,8})(?!\d)/gi)].map((m) => m[1]),
    ),
  ];
}
function repositoryLinks(raw) {
  const out = {};
  for (const x of raw.matchAll(
    /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\b/gi,
  )) {
    const repo = x[1].toLowerCase();
    out[x[2]] = out[x[2]] && out[x[2]] !== repo ? '?' : repo;
  }
  return out;
}
function contextFor(row, doc) {
  const src = row.sources[0],
    msg = doc.messages.find((m) => m.id === src.messageId);
  if (!msg) return;
  row.role = msg.role;
  row.commitment = commitments(doc, row);
  // A confirmed change followed by an explicit request to check it is
  // actionable even if another sentence describes a hypothetical outcome.
  const pos = msg.text.indexOf(row.quote);
  const nearby =
    pos < 0 ? '' : msg.text.slice(pos, pos + row.quote.length + 100);
  row.explicitCheck =
    /(只剩|降到|骤降|变为|减少).{0,8}\d+/.test(row.quote) &&
    /(前先确认|请核对|需要你核实|先核对)/.test(nearby) &&
    /核实|确认|核对/.test(row.title);
  if (row.explicitCheck) row.contextEvidence = nearby.slice(0, 160);

  const direct = prNumbers([row.ref, row.title, row.quote].join(' '));
  const fallback = prNumbers(doc.title + ' ' + msg.text);
  const nums = direct.length ? direct : fallback;
  if (nums.length === 1) {
    row.pr = nums[0];
    row.repo = msg.links?.[row.pr] || '';
    row.workspace = doc.projectKey || '';
  }
  const tickets =
    (row.title + ' ' + row.quote + ' ' + doc.title).match(
      /\b[A-Z][A-Z\d]{1,10}-\d+\b/g,
    ) || [];
  if (new Set(tickets).size === 1) row.ticket = tickets[0];
}
// Facts have source, timestamp and an explicit object. No inference from a
// missing session, elapsed time, similar title alone or a model's score.
function collectFacts(db, doc) {
  db.signals ??= [];
  for (const msg of doc.messages) {
    if (msg.role !== 'assistant' || !msg.at) continue;
    const source = toSource(doc, msg);
    function remember(kind, object, quote, extra = {}) {
      const found = {
        kind,
        object,
        quote: clean(quote, 165),
        at: msg.at,
        source,
        ...extra,
      };
      const existing = db.signals.findIndex(
        (f) =>
          f.kind === kind &&
          f.object === object &&
          f.repo === found.repo &&
          f.workspace === found.workspace,
      );
      if (existing === -1) db.signals.push(found);
      else if (db.signals[existing].at < found.at) db.signals[existing] = found;
    }
    const text = msg.text.replace(/[*_`]/g, '').replace(/\[链接\]/g, '');
    for (const piece of text.split(/[。！？!?；;\n]/)) {
      const s = piece.trim().replace(/(合并|合入)(?:，|,).+$/, '$1');
      if (!s) continue;
      if (
        /若|如果|是否|可能|预计|准备|计划|尚未|并非|没有|尚无|不代表|未必|不确定|不是|并未|并不|否认|例[如子]|假设|一旦|未(?:被|能|成功)?(?:合并|合入|关闭|解决)|仍待|等待合并|待合入|不要|未完成|还没|合并后再|会自动|将自动|即可合并/.test(
          s,
        )
      )
        continue;
      const ids = prNumbers(s);
      const question = /[?？]/.test(
        text[text.indexOf(piece) + piece.length] || '',
      );
      if (question) continue;
      if (
        ids.length === 1 &&
        /(?:#|PR\s*#?)\s*\d+[^，,。]{0,40}(?:已(?:经|成功|在 GitHub |被|正式|顺利|自动|完成|\s)*合(?:并|入)|合并成功|\bmerged\b)|(?:已合并|已合入|合并成功).{0,15}(?:PR\s*)?#\d+/i.test(
          s,
        )
      ) {
        const id = ids[0],
          repo = msg.links?.[id] || '';
        if (repo !== '?' && (doc.projectKey || repo))
          remember('merge', id, s, { workspace: doc.projectKey || '', repo });
      }
      const tickets = s.match(/\b[A-Z][A-Z\d]{1,10}-\d+\b/g) || [];
      if (
        tickets.length === 1 &&
        /(已关闭|已关单|已结单|已转为.{0,4}完成|状态.{0,5}已完成)/.test(s)
      )
        remember('ticket', tickets[0], s);
    }
    const title = doc.title.replace(/^\[Schedule\]\s*/i, '').trim();
    if (
      /日报|周报|巡检报告/.test(title) &&
      /日报|周报|巡检报告/.test(text) &&
      /(?:\d{1,2}[-月/]\d{1,2}|\d{1,2}:\d{2})/.test(text) &&
      /(?:\d+\s*(?:%|台|项|人|次)|已生成|已发送|已追加)/.test(text) &&
      !/无法生成|未生成|采集失败|示例|稍后生成|计划生成/.test(text)
    )
      remember('report', title, text.slice(0, 100));
  }
}
function proven(row, f) {
  if (f.at <= row.at) return false;
  const goal = row.title + ' ' + row.action;
  if (f.kind === 'merge') {
    if (
      row.pr !== f.object ||
      row.stage === 'verify' ||
      /验收|实测|上线|发布|部署|联调|交付|安装|复测|拨入|发版/.test(goal)
    )
      return false;
    if (
      !/合并|合入|等待.{0,8}(?:批准|审批|评审|审核)|待.{0,8}(?:批准|终审|合并)/.test(
        goal,
      )
    )
      return false;
    if (row.repo && f.repo) return row.repo !== '?' && row.repo === f.repo;
    return !!row.workspace && row.workspace === f.workspace && row.repo !== '?';
  }
  if (f.kind === 'ticket')
    return (
      row.ticket === f.object &&
      (/关单|关闭工单|结单/.test(goal) ||
        (row.duty?.ticket === f.object &&
          /待处理|待认领|未完成/.test(row.duty.pending) &&
          !/验收|核实|验证|提交|交付|部署/.test(goal)))
    );
  if (f.kind === 'report')
    return (
      f.object.length >= 5 &&
      norm(goal).includes(norm(f.object)) &&
      /首(?:次|轮)|第一(?:次|轮)/.test(goal) &&
      /运行|生成|执行|出结果/.test(goal) &&
      !/核对数据|准确性|异常|分组范围/.test(goal)
    );
  return false;
}
function reconcile(db) {
  const signals = db.signals || [];
  for (const row of db.items) {
    const state = db.live?.[row.sources[0]?.key];
    if (
      (state?.archived ?? row.sources[0]?.archived) ||
      state?.snoozed ||
      state?.card ||
      state?.phase === 'unknown'
    )
      continue;
    if (row.manual || !['open', 'review'].includes(row.status)) continue;
    const proof =
      row.research && !row.duty
        ? null
        : signals.filter((f) => proven(row, f)).sort((a, b) => b.at - a.at)[0];
    const result = proof ? {} : classify(row);
    if (row.route !== result.route || row.owner !== result.owner) row.rev++;
    Object.assign(row, {
      route: result.route,
      owner: result.owner,
      why: result.why,
    });
    const reason = result.route === 'review' ? result.why : '';
    const status = proof ? 'completed' : reason ? 'review' : 'open';
    if (row.status !== status || row.reason !== reason) row.rev++;
    row.status = status;
    row.reason = reason;
    if (proof) {
      row.resolution = proof.quote;
      row.at = proof.at;
      row.closureKind = proof.kind;
      addSource(row, proof.source);
    }
  }
}
