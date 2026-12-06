import UTIF from "utif2";
import { readPsd } from "ag-psd";
import { fileToDataUrl } from "./studio.js";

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

function losslessDataUrl(canvas) {
  const url = canvas.toDataURL("image/png");
  if (!url.startsWith("data:image/png;")) throw new Error("原稿超过本机可解码的画布尺寸，请分面导入原分辨率图稿。");
  return url;
}

async function decodeTiffBuffer(arrayBuffer) {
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
  const width = target.width;
  const height = target.height;
  const cmyk = target.t262?.[0] === 5 && (target.t332?.[0] ?? 1) === 1;
  const fourChannel8 = cmyk && target.t277?.[0] === 4 && target.t258?.every(n => n === 8)
    && (target.t284?.[0] ?? 1) === 1 && target.data?.length === width * height * 4;
  let rgba, convertedFrom = "TIFF";
  if (fourChannel8) {
    const { cmykTiffToSrgb } = await import("./press-color.js");
    rgba = await cmykTiffToSrgb(target.data, target.t34675);
    convertedFrom = target.t34675?.length ? "CMYK TIFF（嵌入 ICC）" : "CMYK TIFF（缺少 ICC，按 FOGRA39 解释）";
  } else {
    if (cmyk) throw new Error("此 CMYK TIFF 的通道布局暂不支持印刷色彩转换，请导出 8 位交错四通道并嵌入 ICC。");
    rgba = UTIF.toRGBA8(target);
  }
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
    url: losslessDataUrl(canvas),
    pixelWidth: width,
    pixelHeight: height,
    convertedFrom,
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
    url: losslessDataUrl(psd.canvas),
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
