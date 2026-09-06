const FACE_IDS = ["top", "front", "right", "left", "back", "bottom"];

function faceMillimeters(faceId, dimensions) {
  if (["front", "back"].includes(faceId)) return [dimensions.length, dimensions.height];
  if (["left", "right"].includes(faceId)) return [dimensions.width, dimensions.height];
  return [dimensions.length, dimensions.width];
}

export function runExportPreflight(project = {}) {
  const errors = [];
  const warnings = [];
  const checks = [];
  const dimensions = project.dimensions || {};
  const validDimensions = [dimensions.length, dimensions.width, dimensions.height]
    .every((value) => Number.isFinite(Number(value)) && Number(value) > 0);
  if (!validDimensions) errors.push({ id: "invalid-dimensions", message: "盒型长、宽、高必须大于 0", step: "box" });
  else checks.push({ id: "valid-dimensions", message: "盒型尺寸有效" });

  const missingFaces = FACE_IDS.filter((faceId) => !project.textures?.[faceId]?.url);
  if (missingFaces.length) warnings.push({ id: "missing-print-faces", message: `仍有 ${missingFaces.length} 个包装面没有印刷图，导出后将显示纸张底色`, step: "print" });
  else checks.push({ id: "print-complete", message: "六面印刷图完整" });

  const legacyFaces = FACE_IDS.filter((faceId) => project.craftLayers?.[faceId]?.kind === "legacy");
  if (legacyFaces.length) warnings.push({ id: "legacy-craft", message: `${legacyFaces.length} 个旧版彩色工艺层不会参与渲染`, step: "craft" });
  else checks.push({ id: "craft-compatible", message: "工艺层格式兼容" });

  if (validDimensions) {
    const lowResolutionFaces = FACE_IDS.filter((faceId) => {
      const layer = project.textures?.[faceId];
      if (!layer?.pixelWidth || !layer?.pixelHeight) return false;
      const [widthMm, heightMm] = faceMillimeters(faceId, dimensions);
      const dpi = Math.min(layer.pixelWidth / (widthMm / 25.4), layer.pixelHeight / (heightMm / 25.4));
      return dpi < 150;
    });
    if (lowResolutionFaces.length) warnings.push({ id: "low-resolution", message: `${lowResolutionFaces.length} 个包装面的有效分辨率低于 150 DPI`, step: "print" });
  }

  if (project.isDirty) warnings.push({ id: "unsaved-project", message: "当前项目有未保存修改，建议保存后再交付", step: "project" });
  const aiDataUrl = project.aiResult?.dataUrl;
  if (aiDataUrl && !FACE_IDS.some((faceId) => project.textures?.[faceId]?.url === aiDataUrl)) warnings.push({ id: "unapplied-ai-result", message: "最新 AI 图片尚未应用到任何包装面", step: "ai" });
  const externalAssets = FACE_IDS.filter((faceId) => {
    const url = project.textures?.[faceId]?.url;
    return url && !String(url).startsWith("data:") && !String(url).startsWith("/");
  });
  if (externalAssets.length) warnings.push({ id: "external-assets", message: `${externalAssets.length} 个印刷面引用外部素材，移动项目后可能丢失`, step: "project" });
  const embeddedSize = FACE_IDS.reduce((sum, faceId) => sum + (project.textures?.[faceId]?.url?.startsWith("data:") ? project.textures[faceId].url.length * 0.75 : 0), 0);
  if (embeddedSize > 30 * 1024 * 1024) warnings.push({ id: "large-project", message: "嵌入素材超过 30 MB，保存和打开可能较慢", step: "project" });

  return { errors, warnings, checks, ready: errors.length === 0 };
}
