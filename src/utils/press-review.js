import { getFaceSizeMm, getFaceSlots } from "../domain/dieline-engine.js";
import { dieEdges, facePoint, hitsPanel, nativePoint, nearText, panelEdges, paperPoint, placementMap, sheetPoint } from "../domain/press-geometry.js";
import { loadHtmlImage } from "./press-artwork.js";
import { assertPressArtworkResolution } from "./press-preflight.js";

const names = {front:"正面", back:"背面", top:"顶面", bottom:"底面", left:"左侧", right:"右侧"};
const inside = ([x,y])=> x>=-1e-5 && y>=-1e-5 && x<=1.00001 && y<=1.00001;
const lineName = edge=>edge.kind==="cut" ? "裁切线" : "压痕线";

// A bounded thumbnail is used only for a warning heuristic. No sampled pixels
// are ever passed to the print renderer.
async function sampler(url) {
  const image = await loadHtmlImage(url);
  if (!image) throw new Error("印前检查时无法解码原图，请重新选择素材。");
  const scale=Math.min(1,960/Math.max(image.naturalWidth,image.naturalHeight));
  const w=Math.max(1,Math.round(image.naturalWidth*scale)), h=Math.max(1,Math.round(image.naturalHeight*scale));
  const canvas=document.createElement("canvas");
  canvas.width=w; canvas.height=h;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  ctx.drawImage(image,0,0,w,h);
  const data=ctx.getImageData(0,0,w,h).data;
  canvas.width=canvas.height=1;
  return point=>{
    if(!inside(point)) return null;
    const [u,v]=point;
    const index=4*(Math.min(h-1,Math.max(0,Math.floor(v*h)))*w + Math.min(w-1,Math.max(0,Math.floor(u*w))));
    const alpha=data[index+3]/255;
    return (data[index]*.299+data[index+1]*.587+data[index+2]*.114)*alpha+255*(1-alpha);
  };
}

function inspectEdge(slot,edge,toNative,read,bleed) {
  const {panel:p} = slot;
  const len=Math.hypot(edge.x2-edge.x1,edge.y2-edge.y1);
  if(len<.2) return null;
  const nx=(edge.y1-edge.y2)/len,ny=(edge.x2-edge.x1)/len;
  const n=Math.min(480,Math.max(8,Math.ceil(len*5)));
  let gap=0, missing=0, white=0, checked=0, jumps=0, previous=null;
  for(let i=0;i<n;i++) {
    const t=(i+.5)/n, x=edge.x1+t*(edge.x2-edge.x1), y=edge.y1+t*(edge.y2-edge.y1);
    if(x<p.x-.001 || y<p.y-.001 || x>p.x+p.width+.001 || y>p.y+p.height+.001) continue;
    const dot=(p.x+p.width/2-x)*nx + (p.y+p.height/2-y)*ny;
    const sign=dot<0?-1:1;
    const sample = d=>toNative([x+nx*sign*d,y+ny*sign*d]);
    const at=read(sample(.18));
    checked++;
    if (at===null) { missing++; continue; }
    if (edge.kind==="cut" && !inside(sample(-bleed+.001))) gap++;
    const inner=at>248?read(sample(Math.max(1.25,bleed))):null;
    if (inner!==null && inner<228) white++;
    if (previous!==null && Math.abs(previous-at)>58) jumps++;
    previous=at;
  }
  if(checked<3) return null;
  return {missing:missing/checked>.02, gap:gap/checked>.05, white:white/checked>.22, detail:jumps>=6};
}

function sourceSlot(slots, v) {
  return slots.find(({region:r})=>v>=r.v0 && v<=r.v1) || (v<0?slots[0]:slots.at(-1));
}

function originalText(sheet,face) {
  const boxes=[];
  for(const slot of sheet.slots[face]) {
    for(const box of sheet.textBoxes || []) {
      const paper=box.map(pt=>sheetPoint(sheet,pt));
      if (hitsPanel(paper,slot.panel)) boxes.push(paper.map(pt=>facePoint(slot,pt)));
    }
  }
  return boxes;
}

