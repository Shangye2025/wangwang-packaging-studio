/**
 * Renders a 3D face texture (with the user's scale / offset / rotation / flip and fit mode) into a
 * canvas whose aspect exactly equals the physical face. "cover" stretches the image across the
 * whole face exactly like the 3D BoxGeometry UV mapping, so what you see in 3D is what prints.
 */
export function renderFaceCanvas(img, layer, fw, fh, background) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(fw));
  canvas.height = Math.max(1, Math.round(fh));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";

  const scale = Number(layer.scale) || 1;
  const offsetX = Number(layer.offsetX) || 0;
  const offsetY = Number(layer.offsetY) || 0;
  const rotationDeg = Number(layer.rotation) || 0;
  const flipX = layer.flipX ? -1 : 1;
  const flipY = layer.flipY ? -1 : 1;
  const quarter = Math.abs(rotationDeg % 180) === 90;
  const targetW = quarter ? canvas.height : canvas.width;
  const targetH = quarter ? canvas.width : canvas.height;

  const fill = background ?? (layer.fit === "contain" ? "#f2f0e8" : null);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  let drawW;
  let drawH;
  if (layer.fit === "contain") {
    const fitScale = Math.min(targetW / Math.max(1, img.naturalWidth || img.width), targetH / Math.max(1, img.naturalHeight || img.height)) * scale;
    drawW = (img.naturalWidth || img.width) * fitScale;
    drawH = (img.naturalHeight || img.height) * fitScale;
  } else {
    drawW = targetW * scale;
    drawH = targetH * scale;
  }

  ctx.translate(canvas.width / 2 + offsetX * canvas.width, canvas.height / 2 - offsetY * canvas.height);
  if (rotationDeg) ctx.rotate((rotationDeg * Math.PI) / 180);
  if (flipX !== 1 || flipY !== 1) ctx.scale(flipX, flipY);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  return canvas;
}
