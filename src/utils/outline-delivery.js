import {
  PDFDocument, PDFName, PDFObjectCopier, clipEvenOdd, endPath, closePath, moveTo, lineTo,
  drawObject, concatTransformationMatrix as cm, pushGraphicsState as save, popGraphicsState as restore,
} from "pdf-lib";
import Clipper from "clipper-lib";
import { getPressFrame, getFaceSlots, getFaceSizeMm, getLidSkirtSlots, euroSlotPolygon, layoutSignature } from "../domain/dieline-engine.js";
import { resolveOriginal } from "./source-assets.js";
import { managedVectorPage, outlineSourcePdf } from "./pdf-outlines.js";

const S = 72 / 25.4, precision = 10000;
const trans = (x, y) => [1,0,0,1,x,y];
const scale = (x, y) => [x,0,0,y,0,0];
function rotate(degrees) {
  const a = degrees * Math.PI / 180;
  return [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
}
function mul([a,b,c,d,e,f], [g,h,i,j,k,l]) {
  return [a*g+c*h, b*g+d*h, a*i+c*j, b*i+d*j, a*k+c*l+e, b*k+d*l+f];
}
const matrix = (...steps) => steps.reduce(mul);
const map = ([a,b,c,d,e,f], [x,y]) => [a*x+c*y+e, b*x+d*y+f];
const unit = [[0,0],[1,0],[1,1],[0,1]];
const rect = (x,y,w,h) => unit.map(([u,v]) => [x+u*w, y+v*h]);
const polygon = points => points.map(([x,y]) => ({ X:Math.round(x*precision), Y:Math.round(y*precision) }));
const path = p => p.map(({X,Y}) => [X/precision, Y/precision]);
function boolean(subject, clips, op) {
  const c = new Clipper.Clipper(), result = [];
  for (const [polygons, type] of [[subject, Clipper.PolyType.ptSubject],[clips, Clipper.PolyType.ptClip]]) {
    c.AddPaths(polygons.map(polygon), type, true);
  }
  c.Execute(op, result, Clipper.PolyFillType.pftEvenOdd, Clipper.PolyFillType.pftEvenOdd);
  return result.map(path);
}
function paths(polys, transform) {
  return polys.flatMap(p => [...p.map((pt,i) => (i ? lineTo : moveTo)(...map(transform, pt))), closePath()]);
}
function PDFbytes(blob) {
  return blob instanceof Uint8Array ? blob : blob.arrayBuffer().then(v => new Uint8Array(v));
}
function unityRotation(angle) {
  return matrix(trans(.5,.5), rotate(angle), trans(-.5,-.5));
}
// In normalized rectangles a quarter turn rotates within the unit square.
function faceMatrix(panel, size, region, turn, layer, ratio) {
  const quarter = Math.abs(turn%180) === 90;
  const angle = Number(layer.rotation)||0, rotated = Math.abs(angle%180) === 90;
  let w = rotated ? size.height : size.width, h = rotated ? size.width : size.height;
  if (layer.fit === "contain") { w = Math.min(w, h*ratio); h = w/ratio; }
  return matrix(trans(panel.x+panel.width/2, panel.y+panel.height/2), rotate(turn),
    scale((quarter ? panel.height : panel.width)/size.width, (quarter ? panel.width : panel.height)/(size.height*(region.v1-region.v0))),
    trans((layer.offsetX||0)*size.width, size.height*(.5-(region.v0+region.v1)/2-(layer.offsetY||0))),
    rotate(angle), scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1),
    scale(w*(Number(layer.scale)||1), h*(Number(layer.scale)||1)), trans(-.5,-.5));
}
function cropRatio(page) {
  const b = page.getCropBox();
  return Math.abs(page.getRotation().angle%180) === 90 ? b.height/b.width : b.width/b.height;
}
function noEdits(layer) {
  return !layer || (!layer.rotation && !layer.flipX && !layer.flipY && !(Number(layer.offsetX)||0) &&
    !(Number(layer.offsetY)||0) && (Number(layer.scale)||1)===1 && layer.fit !== "contain");
}

