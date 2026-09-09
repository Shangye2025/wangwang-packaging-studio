<p align="center">
  <img src="../public/app-icon.png" width="88" alt="汪汪队包装生成图标">
</p>

<h1 align="center">开发历程：从包装预览原型到可追溯的开源桌面工具</h1>

> 这是一篇持续更新的工程复盘。最后更新：2026-09-10。

汪汪队包装生成不是按一张完整蓝图一次完成的。它是在真实试用、故障反馈、产品取舍和持续验证中逐步形成的。每个阶段都说明当时为什么做、采用了什么方案、哪些地方返工，以及今天如何从代码和测试核对结果。

本文不会公开私人源码、用户素材、供应商凭证或本地项目数据。所有日期、功能、技术决策、故障和测试结论均指向当前仓库中的代码、测试、设计文档、运行记录或真实Git提交。

**快速入口**：[返回README](../README.md) · [查看57项运行记录](../reports/mvp_verification_report.md) · [功能真实性报告](功能真实性检验报告.md) · [使用说明书](使用说明书.md)

## 一条不断变化的主线

```mermaid
flowchart LR
    A[2026-07-07<br>浏览器MVP] --> B[2026-07-09<br>Windows桌面化]
    B --> C[2026-07-11—12<br>玻璃UI与AI返工]
    C --> D[2026-07-13<br>工作流可靠性]
    D --> E[2026-07-14<br>项目库与数据安全]
    E --> F[2026-09-07<br>首次开源]
    F --> G[2026-09-10<br>证据化文档]
```

这条路线不是预先写好的功能排期。滚动失效、反馈遮挡按钮、原生下拉破坏主题、尺寸输入触发模型闪黑、项目切换可能丢修改、Base64资产重复膨胀等问题，都推动了下一阶段的技术选择。

## 阶段总览

| 阶段 | 主要变化 | 证据类型 | 代表入口 |
|---|---|---|---|
| 2026-07-07 | 六面贴图、3D预览、无假按钮原则 | 文档、代码、测试、运行记录 | `docs/功能对照清单.md` |
| 2026-07-08 | 竞品研究与产品边界 | 调研文档、代码 | `docs/市场竞品分析与优化建议.md` |
| 2026-07-09 | Electron桌面化、项目交换 | 文档、代码、测试 | `electron/main.cjs` |
| 2026-07-11—12 | 深色玻璃UI与AI交互返工 | 代码、测试、运行记录 | `src/components/AiInspector.jsx` |
| 2026-07-13 | 撤销、恢复、预检和任务追踪 | 设计规格、代码、测试 | `src/hooks/useProjectHistory.js` |
| 2026-07-14 | 项目库、版本、缩略图、自动保存和密钥保护 | 设计规格、代码、测试 | `electron/project-library.cjs` |
| 2026-09-07 | 首次公开Git快照 | Git提交 | `478817b874679ff368745005609f232679065b0a` |
| 2026-09-10 | README与开发历程证据化 | Git提交、文档校验 | `6f6affeffa57943db139aa3694e1334e7b5af462` |

---

## 证据边界

项目直到2026-09-07才初始化Git。当前能够证明的最早提交是：

- `478817b874679ff368745005609f232679065b0a`：Initial open-source release。

因此：

- 2026-07-07至2026-07-14的阶段不能称为“由Git提交证明”；
- 这些阶段使用当时保留的文档日期、设计规格、运行报告、当前源码和自动化测试作为证据；
- 当前源码只能证明功能现状，不能单独证明某一行代码具体在哪一天完成；
- 文档中的失败记录来自保留的审查与设计记录，不补写未留证据的故障；
- 在线AI没有真实生产Key验证记录，不描述为生产可用。

证据标记：`Git证据`、`代码证据`、`测试证据`、`运行记录`、`设计决策`、`后续计划`。

## 2026-07-07：浏览器MVP与“无假按钮”基线

### 当时的需求

最早保留的 `docs/功能对照清单.md` 将产品定义为包装效果预览工具。核心目标是让用户设置盒体尺寸、上传六面印刷图、查看3D模型，并导出可验证的结果。

需求中特别强调界面不能只有按钮外观而没有执行逻辑，因此文档建立了“真实可用、部分实现、未实现”的状态区分。

