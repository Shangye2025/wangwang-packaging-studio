# 贡献指南

感谢你愿意改进 WangWang Packaging Studio。

## 开始之前

1. 搜索已有Issue，确认问题或建议尚未被讨论。
2. 对较大的功能先创建Issue，说明使用场景、交互和数据影响。
3. 不要提交真实客户素材、API Key、Cookie、Token或证书。
4. 保持改动聚焦，避免在功能提交中混入无关重构。

## 开发环境

```bash
pnpm install
pnpm run dev
```

桌面能力需要运行：

```bash
pnpm run desktop:build
```

## 代码与设计原则

- 优先沿用现有React组件、领域模块和Electron IPC边界；
- 文件和项目数据必须经过结构化解析与校验；
- 不在渲染进程直接暴露Node.js能力；
- 不把API Key写入项目文件、日志或测试快照；
- UI按钮必须连接真实逻辑，不提交占位功能；
- 3D场景改动需要检查常见盒体比例和低性能设备；
- 用户数据迁移必须兼容已有项目文档。

## 提交前验证

至少运行与改动相关的验证。通用检查为：

```bash
pnpm run build
node tools/verify_mvp.mjs
pnpm run verify:ai
```

涉及Electron主进程、项目保存或打包时还应运行：

```bash
pnpm run desktop:smoke
```

## Pull Request说明

请写清改动解决的问题、用户可感知的变化、数据或兼容性影响、已执行的测试，以及UI改动的前后截图。

涉及第三方AI服务的测试不得提交真实凭据。优先使用Mock，真实联网验证仅记录脱敏结果。
