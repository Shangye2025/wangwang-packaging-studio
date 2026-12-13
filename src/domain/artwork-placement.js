// All coordinates are relative to the physical face. Positive Y moves artwork up.
export function artworkBounds(layer, size) {
  const turned = Math.abs((Number(layer.rotation) || 0) % 180) === 90;
  const w = Number(turned ? layer.pixelHeight : layer.pixelWidth);
  const h = Number(turned ? layer.pixelWidth : layer.pixelHeight);
  const scale = Number(layer.scale) || 1;
  const fit = layer.fit === "contain" && w > 0 && h > 0;
  const ratio = fit ? Math.min(size.width / w, size.height / h) : 1;
  const width = fit ? w * ratio * scale / size.width : scale;
  const height = fit ? h * ratio * scale / size.height : scale;
  const x = 0.5 + (Number(layer.offsetX) || 0);
  const y = 0.5 - (Number(layer.offsetY) || 0);
  return { x, y, width, height, left: x-width/2, right: x+width/2, top: y-height/2, bottom: y+height/2 };
}

export function fillToBleed(layer, size, bleed = 0) {
  const fitted = artworkBounds({ ...layer, scale: 1 }, size);
  const scale = Math.max((1 + 2*bleed / size.width) / fitted.width, (1 + 2*bleed / size.height) / fitted.height);
  return { scale: Math.ceil(scale * 1000) / 1000, offsetX: 0, offsetY: 0 };
}

function snapAxis(offset, length, tolerance) {
  const constrained = Math.max(-0.5, Math.min(0.5, offset));
  const anchors = [[0, 0.5], [(length-1)/2, 0], [(1-length)/2, 1]];
  let result = constrained, line = null, best = tolerance;
  for (const [target, edge] of anchors) {
    const distance = Math.abs(constrained - target);
    if (Math.abs(target) <= 0.5 && distance < best) {
      result = target;
      line = edge;
      best = distance;
    }
  }
  return [result, line];
}

export function snapArtwork(layer, size, rect, x, y, enabled = true) {
  const {width, height} = artworkBounds(layer, size);
  const tolerance = extent => enabled ? Math.min(0.06, 6 / Math.max(1, extent)) : 0;
  const [offsetX, vertical] = snapAxis(x, width, tolerance(rect.width));
  const [down, horizontal] = snapAxis(-y, height, tolerance(rect.height));
  return { offsets: {offsetX, offsetY: -down}, guides: {vertical, horizontal} };
}