### 当时存在的问题

- 项目最初以浏览器MVP为主，无法直接安全访问本地项目目录；
- 工艺层、项目归档和桌面能力仍处于早期范围；
- 功能是否真实连接执行逻辑需要逐项验证。

### 技术决策

选择React加Three.js，而不是预先渲染静态包装图片。

选择原因：

- 六个包装面可以分别更新；
- 用户可以旋转相机检查不同方向；
- 同一场景可以继续用于PNG和GLB输出；
- UI状态和3D材质可以由同一个项目对象驱动。

### 实现内容

- 工作台入口：`src/main.jsx`
- 盒型与初始数据：`src/utils/studio.js`
- 3D模型、纹理和相机：`src/components/BoxPreview.jsx`
- 六步工作流状态：`src/domain/workflow-status.js`
- 盒型参数界面：`src/components/BoxInspector.jsx`

### 测试与文档证据

- `设计决策`：`docs/功能对照清单.md`
- `测试证据`：`tools/verify_mvp.mjs`
- `运行记录`：`reports/mvp_verification_report.md`

### 代表性提交

无。该阶段发生在Git初始化之前。

### 阶段结果

形成了当前应用仍在使用的基本结构：左侧工作流、中央3D预览和右侧属性检查器。该阶段没有证明生产级刀版或完整桌面项目管理已经存在。

## 2026-07-08：竞品调研与产品边界收敛

### 当时的需求

用户要求参考市场上的包装软件，判断现有工艺、3D和导出功能是否有价值，并确定后续优化顺序。

### 讨论过的方案

`docs/市场竞品分析与优化建议.md`记录了对Pacdora、Packify.ai、Boxshot、Esko Studio、Adobe Substance 3D Stager、Packly、Packhelp及Canva/Smartmockups的比较。

讨论范围包括：

- 做在线包装SaaS；
- 做专业印前结构软件；
- 做电商快速样机工具；
- 在现有本地工具中增加AI差异化能力。

### 最终采用的方案

当前实现选择“本地包装预览与交付辅助工具”，没有直接复制大型专业软件的完整能力。

选择原因：

- 当前代码基础适合实时3D和本地导出；
- 生产级结构和印前系统所需的专业数据范围远超MVP；
- 用户当时更需要快速看到六面包装效果并交付预览；
- 本地桌面形态更容易管理素材和输出文件。

### 实现影响

- 盒型定义：`src/utils/studio.js`
- 导出预检：`src/domain/export-preflight.js`
- 印前基础检查：`src/domain/print-preflight.js`
- 导出控制：`src/hooks/useExportController.js`

### 测试证据

- `tools/verify_export_preflight.mjs`
- `tools/verify_print_preflight.mjs`
- `tools/verify_mvp.mjs`

### 代表性提交

无。该阶段发生在Git初始化之前。

### 阶段结果

明确不把SVG参考刀版、基础DPI提示和3D工艺模拟宣传为生产级制版系统。这一边界延续到当前README。

## 2026-07-09：桌面化、项目交换与功能真实性核查

### 当时的需求

用户需要软件能够保存项目、导入导出JSON和文件夹，并以Windows软件运行；同时要求检查每个可见按钮是否真实工作。

### 当时存在的问题

`docs/功能真实性检验报告.md`记录了当时的核查结果：部分能力只在桌面端成立，浏览器环境无法提供文件夹选择和安全的系统写入。使用说明也需要明确PNG、GLB和ZIP分别用什么软件打开。

### 技术决策

采用Electron主进程和Preload白名单桥接，而不是在React渲染层直接启用Node.js。

选择原因：

- 需要系统文件选择器和本地目录；
- 需要隔离渲染层与文件系统权限；
- 桌面端后续需要OS密钥保护；
- 浏览器开发模式仍可保留用于快速UI验证。

### 实现内容

- Electron窗口和IPC：`electron/main.cjs`
- 受控渲染桥：`electron/preload.cjs`
- 项目文档校验与迁移：`src/domain/project-document.js`
- 项目加载、保存和文件夹交换：`src/hooks/useProjectController.js`
- Windows打包：`tools/create_manual_win_package.mjs`

### 测试证据

- `tools/verify_project_roundtrip.mjs`
- `tools/verify_release_contents.mjs`
- `tools/run_electron_smoke.ps1`
- `docs/十项优化执行记录.md`

