# <img src="src/assets/icon.png" width="48" height="48" alt="" align="absmiddle"> Shiyi · 拾遗

> **聊完了，不代表事情结束了。**

从 AI 对话里，找回还需要跟进的事。

[发布记录](https://github.com/Jchen-oss/Shiyi/releases) · [使用指南](docs/guide.md) · [MIT 许可](LICENSE)

答应补交的材料、还没等到的回复、上次没选定的方案，拾遗帮你从未归档的 Cindy 会话里找回来。首页精选最多 6 个会话，展开就能核对原文。调研可以接着聊，也能转为待办。

支持 **Cindy 0.1.204 及以上**。

![拾遗深色界面，使用模拟数据](docs/preview.png)

## 快速开始

1. 在 Cindy 中安装 `shiyi-0.1.4.cindy`。
2. 打开「拾遗」，点「扫描会话」。首次仅检查执行电脑，可主动选择全部在线电脑。聊天和界面沿用上次选择。
3. 确认后查看「精选推荐」，或按「等我处理」「等待反馈」「需要关注」「调研与想法」「进行中」筛选。
4. 在桌面工作台查看完整列表，或在聊天时用右侧面板处理。展开事项后可打开原会话或输入回复。发送前核对目标设备和标题，发送会触发原会话处理。

「调研与想法」可以继续调研或转为待办。完成、忽略、清空记录等操作只影响拾遗，不会改动原会话。

## 扫描前请留意

- 扫描需要 Cindy 的会话历史权限。归档后不再读取该会话正文。插件会复用未变化的分析结果。
- 需要模型分析时，标题和筛选后的对话片段会发送给 Cindy 配置的模型，可能消耗额度。敏感信息只做部分遮蔽。请确认这些内容适合交给所选模型处理。
- 索引、摘要和依据保存在执行电脑的插件私有目录。新聊天卡片仅保留计数，0.1.2 及更早的卡片可能保留旧快照。
- 分类依赖可访问的对话片段，不查询外部工单或代码平台的实时状态。关键结论请回原会话核实。

## 开发与测试

使用 Node.js 22 构建并运行逻辑测试，无需安装运行时依赖。

```sh
node build.cjs
node --check shiyi/main.js
node --test tests/test.cjs tests/review.cjs
```

生成的插件目录为 `shiyi/`，可用 Cindy Forge 校验和打包。请在干净的源码目录中构建，避免将其他文件带入安装包。

界面测试需要本机安装 Chrome。下列命令使用模拟数据运行测试并生成离线演示。

```sh
npm install --prefix .qa --no-audit --no-fund --ignore-scripts playwright-core@1.51.1
node tests/ui.cjs
node tests/first-paint.cjs
node tests/desktop.cjs
node tests/navigation-guide.cjs
node tests/preview.cjs
```

演示文件位于 `release/concept/shiyi-design.html`。提交问题时请附插件版本、复现步骤和模拟样例，勿上传真实会话、密钥或私有日志。

## 许可与致谢

代码采用 [MIT 许可证](LICENSE)。设计流程参考 [Unslop by Damir Sokolovsky](https://heydamir.design/unslop)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)），针对拾遗的会话列表、分布图和深浅色模式进行了调整。
