// Only user statements can assign a commitment to the user. Context from
// other turns requires overlap with the original subject.
function commitments(doc, row) {
  const src = row.sources[0];
  let match;
  for (const m of doc.messages) {
    if (
      m.role !== 'user' ||
      m.at > src.at ||
      /^\[UI_ACTION_TRIGGER\]|^使用 PR 技能|^每天.*(?:统计|执行)/.test(m.text)
    )
      continue;
    const phrase = m.text.match(
      /(?:我(?:来|负责|会|要亲自)|等我|由我|请提醒我|记得提醒我|我这边)(?:[^。！？?]{0,35})(?:核对|核实|验收|回复|判断|确认|决定|检查|测试|验证|处理|拍板|审批|提供|跟进|补充|复查|联系)[^。！？?]{0,22}/,
    );
    if (
      !phrase ||
      /帮我来|如果我|假如我|等我有空|我来问|不用提醒|先不提醒/.test(m.text)
    )
      continue;
    if (
      /等我确认/.test(phrase[0]) &&
      doc.messages.some(
        (next) =>
          next.role === 'user' &&
          next.at > m.at &&
          next.at <= src.at &&
          /^(?:确认提交|确认发送|确认执行|确认创建|已确认|同意提交|可以提交)/.test(
            next.text,
          ),
      )
    )
      continue;
    const topic = row.title + row.quote + row.action;
    const tokens = m.text.match(/[a-zA-Z][\w-]{2,}|[\u4e00-\u9fff]{2,}/g) || [];
    const overlap = tokens.some(
      (t) =>
        t.length > 1 &&
        ([...t].some(
          (_, i) => i >= 2 && topic.includes(t.slice(i - 2, i + 1)),
        ) ||
          (/^[A-Za-z]/.test(t) &&
            topic.toLowerCase().includes(t.toLowerCase()))),
    );
    if (m.id === src.messageId || overlap)
      match = { quote: phrase[0], id: m.id };
  }
  return match;
}
function classify(row) {
  const q = row.quote || '',
    t = row.title || '',
    old = focusDecision(row);
  const user = row.role === 'user',
    text = t + ' ' + q;
  const category = (route, owner, why) => ({ route, owner, why });
  if (/拾遗.{0,15}(?:扫描|实测|跟进列表|插件)|与档案内同项/.test(text))
    return category('review', 'unknown', '工具输出或重复记录');
  if (!user && assignmentNoise(q))
    return category(
      'review',
      'unknown',
      '查询范围或计划不能证明你有未完成的工作',
    );
  if (row.dutyEnd)
    return category('review', 'other', '原分工已取消或转交，停止提醒');
  if (row.duty)
    return category(
      'open',
      'me',
      '原会话明确了你的分工，并记录了尚未完成的工作。',
    );
  if (
    user &&
    /我负责|我主办/.test(q) &&
    /哪些|哪几|是否|[?？]|我负责的(?:人|部门|同事|团队)|不是我负责|不再由我负责|如果|假如|建议/.test(
      q,
    )
  )
    return category('review', 'unknown', '没有确认当前分工');
  if (row.research)
    return category(
      'ideas',
      'none',
      '原会话讨论过方案或想法，尚未确认是否实施。',
    );
  // A promise to check a report does not adopt the assistant's recommendations.
  if (
    !user &&
    /建议|仅供参考|可以考虑|如果|如有需要|假如|自动核验|无需你|后台继续跟进/.test(
      q,
    )
  )
    return category(
      'review',
      'unknown',
      '这是建议、条件或已有跟进安排，没有明确的个人责任',
    );
  if (row.commitment)
    return category('open', 'me', '你在原会话中明确接下了这一步');
  if (
    user &&
    researchRequest(q) &&
    /头脑风暴|有啥想法|先讨论|仅讨论|探索一下|先不实施|调研一下|可行性/.test(q)
  )
    return category('ideas', 'none', '讨论或探索，没有执行承诺');
  if (
    !user &&
    /(?:等你|待你|需要你|请你|由你)(?:来|本人|先)?(?:确认|验收|拍板|批准|提供|决定|选择|回复|测试|授权)/.test(
      q,
    ) &&
    !old
  )
    return category('open', 'me', '原文明确需要你的操作');
  if (
    /已(?:经)?(?:恢复|重连成功)|重连成功|无需追加|无需操作|若.{0,20}没有|如果|建议|可选|会自动|等待管理员|后台.{0,10}跟进|自动核验|指定会话正在/.test(
      q,
    )
  )
    return category('review', 'unknown', old || '没有独立的个人行动');
  if (
    !old &&
    /(?:异常|仅剩|只剩|减少|仍待核实|待核对|未补齐|失败页|未确认|待补齐|未升级|回退风险|失败|告警)/.test(
      text,
    ) &&
    !user
  )
    return category('watch', 'monitor', '存在需观察的变化，尚未明确由你处理');
  if (
    /等(?:待)?(?:同事|项目组|对方|客户|他人|供应商|负责人|团队).{0,24}(?:反馈|答复|回复|确认|测试|验证|审批|处理)/.test(
      q,
    ) &&
    !/如果|建议|无需|不用/.test(q)
  )
    return category('waiting', 'other', '已有明确的外部依赖');
  if (!old && row.stage === 'verify' && /验证|验收|测试|复测|实测/.test(q))
    return category('watch', 'unknown', '验收尚未确认，执行人未明确');
  if (!old && user && /提醒我|我来|等我|我负责|我会|我答应/.test(q))
    return category('open', 'me', '用户明确委托提醒或承诺行动');
  if (!old && /待转派|待关单/.test(q))
    return category('watch', 'unknown', '仍需交接或关单，责任人尚未核实');
  if (!old && /请在后台|需要你|请发我/.test(q))
    return category('review', 'unknown', '操作建议尚未确认由你负责');
  if (!old) return category('watch', 'unknown', '仍有未决问题，缺少责任归属');
  return category('review', 'unknown', old);
}