### 遇到的问题和修复方式

- 浏览器与桌面能力边界容易混淆：界面根据Electron桥是否存在隐藏桌面专属操作；
- 原生系统对话框难以在普通浏览器测试中完整点击：增加Electron烟雾测试，但仍如实保留系统对话框覆盖有限的边界；
- 项目文档可能携带密钥字段：序列化时递归剔除敏感键。

### 代表性提交

无。该阶段发生在Git初始化之前。

### 阶段结果

应用从浏览器原型扩展为Windows桌面工具，并形成项目JSON、项目文件夹和交付文件的边界。完整用户流程记录在 `docs/使用说明书.md`。

## 2026-07-11至2026-07-12：玻璃界面与AI可用性返工

### 当时的需求

用户要求界面接近深色透明玻璃工作台，同时指出AI面板滚动、连接配置占用空间、生成按钮被反馈遮挡、结果不明显和3D背景不协调等问题。

### 第一次实现为什么不够

保留的界面与测试记录说明，早期修改偏重颜色和边框，信息层级、滚动区域和主操作位置仍不稳定。AI连接字段过多，结果区被挤压；原生下拉框也与深色界面不一致。

### 技术决策

- 使用内部`GlassSelect`替换原生选择器；
- 将检查器改为独立可滚动区域；
- 把连接配置、Brief、任务和结果拆成不同区域；
- 使用非阻塞Toast，不用遮挡主按钮的弹窗；
- AI结果必须选择目标面后人工应用；
- 3D背景、模型灯光和UI玻璃层分别处理，不用单一CSS滤镜覆盖整个应用。

### 实现内容

- 深色玻璃样式：`src/styles.css`、`src/workflow-hardening.css`
- 自定义选择器：`src/components/GlassSelect.jsx`
- AI检查器：`src/components/AiInspector.jsx`
- 面板布局与宽度：`src/hooks/usePanelLayout.js`
- Toast：`src/components/ToastStack.jsx`
- 3D背景与材质：`src/components/BoxPreview.jsx`

### 测试证据

- `tools/verify_mvp.mjs`检查原生Select替换、AI面板滚动、主操作不被遮挡、200%回流和控件可访问名称；
- `tools/verify_form_readability.mjs`检查文本框和状态颜色；
- `reports/mvp_verification_report.md`保存了实际界面与导出验证结果。

### 遇到的问题和修复方式

- AI面板无法滚动：为检查器建立独立滚动表面；
- 整理提示词反馈遮挡生图按钮：改成非阻塞状态反馈；
- 原生下拉菜单浅色弹层破坏主题：改用自绘`GlassSelect`；
- 数字输入每次按键触发模型重建和闪黑：调整为Enter或失焦提交，验证记录中明确检查编辑前后尺寸；
- 曝光默认值过高：将曝光纳入可见且可测试的渲染参数。

### 代表性提交

无。该阶段发生在Git初始化之前。

### 阶段结果

形成当前深色工作台、独立检查器滚动和AI结果人工应用流程。视觉一致性仍会受Windows缩放、WebGL和显卡驱动影响。

## 2026-07-13：从功能堆叠转向工作流与可靠性

### 当时的需求

用户要求自审软件是否真的完成，并列出仍未拆分的检查器、JSON测试、ZIP索引、撤销重做、AI联网、小屏、编码等问题。后续要求按六项加固计划执行。

### 技术决策

`docs/superpowers/specs/2026-07-13-project-library-version-history-design.md`把项目中心和版本历史定义为独立工作区，并要求项目库成为桌面端权威数据源。

同时采用：

- 项目、AI和导出控制器拆分；
- 全局撤销重做，而不是每个表单各自保存历史；
- 导出前统一预检和结果回执；
- AI任务历史必须剔除密钥；
- 恢复记录与普通项目保存分开。

### 实现内容

- 项目控制：`src/hooks/useProjectController.js`
- 项目库控制：`src/hooks/useProjectLibrary.js`
- 撤销重做：`src/hooks/useProjectHistory.js`
- AI控制：`src/hooks/useAiController.js`
- 导出控制：`src/hooks/useExportController.js`
- 项目中心：`src/components/ProjectLibraryView.jsx`
- 版本历史：`src/components/VersionHistoryView.jsx`
- 工作流状态：`src/domain/workflow-status.js`