async function compose(plate, layout, placements, production) {
  const result = await PDFDocument.create(), page = result.addPage();
  const master = plate.getPages()[0], frame = getPressFrame(layout);
  for (const key of ["MediaBox","CropBox","BleedBox","TrimBox","ArtBox"]) {
    const b = master["get"+key](); page["set"+key](b.x,b.y,b.width,b.height);
  }
  const m = master.getMediaBox(), bleed = master.getBleedBox();
  if (Math.abs(bleed.width-frame.width*S)>.02 || Math.abs(bleed.height-frame.height*S)>.02) {
    throw new Error("印刷母稿物理尺寸与转曲排版不一致。");
  }
  const intents = plate.catalog.get(PDFName.of("OutputIntents"));
  if (!intents) throw new Error("四色印刷母稿缺少 ICC 输出条件。");
  result.catalog.set(PDFName.of("OutputIntents"), PDFObjectCopier.for(plate.context,result.context).copy(intents));
  const ref = async (p, bounds) => {
    const form = await result.embedPage(p, bounds);
    return page.node.newXObject("Artwork", form.ref);
  };
  const base = await ref(master,{left:m.x,bottom:m.y,right:m.x+m.width,top:m.y+m.height});
  const sheetToPdf = [S,0,0,-S,bleed.x-frame.x*S,bleed.y+(frame.y+frame.height)*S];
  // Only the exterior is printed from the original CMYK plate. No screened raster
  // lettering is printed underneath the new vector glyphs, even at 0% white fills.
  page.pushOperators(save(), ...paths([rect(m.x,m.y,m.width,m.height)], [1,0,0,1,0,0]),
    ...paths(placements.flatMap(p=>p.area), sheetToPdf), clipEvenOdd(), endPath(), cm(1,0,0,1,m.x,m.y), drawObject(base), restore());
  const forms = new Map();
  for (const p of placements) {
    const source = production ? p.asset.press : p.asset.page;
    const b = source.getCropBox();
    if (!forms.has(source)) forms.set(source, await ref(source,{left:b.x,bottom:b.y,right:b.x+b.width,top:b.y+b.height}));
    const mapToPage = matrix(sheetToPdf, p.position, unityRotation(source.getRotation().angle), trans(0,1), scale(1/b.width,-1/b.height));
    page.pushOperators(save(), ...paths(p.area,sheetToPdf), clipEvenOdd(), endPath(), cm(...mapToPage),
      drawObject(forms.get(source)), restore());
  }
  result.setTitle(production ? "CMYK outlined press artwork" : "Outlined artwork placement proof");
  return result.save();
}

