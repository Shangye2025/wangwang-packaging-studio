<p align="center">
  <img src="public/app-icon.png" width="104" alt="汪汪队包装生成图标">
</p>

<h1 align="center">汪汪队包装生成</h1>

<p align="center"><strong>WangWang Packaging Studio</strong></p>

<p align="center">
  在 Windows 本地完成六面包装贴图、工艺模拟、3D检查、项目留档与交付导出。
</p>

<p align="center">
  <a href="https://github.com/Shangye2025/wangwang-packaging-studio/releases/latest"><img alt="下载 Windows x64 便携版" src="https://img.shields.io/badge/Windows_x64-Portable_ZIP-0078d4"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-f1f1f1"></a>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-0078d4">
  <img alt="Status" src="https://img.shields.io/badge/status-MVP%20%2F%20trial-f59e0b">
  <img alt="Tests" src="https://img.shields.io/badge/browser_checks-57%20passed-2ea44f">
</p>

<p align="center">
  <a href="#从这里开始">从这里开始</a> ·
  <a href="#3-完整功能与证据">功能证据</a> ·
  <a href="docs/development-history.md">完整开发历程</a> ·
  <a href="docs/使用说明书.md">使用说明</a> ·
  <a href="CONTRIBUTING.md">参与贡献</a>
</p>

---

## Windows 便携版

