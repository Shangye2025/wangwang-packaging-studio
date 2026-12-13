import { loadHtmlImage } from "./press-artwork.js";

// A dedicated worker owns all tiles and ICC transforms for one export. It also
// works from app.asar via an inline bundle without a localhost server.
async function runWorker(job, transfers, progress, signal) {
  const {default:PressWorker} = await import("./press-worker.js?worker&inline");
  signal?.throwIfAborted();
  return new Promise((resolve,reject) => {
    const worker = new PressWorker();
    const stop = () => {
      signal?.removeEventListener("abort", abort);
      worker.terminate();
    };
    function abort() {
      stop();
      reject(new DOMException("已取消导出", "AbortError"));
    }
    signal?.addEventListener("abort", abort, {once:true});
    worker.onerror = event => {
      stop();
      reject(new Error("后台制版失败：" + (event.message || "请检查印刷资源是否完整")));
    };
    worker.onmessage = ({data}) => {
      if (data.progress != null) { progress?.(data.progress); return; }
      stop();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    try { worker.postMessage(job, transfers); }
    catch (error) { stop(); reject(error); }
  });
}

export async function renderPressOutput(layout, opts, kind = "clean") {
  const {onProgress, signal, boardFillColor, sheetArtworkSignature, pressDpi, exportColor} = opts;
  const images = new Map();
  async function decode(url) {
    if (!url) return null;
    signal?.throwIfAborted();
    if (!images.has(url)) {
      const source = await loadHtmlImage(url);
      if (!source) throw new Error("原图读取失败，请重新载入该素材。");
      images.set(url, await createImageBitmap(source));
    }
    return images.get(url);
  }
  try {
    const options = {boardFillColor, sheetArtworkSignature, pressDpi, exportColor, textures:{}};
    if (kind !== "die") {
      if (opts.originalSheet) options.originalSheet = {...opts.originalSheet,url:await decode(opts.originalSheet.url)};
      for (const [face, layer] of Object.entries(opts.textures || {})) {
        if (!layer?.url) continue;
        const fromSheet = options.originalSheet && layer.sourceKind === "sheet";
        const item = {...layer, url:fromSheet ? options.originalSheet.url : await decode(layer.url), lidSkirt:undefined};
        if (!opts.originalSheet && layer.lidSkirt?.url) item.lidSkirt = {...layer.lidSkirt, url:await decode(layer.lidSkirt.url)};
        options.textures[face] = item;
      }
      if (!opts.originalSheet) options.sheetArtworkUrl = await decode(opts.sheetArtworkUrl);
    }
    return await runWorker({layout,options,kind}, [...images.values()], onProgress, signal);
  } finally {
    for (const image of images.values()) image.close();
  }
}

export function assembleArchive(files, progress, signal) {
  const buffers = [...new Set(files.map(f=>f.bytes?.buffer).filter(b=>b instanceof ArrayBuffer))];
  return runWorker({kind:"archive",files},buffers,progress,signal);
}
