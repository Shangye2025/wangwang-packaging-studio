const FACE_COUNT = 6;

function countAssigned(layers = {}) {
  return Object.values(layers).filter(Boolean).length;
}

function hasValidDimensions(dimensions = {}) {
  return [dimensions.length, dimensions.width, dimensions.height]
    .every((value) => Number.isFinite(Number(value)) && Number(value) > 0);
}

export function deriveWorkflowStatuses({
  dimensions,
  textures,
  craftLayers,
  aiPrompt,
  assistantResult,
  aiResult,
  isDirty,
  projectState,
}) {
  const printCount = countAssigned(textures);
  const craftCount = countAssigned(craftLayers);
  const dimensionsValid = hasValidDimensions(dimensions);
  const hasAiWork = Boolean(aiPrompt?.trim() || assistantResult?.trim() || aiResult);

  return {
    project: isDirty
      ? { state: "warning", label: "未保存", issues: ["当前修改尚未保存"] }
      : { state: projectState ? "idle" : "complete", label: projectState || "已保存", issues: [] },
    box: dimensionsValid
      ? { state: "complete", label: "尺寸有效", issues: [] }
      : { state: "warning", label: "尺寸异常", issues: ["长、宽、高必须大于 0"] },
    print: printCount === FACE_COUNT
      ? { state: "complete", label: "6/6 已载入", issues: [] }
      : {
          state: printCount > 0 ? "warning" : "idle",
          label: `${printCount}/${FACE_COUNT} 已载入`,
          issues: [`仍有 ${FACE_COUNT - printCount} 个包装面没有印刷图`],
        },
    craft: craftCount > 0
      ? { state: "complete", label: `${craftCount}/${FACE_COUNT} 已设置`, issues: [] }
      : { state: "idle", label: "可选", issues: [] },
    ai: hasAiWork
      ? { state: "complete", label: "已有内容", issues: [] }
      : { state: "idle", label: "可选", issues: [] },
    export: dimensionsValid && printCount === FACE_COUNT
      ? { state: "complete", label: "可导出", issues: [] }
      : {
          state: "warning",
          label: "需检查",
          issues: [
            ...(!dimensionsValid ? ["盒型尺寸无效"] : []),
            ...(printCount < FACE_COUNT ? [`缺少 ${FACE_COUNT - printCount} 个印刷面`] : []),
          ],
        },
  };
}
