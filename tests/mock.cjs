module.exports = function mock() {
  window.state = {
    rev: 1,
    featured: [
      { id: '2', reason: '明确由你负责，仍有工作未完成' },
      { id: '6', reason: '已有方案或结论，值得接着讨论' },
    ],
    report: {
      total: 48,
      bySession: { mine: 2, ideas: 1 },
      start: Date.now(),
      end: Date.now(),
      allDates: true,
      coverage: {
        total: 35,
        analyzed: 34,
        native: 1,
        filtered: 0,
        empty: 0,
        paused: 0,
        unknown: 0,
      },
      scope: 'all',
      online: ['A', 'B'],
      offline: ['备用电脑'],
      partial: [],
      read: 14,
      cached: 20,
      archived: 13,
      skipped: 17,
      phases: { running: 1 },
      failed: 0,
    },
    items: [
      {
        id: '1',
        rev: 1,
        title: 'iPhone 切网后的真机验收',
        action: '确认锁屏切换网络后，应用消息能否及时到达。',
        quote: '我来验收修复版',
        project: 'DemoApp',
        stage: 'verify',
        status: 'open',
        at: Date.now(),
        sources: [
          {
            title: '切网故障复测', key:'one@local', session:'one',
            url: 'cindy://session/one',
            device: '电脑 A',
            archived: false,
          },
          {title:'远程复测',device:'电脑 B',key:'two@remote',session:'remote::two'},
        ],
      },
      {
        id: '2',
        rev: 1,
        title: '测试机盘点 · 3 项主办工作（尚未填写）',
        label: '工作分工',
        duty: {
          header: '事项 | 负责人 | 状态',
          quote: '测试机 | 你 | 尚未填写',
        },
        action: '补填你主办的 3 项设备信息。另有 2 项协办，仅作参考。',
        quote: '测试机 | 你 | 尚未填写',
        project: '示例应用',
        stage: 'confirm',
        status: 'open',
        at: Date.now(),
        sources: [{ title: '设备升级通知', device: '电脑 B' }],
      },
    ],
  };
  window.state.items.push({
    ...window.state.items[1],
    id: '3',
    status: 'review',
    title: '待复核的条目',
    reason: '只有建议，尚无用户承诺',
  });
  window.state.items.push({
    ...window.state.items[0],
    id: '4',
    status: 'archived',
    archived: true,
    title: '已归档的验收记录',
    sources: [{ title: '旧任务', device: '电脑 A', archived: true }],
  });
  window.state.items.push({
    ...window.state.items[1],
    id: '5',
    status: 'working',
    native: true,
    title: '正在处理',
    label: '运行中',
  });
  window.state.items.push({
    id: '6',
    status: 'ideas',
    route: 'ideas',
    stage: 'research',
    rev: 4,
    label: '方案对比',
    title: '研发团队的对象存储选型',
    quote: '对比两种大文件存储方案，哪种更好维护？',
    action: '集中部署便于统一管理，独立部署更适合各项目分开核算成本。',
    research: {
      summary: '集中部署便于统一管理，独立部署更适合各项目分开核算成本。',
    },
    sources: [
      {
        title: '对象存储选型讨论',
        url: 'cindy://session/research?device=mini',
        device: '电脑 B',
      },
    ],
    at: Date.now(),
  });
  for (const id of ['7', '8'])
    window.state.items.push({
      id,
      rev: 1,
      title: '检查记录 ' + id,
      status: 'watch',
      stage: 'verify',
      quote: '检查记录',
      action: '核对结果',
      at: Date.now(),
      sources: [{ key: 'same@device', title: '同一会话' }],
    });
  window.demoPicks = structuredClone(window.state.featured);
  function itemStatus(id) {
    return window.state.items.find((x) => x.id === id)?.status;
  }
  window.MockApp = class {
    async connect() {
      window.mock = this;
      this.ontoolresult({
        _meta: { board: { items: [], featured: [], rev: 0 } },
      });
    }
    getHostContext() {
      return {};
    }
    getHostCapabilities() {
      return { serverTools: true };
    }
    async openLink(x) {
      window.opened = x.url;
    }
    async callServerTool({ name, arguments: a }) {
      if (name === 'change_item') {
        const item = window.state.items.find((x) => x.id === a.id);
        item.rev++;
        item.status = a.status === 'auto' ? item.route || 'review' : a.status;
      }
      if (name === 'reply_source') {
        window.replies ??= [];
        window.replies.push(a);
        return {structuredContent:{accepted:true,queued:false}};
      }
      if (name === 'clear_board') {
        window.state.items = [];
        window.state.report = null;
        window.state.featured = [];
      }
      if (name === 'change_item')
        window.state.featured = window.demoPicks
          .filter((f) =>
            window.state.items.some(
              (x) => x.id === f.id && ['open', 'ideas'].includes(x.status),
            ),
          )
          .map((f) =>
            f.id === '6' && itemStatus('6') === 'open'
              ? { id: '6', reason: '你主动加入的待办' }
              : f,
          );
      if (name === 'refresh_board') window.scanned = a;
      return { structuredContent: structuredClone(window.state) };
    }
  };
};
