import { useEffect, useMemo, useState } from "react";
import { GlassSelect } from "./GlassSelect.jsx";
import { InspectorSection } from "./InspectorSection.jsx";
import { SegmentedControl } from "./SegmentedControl.jsx";
import {
  buildColorProofSwatches,
  CMYK_PROFILES,
  describeExportColor,
  GCR_STRENGTHS,
  getCmykProfile,
  hasCustomAdjust,
  normalizeExportColorSettings,
  RENDERING_INTENTS,
  RGB_COLOR_SPACES,
} from "../utils/color-profile.js";

function EngineStatus({api}) {
  const [status, setStatus] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!api?.getPressEngineStatus) return;
    let live = true;
    setStatus(null);
    api.getPressEngineStatus().then(result => {
      if (live) setStatus(result);
    }).catch(() => {
      if (live) setStatus({ok:false, error:"无法读取转曲引擎状态，请重启桌面程序。"});
    });
    return () => { live = false; };
  }, [api, attempt]);
  if (!api?.getPressEngineStatus) return <p className="color-mode-note">PDF 字体转曲需在桌面版使用。</p>;
  return <div className="engine-status">
    <p role="status" className={status?.ok === false ? "hint-note warning-note" : "color-mode-note"}>
      {!status ? "正在检测转曲引擎…" : status.ok ? `转曲可用 · ${status.bundled ? "内置" : "系统"} Ghostscript ${status.version}` : status.error}
    </p>
    {status && !status.ok && <button type="button" onClick={() => setAttempt(value=>value+1)}>重新检测转曲引擎</button>}
  </div>;
}