### 测试证据

- `tools/verify_project_history.mjs`
- `tools/verify_project_roundtrip.mjs`
- `tools/verify_ai_task_history.mjs`
- `tools/verify_export_preflight.mjs`
- `tools/verify_project_library.mjs`

### 遇到的问题和修复方式

- 多处状态写入导致行为难以追踪：将项目、AI和导出动作收敛到Hooks；
- 未保存项目切换可能丢失编辑：统一进入未保存确认路径；
- AI任务仅显示忙碌但没有历史：增加UUID、完成/失败/取消状态和最近记录；
- 导出按钮执行后缺少结果信息：增加文件名、大小、耗时和打开目录入口；
- 旧项目JSON结构可能不兼容：项目文档升级到版本2并保留迁移解析。

### 代表性提交

无。该阶段发生在Git初始化之前。

### 阶段结果

项目不再只是一组可点击功能，开始具备保存、恢复、预检和失败反馈。测试证明当前代码路径，但在线AI仍未用真实生产Key验收。

## 2026-07-14：项目库、资产安全、缩略图与自动保存

### 当时的需求

用户要求项目中心显示真实缩略图、增加可配置自动保存、历史版本显示预览图、清理未引用图片资产，并增加基础CMYK/分辨率检查。

### 技术决策

项目库设计见：

- `docs/superpowers/specs/2026-07-13-project-library-version-history-design.md`
- `docs/superpowers/specs/2026-07-14-project-thumbnail-design.md`
- `docs/superpowers/specs/2026-07-14-configurable-autosave-design.md`

采用的关键方案：

- 项目元数据、项目文档、版本和回收站分开存储；
- 写入临时文件后原子重命名；
- 图片按SHA-256存储，项目只保存受控相对引用；
- 缩略图通过固定IPC读取，不允许渲染层传任意文件路径；
- 自动保存只作用于已手动保存过的脏项目，并避开AI、导出和其他保存任务；
- 密钥使用Electron `safeStorage`，旧明文设置读取后迁移；
- Electron启用单实例锁，降低并发写项目库风险。

### 实现内容

- 文件系统项目库：`electron/project-library.cjs`
- 项目元数据和版本策略：`src/domain/project-library.js`
- 项目库IPC：`electron/main.cjs`、`electron/preload.cjs`
- 密钥保护：`electron/key-protection.cjs`、`electron/secure-store.cjs`
- 自动保存：`src/domain/autosave.js`、`src/hooks/useAutosave.js`
- 项目缩略图：`src/components/ProjectLibraryView.jsx`
- 基础印前检查：`src/domain/print-preflight.js`

### 测试证据

- `tools/verify_project_library_fs.mjs`
- `tools/verify_project_thumbnail_ui.mjs`
- `tools/verify_autosave.mjs`
- `tools/verify_autosave_ui.mjs`
- `tools/verify_key_protection.mjs`
- `tools/verify_project_safety.mjs`
- `tools/verify_persistence_safety.mjs`
- `tools/verify_print_preflight.mjs`

### 遇到的问题和修复方式

- Windows文件占用导致重命名失败：只对`EPERM`、`EBUSY`、`EACCES`进行有限退避重试；
- 图片Base64重复写入每个版本导致体积增长：改为内容哈希资产和项目引用；
- 项目索引损坏可能阻止启动：提供索引重建、备份和回滚测试；
- 删除或重命名当前项目后编辑器状态可能不同步：项目库Hook同步活动项目状态；
- 缩略图接口若接受任意路径会扩大攻击面：只允许合法项目ID，并校验符号链接、PNG签名和5 MB上限；
- 自动保存可能与AI或导出并发：不满足空闲条件时跳过本轮，不堆积任务；
- API Key曾以普通JSON值保存：改用OS `safeStorage`并测试旧设置迁移。

### 运行记录

`reports/mvp_verification_report.md`记录了2026-07-14的57项通过、0项失败。该记录覆盖浏览器工作流、PNG、透明PNG、GLB和ZIP真实文件，不包含真实第三方AI账号成功验证。

### 代表性提交

无。该阶段发生在Git初始化之前。

### 阶段结果

