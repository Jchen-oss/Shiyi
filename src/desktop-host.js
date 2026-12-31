// The three front ends share the same queue and private database.
const desktop =
  typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('shiyi.desktop.v1')
    : null;
const attempts = new Map(),
  inspections = new Map();
function syncViews(db) {
  desktop?.postMessage({ type: 'revision', rev: db.rev });
}
async function inspectDesktop(db) {
  const view = board(db),
    r = db.report,
    resultViews = [];
  const active = view.items.filter((x) =>
    ['open', 'waiting', 'watch', 'ideas', 'working'].includes(x.status),
  );
  if (desktop) {
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    inspections.set(id, resultViews);
    desktop.postMessage({ type: 'inspect', id });
    await new Promise((resolve) => setTimeout(resolve, 850));
    inspections.delete(id);
  }
  return {
    rev: db.rev,
    scan: r?.end,
    total: r?.total,
    archived: r?.archived,
    coverage: r?.coverage,
    featured: view.featured.length,
    scoped: view.overview.active,
    classified: new Set(active.map((x) => x.sources[0].key)).size,
    items: active.length,
    views: resultViews,
  };
}
// One queue for both native views. Persist the one-time display before replying,
// so dismissing needs no asynchronous write and a reload cannot resurrect it.
let guideQueue = Promise.resolve();
async function claimGuide() {
  try {
    const read = await fetch('/kv');
    if (!read.ok) return { show: false };
    const prefs = await read.json();
    if (
      !prefs ||
      typeof prefs !== 'object' ||
      Array.isArray(prefs) ||
      prefs.navigationGuideSeen
    )
      return { show: false };
    const saved = await fetch('/kv', {
      method: 'PUT',
      body: JSON.stringify({ ...prefs, navigationGuideSeen: true }),
    });
    return { show: saved.ok };
  } catch {
    return { show: false };
  }
}
function nextGuideClaim() {
  guideQueue = guideQueue.then(claimGuide, claimGuide);
  return guideQueue;
}
function validDesktopRequest(name, a) {
  if (!a || Array.isArray(a) || typeof a !== 'object') return false;
  if (name === 'read_board' || name === 'claim_navigation_guide') return true;
  if (name === 'refresh_board') return ['local', 'all'].includes(a.scope);
  if (!Number.isInteger(a.rev)) return false;
  if (name === 'open_source' || name === 'reply_source')
    return typeof a.id === 'string' && typeof a.key === 'string' &&
      (name === 'open_source' || typeof a.message === 'string');
  if (name === 'clear_board') return a.confirm === 'CLEAR';
  return (
    name === 'change_item' &&
    typeof a.id === 'string' &&
    ['open', 'completed', 'ignored', 'review', 'auto'].includes(a.status)
  );
}
if (desktop)
  desktop.onmessage = async ({ data: m }) => {
    if (m?.type === 'view-health') {
      const pending = inspections.get(m.id);
      if (pending && ['panel', 'workbench'].includes(m.surface))
        pending.push({
          surface: m.surface,
          theme: m.light ? 'light' : 'dark',
          width: Number(m.width),
          leftInset: Number(m.leftInset),
          rightInset: Number(m.rightInset),
          revision: Number(m.rev),
          ready: !!m.ready,
          guideVisible: !!m.guideVisible,
          overflow: !!m.overflow,
          unarchived: Number(m.total),
          featured: Number(m.featured),
        });
      return;
    }
    if (
      m?.type !== 'request' ||
      typeof m.id !== 'string' ||
      m.id.length > 100 ||
      !validDesktopRequest(m.name, m.args)
    )
      return;
    const prev = attempts.get(m.id);
    if (prev) {
      desktop.postMessage(prev);
      return;
    }
    const ack = { type: 'ack', id: m.id };
    attempts.set(m.id, ack);
    desktop.postMessage(ack);
    const answer =
      m.name === 'claim_navigation_guide'
        ? await nextGuideClaim()
        : await execute({
            tool: m.name,
            args: m.args,
            desktopId: m.id,
          });
    const response = { type: 'response', id: m.id, answer };
    desktop.postMessage(response);
    // Only retain short receipts. A repeated request cannot reapply a write.
    attempts.set(m.id, {
      type: 'response',
      id: m.id,
      answer: { isError: true, ...result(errorText.STALE) },
    });
    if (attempts.size > 200)
      for (const [k, v] of attempts)
        if (v.type === 'response') {
          attempts.delete(k);
          break;
        }
  };
