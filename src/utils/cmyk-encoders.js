// Baseline TIFF 6.0 CMYK, chunky unsigned samples. Each PackBits packet stays inside a scanline.
function packRow(row) {
  const packed = new Uint8Array(row.length + Math.ceil(row.length / 128) + 2);
  let i = 0, o = 0;
  while (i < row.length) {
    let run = 1;
    while (run < 128 && i + run < row.length && row[i] === row[i + run]) run++;
    if (run >= 3) {
      packed[o++] = 257 - run;
      packed[o++] = row[i];
      i += run;
    } else {
      const start = i++;
      while (i < row.length && i - start < 128) {
        if (i + 2 < row.length && row[i] === row[i + 1] && row[i] === row[i + 2]) break;
        i++;
      }
      packed[o++] = i - start - 1;
      packed.set(row.subarray(start, i), o);
      o += i - start;
    }
  }
  return packed.slice(0, o);
}

function tiffHeader(width, height, counts, { dpi = 300, widthMm, heightMm, software = "WangWang Packaging Studio", iccProfile } = {},
    rowsPerStrip = 1, compression = 32773) {
  const text = new TextEncoder().encode(software.replace(/[^\x20-\x7e]/g, "?") + "\0");
  const tags = [];
  function tag(id, type, count, data) { tags.push({ id, type, count, data }); }
  function rational(value) {
    if (!Number.isFinite(value) || value <= 0) throw new Error("无效的 TIFF 物理分辨率");
    const scale = Math.min(100000, Math.floor(0xffffffff / value));
    if (scale < 1) throw new Error("TIFF 物理分辨率超出范围");
    return [Math.round(value * scale), scale];
  }
  const positions = new Uint32Array(counts.length);
  tag(256, 4, 1, [width]);
  tag(257, 4, 1, [height]);
  tag(258, 3, 4, [8, 8, 8, 8]);
  tag(259, 3, 1, [compression]);
  tag(262, 3, 1, [5]);
  tag(273, 4, counts.length, positions);
  tag(277, 3, 1, [4]);
  tag(278, 4, 1, [rowsPerStrip]);
  tag(279, 4, counts.length, counts);
  tag(282, 5, 1, rational(widthMm === undefined ? dpi : width * 25.4 / widthMm));
  tag(283, 5, 1, rational(heightMm === undefined ? dpi : height * 25.4 / heightMm));
  tag(284, 3, 1, [1]);
  tag(296, 3, 1, [2]);
  tag(305, 2, text.length, text);
  if (compression === 8) tag(317, 3, 1, [2]); // horizontal differencing
  tag(332, 3, 1, [1]);
  tag(334, 3, 1, [4]);
  if (iccProfile) tag(34675, 7, iccProfile.length, iccProfile);
  const typeSize = { 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 };
  let offset = 8 + 2 + tags.length * 12 + 4;
  for (const entry of tags) {
    const size = typeSize[entry.type] * entry.count;
    if (size > 4) {
      entry.offset = offset;
      offset += size + (size % 2);
    }
  }
  const bytes = new Uint8Array(offset);
  const view = new DataView(bytes.buffer);
  for (let strip = 0; strip < counts.length; strip++) {
    positions[strip] = offset;
    offset += counts[strip];
  }
  if (offset > 0xffffffff) throw new Error("TIFF 文件超过 4 GiB，请拆分印张");
  bytes.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  view.setUint16(8, tags.length, true);
  tags.forEach(({id, type, count, data, offset: external}, index) => {
    const base = 10 + index * 12;
    view.setUint16(base, id, true);
    view.setUint16(base + 2, type, true);
    view.setUint32(base + 4, count, true);
    const destination = external ?? base + 8;
    if (external !== undefined) view.setUint32(base + 8, external, true);
    if (type === 7 || type === 2) {
      bytes.set(data, destination);
    } else if (type === 3) {
      data.forEach((value, i) => view.setUint16(destination + 2 * i, value, true));
    } else {
      data.forEach((value, i) => view.setUint32(destination + 4 * i, value, true));
    }
  });
  return bytes;
}

