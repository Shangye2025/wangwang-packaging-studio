import { fileToDataUrl } from "./studio.js";

export async function captureOriginal(file, nativeUrl) {
  const input = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", input);
  const id = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  return { id, name: file.name, mime: file.type || "application/octet-stream", byteLength: input.byteLength,
    url: nativeUrl || await fileToDataUrl(file) };
}

export function resolveOriginal(project, id) {
  const entry = project.sourceFiles?.[id];
  if (!entry) return null;
  const ref = entry.layerRef;
  const layer = ref && ["textures", "craftLayers"].includes(ref.group) ? project[ref.group]?.[ref.face] : null;
  const url = entry.url || layer?.url;
  return typeof url === "string" && url ? { ...entry, id, url } : null;
}

export function restoreOriginals(snapshot) {
  return Object.fromEntries(Object.keys(snapshot.sourceFiles || {}).map(id => [id, resolveOriginal(snapshot, id)]).filter(([,file]) => file));
}

// Native image previews are byte-identical to their originals. Store a reference into the
// project layer instead of writing the same base64 again in every save/undo document.
export function referencedOriginals(registry, sheetSource, textures, craftLayers) {
  const used = new Set(sheetSource?.id ? [sheetSource.id] : []);
  const refs = new Map();
  for (const [group, layers] of Object.entries({ textures, craftLayers })) {
    for (const [face, layer] of Object.entries(layers || {})) {
      if (!layer?.sourceFileId) continue;
      const id = layer.sourceFileId;
      used.add(id);
      if (registry[id]?.url === layer.url) refs.set(id, { group, face });
    }
  }
  const result = {};
  for (const id of used) {
    const file = registry[id];
    if (!file) continue;
    const { url, layerRef, ...metadata } = file;
    result[id] = refs.has(id) ? { ...metadata, layerRef: refs.get(id) } : { ...metadata, url };
  }
  return result;
}
