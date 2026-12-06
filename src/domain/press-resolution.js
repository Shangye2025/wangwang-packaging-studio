// Only the explicitly selected RSC print condition permits a lower raster density.
export function getPressDpi(templateId, requestedDpi) {
  return templateId === "rsc-0201" && requestedDpi === 200 ? 200 : 300;
}