function tiffStripWriter(width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error("无效的 TIFF 像素尺寸");
  }
  const stride = width * 4;
  const counts = new Uint32Array(height);
  let y = 0;
  return {
    pack(band) {
      if (!band.length || band.length % stride || y + band.length / stride > height) throw new Error("CMYK TIFF 数据与指定尺寸不符");
      const strips = [];
      for (let i = 0; i < band.length; i += stride) {
        const row = packRow(band.subarray(i, i + stride));
        counts[y++] = row.length;
        strips.push(row);
      }
      return strips;
    },
    header(options) {
      if (y !== height) throw new Error("CMYK TIFF 数据行数不完整");
      return tiffHeader(width, height, counts, options);
    },
  };
}

export function encodeCmykTiff(cmykBytes, width, height, options) {
  const writer = tiffStripWriter(width, height);
  const strips = writer.pack(cmykBytes);
  const header = writer.header(options);
  const bytes = new Uint8Array(header.length + strips.reduce((n, strip) => n + strip.length, 0));
  bytes.set(header);
  let offset = header.length;
  for (const strip of strips) { bytes.set(strip, offset); offset += strip.length; }
  return bytes;
}

export async function encodeCmykTiffBands(width, height, bands, options) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) throw new Error("无效的 TIFF 尺寸");
  const stride = width * 4;
  const rowsPerStrip = Math.max(1, Math.min(height, Math.floor(1048576 / stride)));
  const strip = new Uint8Array(rowsPerStrip * stride);
  const encoded = [];
  const counts = [];
  let filled = 0, rows = 0;
  async function flushStrip() {
    // Work backwards inside each row. Difference within each ink plane only.
    for (let start = 0; start < filled; start += stride) {
      for (let i = start + stride - 1; i >= start + 4; i--) strip[i] -= strip[i-4];
    }
    const packed = await deflateBytes(strip.subarray(0, filled));
    counts.push(packed.length);
    encoded.push(new Blob([packed]));
    filled = 0;
  }
  for await (const band of bands) {
    if (!band.length || band.length % stride) throw new Error("TIFF 分带需要完整的像素行");
    rows += band.length / stride;
    if (rows > height) throw new Error("TIFF 分带超出页面高度");
    for (let start = 0; start < band.length;) {
      const n = Math.min(strip.length - filled, band.length - start);
      strip.set(band.subarray(start, start + n), filled);
      filled += n;
      start += n;
      if (filled === strip.length) await flushStrip();
    }
  }
  if (rows !== height) throw new Error("TIFF 分带数据不完整");
  if (filled) await flushStrip();
  return new Blob([tiffHeader(width, height, counts, options, rowsPerStrip, 8), ...encoded], { type: "image/tiff" });
}

export function setPrintPageBoxes(doc, { widthMm, heightMm, bleedMm, slugMm = 0 }) {
  const points = 72 / 25.4;
  if (![widthMm, heightMm, bleedMm, slugMm].every(Number.isFinite) || bleedMm < 0 || slugMm < 0 ||
      Math.min(widthMm, heightMm) <= 2 * (bleedMm + slugMm)) throw new Error("无效的页面、裁切或出血尺寸");
  const pg = doc.internal.getCurrentPageInfo().pageContext;
  const box = inset => ({
    bottomLeftX: inset * points, bottomLeftY: inset * points,
    topRightX: (widthMm - inset) * points, topRightY: (heightMm - inset) * points,
  });
  if (Math.abs(pg.mediaBox.topRightX - widthMm * points) > 0.01 || Math.abs(pg.mediaBox.topRightY - heightMm * points) > 0.01) {
    throw new Error("PDF 实际纸张尺寸与指定毫米尺寸不符");
  }
  pg.bleedBox = box(slugMm);
  pg.trimBox = box(bleedMm + slugMm);
}
/** Zlib-compresses bytes using standard Web CompressionStream("deflate") with proper streaming backpressure. */
async function deflateBytes(input) {
  if (typeof CompressionStream !== "undefined" && typeof Response !== "undefined" && typeof Blob !== "undefined") {
    const compressedStream = new Blob([input]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(compressedStream).arrayBuffer());
  }
  const modName = "node:" + "zlib";
  const { deflateSync } = await import(/* @vite-ignore */ modName);
  return new Uint8Array(deflateSync(input));
}

