# 开发历程 · Shangye2025 二次开发版

WangWang Packaging Studio（汪汪队包装生成）的原作者是 **Elana（GitHub 用户名 Elana-va）**。原作把六面贴图、工艺蒙版、3D 预览和交付导出做成了一个可在本地使用的工作台。本仓库由 **Shangye2025** 从原项目分叉并维护，开发记录从分叉点开始。[Elana 的原项目](https://github.com/Elana-va/wangwang-packaging-studio) · [原作者撰写的开发历程](https://github.com/Elana-va/wangwang-packaging-studio/blob/5aedcd1cac1c00fde3603d6fc8c4e88e3050c111/docs/development-history.md)

## 分叉时已有的工作

上游首次公开源码的提交是 `478817b`，本分支以 `5aedcd1` 为起点。到这个版本，Elana 已经实现了 Electron 桌面端、Three.js 包装预览、按面调整印刷图和工艺蒙版、项目库与版本保存，以及 PNG、GLB 和交付包导出。仓库里 2026 年 7 月的功能清单、验证报告和设计记录属于上游的开发过程。[分叉时的源码与说明](https://github.com/Elana-va/wangwang-packaging-studio/tree/5aedcd1cac1c00fde3603d6fc8c4e88e3050c111)

## 二次开发从开盒预览开始

合拢时外观正常的纸盒，拖动滑杆后仍可能出现插舌穿过盒壁、盖裙嵌进底盒的问题。Shangye2025 在 `b6287e8` 中为八种盒型接入了可拖动的开合模型。飞机盒分段抬盖和退出插舌，天地盖按尺寸和纸厚留出套合间隙，手提纸袋侧褶随袋身撑开。模型和针对纸板相交的检查分别位于 `src/utils/box-rig.js` 和 `tools/verify_box_rig.mjs`。[查看二次开发提交](https://github.com/Shangye2025/wangwang-packaging-studio/commit/b6287e80fc100179df2dec0df238583863123070)

同一次发布还增加了平面刀模与 3D 分屏。设计者可以对照折线和各面位置，把整版印刷图对齐后再看折起的效果。盒型展开几何位于 `src/domain/dieline-engine.js`，整版图对齐界面位于 `src/components/SheetAlignDialog.jsx`。这一部分扩展了原作已有的六面贴图流程。[对照上游与首个二创版本](https://github.com/Shangye2025/wangwang-packaging-studio/compare/5aedcd1...b6287e8)

## 如何复核这次修复

- **开合几何**。运行 `node tools/verify_box_rig.mjs`。它对八种盒型分别使用七组尺寸和纸厚，以 0.5% 为步长从合拢检查到完全展开，共 11,256 个采样姿态，并检查滑杆跳回起点后的姿态。纸袋测试检查侧壁及侧褶的水平截面，提手和袋底另有不同的几何结构。
- **编辑交互**。桌面界面复查涵盖尺寸输入的确认与取消、用键盘选择盒型、分屏控件的可见范围，以及恢复提示与工具栏的位置。相关用例在 `tools/verify_editor_interactions.mjs` 和 `tools/verify_project_workflow_ui.mjs`。
- **便携使用**。原作已有 Windows 桌面程序和项目库。这个分支增加了随程序携带数据的模式。在可写目录解压发布包后，程序会把项目库放在程序旁的 `data` 中，迁移时可以连同整个文件夹一起复制。[当前操作手册](使用说明书.md)

## 署名与发行

本分支沿用上游 MIT 许可证，原版权声明为 **Copyright (c) 2026 WangWang Packaging Studio contributors**。上游仓库保存 Elana 的原作与原始开发记录；Shangye2025 的发行页提供本分支的源码和 Windows x64 便携包。[许可证原文](../LICENSE) · [二创版下载](https://github.com/Shangye2025/wangwang-packaging-studio/releases/latest) · [项目首页](../README.md)
