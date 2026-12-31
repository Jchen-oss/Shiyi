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
  version: '0.1.4',
  icon: 'assets/icon.png',
  releaseNotes:
    '可从工作台和侧栏直接打开原会话，或在事项内直接回复，无需弹窗。发送前可核对来源会话和设备，支持选择多条来源中的一个。',
  kind: 'chip',
  entry: 'main.js',
  description: '从 AI 对话里，找回还需要跟进的事。',
  locales: { 'zh-CN': 'locales/zh-CN.json', en: 'locales/en.json' },
  readme:
    '聊完了，不代表事情结束了。\n\n答应补交的材料、还没等到的回复、上次没选定的方案，拾遗帮你从未归档的 Cindy 会话里找回来。首页精选最多 6 个会话，展开就能核对原文。调研可以接着聊，也能转为待办。\n\n说「打开拾遗」，点「扫描会话」。首次或升级后默认仅扫描执行电脑。可选「全部在线电脑」，聊天和界面沿用上次选择，清空记录后恢复本机。分析时，标题、部分遮蔽的会话片段及相关待办信息会交给 Cindy 配置的模型，可能消耗额度。索引、摘要和依据保存在执行电脑。可打开原会话，或点击发送将输入内容交给所选会话继续处理，沿用其模型和权限。',
  whenToUse:
    '用户想打开拾遗、查看等我跟进、找回调研和想法、查看精选推荐、扫描全部未归档的 Cindy 会话找回遗漏，或在拾遗中完成、忽略、恢复事项时。',
  agent: { observe: true, hostTools: ['history', 'handoff'] },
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
  '仅在用户要求扫描或刷新时，读取历史并将片段交给 Cindy 模型，更新本地跟进列表。未指定范围时省略 scope，首次仅执行电脑，之后沿用上次选择。仅在用户明确要求跨设备时传 all。仅扫描未归档会话，不限日期。返回扫描结果。',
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
tool('reply_source', '仅在拾遗界面点击发送时，将输入内容投递给所选的已有来源会话。', args({
  id: {type:'string', maxLength:512}, rev:{type:'integer'}, key:{type:'string',maxLength:512}, message:{type:'string',minLength:1,maxLength:4000}
}, ['id','rev','key','message']), 'app');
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
  'The chat ended. The work might not have.\n\nShiyi looks through unarchived Cindy conversations for the document you promised to send, the reply you’re waiting for or the options you still need to compare. Review up to six suggested conversations, check the original excerpts, then resume your research or turn it into a task.\n\nSay “打开拾遗” and select “扫描会话”. The first scan uses this computer only. Choose “全部在线电脑” to include all online computers on your account. Chat and UI scans remember your choice until you clear the board. Cindy’s configured model may process titles, partially redacted excerpts and related tasks, which can use credits. The index, summaries and supporting excerpts stay on the computer running the scan. Open the original chat or press Send to continue it with its existing model and permissions.\n',
);
fs.mkdirSync(dst + 'locales', { recursive: true });
const descriptions = {
  'zh-CN': manifest.description,
  en: 'Find what still needs your attention in AI conversations.',
};
for (const [locale, description] of Object.entries(descriptions)) {
  fs.writeFileSync(
    dst + manifest.locales[locale],
    JSON.stringify({ description }, null, 2) + '\n',
  );
}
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
      'session',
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
const app = (read('reply.js') + '\n' + read('app.js')).replaceAll('{{VERSION}}', manifest.version);
fs.writeFileSync(
  dst + 'ui/page.html',
  html
    .replace('/*STYLE*/', () => read('style.css'))
    .replace('/*APP*/', () => app),
);
fs.copyFileSync('src/nav.svg', dst + 'nav.svg');
const nativeStyle = read('style.css');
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
