export const recommendedSafeMm = 5;

export function recommendedBleedMm(templateId, boardThickness) {
  return templateId === "rsc-0201" || Number(boardThickness) >= 2 ? 5 : 3;
}

export function pressMarginWarnings(templateId, boardThickness, settings) {
  const issues = [];
  const safe = Number(settings?.safeMm ?? recommendedSafeMm);
  const bleed = Number(settings?.bleedMm ?? 3);
  if (!Number.isFinite(safe) || safe <= 0) {
    issues.push({id:"no-safe-margin", step:"box", message:"印刷安全区必须大于 0 mm。请在「盒型 → 印刷参数」设置安全区，建议采用 5 mm。"});
  } else if (safe < recommendedSafeMm) {
    issues.push({id:"narrow-safe-margin", step:"box", message:`当前安全区为 ${safe} mm，建议 5 mm。请核对文字、条码与裁切边的位置。`});
  }
  if (recommendedBleedMm(templateId, boardThickness) === 5 && bleed < 5) {
    issues.push({id:"thick-board-bleed", step:"box", message:`厚板或平口瓦楞箱建议 5 mm 出血，当前为 ${bleed} mm。请和印厂确认模切公差。`});
  }
  return issues;
}
