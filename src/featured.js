// The five lists remain complete. Only the home projection is ranked and capped.
function recommendation(x, now) {
  const age = Math.max(0, Math.floor((now - x.at) / DAY));
  const candidate = (score, reason) => ({
    id: x.id,
    score,
    reason,
    at: x.at,
    key: x.sources[0].key,
  });
  if (x.status === 'open') {
    if (x.native)
      return candidate(
        120,
        x.phase === 'waiting-permission'
          ? '等待你的授权才能继续'
          : '有个问题等你回答',
      );
    if (x.manual) return candidate(115, '你主动加入的待办');
    if (x.duty) return candidate(110, '明确由你负责，仍有工作未完成');
    if (x.commitment) return candidate(105, '你在原会话中接下了这一步');
    if (x.owner === 'me') return candidate(100, '原会话明确需要你操作');
  }
  if (x.status === 'watch') {
    if (x.native && age <= 14) return candidate(90, 'Cindy 执行中断，需要检查');
    if (
      age <= 14 &&
      (x.explicitCheck ||
        (x.owner === 'monitor' &&
          /失败|异常|骤降|仅剩|未补齐|回退风险|未解决|告警/.test(
            x.title + x.quote,
          )))
    )
      return candidate(84, '近期有异常，尚未看到恢复依据');
  }
  if (x.status === 'waiting' && x.owner === 'other' && age >= 3 && age <= 30)
    return candidate(75, '已等待 ' + age + ' 天，可核对反馈进度');
  if (
    x.status === 'ideas' &&
    x.research?.summary &&
    !x.research.closed &&
    /建议|适合|对比|推荐|优先|更合理|权衡|可行|优缺点|可选|优势|取舍|更好|成本|可采用|方案/.test(
      x.research.summary,
    )
  )
    return candidate(65, '已有方案或结论，值得接着讨论');
  return null;
}
function pickFeatured(db, items) {
  const candidates = [],
    seen = new Set(),
    out = [],
    now = Date.now();
  for (const x of items) {
    const src = x.sources[0],
      live = db.live?.[src?.key];
    if (
      !src ||
      !live ||
      live.archived ||
      live.snoozed ||
      x.archived ||
      live.phase === 'unknown'
    )
      continue;
    if (!x.native && db.report?.allDates && !live.checkedText) continue;
    const c = recommendation(x, now);
    if (c) candidates.push(c);
  }
  candidates.sort(
    (a, b) => b.score - a.score || b.at - a.at || a.id.localeCompare(b.id),
  );
  for (const c of candidates) {
    if (seen.has(c.key)) continue;
    seen.add(c.key);
    out.push({ id: c.id, reason: c.reason });
    if (out.length === 6) break;
  }
  return out;
}
