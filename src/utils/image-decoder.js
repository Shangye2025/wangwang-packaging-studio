import UTIF from "utif2";
import { readPsd } from "ag-psd";
import { fileToDataUrl } from "./studio.js";

const MAX_TEXTURE_EDGE = 4096;

function isTiffBytes(bytes) {
  if (bytes.length < 4) return false;
  // Little-endian "II*\0" (49 49 2A 00) or Big-endian "MM\0*" (4D 4D 00 2A)
  return (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  );
}

function isPsdBytes(bytes) {
  if (bytes.length < 4) return false;
  // "8BPS"
  return bytes[0] === 0x38 && bytes[1] === 0x42 && bytes[2] === 0x50 && bytes[3] === 0x53;
}

function canvasToBoundedPngDataUrl(sourceCanvas, originalWidth, originalHeight) {
  const maxDim = Math.max(originalWidth, originalHeight, 1);
  if (maxDim <= MAX_TEXTURE_EDGE) {
    return sourceCanvas.toDataURL("image/png");
  }
  const scale = MAX_TEXTURE_EDGE / maxDim;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(originalWidth * scale));
  out.height = Math.max(1, Math.round(originalHeight * scale));
  const ctx = out.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sourceCanvas, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

function decodeTiffBuffer(arrayBuffer) {
  const ifds = UTIF.decode(arrayBuffer);
  if (!ifds || ifds.length === 0) {
    throw new Error("TIFF 文件中未找到有效图像数据");
  }

  // Pick the highest-resolution IFD (some Photoshop TIFFs include a small thumbnail IFD)
  let target = ifds[0];
  let bestArea = 0;
  for (const ifd of ifds) {
    const w = Array.isArray(ifd.t256) ? ifd.t256[0] : ifd.width || 0;
    const h = Array.isArray(ifd.t257) ? ifd.t257[0] : ifd.height || 0;
    const area = w * h;
    if (area > bestArea) {
      bestArea = area;
      target = ifd;
    }
  }

  UTIF.decodeImage(arrayBuffer, target);
  const rgba = UTIF.toRGBA8(target);
  const width = target.width;
  const height = target.height;
  if (!width || !height || !rgba || rgba.length < width * height * 4) {
    throw new Error("TIFF 图像像素解码失败");
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const imgData = new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, width * height * 4), width, height);
  ctx.putImageData(imgData, 0, 0);

  return {
    url: canvasToBoundedPngDataUrl(canvas, width, height),
    pixelWidth: width,
    pixelHeight: height,
    convertedFrom: "TIFF",
  };
}

function decodePsdBuffer(arrayBuffer) {
  const psd = readPsd(arrayBuffer, { skipLayerImageData: true, skipThumbnail: true });
  if (!psd?.canvas) {
    throw new Error("PSD 未包含合成预览图，请在 Photoshop 中开启“最大兼容性”重新保存后再导入");
  }
  const width = psd.width || psd.canvas.width;
  const height = psd.height || psd.canvas.height;
  return {
    url: canvasToBoundedPngDataUrl(psd.canvas, width, height),
    pixelWidth: width,
    pixelHeight: height,
    convertedFrom: "PSD",
  };
}

function verifyBrowserImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ url: dataUrl, pixelWidth: img.naturalWidth, pixelHeight: img.naturalHeight, convertedFrom: null });
      } else {
        reject(new Error("图片尺寸无效"));
      }
    };
    img.onerror = () => reject(new Error("浏览器不支持直接解码该图片格式"));
    img.src = dataUrl;
  });
}

/**
 * Decodes any packaging design image file (PNG, JPG, WebP, BMP, SVG,
 * RGB/CMYK/LZW/16-bit TIFF, and Photoshop PSD) into a verified browser-safe
 * data URL along with its true pixelWidth and pixelHeight.
 */
export async function decodeImageFile(file) {
  if (!file) throw new Error("未选择图片文件");

  const name = String(file.name || "").toLowerCase();
  const mime = String(file.type || "").toLowerCase();
  const arrayBuffer = await file.arrayBuffer();
  const head = new Uint8Array(arrayBuffer, 0, Math.min(16, arrayBuffer.byteLength));

  // 1. Native TIFF (RGB, RGBA, CMYK, LZW, Deflate, PackBits, 16-bit)
  if (isTiffBytes(head) || name.endsWith(".tif") || name.endsWith(".tiff") || mime.includes("tiff")) {
    return decodeTiffBuffer(arrayBuffer);
  }

  // 2. Native Photoshop PSD
  if (isPsdBytes(head) || name.endsWith(".psd") || mime.includes("photoshop")) {
    return decodePsdBuffer(arrayBuffer);
  }

  // 3. Standard browser-supported images (PNG, JPEG, WebP, GIF, BMP, SVG, AVIF)
  const dataUrl = await fileToDataUrl(file);
  try {
    return await verifyBrowserImage(dataUrl);
  } catch {
    throw new Error(`无法解码图片「${file.name}」，请确认格式为 PNG / JPG / WebP / TIFF / PSD`);
  }
}