本地项目数据、版本和密钥保护形成较完整的桌面边界，为后续开源和中台连接器提供基础。仍未实现服务器、多用户、远程任务和生产级印前系统。

## 2026-09-07：首次开源发布

### 当时的目标

将现有本地项目整理为公开GitHub仓库，并避免把依赖、打包产物、日志、测试下载、内部报告和密钥上传。

### 技术决策

- 使用MIT许可证，允许在保留许可证的条件下使用和修改；
- 保留`private: true`，因为项目不是准备发布到npm的库；
- 只提交源码、必要文档、示例素材和两张README截图；
- 通过`.gitignore`隔离本地依赖、构建与敏感文件；
- 添加`SECURITY.md`和`CONTRIBUTING.md`。

### 实现内容

- 开源首页：`README.md`
- 忽略规则：`.gitignore`
- 换行和二进制规则：`.gitattributes`
- 许可证：`LICENSE`
- 贡献指南：`CONTRIBUTING.md`
- 安全政策：`SECURITY.md`

### 代表性提交

- `478817b874679ff368745005609f232679065b0a`：Initial open-source release。

`Git证据`：该哈希已通过`git cat-file -e`验证。

### 验证结果

开源前执行生产构建及项目、自动保存、AI任务、Provider协议、密钥、印前和导出领域验证。候选文件还进行了凭证模式扫描。该提交是Git能够证明的第一个完整代码快照，不代表此前所有功能都在同一天开发。

### 阶段结果

仓库公开于GitHub，默认分支为`main`。此后功能演进才能由Git提交逐步证明。

## 2026-09-10：可追溯文档重构

### 当时的需求

用户要求README和开发历程不能写成宣传稿。每项功能、日期、测试数量、技术决策和失败记录都必须能够定位到Git、代码、测试、运行记录或已有文档。

### 技术决策

- README功能表同时列输入、处理、输出、状态、代码和测试；
- 使用Mermaid说明业务流程、架构和保存时序；
- 公开脱敏后的57项历史验证记录和三份项目库设计规格；
- 新增只读文档校验，验证文件、提交、链接、图片、绝对路径和凭证模式；
- 对Git初始化之前的阶段明确写“无代表性提交”。

### 实现内容

- 证据化README：`README.md`
- 本开发历程：`docs/development-history.md`
- 文档校验：`tools/verify_document_traceability.mjs`
- 公开运行记录：`reports/mvp_verification_report.md`

### 代表性提交

- `6f6affeffa57943db139aa3694e1334e7b5af462`：docs: add traceable project history and evidence。

该提交新增证据化README、开发历程、三份设计规格、脱敏运行记录和文档自动校验。

### 阶段结果

文档从功能介绍升级为“需求、决策、代码、测试、现状”的追踪入口。

### 本次验证结果

2026-09-10实际执行结果：

- `tools/`中18个以`verify_`开头的`.mjs`脚本全部通过；
- `tools/verify_mvp.mjs`包含57项通过、0项失败；
- 普通PNG为5,698,323字节；
- 透明PNG为1,401,331字节且四角透明；
- GLB为909,124字节，包含15张嵌入图片和19个材质；
- 客户交付ZIP包含21项；
- 文档校验检查13份公开Markdown，解析到2个真实提交、39个源码文件、18个测试文件、78个仓库路径和18个本地链接及图片；
- 本机绝对路径和疑似凭证均为0。

Python命令`python -m pytest -q`和`python -m ruff check src tests`不适用，因为项目没有Python源码或Python测试。对应验证使用Node.js脚本和Playwright执行。

## 关键提交索引

| 日期 | 提交 | 类型 | 内容 | 影响模块 | 验证 |
|---|---|---|---|---|---|
| 2026-09-07 | `478817b874679ff368745005609f232679065b0a` | chore | 首次整理并公开源码 | 全仓库 | 构建、领域测试、凭证扫描 |
| 2026-09-10 | `6f6affeffa57943db139aa3694e1334e7b5af462` | docs | 建立证据化README和开发历程 | 文档、验证脚本 | 文档追溯校验、18个验证脚本 |

说明：2026-07阶段发生在Git初始化之前，因此不虚构提交哈希。

## 功能、代码与测试追踪矩阵

