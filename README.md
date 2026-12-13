# 汪汪队包装生成 · Shangye2025 二次开发版

**原作者是 Elana（GitHub 用户名 Elana-va）。** Elana 和原项目贡献者开发并开源了 WangWang Packaging Studio，让设计者可以为纸盒六面贴图、预览烫金和局部 UV、保存项目，并导出效果图与 3D 模型。感谢他们公开了工作台的源码和开发记录。[原作者主页](https://github.com/Elana-va) · [原项目仓库](https://github.com/Elana-va/wangwang-packaging-studio)

**Shangye2025 维护这个二创分支及其 Windows 便携版。** 这个版本沿用原作的编辑流程，把纸盒的开合过程与平面刀模放在一起，方便在打样前检查插舌、侧翼和印刷图的位置。[下载 Windows x64 便携版](https://github.com/Shangye2025/wangwang-packaging-studio/releases/latest) · [使用手册](docs/使用说明书.md) · [二创开发历程](docs/development-history.md)

## 第一次使用

1. 在 Release 的 **Assets** 中下载 Windows x64 便携程序 ZIP，完整解压到可写文件夹，双击 **汪汪队包装生成.exe**。
2. 在顶部「⋯」菜单选择「载入示例包装」。进入「盒型」，选择「翻盖飞机盒」，拖动预览下方的开合滑杆，观察前插舌怎样进出盒体。
3. 切换到「2D+3D 分屏」，对照摊开的印刷图和折起的盒面。需要交付时，从「导出」选择效果图、模型或刀模格式。

标题栏的 **更新日志** 按日期和版本列出本分支的改动，可离线查看。在同一窗口用项目标签切换设计，标签上的圆点表示该稿还有未保存的修改。

便携版将项目保存在程序旁的 `data` 文件夹。备份或换电脑前，请关闭程序，再复制整个解压目录。

## 打开源包继续编辑

1. 启动软件，在顶栏「新建」和「保存」之间点击 **打开**，或按 **Ctrl+O**。
2. 直接选中设计师从「导出 → 可编辑源文件 ZIP」生成的 `项目名-editable.zip`，无需解压。若已解压，也可以选择包内的 `project/project.json`。
3. 打开另一份源包后，可在顶栏点原项目的标签切回。修改盒型、尺寸或贴图后，点 **保存**（Ctrl+S）。下次在这台电脑上，从「项目中心」打开已保存的改稿。
4. 要在另一台电脑继续编辑或把改稿发给同事，再选一次「导出 → 可编辑源文件 ZIP」，发送新生成的 ZIP。

## 这个分支改了什么

原作已经提供 React、Three.js 和 Electron 工作台，以及六面贴图、工艺蒙版、项目库、版本恢复、PNG 和 GLB 导出。本分支从上游提交 `5aedcd1` 继续开发。[原作在分叉时的说明](https://github.com/Elana-va/wangwang-packaging-studio/blob/5aedcd1cac1c00fde3603d6fc8c4e88e3050c111/README.md)

| 使用场景 | 二创版的变化 |
| --- | --- |
| 检查盒子怎么打开 | 为翻盖飞机盒、平口箱、天地盖、舌插盖自锁底盒、直插盒、反插盒、挂孔盒和手提纸袋提供可调开合预览。修正飞机盒插舌、浅天地盖和窄纸袋在特定开合位置的穿模。 |
| 对照整版印刷图 | 在 2D 刀模上对齐整版图，也可以分屏检查相同图案折到哪个面。调整纸板厚度时，可查看制造尺寸、内尺寸和外尺寸。 |
| 交付四色印刷和模切 | 桌面印前版可导出无刀线的 ISO Coated v2 300% 四色 PDF/TIFF、带版外标记的 PDF、独立 CUT 实线 / FOLD 虚线毫米 DXF，以及套位核对稿和 3D 参考图。 |
| 继续改稿或免字体印刷 | 可编辑源包保存工程、SVG 分层版面和原件。转曲印刷包将支持的嵌字 PDF 转换为实际矢量轮廓，输出净稿与带标记稿。导出面板显示写盘进度并提供默认关闭的本地日志。 |
| 编辑尺寸和切换视图 | 尺寸输入框支持清空后重输，键盘可操作盒型菜单和视图切换。保存进行中继续编辑时，新修改仍会显示为待保存。 |

当前源码支持在 2D 刀模和 3D 模型之间点选定位，按文字朝向箭头调整贴图，用「4K 出图」导出当前视角的棚拍或透明 PNG。要把工程带到另一台电脑，在桌面版顶栏「…」选择「保存便携工程」，复制单个 JSON 即可。已发布的便携包功能以对应版本说明为准。

彩盒生产栅格稿采用 300 DPI。大幅平口瓦楞箱可在「盒型 → 印刷参数」选用 200 DPI。两档均提示有效分辨率低于 300 DPI 的原稿。生产导出会回读内嵌的原始图稿，检查出血边缘和可提取的 PDF 文字，位图和已转曲文字仍需人工复核。单独导出 PDF 可选纯图案、带刀线对位和独立矢量刀模。对位版只供校对。

厚板提供 5 mm 出血建议。开启单黑保留后，JPEG 压缩造成轻微色差的暗灰文字也按单黑处理。

当前定位为 **MVP / 试运行版**。四色工单采用 FOGRA39 涂布纸条件，印厂需确认材料、机台及加工公差。自动陷印与烫印版制版明确不支持。第三方 AI 接口属于实验性支持，使用贴图、开合预览和本地导出均无需配置 AI。应用按本地桌面工作台设计，当前不能直接暴露到公网。

## 从源码运行

准备 Node.js 22.13 或更高版本和 pnpm，在终端执行以下命令启动桌面版。

```sh
git clone https://github.com/Shangye2025/wangwang-packaging-studio.git
cd wangwang-packaging-studio
pnpm install --frozen-lockfile
pnpm run desktop:build
```

修改开合结构后，运行 `node tools/verify_box_rig.mjs` 检查各盒型在不同尺寸、厚度和开合进度下的姿态。针对本分支提交修复时，请附上盒型、尺寸、纸板厚度和出现问题的开合百分比，便于重现。[本分支 Pull Requests](https://github.com/Shangye2025/wangwang-packaging-studio/pulls)

构建带离线转曲引擎的 Windows 便携版时，先在 PowerShell 中执行 `./tools/prepare_outline_engine.ps1`。可用 `-SevenZip` 指定 7-Zip 程序的位置。脚本校验官方 Windows 程序和对应源码的 SHA-256。随后运行 `pnpm run pack:dir`。便携包的程序目录内含 `portable.mode`，在可写目录启动时会在旁边建立项目库。

## 许可与署名

本分支沿用原作的 MIT 许可证。原版权声明为 `Copyright (c) 2026 WangWang Packaging Studio contributors`。再分发源码或软件副本时，请一并保留版权声明和许可文本。[MIT 许可证全文](LICENSE)

Windows 印前便携包中的 Ghostscript 10.08.0 由 Artifex 及其贡献者开发，使用 GNU AGPL v3。随包的 `resources/press-tools/ghostscript/doc/COPYING` 和同目录源码归档记录其许可及源码。`resources` 内的应用与其他依赖各自保留其许可。[Ghostscript 官方发布](https://github.com/ArtifexSoftware/ghostpdl-downloads/releases/tag/gs10080)