function bytesToBinaryString(bytes) {
  const parts = [];
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK)));
  }
  return parts.join("");
}

// The clean, marked and overlay PDFs paint the same immutable tile. Share the
// Flate stream while its pixels are live and let each document number its own objects.
const compressedPdfStreams = new WeakMap();
function compressedBinaryString(bytes) {
  let stream = compressedPdfStreams.get(bytes);
  if (!stream) {
    stream = deflateBytes(bytes).then(bytesToBinaryString);
    compressedPdfStreams.set(bytes, stream);
  }
  return stream;
}

/**
 * Embeds a genuine lossless 4-channel 8-bit `/ColorSpace /DeviceCMYK` `/Filter /FlateDecode`
 * image XObject directly into a jsPDF document at `(x, y, w, h)` in the document's units (mm).
 */
export async function embedCmykImageInJsPdf(doc, { cmykBytes, width, height, x, y, w, h, iccProfile }) {
  if (width * height * 4 !== cmykBytes.length) throw new Error("CMYK PDF 图像的数据长度与像素尺寸不符");
  if (iccProfile && !doc.__pressOutputIntent) {
    const profileData = await compressedBinaryString(iccProfile);
    const intent = doc.__pressOutputIntent = { objectId: 0 };
    doc.internal.events.subscribe("putResources", () => {
      const profileId = doc.internal.newObject();
      doc.internal.out(`<< /N 4 /Alternate /DeviceCMYK /Filter /FlateDecode /Length ${profileData.length} >>`);
      doc.internal.out("stream");
      doc.internal.out(profileData);
      doc.internal.out("endstream");
      doc.internal.out("endobj");
      intent.objectId = doc.internal.newObject();
      doc.internal.out("<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (FOGRA39)");
      doc.internal.out("/Info (ISO Coated v2 300% - basICColor) /RegistryName (http://www.color.org)");
      doc.internal.out(`/DestOutputProfile ${profileId} 0 R >>`);
      doc.internal.out("endobj");
    });
    doc.internal.events.subscribe("putCatalog", () => doc.internal.out(`/OutputIntents [${intent.objectId} 0 R]`));
  }
  const binaryStr = await compressedBinaryString(cmykBytes);

  if (!doc.__cmykImages) {
    doc.__cmykImages = [];
    doc.internal.events.subscribe("putResources", () => {
      for (const item of doc.__cmykImages) {
        item.objectId = doc.internal.newObject();
        doc.internal.out("<<");
        doc.internal.out("/Type /XObject");
        doc.internal.out("/Subtype /Image");
        doc.internal.out(`/Width ${item.width}`);
        doc.internal.out(`/Height ${item.height}`);
        doc.internal.out("/ColorSpace /DeviceCMYK");
        doc.internal.out("/BitsPerComponent 8");
        doc.internal.out("/Filter /FlateDecode");
        doc.internal.out(`/Length ${item.binaryStr.length}`);
        doc.internal.out(">>");
        doc.internal.out("stream");
        doc.internal.out(item.binaryStr);
        doc.internal.out("endstream");
        doc.internal.out("endobj");
      }
    });
    doc.internal.events.subscribe("putXobjectDict", () => {
      for (const item of doc.__cmykImages) {
        doc.internal.write(`/${item.alias} ${item.objectId} 0 R`);
      }
    });
  }

  const index = doc.__cmykImages.length;
  const alias = `CMYKImg${index}`;
  doc.__cmykImages.push({ alias, width, height, binaryStr, objectId: 0 });

  const coord = doc.internal.getCoordinateString;
  const vcoord = doc.internal.getVerticalCoordinateString;
  doc.internal.write("q");
  doc.internal.write([coord(w), "0", "0", coord(h), coord(x), vcoord(y + h), "cm"].join(" "));
  doc.internal.write(`/${alias} Do`);
  doc.internal.write("Q");
}
