const fs = require('node:fs');
const dst = 'shiyi/';
fs.mkdirSync(dst + 'ui', { recursive: true });
fs.copyFileSync('LICENSE', dst + 'LICENSE');
const args = (properties = {}, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const filters = {
  scope: { type: 'string', enum: ['all', 'local'] },
};
const id = { type: 'string', maxLength: 80, minLength: 1 },
  item = args({ id }, ['id']);
const manifest = {
  schemaVersion: 3,
  minCindyVersion: '0.1.204',
  id: 'shiyi',
  name: '拾遗',
  version: '0.1.1',
  icon: 'assets/icon.png',
  releaseNotes:
    '启用拾遗新图标，统一插件列表、桌面工作台和聊天卡片的标识。左侧导航和固定提示使用适配深浅色的小尺寸图标。',
  kind: 'chip',
  entry: 'main.js',
  description:
    '从未归档的 Cindy 会话找回待办、反馈、风险和调研结论，可回到原会话继续。',
  readme:
    '点左侧「拾遗」进入工作台。若入口在「更多」里，点「更多 → 自定义」，勾选「拾遗」并点「完成」。首次引导只显示一次，之后可点拾遗标题旁的帮助图标查看。聊天时在右侧「拾遗」页签快速处理。也可说「打开拾遗」查看列表，首页默认精选推荐，五类数字按来源会话去重，点击可查看全部事项。点「扫描会话」检查全部未归档对话，已归档会话不读取正文、不再跟进。桌面端可复制标题查找原会话。在聊天卡片「调研与想法」中点「继续调研」回到原会话，不会自动发送消息。点「转为待办」将原记录移至拾遗的「等我处理」，可撤销。明确分给你且尚未完成的工作也会列入等我处理，仅协办或被提及不会单独提醒。默认查询全部在线电脑，不限时间。每个会话分析最近的问答片段，首次扫描后复用未变化的结果。扫描会将经筛选、遮蔽部分敏感信息的对话片段交给 Cindy 配置的模型，可能消耗额度。索引、摘要和证据保存在执行电脑的插件私有目录。运行中、等待交互和出错时优先显示 Cindy 原生状态，跳过模型分析。状态以最近一次扫描为准。打开列表的聊天卡片会保存当时的快照。完成或忽略仅影响拾遗，不会更改原会话。',
  whenToUse:
    '用户想打开拾遗、查看等我跟进、找回调研和想法、查看精选推荐、扫描全部未归档的 Cindy 会话找回遗漏，或在拾遗中完成、忽略、恢复事项时。',
  agent: { hostTools: ['history'] },
  mainView: {
    title: '拾遗',
    html: 'workbench.html',
    open: 'page',
    icon: 'message-circle',
    navIcon: 'nav.svg',
  },
  panel: { title: '拾遗', html: 'panel.html', position: 'right' },
  fs: true,
  cindy: { text: ['oneshot'] },
  tools: [],
  mcpApps: {
    ui: {
      resources: [
        {
          uri: 'ui://shiyi/inbox',
          file: 'ui/page.html',
          prefersBorder: true,
          initialHeight: 540,
          csp: { connectDomains: [], resourceDomains: [] },
        },
      ],
      tools: {},
    },
    host: {
      views: [
        {
          id: 'inbox',
          title: '拾遗 · 等我跟进',
          resourceUri: 'ui://shiyi/inbox',
          scope: 'global',
        },
      ],
    },
  },
};
function tool(name, description, parameters = args(), access = 'model') {
  manifest.tools.push({ name, description, parameters });
  manifest.mcpApps.ui.tools[name] = {
    visibility: [access === 'view' ? 'model' : access],
    ...(access === 'view' ? { resourceUri: 'ui://shiyi/inbox' } : {}),
  };
}
tool(
  'open_view',
  '打开拾遗交互列表。仅读取本地摘要，不扫描。想看页面时优先使用。',
  args(),
  'view',
);
tool(
  'scan_sessions',
  '仅在用户要求扫描或刷新时，读取历史并将片段交给 Cindy 模型，更新本地跟进列表。默认全部在线设备的未归档会话，不限日期。返回扫描结果。',
  args(filters),
);
tool(
  'list_followups',
  '查看拾遗最近一次扫描。total 为事项数，sessionCount 为去重会话数。默认 featured 精选推荐，open 等我处理，waiting 等待反馈，watch 需要关注（含执行异常和未明确责任的验收），ideas 调研与想法，working 进行中，problem 仅看执行异常，archived 已归档的历史记录，review 备选，unverified 状态未核实，snoozed 稍后处理。原生状态卡须回到原任务处理。',
  args({
    status: {
      type: 'string',
      enum: [
        'featured',
        'open',
        'problem',
        'working',
        'archived',
        'waiting',
        'watch',
        'ideas',
        'review',
        'snoozed',
        'unverified',
        'completed',
        'ignored',
      ],
    },
    offset: { type: 'integer', minimum: 0 },
  }),
);
tool('get_followup', '查看指定事项的依据、来源链接和建议。', item);
for (const [name, label] of Object.entries({
  complete: '完成',
  ignore: '忽略',
  restore: '恢复',
}))
  tool(
    name + '_followup',
    label + '指定的拾遗事项。只改插件数据，不修改原会话。',
    item,
  );
tool(
  'desktop_status',
  '核对拾遗统计与已加载的桌面页面状态。只读，不扫描，不返回会话正文。',
);
tool('read_board', '查询本机已保存的拾遗列表。', args(), 'app');
tool(
  'refresh_board',
  '按用户选择的范围分析会话并更新插件索引。',
  args(filters),
  'app',
);
tool(
  'change_item',
  '更改拾遗事项状态。',
  args(
    {
      id,
      status: {
        type: 'string',
        enum: ['open', 'review', 'completed', 'ignored', 'auto'],
      },
      rev: { type: 'integer' },
    },
    ['id', 'status', 'rev'],
  ),
  'app',
);
tool(
  'clear_board',
  '删除本机拾遗索引和全部记录。',
  args(
    { confirm: { type: 'string', enum: ['CLEAR'] }, rev: { type: 'integer' } },
    ['confirm', 'rev'],
  ),
  'app',
);
fs.writeFileSync(dst + 'guide.md', manifest.readme + '\n');
fs.writeFileSync(
  dst + 'guide-en.md',
  'Use the left navigation for the workspace or the right tab for a compact list. Copy a title to find a session on desktop. Say “打开拾遗” for a chat card with direct session links. Scan all unarchived Cindy conversations, skipping archived sessions. In 调研与想法, 继续调研 reopens the source without sending a message. 转为待办 moves the card into 等我处理 and can be undone. The home view shows selected recommendations with five filters. All available computers are included by default without a date cutoff. Only recent excerpts from each session are analyzed. Unchanged results are reused. Selected excerpts are sent to the model configured in Cindy and may consume credits. Redaction is partial. Evidence, summaries and the index stay in the plugin data directory on the execution computer. Marking a follow-up complete does not modify its source conversation.\n',
);
manifest.readme = { 'zh-CN': 'guide.md', en: 'guide-en.md' };
fs.writeFileSync(dst + 'ghost.json', JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(
  dst + 'main.js',
  "'use strict';\n" +
    [
      'core',
      'runtime',
      'featured',
      'duty',
      'research',
      'classify',
      'review',
      'scan',
      'host',
      'desktop-host',
    ]
      .map((n) => fs.readFileSync('src/' + n + '.js', 'utf8'))
      .join('\n'),
);
const read = (file) => fs.readFileSync('src/' + file, 'utf8');
fs.mkdirSync(dst + 'assets', { recursive: true });
fs.copyFileSync('src/' + manifest.icon, dst + manifest.icon);
// Chat cards are self-contained. Inline the same vector artwork on all surfaces.
const logo = read('assets/shiyi.svg')
  .trim()
  .replace('<svg ', '<svg class="logo" aria-hidden="true" ');
const html = read('index.html')
  .replaceAll('<!--LOGO-->', () => logo)
  .replaceAll('{{VERSION}}', manifest.version);
const app = read('app.js').replaceAll('{{VERSION}}', manifest.version);
fs.writeFileSync(
  dst + 'ui/page.html',
  html
    .replace('/*STYLE*/', () => read('style.css'))
    .replace('/*APP*/', () => app),
);
fs.copyFileSync('src/nav.svg', dst + 'nav.svg');
const nativeStyle = read('style.css').replace(
  /color-scheme: (dark|light);/g,
  '',
);
const js = app.split('const systemScheme =')[0] + read('desktop.js');
fs.writeFileSync(dst + 'desktop.js', js);
fs.writeFileSync(dst + 'desktop.css', nativeStyle + '\n' + read('desktop.css'));
for (const surface of ['workbench', 'panel']) {
  const page = html
    .replace(
      '<section class="column">',
      () => '<section class="column">' + read('navigation-guide.html'),
    )
    .replace(
      '<button id="closeSide"',
      '<button id="pinHelp" aria-label="如何固定拾遗到左侧导航" title="如何固定拾遗到左侧导航" data-icon="info"></button><button id="closeSide"',
    )
    .replace(
      '<html lang="zh-CN">',
      '<html lang="zh-CN" data-surface="' + surface + '">',
    )
    .replace(
      '<style>/*STYLE*/</style>',
      '<link rel="stylesheet" href="desktop.css">',
    )
    .replace(
      '<script type="module">/*APP*/</script>',
      '<script src="desktop.js" defer></script>',
    );
  fs.writeFileSync(dst + surface + '.html', page);
}
