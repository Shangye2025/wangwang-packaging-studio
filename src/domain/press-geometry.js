import { artworkBounds } from "./artwork-placement.js";
import { euroSlotPolygon } from "./dieline-engine.js";

export function turn([x,y], degrees) {
  switch (((Number(degrees) || 0) % 360 + 360) % 360) {
    case 90: return [1-y,x];
    case 180: return [1-x,1-y];
    case 270: return [y,1-x];
    default: return [x,y];
  }
}

export function paperPoint(slot,[u,v]) {
  const {panel:p,region:r,rotate} = slot;
  const [x,y] = turn([u,(v-r.v0)/(r.v1-r.v0)],rotate);
  return [p.x+x*p.width, p.y+y*p.height];
}

export function facePoint(slot,[x,y]) {
  const {panel:p,region:r,rotate} = slot;
  const [u,v] = turn([(x-p.x)/p.width,(y-p.y)/p.height],-rotate);
  return [u,r.v0+v*(r.v1-r.v0)];
}

export function placementMap(layer, size) {
  const b = artworkBounds(layer,size);
  const flip = ([u,v]) => [layer.flipX?1-u:u,layer.flipY?1-v:v];
  return {
    bounds:b,
    fromImage(point) {
      const [u,v] = turn(flip(point),layer.rotation);
      return [b.left+u*b.width,b.top+v*b.height];
    },
    toImage([u,v]) {
      return flip(turn([(u-b.left)/b.width,(v-b.top)/b.height],-layer.rotation));
    },
  };
}

export function sheetPoint(sheet, point) {
  const [x,y] = turn(point,sheet.rotation);
  return [sheet.x+sheet.w*x, sheet.y+sheet.h*y];
}
export function nativePoint(sheet,[x,y]) {
  return turn([(x-sheet.x)/sheet.w,(y-sheet.y)/sheet.h],-sheet.rotation);
}

function polygonLines(points) {
  return points.map(([x1,y1],i)=>{
    const [x2,y2] = points[(i+1)%points.length];
    return {x1,y1,x2,y2};
  });
}

export function dieEdges(layout) {
  const cuts = [...layout.cutLines];
  for (const c of layout.cutouts || []) {
    const {x,y,width:w,height:h}=c;
    cuts.push(...polygonLines(c.type==="euro-slot"?euroSlotPolygon(c):[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]));
  }
  for (const {cx,cy,r} of layout.holes || []) {
    cuts.push(...polygonLines(Array.from({length:32},(_,i)=>[cx+r*Math.cos(i*Math.PI/16),cy+r*Math.sin(i*Math.PI/16)])));
  }
  return [...cuts.map(e=>({...e,kind:"cut"})),...layout.foldLines.map(e=>({...e,kind:"crease"}))];
}

// Liang-Barsky clipping against a unit square, in text or panel coordinates.
function crosses([x,y],[a,b],dx=0,dy=0,interval) {
  let lo=0, hi=1;
  for (const [p,q] of [[x-a,x+dx],[a-x,1+dx-x],[y-b,y+dy],[b-y,1+dy-y]]) {
    if (!p) { if(q<0) return false; }
    else if(p<0) lo=Math.max(lo,q/p);
    else hi=Math.min(hi,q/p);
    if (lo>hi+1e-7) return false;
  }
  if(interval) interval.push(lo,hi);
  return true;
}

export function hitsPanel(points,p) {
  const local=points.map(([x,y])=>[(x-p.x)/p.width,(y-p.y)/p.height]);
  return local.some((point,i)=>crosses(point,local[(i+1)%local.length]));
}

// Use the actual affine basis of each PDF text run. Axis-aligned boxes alone
// give false alarms on rotated type and miss segments wholly inside a glyph run.
export function nearText(points, edges, margin) {
  const [[x,y],[u,v],,[a,b]]=points;
  const wx=u-x, wy=v-y, hx=a-x, hy=b-y;
  const det=wx*hy-wy*hx;
  if (Math.abs(det)<1e-8) return null;
  const local = (px,py)=>[((px-x)*hy-(py-y)*hx)/det, ((py-y)*wx-(px-x)*wy)/det];
  const dx=margin*Math.hypot(hx,hy)/Math.abs(det), dy=margin*Math.hypot(wx,wy)/Math.abs(det);
  let closest=null;
  for (const edge of edges) {
    const p=local(edge.x1,edge.y1), q=local(edge.x2,edge.y2);
    if (crosses(p,q,1e-6,1e-6)) return {edge,overlap:true};
    if (!closest && crosses(p,q,dx,dy)) closest={edge,overlap:false};
  }
  return closest;
}

export function panelEdges(p,edges) {
  const local=(x,y)=>[(x-p.x)/p.width,(y-p.y)/p.height];
  return edges.flatMap(({x1,y1,x2,y2,kind})=>{
    const interval=[];
    if (!crosses(local(x1,y1),local(x2,y2),1e-6,1e-6,interval)) return [];
    const [t,u]=interval;
    if (u-t<1e-5) return [];
    return [{kind,x1:x1+(x2-x1)*t,y1:y1+(y2-y1)*t,x2:x1+(x2-x1)*u,y2:y1+(y2-y1)*u}];
  });
}
