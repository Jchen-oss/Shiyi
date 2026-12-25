const fs = require('node:fs');
const mock = require('./mock.cjs');
const page = fs.readFileSync('shiyi/ui/page.html', 'utf8');
const banner = `<div id="demo"><span>离线演示 · 示例数据</span><button id="mode">跟随系统</button><button id="reset">重置</button></div>
<style>#demo{background:var(--mute);color:var(--teal);display:flex;align-items:center;justify-content:center;font-size:13px;gap:12px;padding:4px}#demo button{border:1px solid currentColor;min-height:30px;padding:0 8px}#demo button:hover{color:var(--ink)}aside{height:calc(100vh - 38px)}</style>`;
function offline() {
  const el = (id) => document.getElementById(id);
  const modes = ['system', 'dark', 'light'];
  let index = 0;
  const reflect = () =>
    window.mock?.onhostcontextchanged({ theme: modes[index] });
  el('mode').onclick = () => {
    index = (index + 1) % 3;
    el('mode').textContent = ['跟随系统', '深色模式', '浅色模式'][index];
    reflect();
  };
  el('reset').onclick = () => location.reload();
  el('confirm').querySelector('h2').textContent = '模拟扫描';
  el('confirm').querySelector('p').textContent =
    '本演示只使用示例数据，不连接 Cindy，不读取会话。刷新页面可恢复所有示例。';
  el('start').textContent = '模拟扫描';
  el('clear').textContent = '清空示例';
  el('sure').querySelector('p').textContent =
    '只清空当前页面中的示例，刷新即可还原。';
  window.MockApp.prototype.openLink = async () => {
    el('status').textContent = '这是离线演示。在 Cindy 中会打开原会话。';
    el('status').scrollIntoView({ block: 'nearest' });
  };
  for (const row of window.state.items)
    for (const source of row.sources)
      source.url ||= 'cindy://session/demo-' + (source.key || row.id);
}
const html = page
  .replace(
    "import('@modelcontextprotocol/ext-apps')",
    'Promise.resolve({App:window.MockApp})',
  )
  .replace('<body>', () => '<body>' + banner)
  .replace(
    '<script type="module">',
    () =>
      '<script>(' +
      mock.toString() +
      ')();(' +
      offline.toString() +
      ')();</script><script type="module">',
  );
if (html.includes('@modelcontextprotocol') || !html.includes('id="demo"'))
  throw Error('Preview failed');
fs.mkdirSync('release/concept', { recursive: true });
fs.writeFileSync('release/concept/shiyi-design.html', html);