export async function reviewPressJob(layout,opts) {
  const issues=[], seen=new Map(), samples=new Map();
  const add=item=>{
    const key=(item.face||"sheet") + "-" + item.id;
    const existing=seen.get(key);
    if(existing) {
      if(item.points && existing.marks.length<24) existing.marks.push(item.points);
      return;
    }
    const {points,...rest}=item;
    const issue={...rest,marks:points?[points]:[]};
    seen.set(key,issue);
    issues.push(issue);
  };
  const sourceDpi=await assertPressArtworkResolution(layout,{...opts,onWarning:add});
  const edges=dieEdges(layout);
  const original=opts.originalSheet;
  const slots=getFaceSlots(layout);
  const checkType=(box, lines, face)=>{
    const hit=nearText(box,lines,layout.safeMm);
    if (!hit) return;
    const name=face?names[face]:"整版图";
    const line=lineName(hit.edge);
    add({face, id:hit.overlap?"text-"+hit.edge.kind:"safe",points:box,
      label:hit.overlap?"文字压线":"文字靠近边线",
      message:name + (hit.overlap?"有 PDF 文字框与"+line+"相交，请向内移动。":"有 PDF 文字框距"+line+"可能不足 "+layout.safeMm+" mm。")});
  };
  const missing=[];
  if (original?.keepSheet) {
    const others=layout.panels.filter(p=>!p.faceId || !opts.textures[p.faceId]?.url);
    const lines=[...new Set(others.flatMap(p=>panelEdges(p,edges)))];
    for (const box of original.textBoxes||[]) {
      const paper=box.map(pt=>sheetPoint(original,pt));
      if(others.some(p=>hitsPanel(paper,p))) checkType(paper,lines);
    }
    const outside=layout.cutLines.some(e=>[[e.x1,e.y1],[e.x2,e.y2]].some(([x,y])=>
      x<original.x+layout.bleedMm-.01 || y<original.y+layout.bleedMm-.01 ||
      x>original.x+original.w-layout.bleedMm+.01 || y>original.y+original.h-layout.bleedMm+.01));
    if (outside) add({id:"sheet-bleed",label:"整版出血",message:"整版原件未覆盖全部出血区，请检查折耳及版边的留白。"});
  }
  for (const [face,panels] of Object.entries(slots)) {
    opts.signal?.throwIfAborted();
    if (!panels.length) continue;
    const layer=opts.textures[face];
    if (!layer?.url) {
      if (!opts.sheetArtworkUrl) missing.push(face);
      continue;
    }
    const name=names[face], size=getFaceSizeMm(layout,face);
    const map=placementMap(layer,size);
    const sheet=layer.sourceKind==="sheet"?original:null;
    const url=sheet?.url||layer.url;
    if (!samples.has(url)) samples.set(url,await sampler(url));
    const read=samples.get(url);
    const boxes=sheet?originalText(sheet,face):layer.textBoxes||[];
    if ((sheet||layer).textBoxes===null) add({face,id:"unreadable-type",label:"需人工核字",message:name+"无法解析 PDF 文字，请检查转曲与压线情况。"});
    const b=map.bounds;
    if (b.left>1e-5 || b.right<.99999 || b.top>1e-5 || b.bottom<.99999) {
      add({face,id:"missing",label:"画面未铺满",message:name+"可能露出纸张底色，可使用「铺满出血区」。"});
    }
    for(const slot of panels) {
      const lines=panelEdges(slot.panel,edges);
      for (const box of boxes) {
        const paper=box.map(pt=>paperPoint(slot,map.fromImage(pt)));
        if(hitsPanel(paper,slot.panel)) checkType(paper,lines,face);
      }
      const toNative=point=>{
        const uv=map.toImage(facePoint(slot,point));
        if (!sheet) return uv;
        const from=sourceSlot(sheet.slots[face],uv[1]);
        return nativePoint(sheet,paperPoint(from,uv));
      };
      for(const line of lines) {
        const risk=inspectEdge(slot,line,toNative,read,layout.bleedMm);
        if (!risk) continue;
        const points=[[line.x1,line.y1],[line.x2,line.y2]];
        if (risk.missing || risk.white) add({face,id:"missing",points,label:"可能有白边",message:name+"图案边缘有留白或透明像素，请核对原稿。"});
        else if (risk.gap) add({face,id:"bleed",points,label:"出血不足",message:name+"未铺满 "+layout.bleedMm+" mm 出血区。会自动延展边色，建议先放大图案。"});
        if (!boxes.length && risk.detail) add({face,id:"detail",points,label:"边线附近有细节",
          message:name+"的"+line+"附近有高反差细节，请放大检查文字或条码。"});
      }
    }
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  if (missing.length) add({id:"empty",face:missing[0],label:"缺少贴图",
    message:missing.map(id=>names[id]).join("、")+"将显示纸张底色，请确认留白。"});
  if (opts.legacy?.length && Object.values(opts.textures).some(layer=>layer?.url && !layer.sourceFileId && (layer.originalPdfWidthMm || layer.sheetSourceDpi))) {
    add({id:"legacy",label:"旧稿缺少原件",message:"个别素材只保留了旧版转换结果。为保证精度，建议先重新导入原始印刷文件。"});
  }
  return {issues,sourceDpi};
}
