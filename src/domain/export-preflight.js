import { evaluatePrintPreflight } from "./print-preflight.js";
import { pressMarginWarnings } from "./press-margins.js";
const FACE_IDS = ["top", "front", "right", "left", "back", "bottom"];

export function runExportPreflight(project = {}) {
  const errors = [];
  const warnings = [];
  const checks = [];
  warnings.push(...pressMarginWarnings(project.dielineTemplate, project.boardThickness, project.printSettings));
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
    const { faces, pressDpi } = evaluatePrintPreflight({ ...project, ...project.printSettings, templateId: project.dielineTemplate });
    const lowResolutionFaces = Object.values(faces).filter(face => face.dpi !== null && face.dpi < pressDpi);
    if (lowResolutionFaces.length) warnings.push({ id: "low-resolution", message: `${lowResolutionFaces.length} 个包装面的原图低于 ${pressDpi} DPI，请在印厂交付前更换；仍可导出客户参考图`, step: "print" });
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
