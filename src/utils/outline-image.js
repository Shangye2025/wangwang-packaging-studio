import { PDFDocument, PDFName, PDFObjectCopier, PDFRef, drawObject } from "pdf-lib";
import { separatePressRgba } from "./press-color.js";

// Decode an opaque PDF photograph in its own PDF page. This uses the same PDF
// renderer as artwork import and preserves the native pixel grid and placement.
// Image masks and named colorants need the parent graphics state to render.
export async function managedImageRef(document, imageRef, settings) {
  const stream = document.context.lookup(imageRef);
  const dict = stream?.dict;
  const get = key => dict?.lookup(PDFName.of(key));
  const width = Number(get("Width")), height = Number(get("Height"));
  if (String(get("Subtype")) !== "/Image" || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
    width <= 0 || height <= 0 || width > 16384 || width * height > 80_000_000 ||
    ["Mask","SMask","Alternates","OPI","OC"].some(key => get(key)) || String(get("ImageMask")) === "true" ||
    !["/DeviceRGB","/DeviceGray","/DeviceCMYK"].includes(String(get("ColorSpace")))) return null;

  const wrapper = await PDFDocument.create();
  const page = wrapper.addPage([1,1]);
  const copy = PDFObjectCopier.for(document.context, wrapper.context).copy(imageRef);
  const image = page.node.newXObject("Source", copy instanceof PDFRef ? copy : wrapper.context.register(copy));
  page.pushOperators(drawObject(image));
  await import("pdfjs-dist/build/pdf.worker.min.mjs");
  const pdfjs = await import("pdfjs-dist");
  const input = await pdfjs.getDocument({data:await wrapper.save(), isEvalSupported:false, stopAtErrors:true}).promise;
  const canvas = window.document.createElement("canvas");
  const deflater = new CompressionStream("deflate");
  const compressed = new Response(deflater.readable).arrayBuffer();
  const writer = deflater.writable.getWriter();
  try {
    const imagePage = await input.getPage(1);
    const viewport = imagePage.getViewport({scale:1});
    const rows = Math.max(1, Math.min(1024, Math.floor(1_600_000 / width)));
    canvas.width = width;
    const ctx = canvas.getContext("2d", {willReadFrequently:true});
    for (let y = 0; y < height; y += rows) {
      const h = Math.min(rows, height-y);
      canvas.height = h;
      await imagePage.render({canvas, canvasContext:ctx, viewport, transform:[width,0,0,height,0,-y], background:"#fff"}).promise;
      const {cmykBytes} = await separatePressRgba(ctx.getImageData(0,0,width,h).data, width,h, settings);
      await writer.write(cmykBytes);
    }
    await writer.close();
    const result = document.context.stream(new Uint8Array(await compressed), {
      Type:"XObject", Subtype:"Image", Width:width, Height:height, ColorSpace:"DeviceCMYK",
      BitsPerComponent:8, Filter:"FlateDecode", Interpolate:String(get("Interpolate")) === "true",
    });
    return document.context.register(result);
  } catch (error) {
    await writer.abort(error).catch(() => {});
    await compressed.catch(() => {});
    throw error;
  } finally {
    canvas.width = canvas.height = 0;
    await input.cleanup();
  }
}
