# MVP Verification Report

Date: 2026-09-09T19:56:36.485Z
URL: http://127.0.0.1:5174/

Passed: 57
Failed: 0

## Checks

- [PASS] page loads
- [PASS] project toolbar remains compact: {"x":14,"y":60,"width":1412,"height":50,"bottom":110}
- [PASS] project title and actions share one baseline: {"input":{"x":89,"y":68,"width":320,"height":34,"bottom":102},"actions":{"x":447,"y":68,"width":966,"height":34,"bottom":102}}
- [PASS] project title field does not consume the command bar: 320px
- [PASS] save state has one authoritative location: {"project":0,"title":1}
- [PASS] save as is not exposed as a primary toolbar action
- [PASS] browser build hides desktop-only JSON buttons: 0 buttons
- [PASS] project inspector does not duplicate toolbar commands: 0 duplicate actions
- [PASS] empty project exposes a real box setup action
- [PASS] empty project exposes a real sample action
- [PASS] all workflow steps expose readiness status: 已保存、尺寸有效、0/6 已载入、可选、可选、需检查
- [PASS] workflow step names remain fully visible: [{"text":"项目","clientWidth":107,"scrollWidth":107},{"text":"盒型","clientWidth":107,"scrollWidth":107},{"text":"印刷图","clientWidth":107,"scrollWidth":107},{"text":"工艺","clientWidth":107,"scrollWidth":107},{"text":"AI","clientWidth":107,"scrollWidth":107},{"text":"导出","clientWidth":107,"scrollWidth":107}]
- [PASS] workspace exposes a real inspector resize separator
- [PASS] workspace exposes preview focus mode
- [PASS] help modal opens with shortcut: 帮助与快捷键
- [PASS] help includes complete product guidance: 快速开始、六步工作流、3D 预览、AI 生成、工艺与蒙版、导出文件、快捷键、常见问题
- [PASS] help content has an independent scroll surface: {"overflow":"auto","scroll":1154,"client":657}
- [PASS] help dialog remains inside the viewport: 830/900
- [PASS] help keycaps remain readable in dark mode: contrast=17.20
- [PASS] help modal closes with Escape
- [PASS] export shortcut opens export panel: 导出设置
- [PASS] export inspector exposes a disclosure preflight section
- [PASS] sample project loads six faces: 已载入 6/6 个印刷面 3/6 个工艺 mask 484 x 354 x 99 mm
- [PASS] project name updated: 苹果包装测试样机
- [PASS] print inspector groups face image and transform controls: 包装面、图片与蒙版、变换
- [PASS] craft inspector groups material controls
- [PASS] glass box menu opens in app
- [PASS] glass box selector changes package type: 天地盖
- [PASS] native select controls replaced: 0 native selects
- [PASS] dimension editing commits only on Enter or blur: 已载入 6/6 个印刷面
3/6 个工艺 mask
484 x 354 x 99 mm -> 已载入 6/6 个印刷面
3/6 个工艺 mask
484 x 354 x 99 mm -> 已载入 6/6 个印刷面
3/6 个工艺 mask
520 x 354 x 99 mm
- [PASS] global undo and redo restore project dimensions: 已载入 6/6 个印刷面
3/6 个工艺 mask
484 x 354 x 99 mm -> 已载入 6/6 个印刷面
3/6 个工艺 mask
520 x 354 x 99 mm
- [PASS] exposure control updates its live value: 0.35
- [PASS] AI inspector separates connection and results: 连接设置、生成结果
- [PASS] AI inspector scrolls to assistant actions: {"clientHeight":744,"scrollHeight":744,"scrollTop":0,"overflowY":"auto"}
- [PASS] prompt organization keeps image generation action unobstructed: toasts=0
- [PASS] craft layer mode has upload controls: 4 craft labels
- [PASS] craft inspector provides print base mask and composite previews: 印刷图、底色、蒙版、合成
- [PASS] PNG export creates file: packaging-render-3600x2700.png 5698323 bytes
- [PASS] GLB export creates file: packaging-model.glb 909124 bytes
- [PASS] GLB file has binary magic: magic=glTF
- [PASS] GLB contains package model node: package-model, package-box, dieline-guides, cut-outline, bleed-guide, safe-zone-guide, front-horizontal-fold, front-vertical-fold, left-top-fold, right-top-fold, lid-box-cover, craft-overlays, right-craft-overlay, top-craft-overlay, front-craft-overlay
- [PASS] GLB contains craft overlays node: package-model, package-box, dieline-guides, cut-outline, bleed-guide, safe-zone-guide, front-horizontal-fold, front-vertical-fold, left-top-fold, right-top-fold, lid-box-cover, craft-overlays, right-craft-overlay, top-craft-overlay, front-craft-overlay
- [PASS] GLB contains embedded images: 15 images
- [PASS] GLB contains materials: 19 materials
- [PASS] delivery ZIP contains required files: 21 entries
- [PASS] clear current layer button removes one craft mask: 3 -> 2
- [PASS] empty craft face offers real craft presets: 1 preset buttons
- [PASS] craft border preset creates a craft mask: 1 clear controls
- [PASS] craft mask editor closes with Escape: editor=0
- [PASS] craft mask editor closes from backdrop: editor=0
- [PASS] craft mask editor draws and saves a real mask: editor=0
- [PASS] transparent PNG export creates file: packaging-render-transparent-3600x2700.png 1401331 bytes
- [PASS] transparent PNG has transparent corners: {"topLeft":0,"topRight":0,"bottomLeft":0,"bottomRight":0}
- [PASS] all range controls have accessible names: 0 unnamed ranges
- [PASS] visible command targets are at least 32 pixels
- [PASS] workspace reflows at 200 percent zoom: {"scrollWidth":720,"clientWidth":720,"exportVisible":true}
- [PASS] no browser console errors

## Artifacts

- Screenshots: `screenshots/`
- Downloads: local ignored directory `test-downloads/`
