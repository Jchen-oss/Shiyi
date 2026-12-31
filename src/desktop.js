const surface = document.documentElement.dataset.surface;
const bridge = new BroadcastChannel('shiyi.desktop.v1'),
  inflight = new Map();
let dirtyRev = -1;
function sendDesktop(name, args, opt = {}) {
  return new Promise((resolve, reject) => {
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const message = { type: 'request', id, name, args };
    const resend = () => bridge.postMessage(message);
    let retry, deadline;
    const finish = (value, error) => {
      clearTimeout(deadline);
      clearInterval(retry);
      inflight.delete(id);
      if (error) reject(new Error('拾遗连接暂时不可用。'));
      else resolve(value);
    };
    const expire = () => finish(null, true);
    deadline = setTimeout(expire, 12000);
    inflight.set(id, {
      ack() {
        clearInterval(retry);
        clearTimeout(deadline);
        deadline = setTimeout(expire, opt.timeout || 30000);
      },
      finish,
      progress: opt.onprogress,
    });
    fetch('/wake')
      .then((r) => {
        if (!inflight.has(id)) return;
        if (!r.ok) return expire();
        if (name !== 'reply_source') retry = setInterval(resend, 400);
        resend();
      })
      .catch(expire);
  });
}
function syncIfNeeded() {
  if (
    !ready ||
    busy ||
    document.hidden ||
    !db ||
    dirtyRev < 0 ||
    dirtyRev <= db.rev
  )
    return;
  dirtyRev = -1;
  call('read_board');
}
bridge.onmessage = ({ data: m }) => {
  if (m.type === 'revision') {
    if (m.rev > (db?.rev ?? -1)) {
      dirtyRev = Math.max(m.rev, dirtyRev);
      syncIfNeeded();
    }
    return;
  }
  if (m.type === 'inspect') {
    const edges = document.querySelector('.app').getBoundingClientRect();
    bridge.postMessage({
      type: 'view-health',
      id: m.id,
      surface,
      light: document.documentElement.classList.contains('light'),
      width: innerWidth,
      leftInset: Math.round(edges.left),
      rightInset: Math.round(
        document.documentElement.clientWidth - edges.right,
      ),
      rev: db?.rev,
      ready: ready && !!db && root.classList.contains('theme-ready'),
      guideVisible: !guide.hidden,
      overflow:
        innerWidth > 0 && document.documentElement.scrollWidth > innerWidth + 1,
      total: Number($('total').textContent.replaceAll(',', '')),
      featured: Number($('count').textContent),
    });
    return;
  }
  const entry = inflight.get(m.id);
  if (!entry) return;
  if (m.type === 'ack') entry.ack();
  if (m.type === 'response') entry.finish(m.answer);
  if (m.type === 'progress') entry.progress?.(m);
};
const desktopApp = {
  callServerTool: ({ name, arguments: args }, opt) =>
    sendDesktop(name, args, opt),
};
// Cindy injects color-scheme after DOM ready, outside the DOM mutation stream.
// Resolve it before showing the board. Never reapply the OS theme between two
// injected stylesheets when the host is switching themes.
const root = document.documentElement;
const systemLight = matchMedia('(prefers-color-scheme: light)');
let hostThemeSeen = false;
let fallbackAllowed = false;
function followTheme() {
  const mode = getComputedStyle(root).colorScheme;
  const supplied = mode === 'light' || mode === 'dark';
  if (!supplied && (hostThemeSeen || !fallbackAllowed)) return;
  hostThemeSeen ||= supplied;
  root.classList.toggle(
    'light',
    supplied ? mode === 'light' : systemLight.matches,
  );
  if (!root.classList.contains('theme-ready')) {
    root.classList.add('theme-ready');
    checkFirstUse();
  }
}
function checkFirstTheme() {
  followTheme();
  if (!root.classList.contains('theme-ready'))
    requestAnimationFrame(checkFirstTheme);
}
setTimeout(() => {
  fallbackAllowed = true;
  followTheme();
}, 600);
const styleWatch = new MutationObserver(followTheme);
styleWatch.observe(document.head, {
  subtree: true,
  childList: true,
  characterData: true,
});
styleWatch.observe(root, { attributes: true, attributeFilter: ['style'] });
systemLight.addEventListener('change', followTheme);
window.addEventListener('focus', followTheme);
document.addEventListener('visibilitychange', () => {
  followTheme();
  syncIfNeeded();
});
setInterval(() => {
  if (!document.hidden) followTheme();
}, 1000);
// Only a visible desktop surface should consume the one-time invitation.
let guideChecked = false,
  guidePending = false;
const guide = $('pinGuide');
function guideVisibleArea() {
  return (
    root.classList.contains('theme-ready') &&
    !document.hidden &&
    innerWidth >= 220 &&
    innerHeight >= 130
  );
}
function setGuideSteps(expanded) {
  $('pinSteps').hidden = !expanded;
  $('pinSummary').hidden = expanded;
  $('pinHow').hidden = expanded;
  $('pinHow').setAttribute('aria-expanded', String(expanded));
  $('pinDone').hidden = !expanded;
  $('pinLater').hidden = expanded;
}
function closeGuide() {
  guide.hidden = true;
  if (guide.contains(document.activeElement))
    $('scan').focus({ preventScroll: true });
}
function showSteps() {
  closeSide();
  guideChecked = true;
  guide.hidden = false;
  setGuideSteps(true);
  guide.scrollIntoView({ block: 'nearest' });
  $('pinDone').focus({ preventScroll: true });
}
$('pinHow').onclick = $('pinHelp').onclick = showSteps;
$('pinLater').onclick = $('pinDone').onclick = closeGuide;
async function checkFirstUse() {
  if (!guideVisibleArea()) {
    if (!guide.hidden) guide.hidden = true;
    return;
  }
  // Scanned data and cleared boards both have a nonzero revision. An upgrade
  // should never be treated as a first visit for those existing users.
  if (
    !db ||
    busy ||
    guideChecked ||
    guidePending ||
    db.rev !== 0 ||
    db.report ||
    db.items.length
  )
    return;
  guidePending = true;
  try {
    const reply = await sendDesktop('claim_navigation_guide', {});
    if (
      !guideChecked &&
      reply.show &&
      guideVisibleArea() &&
      !db.rev &&
      !db.report
    ) {
      guide.hidden = false;
    }
    guideChecked = true;
  } catch {
    // A preference outage must not block reading the board.
  } finally {
    guidePending = false;
  }
}
window.addEventListener('resize', checkFirstUse);
document.addEventListener('visibilitychange', checkFirstUse);
async function connect() {
  app = desktopApp;
  controller = new AbortController();
  ready = true;
  $('retry').hidden = true;
  await call('read_board');
  $('retry').hidden = !!db;
  checkFirstUse();
}
$('retry').onclick = connect;
checkFirstTheme();
render();
connect();