下载 Release 页面「Assets」中的 Windows x64 便携 ZIP，完整解压到一个可写文件夹，然后双击 **汪汪队包装生成.exe**。项目保存在程序旁的 `data` 文件夹，迁移时请复制整个程序文件夹。[下载最新版](https://github.com/Shangye2025/wangwang-packaging-studio/releases/latest)

本项目基于 WangWang Packaging Studio，保留原提交历史和 MIT 许可证。[上游仓库](https://github.com/Elana-va/wangwang-packaging-studio) · [许可证](LICENSE)

- 在 3D 预览中拖动开合滑杆，可检查飞机盒、平口箱、天地盖、自锁底盒、直插盒、反插盒、挂孔盒和手提纸袋的折叠过程。
- 切换到「2D 刀模」或「2D+3D 分屏」，可调整纸板厚度及制造、内外尺寸，对齐整版印刷图，导出 PDF、SVG、PNG 或 DXF。
- 保存项目后可以恢复盒型、厚度、底色和整版图。效果图可导出为透明 PNG、多视角 PNG 或带工艺蒙版的 GLB。

## 从这里开始

这不是源码镜像，也不是只发布更新公告的页面。仓库持续记录产品为什么这样做、功能实际走到哪里、哪些问题返工过，以及每项能力如何回到源码和测试。

> [阅读完整开发历程：从浏览器MVP、桌面化、AI可用性返工，到项目库与开源发布](docs/development-history.md)

| 入口 | 适合谁 | 内容 |
|---|---|---|
| [5分钟启动](#9-安装测试与运行) | 第一次使用 | 安装、验证、启动和安全试运行 |
| [功能与证据](#3-完整功能与证据) | 用户、开发者 | 输入、处理、输出、状态、源码和测试 |
| [开发历程](docs/development-history.md) | 维护者、贡献者 | 真实需求、决策、失败、返工和提交 |
| [使用说明书](docs/使用说明书.md) | 软件用户 | 从盒型、贴图、工艺到导出的完整操作 |
| [当前边界](#10-当前状态限制与计划) | 所有人 | 实验性能力、不支持项和已知风险 |

## 目前走到哪里

| 时间 | 可追溯阶段 | 当前结果 | 公开证据 |
|---|---|---|---|
| 2026-07-07 | 浏览器MVP | 建立六面贴图、3D预览和无假按钮原则 | [功能对照清单](docs/功能对照清单.md) |
| 2026-07-08 | 产品边界 | 不替代专业印前，聚焦本地预览与交付 | [竞品分析](docs/市场竞品分析与优化建议.md) |
| 2026-07-09 | 桌面化 | 增加Electron、项目交换和真实性核查 | [真实性报告](docs/功能真实性检验报告.md) |
| 2026-07-11—12 | UI与AI返工 | 修复滚动、遮挡、原生下拉和模型闪黑体验 | [开发历程](docs/development-history.md#2026-07-11至2026-07-12玻璃界面与ai可用性返工) |
| 2026-07-13—14 | 可靠性 | 项目库、版本、缩略图、自动保存和密钥保护 | [设计规格](docs/superpowers/specs/2026-07-13-project-library-version-history-design.md) |
| 2026-09-07 | 首次开源 | 建立公开仓库和首个可验证Git快照 | [`478817b`](https://github.com/Elana-va/wangwang-packaging-studio/commit/478817b874679ff368745005609f232679065b0a) |
| 2026-09-10 | 证据化文档 | README、开发日志与自动追溯校验 | [`6f6affe`](https://github.com/Elana-va/wangwang-packaging-studio/commit/6f6affeffa57943db139aa3694e1334e7b5af462) |

当前版本为 **MVP / 试运行版**，不是生产级结构设计或印前制版系统。下文使用以下证据标记：

- `代码证据`：当前源码中存在执行路径；
- `测试证据`：仓库中的自动化验证覆盖该行为；
- `运行记录`：已有真实浏览器或桌面试运行记录；
- `设计决策`：已有规格或调研文档记录；
- `实验性支持`：代码存在，但真实外部环境尚未充分验证；
- `后续计划`：当前没有实现，不能按现有功能使用。

![整体工作台](screenshots/verify_02_sample_loaded.png)

上图是整体工作台的真实验证截图。用户可以在左侧切换项目、盒型、印刷图、工艺、AI和导出步骤，在中央旋转3D包装，在右侧编辑当前步骤参数。`运行记录`：[57项浏览器与导出验证](reports/mvp_verification_report.md)。

## 1. 项目定位

### 解决的问题

包装视觉提案通常分散在平面设计软件、3D软件、文件夹和聊天工具中。修改一张图后，设计人员往往还要重新贴图、调整视角、截图并整理交付文件。项目最早保留的功能清单把需求限定为“包装效果预览、六面贴图、工艺层和真实导出”，见 `docs/功能对照清单.md`。

本项目把这些动作收拢到一个本地桌面工作台：

1. 接收盒型尺寸、六面图片和透明工艺Mask；
2. 在Three.js场景中生成可交互包装模型；
3. 让用户检查构图、跨面关系和局部工艺；
4. 保存项目及版本；
5. 输出PNG、GLB、项目文件或客户交付包。

### 面向用户

- 包装设计师：快速检查六面图和效果方向；
- 电商、跨境和品牌团队：制作客户提案与商品包装预览；
- POD及包装业务人员：整理可追溯的素材和交付文件；
- Three.js/Electron开发者：研究本地3D包装编辑与导出流程。

这些用户分组来自 `docs/市场竞品分析与优化建议.md`，不是对市场规模或商业结果的承诺。

### 与普通脚本或聊天机器人的区别

- 不是一次性脚本：项目、版本、缩略图、回收站和资产会持久化；
- 不是聊天机器人：AI只是可选辅助模块，核心功能不依赖AI；
- 不是纯自动化：应用图片、确认工艺和执行交付仍由用户决定；
- 不是云端SaaS：当前没有账号系统、服务器、数据库或多人协作。

## 2. 项目背景与技术路线

### 原始需求

最早可公开追溯的文档日期为2026-07-07。`docs/功能对照清单.md`记录了浏览器MVP阶段的核心要求：真实3D预览、六面贴图、工艺层、PNG/GLB导出，并明确要求界面不得保留虚假按钮。2026-07-09的 `docs/功能真实性检验报告.md`进一步逐项核查按钮是否连接真实执行逻辑。

### 为什么使用当前平台

- **React**负责多工作区UI和编辑状态，组件入口位于`src/main.jsx`和`src/components/`；
- **Three.js**直接承担纹理、工艺材质、相机和GLB导出，核心位于`src/components/BoxPreview.jsx`；
- **Electron**提供Windows文件选择、项目库、系统密钥保护和桌面打包，入口位于`electron/main.cjs`；
- **本地文件系统**保存项目和内容寻址资产，没有引入数据库或云账号；
- **Provider适配器**隔离第三方AI差异，位于`electron/ai-providers/`。

### 讨论过但没有采用的方向

根据 `docs/市场竞品分析与优化建议.md` 和后续规格，以下方向未作为当前阶段方案：

- **完整云端SaaS**：当前没有服务器、账号和同步基础，先保证本地可交付链路；
- **直接替代Esko等专业印前系统**：项目不具备生产级刀模、ICC、陷印和专色能力；
- **浏览器版承担全部能力**：浏览器无法安全提供项目文件系统和OS密钥保护，因此正式形态选择Electron；
- **把AI固定为单一厂商**：当前保留Seedream、Agent Plan、DeepSeek及OpenAI兼容配置，但真实联网能力仍标为实验性；
- **静默自动应用AI结果**：当前生成结果必须由用户选择包装面并确认应用。

## 3. 完整功能与证据

| 模块 | 输入 | 处理 | 输出 | 状态 | 核心代码 | 测试证据 |
|---|---|---|---|---|---|---|
| 盒型与尺寸 | 盒型、长宽高、纸张、膜面 | 校验尺寸并更新3D几何体与材质 | 盒体预览和项目参数 | 已实现 | `src/components/BoxInspector.jsx`、`src/components/BoxPreview.jsx` | `tools/verify_mvp.mjs`、`tools/verify_print_preflight.mjs` |
| 六面印刷图 | PNG/JPEG/WebP图片 | 按面保存纹理，支持旋转、翻转、缩放和位移 | 3D表面贴图 | 已实现 | `src/components/PrintProductionInspector.jsx`、`src/utils/studio.js` | `tools/verify_mvp.mjs` |
| 工艺层 | 透明PNG Mask、工艺类型和强度 | 根据Mask生成独立材质Overlay | 烫金、玫瑰金、烫银或局部UV预览 | 已实现，视觉模拟 | `src/components/PrintCraftInspector.jsx`、`src/components/BoxPreview.jsx` | `tools/verify_mvp.mjs` |
| Mask编辑 | 上传图或画笔操作 | Canvas绘制、擦除和保存 | 透明工艺Mask | 已实现 | `src/components/CraftMaskEditor.jsx` | `tools/verify_mvp.mjs` |
| 项目保存 | 项目状态和预览缩略图 | 校验、清理敏感字段、原子写入 | 项目记录和版本 | 已实现 | `electron/project-library.cjs`、`src/hooks/useProjectLibrary.js` | `tools/verify_project_library_fs.mjs` |
| 资产管理 | 印刷图、工艺图 | SHA-256内容寻址、去重和引用还原 | `assets/<hash>.<ext>` | 已实现 | `electron/project-library.cjs` | `tools/verify_project_library_fs.mjs` |
| 历史版本 | 手动/自动保存快照 | 保存元数据、缩略图和变更摘要 | 可恢复版本 | 已实现 | `src/domain/project-library.js`、`src/components/VersionHistoryView.jsx` | `tools/verify_project_library.mjs` |
| 自动保存与恢复 | 已保存项目、间隔设置、恢复快照 | 空闲时定时保存；崩溃恢复文件原子替换 | 新版本或恢复提示 | 已实现 | `src/hooks/useAutosave.js`、`src/domain/autosave.js` | `tools/verify_autosave.mjs`、`tools/verify_persistence_safety.mjs` |
| 撤销与重做 | 项目编辑操作 | 最近30步状态历史、连续操作合并 | 恢复后的项目状态 | 已实现 | `src/hooks/useProjectHistory.js` | `tools/verify_project_history.mjs` |
| 印前检查 | 尺寸、图片像素、出血、安全区 | 计算DPI和风险项 | 阻断项、警告、SVG参考刀版 | 基础实现 | `src/domain/print-preflight.js` | `tools/verify_print_preflight.mjs` |
| PNG导出 | 当前相机和导出尺寸 | WebGL捕获 | 普通或透明PNG | 已实现 | `src/components/BoxPreview.jsx`、`src/hooks/useExportController.js` | `tools/verify_mvp.mjs` |
| GLB导出 | 当前模型、纹理和工艺层 | GLTFExporter序列化 | 二进制GLB | 已实现 | `src/components/BoxPreview.jsx` | `tools/verify_mvp.mjs` |
| 客户交付包 | 项目、预览、素材和模型 | 本地ZIP组装 | ZIP、HTML索引、JSON、图片、GLB和说明 | 已实现 | `src/hooks/useExportController.js`、`src/utils/studio.js` | `tools/verify_mvp.mjs`、`tools/verify_export_preflight.mjs` |
| AI提示词整理 | 产品名称、类型、风格、关键词 | 本地模板或文本Provider处理 | 包装方向提示词 | 已实现；联网模式实验性 | `electron/ai-providers/index.cjs`、`src/hooks/useAiController.js` | `tools/verify_ai_providers.mjs` |
| AI生图 | 提示词、Provider配置 | Seedream或OpenAI兼容请求 | Data URL图片和本地任务记录 | 实验性支持 | `electron/ai-providers/volcengine-seedream.cjs`、`electron/ai-providers/openai-compatible-image.cjs` | `tools/verify_ai_providers.mjs` |
| AI包装助手 | 包装Brief和任务类型 | Agent Plan、DeepSeek或兼容文本接口 | 包装建议文本 | 实验性支持 | `electron/ai-providers/agent-plan.cjs`、`src/hooks/useAiController.js` | `tools/verify_ai_providers.mjs`、`tools/verify_ai_task_history.mjs` |
| 多用户与云同步 | 无 | 无 | 无 | 明确不支持 | 无 | 无 |
| 生产级刀模/ICC/陷印 | 无 | 无 | 无 | 明确不支持 | 无 | 无 |
| 中台HTTP API/Webhook | 无 | 无 | 无 | 后续计划 | 无 | 无 |

`测试证据`：2026-07-14保存的真实浏览器验证记录为57项通过、0项失败，其中PNG为5,640,124字节、GLB为902,416字节、交付ZIP包含21项，详见 `reports/mvp_verification_report.md`。这组数字属于当日运行记录，不代表所有设备和第三方服务环境。

## 4. 从安装到交付的使用流程

```mermaid
flowchart TD
    A[克隆仓库并安装依赖] --> B[运行构建与本地验证]
    B --> C[启动 Electron 桌面端]
    C --> D{是否使用在线 AI}
    D -- 否 --> F[新建项目或载入示例]
    D -- 是 --> E[在应用内配置 Provider 与 API Key]
    E --> F
    F --> G[选择盒型并填写尺寸]
    G --> H[上传六面印刷图]
    H --> I[可选: 上传或编辑工艺 Mask]
    I --> J[旋转和缩放 3D 模型检查]
    J --> K{人工审核通过?}
    K -- 否 --> H
    K -- 是 --> L[保存项目和版本]
    L --> M[执行印前与导出预检]
    M --> N{存在阻断项?}
    N -- 是 --> G
    N -- 否 --> O[导出 PNG / GLB / SVG / ZIP]
    O --> P[检查导出回执和目标文件夹]
```

### 外部账号或服务连接

核心3D和导出能力不要求登录。只有AI功能需要用户在应用内填写相应Provider配置。密钥通过 `electron/secure-store.cjs` 保存，渲染层只读取掩码值。仓库没有`.env`模板，因为当前运行逻辑不从项目环境变量读取用户API Key。

### 数据读取与人工审核

图片通过系统文件选择器或拖拽进入应用，项目JSON由 `src/domain/project-document.js` 校验。AI生成结果不会自动覆盖包装面；用户需要选择目标面并执行应用。导出前由 `src/domain/export-preflight.js` 和 `src/domain/print-preflight.js`给出阻断项与风险。

### 日常监控与异常处理

当前没有后台服务和远程监控。用户通过保存状态、Toast、AI任务历史、导出回执和恢复提示观察运行情况。项目库写入失败会返回结构化错误，AI超时或取消会进入失败/取消状态。应用重启后，未完成AI任务被标记为中断，不会自动续跑。

## 5. 系统架构

```mermaid
flowchart LR
    User[用户] --> UI[React 工作台]
    UI --> Preview[Three.js 预览与导出]
    UI --> Domain[项目/历史/预检领域逻辑]
    UI --> Preload[Electron Preload 受控桥]
    Preload --> Main[Electron Main]
    Main --> Library[本地项目库与版本]
    Main --> Assets[SHA-256 内容寻址资产]
    Main --> Secure[OS safeStorage]
    Main --> Providers[AI Provider 适配器]
    Providers --> External[用户配置的第三方 AI 服务]
    Preview --> Files[PNG / GLB / ZIP / SVG]
```

本项目没有服务端和数据库。`electron/preload.cjs`只暴露明确列出的IPC操作；渲染进程没有直接文件系统权限。主要领域对象是项目、六面纹理、六面工艺层、项目版本、AI任务和导出结果。

### 保存时序

```mermaid
sequenceDiagram
    actor U as 用户
    participant R as React
    participant P as Preload IPC
    participant M as Electron Main
    participant L as Project Library
    U->>R: 保存项目
    R->>R: 创建项目快照与缩略图
    R->>P: projectLibrary.save(payload)
    P->>M: project-library:save
    M->>L: 校验ID、清理敏感字段
    L->>L: 图片转为SHA-256资产引用
    L->>L: 临时文件写入后原子重命名
    L-->>M: 项目、版本和元数据
    M-->>R: 成功或结构化错误
    R-->>U: 更新保存状态
```

### 错误、重试、恢复与幂等

- 项目写入使用临时文件和原子重命名，并对Windows的`EPERM`、`EBUSY`和`EACCES`做有限重试：`electron/project-library.cjs`；
- 相同图片按内容哈希去重，相同项目内容不会重复创建普通版本；
- 自动保存和手动保存共用写入互斥：`src/hooks/useAutosave.js`；
- 项目恢复快照可在异常退出后提示恢复：`src/domain/project-document.js`；
- AI取消使用`AbortController`，任务历史会删除凭证和图片Base64：`src/domain/ai-task-history.js`；
- AI请求没有跨重启幂等键，重试可能再次计费；
- 导出没有持久化任务ID，程序崩溃后不能续跑；
- 当前没有统一审计日志、全局限流器或远程告警。

## 6. 技术栈及职责

版本范围以 `package.json` 和 `pnpm-lock.yaml` 为准。

| 技术 | 配置版本 | 职责 | 选择依据 |
|---|---|---|---|
| JavaScript / JSX / CommonJS | 项目源码 | React界面、领域逻辑和Electron主进程 | 前后均使用Node生态，减少跨语言边界 |
| React | `^19.1.0` | 工作台、检查器、项目中心和任务状态 | 适合多面板状态驱动界面 |
| Three.js | `^0.178.0` | 场景、纹理、材质、相机和GLB | 直接在桌面WebView中提供WebGL能力 |
| Electron | `^43.0.0` | Windows桌面容器、IPC、文件系统和safeStorage | 浏览器版无法提供完整本地能力 |
| Vite | `^7.0.0` | 开发服务器和生产构建 | React开发与按需分包 |
| Playwright Core | `^1.61.1` | 浏览器界面和导出验证 | 可以检查真实DOM、WebGL画面和下载文件 |
| pnpm | 锁文件管理 | 依赖安装和脚本执行 | 保持依赖解析可复现 |

数据库：**无**。调度器：**无独立服务**，只有前端自动保存定时器。服务端：**无**。

## 7. 安全边界

- 默认本地运行，不监听公网业务接口；
- AI结果不会自动应用，导出和发布不会自动执行；
- 写入项目需要用户保存或满足已配置的自动保存条件；
- API Key由Electron `safeStorage`加密并存放在当前系统用户数据目录；
- `.gitignore`排除`.env`、证书、依赖、构建产物、日志、测试下载和内部报告；
- 项目文档和AI任务历史都会递归剔除敏感字段；
- 应用使用单实例锁，降低多个实例同时写项目库的风险；
- 项目ID、内部路径、符号链接、缩略图签名和大小均有校验；
- 当前没有全局kill switch、Provider额度限流、域名白名单或组织权限系统；
- 人工审核是当前主要安全门：用户确认AI结果、目标包装面、预检和最终导出；
- 当前不能直接暴露到公网，因为没有身份认证、租户隔离、请求限流、CSRF策略、远程审计和服务端密钥管理。

禁止将本项目用于窃取凭证、绕过第三方服务授权、处理无权使用的客户素材，或在未经专业复核时把参考刀版直接投入批量生产。

安全实现：`electron/key-protection.cjs`、`electron/secure-store.cjs`、`src/domain/project-document.js`、`src/domain/ai-task-history.js`。测试：`tools/verify_key_protection.mjs`、`tools/verify_project_safety.mjs`。

## 8. 界面介绍

### 整体工作台与核心流程

![整体工作台](screenshots/verify_02_sample_loaded.png)

该页面覆盖盒型、六面印刷、工艺和3D检查。用户可以旋转模型、编辑当前包装面，并从左侧流程状态判断哪些步骤已完成。

### AI连接与生成流程

![AI辅助界面](screenshots/verify_04_ai_workflow.png)

该页面把连接设置、包装Brief、任务操作和生成结果分区。用户可以选择Provider、保存本地配置、生成内容、取消任务，并在确认后把图片应用到指定面。该截图只证明界面和本地流程，不证明第三方账号始终可用。

项目没有独立“系统管理后台”截图，因为当前不存在账号、服务器或远程安全控制台。

## 9. 安装、测试与运行

### 环境要求

- Windows 10/11：当前主要验证平台；
- Node.js 20或更高版本；
- pnpm 9或更高版本；
- 支持WebGL的显卡与驱动；
- 建议至少8 GB内存。

macOS和Linux：源码理论上可由Electron运行，但仓库没有对应安装包、系统文件选择器回归和发布验证，因此标记为**未验证**。

### 克隆与安装

```bash
git clone https://github.com/Shangye2025/wangwang-packaging-studio.git
cd wangwang-packaging-studio
pnpm install
```

### 第一次安全试运行

```bash
pnpm run build
node tools/verify_project_roundtrip.mjs
node tools/verify_project_library_fs.mjs
pnpm run verify:ai
pnpm run desktop:build
```

第一次运行建议先载入内置示例，不填写真实客户资料，也不配置生产API Key。确认3D预览、保存和本地导出正常后，再在应用中配置个人Provider。

### 开发与桌面启动

```bash
pnpm run dev
pnpm run desktop
```

开发服务器默认使用`http://127.0.0.1:5174/`。浏览器模式不具备完整Electron项目库和安全存储能力。

### Windows打包

```bash
pnpm run pack:manual-win
pnpm run pack:win-folder
pnpm run dist:win
```

产物写入被Git忽略的`release/`目录。

### 环境变量

| 变量 | 用途 | 用户是否需要设置 |
|---|---|---|
| `VITE_DEV_SERVER_URL` | Electron开发模式加载Vite地址 | 通常由开发流程设置 |
| `ELECTRON_SMOKE_TEST` | 启用桌面烟雾测试路径 | 仅测试脚本使用 |

AI密钥不通过仓库环境变量配置，而是在桌面应用内保存。

### 常见问题

- 白屏或启动慢：先运行`pnpm run build`，检查Node版本、显卡驱动和开发服务器；
- 浏览器版没有项目文件夹能力：使用Electron桌面模式；
- 图片变形：在印刷图面板调整填充、缩放和位移；
- 工艺不可见：确认当前在工艺层、目标面存在Mask且强度不为零；
- AI返回权限或模型不存在：检查Provider账号是否已开通对应模型；
- GLB显示有差异：查看器的色彩管理和材质实现可能不同；
- 更完整的用户说明：`docs/使用说明书.md`。

### 2026-09-10本次验证结果

- 实际执行`tools/`中18个以`verify_`开头的`.mjs`脚本，18个脚本全部通过；
- `tools/verify_mvp.mjs`实际完成57项浏览器和导出检查；
- 本次生成普通PNG 5,698,323字节；
- 本次生成透明PNG 1,401,331字节，四角Alpha均为0；
- 本次生成GLB 909,124字节，二进制标识为`glTF`，包含15张嵌入图片和19个材质；
- 本次客户交付ZIP包含21项；
- `python -m pytest -q`与`python -m ruff check src tests`不适用：仓库没有Python源码或Python测试，测试栈是Node.js和Playwright。

这些数字来自本次实际命令输出，不推导为其他操作系统、显卡或真实第三方AI账号的通过结论。

## 10. 当前状态、限制与计划

### 已完成并有证据

- 六面贴图、盒型尺寸和Three.js预览；
- 独立工艺Mask和四种视觉工艺；
- 项目中心、缩略图、版本、回收站、自动保存和恢复；
- PNG、透明PNG、多视角PNG、GLB、SVG和ZIP导出；
- 基础印前和导出预检；
- AI Provider协议、取消和脱敏任务历史。

### 实验性支持

- Agent Plan、DeepSeek、Seedream和OpenAI兼容接口；
- 不同GLB查看器中的工艺材质一致性；
- 非Windows系统运行。

### 明确不支持

- 生产级参数化刀模、ICC转换、陷印、专色和油墨管理；
- 原生 AI 矢量稿和 PSD 图层编辑；PSD 导入使用合成图，PDF 整版图导入使用第一页；
- 多用户、云同步、订单、SKU和计费；
- HTTP API、Webhook、MCP Server和远程任务调度；
- 无人审核的自动发布或生产下单。

### 已知风险

- 第三方AI模型、Endpoint、价格和权限可能变化；
- AI请求没有跨重启幂等和任务续跑；
- 大尺寸图片与复杂工艺可能增加GPU和内存压力；
- 导出任务没有持久化任务ID；
- Electron当前未形成可直接暴露到公网的安全边界；
- 示例图、图标和项目名称用于本项目展示，衍生发行前应确认相应素材与品牌权利。

### 后续计划

- 参数化盒型和跨面UV编辑；
- 更严格的印前数据和色彩检查；
- 持久化导出任务、结果哈希和失败恢复；
- SKU与外部项目引用；
- 面向派笙AI中台的受控本地连接器；
- macOS适配、CI和更多视觉回归环境。

## 11. 开发与可追溯性

- 开发历程：`docs/development-history.md`
- 功能真实性检查：`docs/功能真实性检验报告.md`
- 使用说明：`docs/使用说明书.md`
- 设计规格：`docs/superpowers/specs/`
- 文档引用校验：`tools/verify_document_traceability.mjs`
- 贡献指南：[CONTRIBUTING.md](CONTRIBUTING.md)
- 安全政策：[SECURITY.md](SECURITY.md)

需要注意：项目在2026-09-07才初始化Git，因此更早的阶段没有可验证的提交哈希。开发历程不会给这些阶段伪造提交，而是分别引用当时保留的设计文档、运行记录、当前源码和测试。

## 12. 开源许可与免责声明

代码采用[MIT License](LICENSE)。包装尺寸、刀版、工艺、色彩和印前结果必须由合格人员复核。本软件按“现状”提供，不构成生产认证或第三方AI服务可用性保证。