export function ExportInspector({
  pressDpi = 300,
  monitor,
  exportSize,
  customExportSize,
  exportBackground,
  exportSizeLabel,
  exportColor,
  onExportColorChange,
  selectedBoxTypeLabel,
  dimensions,
  loadedCount,
  craftCount,
  desktopApi,
  lastOutputFolder,
  desktopMessage,
  exportBusy,
  dielineOptions,
  onChangeDielineOptions,
  onOpen2dDielinePreview,
  onExportSizeChange,
  onCustomExportSizeChange,
  onExportBackgroundChange,
  onExportPng,
  onExportStudio,
  studioColor,
  onStudioColorChange,
  onExportCmykTiff3d,
  onExportMultiViewPng,
  onExportDeliveryZip,
  onExportPressZip,
  onExportEditable,
  onExportOutlined,
  onExportAiPromptPack,
  onExportGlb,
  onExportDielinePdf,
  onExportDielineTiff,
  onExportDielineSvg,
  onExportDielinePng,
  onExportDielineDxf,
  onOpenOutputFolder,
  preflight,
  exportReceipt,
  onNavigateToIssue,
}) {
  const busy = Boolean(exportBusy);
  const [separateFinishing, setSeparateFinishing] = useState(false);
  const [pdfKind, setPdfKind] = useState("clean");
  const colorCfg = useMemo(() => normalizeExportColorSettings(exportColor), [exportColor]);
  const isCmyk = colorCfg.mode === "cmyk";
  const activeProfile = getCmykProfile(colorCfg.cmykProfile);
  const adjustActive = hasCustomAdjust(colorCfg.customAdjust);
  const swatches = useMemo(() => (isCmyk ? buildColorProofSwatches(colorCfg) : []), [isCmyk, colorCfg]);

  const toggleDieline = (key) => onChangeDielineOptions({ ...dielineOptions, [key]: !dielineOptions[key] });
  const patchColor = (updates) => onExportColorChange?.({ ...colorCfg, ...updates });
  const patchAdjust = (key, value) => patchColor({
    customAdjust: { ...colorCfg.customAdjust, [key]: value },
  });
  const resetAdjust = () => patchColor({
    customAdjust: { exposure: 0, contrast: 0, saturation: 0, warmth: 0 },
  });

  const pdfBtnLabel = exportBusy === "导出 1:1 印刷刀模 PDF"
    ? "生成中..."
    : ({clean:"导出 1:1 四色印刷净稿 PDF（无刀线）", proof:"导出 1:1 带刀线对位 PDF", die:"导出 1:1 纯矢量刀模 PDF"})[pdfKind];

  const png3dBtnLabel = exportBusy === "导出 PNG"
    ? "导出中..."
    : isCmyk && colorCfg.applyCmykTo3d
      ? "导出 3D 软打样 PNG（CMYK 模拟·RGB）"
      : "导出 3D 参考图 PNG（全 RGB）";

  return (
    <section className="inspector-card">
      <div className="card-heading">
        <span>EXPORT · 3D &amp; 2D PRINT</span>
        <strong>导出 3D 参考图与 2D 印刷刀模</strong>
      </div>

      <div className="export-group">
        <div className="export-group-head"><strong>单独导出 PDF</strong><span>1:1 毫米</span></div>
        {pdfKind !== "die" && preflight?.warnings.filter(issue=>issue.id==="low-resolution" || issue.id==="missing-print-faces").map(issue=>
          <button key={issue.id} type="button" className="preflight-item warning" onClick={()=>onNavigateToIssue(issue.step,issue.face)}>
            <strong>查看印刷面</strong><span>{issue.message}</span>
          </button>)}
        <SegmentedControl className="dim-mode-bar" label="PDF 输出内容" value={pdfKind}
          options={[["clean","纯图案"],["proof","带刀线对位"],["die","独立刀模"]]} onChange={setPdfKind} />
        <p className={pdfKind === "clean" ? "color-mode-note" : "hint-note warning-note"}>
          {pdfKind === "clean" ? "四色印刷净稿仅保留图案和出血，不含刀线、尺寸或参考标记。" :
            pdfKind === "proof" ? "仅供核对，请勿直接制版。青色实线为裁切，品红虚线为压痕。" :
            "只含矢量路径。Cut 为青色实线，Crease 为品红虚线。"}
        </p>
        <button className="primary-action full" type="button" disabled={busy} onClick={() => onExportDielinePdf(pdfKind)}>{pdfBtnLabel}</button>
      </div>
      <div className="export-group studio-output">
        <div className="export-group-head"><strong>高清 3D 效果图</strong><span>长边 3840 px</span></div>
        <p className="color-mode-note">当前视角 · 1.5 倍超采样 · sRGB PNG</p>
        <label className="studio-color">棚拍底色
          <input type="color" aria-label="棚拍底色" value={studioColor} onChange={event=>onStudioColorChange(event.target.value)}/>
          <span>{studioColor.toUpperCase()}</span>
        </label>
        <div className="button-grid two">
          <button type="button" onClick={()=>onExportStudio(false)} disabled={busy}>导出棚拍 PNG</button>
          <button type="button" onClick={()=>onExportStudio(true)} disabled={busy}>导出透明 PNG</button>
        </div>
      </div>
      <div className="export-group">
        <div className="export-group-head"><strong>印厂交付</strong><span>ISO Coated v2 300%</span></div>
        {preflight?.warnings.filter(issue => ["thick-board-bleed", "no-safe-margin", "narrow-safe-margin"].includes(issue.id))
          .map(issue => <p key={issue.id} className="hint-note warning-note">{issue.message}</p>)}
        <p className="color-mode-note">含四色净稿与带角线 PDF、四色 TIFF、矢量刀模、对位稿与 3D 参考图。按 {pressDpi} DPI 输出，原图低于 300 DPI 将提示确认。位图与转曲文字请人工复核。</p>
        {craftCount > 0 && <label><input type="checkbox" checked={separateFinishing} onChange={event => setSeparateFinishing(event.target.checked)} />仅交四色与刀模，烫印或光油工艺版另交</label>}
        <button className="primary-action full" type="button" disabled={busy} onClick={() => onExportPressZip({separateFinishing})}>导出商业印刷交付包 ZIP</button>
        <button className="full" type="button" disabled={busy} onClick={() => onExportOutlined({separateFinishing})}>导出转曲印刷版 ZIP</button>
        <EngineStatus api={desktopApi} />
        <p className="color-mode-note">将支持的原稿文字转成矢量轮廓。位图保持原有像素。</p>
        <button className="full" type="button" disabled={busy} onClick={onExportEditable}>导出可编辑源文件 ZIP</button>
        <p className="color-mode-note">包含可重新打开的工程、分层 SVG 和保留的原始素材。</p>
      </div>
      <div className="export-group export-color-group">
        <div className="export-group-head">
          <strong>参考图色彩与分色设置</strong>
          <span className={`color-mode-pill ${isCmyk ? "is-cmyk" : "is-rgb"}`}>
            {isCmyk ? "CMYK 印刷" : "全 RGB"}
          </span>
        </div>

        <SegmentedControl
          className="dim-mode-bar color-mode-bar"
          label="导出色彩模式"
          value={colorCfg.mode}
          options={[
            ["rgb", "全 RGB 色彩"],
            ["cmyk", "CMYK 标准印刷"],
          ]}
          onChange={(nextMode) => patchColor({ mode: nextMode })}
        />

        {!isCmyk ? (
          <>
            <label className="select-label compact-select">
              RGB 色彩空间
              <GlassSelect
                ariaLabel="RGB 色彩空间"
                value={colorCfg.rgbSpace}
                options={RGB_COLOR_SPACES}
                onChange={(rgbSpace) => patchColor({ rgbSpace })}
              />
            </label>
            <p className="color-mode-note">
              RGB 用于参考图。印厂交付使用 ISO Coated v2 300% 输出配置。
            </p>
          </>
        ) : (
          <>
            <label className="select-label compact-select">
              屏幕软打样油墨模型（生产稿固定使用 ISO Coated v2 300% ICC）
              <GlassSelect
                ariaLabel="CMYK 印刷标准"
                value={colorCfg.cmykProfile}
                options={CMYK_PROFILES.map((p) => ({
                  value: p.value,
                  label: p.label,
                  description: p.description,
                }))}
                onChange={(profileId) => {
                  const nextProf = getCmykProfile(profileId);
                  patchColor({ cmykProfile: profileId, tacLimit: nextProf.defaultTac });
                }}
              />
            </label>

            <div className="button-grid two">
              <label className="select-label compact-select">
                渲染意图
                <GlassSelect
                  ariaLabel="渲染意图"
                  value={colorCfg.renderingIntent}
                  options={RENDERING_INTENTS}
                  onChange={(renderingIntent) => patchColor({ renderingIntent })}
                />
              </label>
              <label className="select-label compact-select">
                参考图黑版模拟 (GCR)
                <GlassSelect
                  ariaLabel="黑版生成"
                  value={colorCfg.gcrStrength}
                  options={GCR_STRENGTHS.map((g) => ({ value: g.value, label: g.label }))}
                  onChange={(gcrStrength) => patchColor({ gcrStrength })}
                />
              </label>
            </div>

            <label className="range-label compact">
              <span>总墨量上限 (TAC) <output>{colorCfg.tacLimit}%</output></span>
              <input
                aria-label="总墨量上限"
                type="range"
                min="220"
                max="300"
                step="5"
                value={colorCfg.tacLimit}
                onChange={(event) => patchColor({ tacLimit: Number(event.target.value) })}
              />
            </label>

            <div className="export-color-checks">
              <label>
                <input
                  type="checkbox"
                  checked={colorCfg.pureBlackInk}
                  onChange={(event) => patchColor({ pureBlackInk: event.target.checked })}
                />
                <span>位图单黑保护（灰阶与暗中性文字使用 K 版）</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={colorCfg.applyCmykTo3d}
                  onChange={(event) => patchColor({ applyCmykTo3d: event.target.checked })}
                />
                <span>3D 参考图同步模拟 CMYK 印刷色域（软打样）</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={colorCfg.softProofPreview}
                  onChange={(event) => patchColor({ softProofPreview: event.target.checked })}
                />
                <span>2D 刀模画布实时开启 CMYK 软打样预览</span>
              </label>
            </div>

            <div className="color-proof-strip" aria-label="RGB 与 CMYK 软打样色块对比">
              {swatches.map((s) => (
                <div
                  key={s.name}
                  className="color-proof-chip"
                  title={`${s.name} · 左侧 RGB 原色 / 右侧 ${activeProfile.shortLabel} 印刷模拟\n油墨分色：${s.cmykText}（总墨量 ${s.tacPct}%）`}
                >
                  <span className="color-proof-split">
                    <i style={{ backgroundColor: s.rgbHex }} />
                    <i style={{ backgroundColor: s.proofHex }} />
                  </span>
                  <small>{s.name}</small>
                </div>
              ))}
            </div>

            <p className="color-mode-note is-cmyk">
              <strong>格式说明：</strong>PDF（<code>/DeviceCMYK</code>）与 TIFF（<code>.tif</code>）输出真四通道 CMYK 分色文件；PNG 格式本身不支持 CMYK，CMYK 模式下导出的 PNG 为<strong>印刷色域软打样预览（RGB）</strong>。
            </p>
          </>
        )}

        <InspectorSection
          id="export-color-adjust"
          title="自定义色彩微调"
          summary={adjustActive ? "已启用微调" : "亮度 / 对比度 / 饱和度 / 色温"}
          defaultOpen={false}
        >
          {[
            ["exposure", "亮度微调", -25, 25],
            ["contrast", "对比度", -25, 25],
            ["saturation", "饱和度", -35, 35],
            ["warmth", "色温冷暖", -25, 25],
          ].map(([key, label, min, max]) => (
            <label className="range-label compact" key={key}>
              <span>{label} <output>{colorCfg.customAdjust[key] > 0 ? `+${colorCfg.customAdjust[key]}` : colorCfg.customAdjust[key]}</output></span>
              <input
                aria-label={label}
                type="range"
                min={min}
                max={max}
                step="1"
                value={colorCfg.customAdjust[key]}
                onChange={(event) => patchAdjust(key, Number(event.target.value))}
              />
            </label>
          ))}
          {adjustActive && (
            <button type="button" className="full" onClick={resetAdjust}>复位色彩微调</button>
          )}
        </InspectorSection>
      </div>

      {/* 2D Dieline Exports */}
      <div className="export-group">
        <div className="export-group-head">
          <strong>印刷净稿与刀模校样</strong>
          <button type="button" className="mini-link-btn" onClick={onOpen2dDielinePreview}>预览 2D</button>
        </div>
        <div className="export-dieline-options">
          <label><input type="checkbox" checked={dielineOptions.includeArtwork} onChange={() => toggleDieline("includeArtwork")} /><span>含贴图</span></label>
          <label><input type="checkbox" checked={dielineOptions.includeFlaps} onChange={() => toggleDieline("includeFlaps")} /><span>折耳/糊口</span></label>
          <label><input type="checkbox" checked={dielineOptions.includeGuides} onChange={() => toggleDieline("includeGuides")} /><span>出血线</span></label>
          <label><input type="checkbox" checked={dielineOptions.includeDimensions} onChange={() => toggleDieline("includeDimensions")} /><span>尺寸标注</span></label>
          <label><input type="checkbox" checked={dielineOptions.includeCraftOverlay} onChange={() => toggleDieline("includeCraftOverlay")} /><span>校样工艺示意</span></label>
        </div>
        <p className="color-mode-note">上方辅助选项仅用于校样和预览，不会改变四色净稿。</p>
        {isCmyk && (
          <button className="full cmyk-tiff-action" type="button" disabled={busy} onClick={onExportDielineTiff}>
            {exportBusy === "导出 2D 原生 CMYK TIFF" ? "分色编码中..." : "导出 2D 原生 CMYK 印刷图 TIFF（.tif）"}
          </button>
        )}
        <div className="button-grid two">
          <button type="button" disabled={busy} onClick={onExportDielineSvg}>
            {isCmyk ? "刀模 SVG（软打样）" : "带图刀模 SVG"}
          </button>
          <button type="button" disabled={busy} onClick={onExportDielinePng}>
            {isCmyk ? "软打样 PNG（RGB）" : "带图刀模 PNG"}
          </button>
        </div>
        {!isCmyk && (
          <button className="full" type="button" disabled={busy} onClick={onExportDielineTiff}>
            导出 2D 原生 CMYK 印刷图 TIFF（.tif）
          </button>
        )}
        <button className="full" type="button" disabled={busy} onClick={onExportDielineDxf}>导出 CAD 刀模 DXF（纯刀线）</button>
      </div>

      {/* 3D Exports */}
      <div className="export-group">
        <div className="export-group-head">
          <strong>3D 参考图与模型</strong>
          <span>{exportSizeLabel}</span>
        </div>
        <div className="button-grid two">
          <label className="select-label compact-select">
            PNG 尺寸
            <GlassSelect ariaLabel="PNG 尺寸" value={exportSize} onChange={onExportSizeChange} options={[
              { value: "current", label: "当前画布" },
              { value: "medium", label: "1800 x 1350" },
              { value: "large", label: "超清 3600 x 2700" },
              { value: "custom", label: "自定义尺寸" },
            ]} />
          </label>
          <label className="select-label compact-select">
            PNG 背景
            <GlassSelect ariaLabel="PNG 背景" value={exportBackground} onChange={onExportBackgroundChange} options={[
              { value: "studio", label: "摄影棚背景" },
              { value: "transparent", label: "透明背景" },
            ]} />
          </label>
        </div>
        {exportSize === "custom" && (
          <div className="dimension-grid two-cols">
            <label>
              <span>宽</span>
              <input type="number" value={customExportSize.width} onChange={(event) => onCustomExportSizeChange("width", event.target.value)} />
              <small>px</small>
            </label>
            <label>
              <span>高</span>
              <input type="number" value={customExportSize.height} onChange={(event) => onCustomExportSizeChange("height", event.target.value)} />
              <small>px</small>
            </label>
          </div>
        )}
        <button className="primary-action full" type="button" disabled={busy} onClick={onExportPng}>
          {png3dBtnLabel}
        </button>
        {isCmyk && (
          <button className="full cmyk-tiff-action" type="button" disabled={busy} onClick={onExportCmykTiff3d}>
            {exportBusy === "导出 3D 原生 CMYK TIFF" ? "分色编码中..." : "导出 3D 原生 CMYK TIFF（.tif）"}
          </button>
        )}
        <div className="button-grid two">
          <button type="button" disabled={busy} onClick={onExportMultiViewPng}>多视角 3D 图</button>
          <button type="button" disabled={busy} onClick={onExportGlb}>导出 3D GLB</button>
        </div>
      </div>

      {/* Delivery Bundle */}
      <div className="export-group">
        <div className="export-group-head">
          <strong>整包交付与检查</strong>
          <span>客户审稿与项目交接</span>
        </div>
        <button className="full" type="button" disabled={busy} onClick={onExportDeliveryZip}>导出完整交付包 ZIP（含 3D + 2D）</button>
        <button className="full" type="button" disabled={busy} onClick={onExportAiPromptPack}>导出 AI 方案提示词</button>
        {desktopApi && lastOutputFolder && (
          <button className="full" type="button" onClick={() => onOpenOutputFolder(lastOutputFolder)}>打开输出文件夹</button>
        )}
      </div>

      <div className="export-group">
        <div className="export-group-head"><strong>导出诊断</strong></div>
        <label><input type="checkbox" checked={monitor.enabled} onChange={event => monitor.toggle(event.target.checked)} />记录导出日志</label>
        <p className="color-mode-note">在本机记录导出时间、阶段、进度及错误原因。</p>
        <button type="button" onClick={monitor.showLog}>查看导出日志</button>
        {monitor.logMessage && <small role="status">{monitor.logMessage}</small>}
      </div>
      <InspectorSection id="export-check" title="导出检查与清单" summary={loadedCount === 6 ? "印刷面完整" : `缺少 ${6 - loadedCount} 面`} defaultOpen={false}>
        <div className="preflight-list">
          {preflight.errors.map((item) => <button className="preflight-item error" type="button" key={item.id} onClick={() => onNavigateToIssue(item.step)}><strong>必须修复</strong><span>{item.message}</span></button>)}
          {preflight.warnings.map((item) => <button className="preflight-item warning" type="button" key={item.id} onClick={() => onNavigateToIssue(item.step,item.face)}><strong>可继续导出</strong><span>{item.message}</span></button>)}
          {preflight.errors.length === 0 && preflight.warnings.length === 0 && <p className="preflight-ready">已通过当前导出检查</p>}
        </div>
        <div className="delivery-checklist">
          <strong>当前交付内容</strong>
          <span>盒型：{selectedBoxTypeLabel}</span>
          <span>尺寸：{dimensions.length} x {dimensions.width} x {dimensions.height} mm</span>
          <span>色彩配置：{describeExportColor(colorCfg)}</span>
          <span>印刷面：{loadedCount}/6 · 工艺 mask：{craftCount}/6</span>
          <span>3D 图像：{exportSizeLabel} / {exportBackground === "transparent" ? "透明背景" : "摄影棚背景"}</span>
        </div>
      </InspectorSection>

      {exportReceipt && (
        <div className="export-receipt" role="status">
          <strong>导出完成</strong>
          <span>{exportReceipt.type}</span>
          <span title={exportReceipt.fileName}>{exportReceipt.fileName}</span>
          <span>{exportReceipt.sizeLabel} · {exportReceipt.durationLabel}</span>
        </div>
      )}
      <div className="status-note">对位 PDF 中青色实线为裁切（Cut），品红虚线为压痕（Crease）。印刷请使用不带刀线的净稿，并与印厂核对纸张与色样。</div>
      {desktopMessage && <p className="desktop-message">{desktopMessage}</p>}
    </section>
  );
}
