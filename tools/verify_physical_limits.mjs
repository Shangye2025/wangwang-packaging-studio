import assert from "node:assert/strict";
import ClipperLib from "clipper-lib";
import {buildDielineLayout,DIELINE_TEMPLATES,layoutSignature,getPressFrame} from "../src/domain/dieline-engine.js";
import {tuckLimit,tuckTemplates} from "../src/domain/tuck-profile.js";
import {maximumBoard,dimensionsMm,normalizedPrintSettings} from "../src/domain/physical-limits.js";

const fixtures=[
  [20,20,20],[1200,20,20],[20,1200,20],[20,20,1200],[80,25,440],
  [132,490,270],[1200,1200,1200],[27.3,29.01,33.8],[90,64,54],[390,70,21],
  [NaN,Infinity,0],[1e90,-11,Infinity]
];
assert.equal(maximumBoard({length:20,width:20,height:20}),1.6);
assert.equal(normalizedPrintSettings({bleedMm:99}).bleedMm,20);
assert.equal(normalizedPrintSettings({bleedMm:-3}).bleedMm,3);
assert.equal(normalizedPrintSettings({tuckMm:NaN}).tuckMm,12);
assert.equal(normalizedPrintSettings({safeMm:0}).safeMm,0);
let count=0,segments=0;
const errors=new Map();
function overlap(a,b) {
  const paths=poly=>poly.map(([x,y])=>({X:Math.round(x*100),Y:Math.round(y*100)}));
  const c=new ClipperLib.Clipper();
  c.AddPath(paths(a.polygon),ClipperLib.PolyType.ptSubject,true);
  c.AddPath(paths(b.polygon),ClipperLib.PolyType.ptClip,true);
  const result=[];
  c.Execute(ClipperLib.ClipType.ctIntersection,result);
  return result.reduce((n,p)=>n+Math.abs(ClipperLib.Clipper.Area(p))/10000,0);
}
for(const {id:templateId} of DIELINE_TEMPLATES) {
  for(const [length,width,height] of fixtures) for(const dimMode of ["mfg","inner","outer"]) {
    const dimensions={length,width,height};
    const valid=dimensionsMm(dimensions);
    for(const params of [{boardThickness:.2,tuckMm:3,bleedMm:3,safeMm:.5},
        {boardThickness:maximumBoard(valid,dimMode),tuckMm:1000,bleedMm:20,safeMm:30},
        {boardThickness:NaN,tuckMm:NaN,bleedMm:NaN,safeMm:Infinity}]) {
      const layout=buildDielineLayout({dimensions,templateId,dimMode,...params});
      const frame=getPressFrame(layout);
      assert.ok(Object.values(frame).every(Number.isFinite) && frame.width>0 && frame.height>0);
      assert.ok(!/Infinity|NaN/.test(layoutSignature(layout)));
      const {width:w,height:h}=layout.dimensions;
      if(tuckTemplates.includes(templateId)) {
        const max=tuckLimit(w,h,templateId==="mailer-0427",layout.boardThickness);
        assert.ok(layout.tuckMm>=3 && layout.tuckMm<=max);
        const top=layout.panels.find(p=>p.id==="top-tuck" || p.id==="lid-tuck");
        assert.ok(Math.abs(top.height-layout.tuckMm)<.01);
      }
      for(const [i,p] of layout.panels.entries()) {
        assert.ok(p.width>0 && p.height>0 && p.polygon.flat().every(Number.isFinite),templateId+" "+p.id+" "+JSON.stringify(dimensions));
        for (const q of layout.panels.slice(i+1)) {
          if (p.x+p.width<=q.x+.01 || q.x+q.width<=p.x+.01 || p.y+p.height<=q.y+.01 || q.y+q.height<=p.y+.01) continue;
          const area=overlap(p,q);
          if(area>.05) {
            const label=templateId+" "+p.id+" / "+q.id;
            if(!errors.has(label)) errors.set(label,{dimensions:layout.dimensions,t:layout.boardThickness,area});
          }
        }
      }
      for(const line of [...layout.cutLines,...layout.foldLines]) {
        assert.ok([line.x1,line.x2,line.y1,line.y2].every(Number.isFinite));
        segments++;
      }
      count++;
    }
  }
}
for(const [key,data] of errors) console.log("OVERLAP",key,data);
assert.equal(errors.size,0);
console.log("PASS",count,"physical boundary cases and",segments,"finite die segments, no overlapping panels");