| 功能 | 核心代码 | 测试 | 当前状态 |
|---|---|---|---|
| 3D盒体和六面贴图 | `src/components/BoxPreview.jsx` | `tools/verify_mvp.mjs` | 已实现 |
| 盒型和尺寸 | `src/components/BoxInspector.jsx` | `tools/verify_mvp.mjs`、`tools/verify_print_preflight.mjs` | 已实现 |
| 工艺Mask | `src/components/CraftMaskEditor.jsx`、`src/components/PrintCraftInspector.jsx` | `tools/verify_mvp.mjs` | 已实现，视觉模拟 |
| 项目文档 | `src/domain/project-document.js` | `tools/verify_project_roundtrip.mjs` | 已实现 |
| 本地项目库 | `electron/project-library.cjs` | `tools/verify_project_library_fs.mjs` | 已实现 |
| 项目缩略图 | `src/components/ProjectLibraryView.jsx`、`electron/project-library.cjs` | `tools/verify_project_thumbnail_ui.mjs` | 已实现 |
| 历史版本 | `src/domain/project-library.js`、`src/components/VersionHistoryView.jsx` | `tools/verify_project_library.mjs` | 已实现 |
| 自动保存 | `src/hooks/useAutosave.js` | `tools/verify_autosave.mjs`、`tools/verify_autosave_ui.mjs` | 已实现 |
| 崩溃恢复 | `src/domain/project-document.js`、`electron/main.cjs` | `tools/verify_persistence_safety.mjs` | 已实现 |
| 撤销重做 | `src/hooks/useProjectHistory.js` | `tools/verify_project_history.mjs` | 已实现 |
| PNG/透明PNG | `src/components/BoxPreview.jsx` | `tools/verify_mvp.mjs` | 已实现 |
| GLB | `src/components/BoxPreview.jsx` | `tools/verify_mvp.mjs` | 已实现 |
| 客户交付ZIP | `src/hooks/useExportController.js`、`src/utils/studio.js` | `tools/verify_mvp.mjs`、`tools/verify_export_preflight.mjs` | 已实现 |
| 基础印前检查 | `src/domain/print-preflight.js` | `tools/verify_print_preflight.mjs` | 部分实现 |
| AI任务历史与取消 | `src/domain/ai-task-history.js`、`src/hooks/useAiController.js` | `tools/verify_ai_task_history.mjs` | 已实现 |
| AI在线生图 | `electron/ai-providers/volcengine-seedream.cjs`、`electron/ai-providers/openai-compatible-image.cjs` | `tools/verify_ai_providers.mjs` | 实验性；无真实Key验收 |
| API Key保护 | `electron/key-protection.cjs`、`electron/secure-store.cjs` | `tools/verify_key_protection.mjs` | 已实现 |
| 多用户/云同步 | 无 | 无 | 不支持 |
| 生产级刀版和完整色彩系统 | 无 | 无 | 不支持 |
| 自动发布 | 无 | 无 | 不支持 |
| 中台连接器 | 无 | 无 | 后续计划 |

## 当前遗留问题

- 在线AI只验证请求格式、错误映射、取消和缺失配置，没有真实生产账号稳定性证据；
- 导出任务没有持久任务ID、跨重启恢复和幂等键；
- 项目没有SKU、订单、账号和团队权限对象；
- 基础刀版与DPI检查不能替代生产级印前；
- Electron没有公网服务安全边界；
- macOS和Linux未做发布验证；
- 早期开发没有Git提交，历史只能依赖保留文档与现有实现交叉核对。

## 可追溯性验收结果

2026-09-10已执行`tools/verify_document_traceability.mjs`。结果为：

- 引用2个可解析的真实Git提交；
- 引用39个存在的源码文件；
- 引用18个存在的测试文件；
- 检查13份公开Markdown中的绝对路径和凭证模式；
- 共验证78个仓库路径；
- 验证18个Markdown或HTML本地链接和图片；
- 本机绝对路径0项；
- 疑似凭证0项。

校验确认：

- 文档引用的源码和测试文件存在；
- 文档引用的提交能由Git解析；
- Markdown本地链接和图片存在；
- 文档不存在本机绝对路径；
- 文档不存在疑似真实API Key、Cookie、Token或私钥；
- README没有把明确不支持或实验性功能描述为生产能力。