export async function buildOutlineDelivery({ project, layout, printPdf, markedPdf, convertPdf }) {
  const files = [], assets = new Map(), reasons = [], sources = [];
  const frame = getPressFrame(layout), sheet = project.sheetSource;
  const ids = new Set([sheet?.id, ...Object.values(project.textures||{}).map(l=>l?.sourceFileId)].filter(Boolean));
  for (const id of ids) {
    const file = resolveOriginal(project,id);
    if (!file) throw new Error("转曲所需的原件缺失，请重新导入。");
    const type = file.mime + " " + file.name + " " + file.url.slice(0,36);
    if (/svg/i.test(type) && (/\.svg(?:\s|$)|image\/svg/i.test(type))) {
      const raw = await (await fetch(file.url)).text();
      if (/<(?:[\w-]+:)?(?:text|tspan|textPath|foreignObject|use|image)\b/i.test(raw)) {
        throw new Error(file.name + " 含 SVG 文字、引用或嵌入内容。请在原设计软件输出嵌入字体的 PDF，再导入以保留字形。");
      }
      reasons.push(file.name+" 为 SVG 矢量原件，要生成已验证的曲线制版 PDF 请导出为 PDF 后导入。");
      continue;
    }
    if (!/application\/pdf|\.pdf(?:\s|$)/i.test(type)) continue;
    const bytes = new Uint8Array(await (await fetch(file.url)).arrayBuffer());
    const result = await outlineSourcePdf(bytes,convertPdf);
    const doc = await PDFDocument.load(result.bytes), copy = await PDFDocument.load(result.bytes);
    const page = doc.getPages()[0], press = await managedVectorPage(copy,0,project.exportColor);
    const output = "outlines/original-size/"+id.replace(/[^\w-]/g,"").slice(0,64)+".pdf";
    files.push({name:output,bytes:result.bytes});
    assets.set(id,{page,press});
    sources.push({id,name:file.name,file:output,fonts:result.fonts,pageCount:result.pageCount,
      placedPage:1,engine:result.engine,status:result.status,managedPaths:Boolean(press)});
    if (!press) reasons.push(file.name+" 含当前矢量分色尚未支持的颜色空间、图像或混合操作。");
  }
  const overview = {status:"raster-only",productionFile:null,markedProductionFile:null,reviewFile:null,reason:"当前印刷画面没有需要转曲的 PDF 活字。",sources};
  if (!assets.size) {
    if(reasons.length) Object.assign(overview,{status:"review-only",reason:reasons.join(" ")});
    return {files,overview};
  }
  if (!printPdf) throw new Error("矢量置版需要同一工单的四色印刷净稿。");
  if (sheet && sheet.layoutSignature && sheet.layoutSignature!==layoutSignature(layout)) throw new Error("原稿对齐的刀模与本次输出不同，请重新对齐。");
  const placements = [];
  const sheetAsset = assets.get(sheet?.id);
  const sheetPosition = sheetAsset && matrix(trans(sheet.x,sheet.y),scale(sheet.w,sheet.w*sheet.sourceHeight/sheet.sourceWidth),unityRotation(sheet.rotation||0));
  const excluded = [...(layout.glueAreas||[]), ...layout.panels.filter(p=>p.role==="glue").map(p=>p.polygon),
    ...(layout.cutouts||[]).map(c=>c.type==="rect"?rect(c.x,c.y,c.width,c.height):euroSlotPolygon(c))];
  const slots = new Map();
  for (const [id,list] of Object.entries(getFaceSlots(layout))) for (const slot of list) {
    slots.set(slot.panel.id,{...slot, layer:project.textures?.[id],size:getFaceSizeMm(layout,id)});
  }
  for (const slot of getLidSkirtSlots(layout)) slots.set(slot.panel.id,{...slot,layer:project.textures?.[slot.face]?.lidSkirt});
  for (const panel of layout.panels) {
    if(panel.role==="glue") continue;
    const slot=slots.get(panel.id), layer=slot?.layer;
    let asset, position;
    if (layer?.sourceFileId && layer.sourceKind!=="sheet" && assets.has(layer.sourceFileId)) {
      asset=assets.get(layer.sourceFileId);
      position=faceMatrix(panel,slot.size,slot.region,slot.rotate,layer,cropRatio(asset.page));
    } else if(sheetAsset && (!layer || layer.sourceKind==="sheet" || (layer.url && !layer.sourceFileId && panel.id.startsWith("lid-")))) {
      if (!project.sheetArtworkUrl && !layer) continue;
      if (!noEdits(layer)) { reasons.push(panel.label+" 的整版切分面做过二次变形。请以单面 PDF 导入该面后导出矢量印刷版。"); continue; }
      asset=sheetAsset; position=sheetPosition;
    } else continue;
    let area=boolean([panel.polygon],[unit.map(pt=>map(position,pt))],Clipper.ClipType.ctIntersection);
    for (const hole of excluded) if(area.length) area=boolean(area,[hole],Clipper.ClipType.ctDifference);
    if(area.length) placements.push({asset,position,area});
  }
  if (!placements.length) reasons.push("原件没有位于本工单的任何可印区域。");
  if (placements.length) {
    const plate = await PDFDocument.load(await PDFbytes(printPdf));
    const ok = !reasons.length;
    const file = ok ? "print/artwork-outlined-cmyk.pdf" : "outlines/placed-review.pdf";
    files.push({name:file,bytes:await compose(plate,layout,placements,ok)});
    overview[ok?"productionFile":"reviewFile"]=file;
    if (ok) {
      if (markedPdf) {
        overview.markedProductionFile="print/artwork-outlined-cmyk-marked.pdf";
        const tagged=await PDFDocument.load(await PDFbytes(markedPdf));
        files.push({name:overview.markedProductionFile,bytes:await compose(tagged,layout,placements,true)});
      }
      overview.status="outlined-production";
      overview.reason="原件矢量路径按当前面板放置。中性黑保留 K，RGB 路径使用工单的 ICC 分色。其余画面、糊口与出血使用原四色底版。";
    }
  }
  if (reasons.length) Object.assign(overview,{status:"review-only",reason:[...new Set(reasons)].join(" ")});
  overview.pageMm=[frame.width,frame.height]; overview.vectorPanels=placements.length;
  return {files,overview};
}
