# 汪汪队包装生成 · Shangye2025 二次开发版

**原作者是 Elana（GitHub 用户名 Elana-va）。** Elana 和原项目贡献者开发并开源了 WangWang Packaging Studio，让设计者可以为纸盒六面贴图、预览烫金和局部 UV、保存项目，并导出效果图与 3D 模型。感谢他们公开了工作台的源码和开发记录。[原作者主页](https://github.com/Elana-va) · [原项目仓库](https://github.com/Elana-va/wangwang-packaging-studio)

**Shangye2025 维护这个二创分支及其 Windows 便携版。** 这个版本沿用原作的编辑流程，把纸盒的开合过程与平面刀模放在一起，方便在打样前检查插舌、侧翼和印刷图的位置。[下载 Windows x64 便携版](https://github.com/Shangye2025/wangwang-packaging-studio/releases/latest) · [使用手册](docs/使用说明书.md) · [二创开发历程](docs/development-history.md)

## 第一次使用

1. 打开下载页，在 **Assets** 中选择文件名含 `Windows-x64-Portable` 的 ZIP。完整解压到可写文件夹，双击 **汪汪队包装生成.exe**。
2. 在顶部「⋯」菜单选择「载入示例包装」。进入「盒型」，选择「翻盖飞机盒」，拖动预览下方的开合滑杆，观察前插舌怎样进出盒体。
3. 切换到「2D+3D 分屏」，对照摊开的印刷图和折起的盒面。需要交付时，从「导出」选择效果图、模型或刀模格式。

便携版将项目保存在程序旁的 `data` 文件夹。备份或换电脑前，请关闭程序，再复制整个解压目录。

## 这个分支改了什么

原作已经提供 React、Three.js 和 Electron 工作台，以及六面贴图、工艺蒙版、项目库、版本恢复、PNG 和 GLB 导出。本分支从上游提交 `5aedcd1` 继续开发。[原作在分叉时的说明](https://github.com/Elana-va/wangwang-packaging-studio/blob/5aedcd1cac1c00fde3603d6fc8c4e88e3050c111/README.md)

| 使用场景 | 二创版的变化 |
| --- | --- |
| 检查盒子怎么打开 | 为翻盖飞机盒、平口箱、天地盖、舌插盖自锁底盒、直插盒、反插盒、挂孔盒和手提纸袋提供可调开合预览。修正飞机盒插舌、浅天地盖和窄纸袋在特定开合位置的穿模。 |
| 对照整版印刷图 | 在 2D 刀模上对齐整版图，也可以分屏检查相同图案折到哪个面。调整纸板厚度时，可查看制造尺寸、内尺寸和外尺寸。 |
| 向印厂传递打样参考 | 导出带图的 1:1 刀模 PDF、SVG 或 PNG，也可单独导出纯刀线 DXF。交付包可以同时包含 2D 刀模和 3D 预览。 |
| 编辑尺寸和切换视图 | 尺寸输入框支持清空后重输，键盘可操作盒型菜单和视图切换。保存进行中继续编辑时，新修改仍会显示为待保存。 |

当前定位为 **MVP / 试运行版**。刀模用于方案沟通与打样参考，投产前需由印厂复核尺寸、纸材和工艺。专业 ICC 转换和陷印明确不支持。第三方 AI 接口属于实验性支持，使用贴图、开合预览和本地导出均无需配置 AI。应用按本地桌面工作台设计，当前不能直接暴露到公网。

## 从源码运行

准备 Node.js 22.13 或更高版本和 pnpm，在终端执行以下命令启动桌面版。

```sh
git clone https://github.com/Shangye2025/wangwang-packaging-studio.git
cd wangwang-packaging-studio
pnpm install --frozen-lockfile
pnpm run desktop:build
```

修改开合结构后，运行 `node tools/verify_box_rig.mjs` 检查各盒型在不同尺寸、厚度和开合进度下的姿态。针对本分支提交修复时，请附上盒型、尺寸、纸板厚度和出现问题的开合百分比，便于重现。[本分支 Pull Requests](https://github.com/Shangye2025/wangwang-packaging-studio/pulls)

## 许可与署名

本分支沿用原作的 MIT 许可证。原版权声明为 `Copyright (c) 2026 WangWang Packaging Studio contributors`。再分发源码或软件副本时，请一并保留版权声明和许可文本。[MIT 许可证全文](LICENSE)
