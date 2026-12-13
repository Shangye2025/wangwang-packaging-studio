import React,{useEffect,useState} from "react";
import { getLidSkirtSlots } from "../domain/dieline-engine.js";

const faceLabels={top:"顶盖",bottom:"底面",front:"正面",back:"背面",left:"左侧",right:"右侧"};
const arrowNames=["上","右","下","左"];

export function panelGuide(p,layout) {
  if (p.faceId) {
    const split=p.artworkRegion && (p.artworkRegion.v0>0 || p.artworkRegion.v1<1);
    const label=split?p.label.replace(/[（）]/g,"").replace("面","·"):faceLabels[p.faceId];
    return {face:p.faceId,label,angle:p.artworkRotate||0};
  }
  const skirt=getLidSkirtSlots(layout).find(s=>s.panel===p);
  if (skirt) return {label:p.label,angle:skirt.rotate,face:skirt.face};
  const side=/(?:-l|-left)$/.test(p.id)?"左":/(?:-r|-right)$/.test(p.id)?"右":"";
  const upper=/-top-|^top-/.test(p.id),lower=/-bot-|^bot-/.test(p.id);
  const direction=side==="左"?-90:90;
  if (side && (upper||lower)) return {label:side+"摇盖",angle:upper?direction:-direction};
  if (p.id.includes("tuck")) {
    const parent=layout.panels.find(panel=>panel.faceId===(lower?"bottom":"top"));
    return {label:p.label,angle:parent?.artworkRotate||0};
  }
  if (p.id.startsWith("wing-")) return {label:side+"侧翼",angle:side==="左"?90:-90};
  return {label:p.label,angle:p.id==="hang-card"?0:null};
}

export function PanelDirections({imageRef,layout,selected,zoom,visible,onSelect,onDescribe}) {
  const [size,setSize]=useState({w:0,h:0});
  useEffect(()=>{
    const image=imageRef.current;
    if (!image) return;
    const observer=new ResizeObserver(([entry])=>setSize({w:entry.contentRect.width,h:entry.contentRect.height}));
    observer.observe(image);
    return ()=>observer.disconnect();
  },[imageRef]);
  if (!size.w || !size.h) return null;
  const unit=layout.sheetWidth/(size.w*zoom);
  return <svg className="panel-directions" width={size.w} height={size.h} viewBox={[0,0,layout.sheetWidth,layout.sheetHeight].join(" ")}
    role="group" aria-label="刀模文字朝上方向">
    {layout.panels.map(p=>{
      const {label,face,angle}=panelGuide(p,layout);
      const active=Boolean(face && face===selected);
      const w=p.width/unit,h=p.height/unit;
      const compact=h<22 || w<54;
      const letter=compact?10:face?12:10.5;
      const text=label?.length*letter+(compact?6:12);
      const showArrow=visible && angle!==null && w>=13 && h>=13;
      const showLabel=visible && label && w>=text+(showArrow?14:0) && h>=letter+5;
      const rw=showLabel ? text+(showArrow?14:0) : 14;
      const rh=showLabel ? letter+(compact?5:8) : 14;
      const title=label+(angle===null?"":"，文字朝"+arrowNames[((angle+360)%360)/90]);
      return <g key={p.id} data-panel={p.id} data-face={face} data-rotation={angle} aria-label={title}
        onPointerEnter={()=>onDescribe?.(title)} onPointerLeave={()=>onDescribe?.("")}
        onFocus={()=>onDescribe?.(title)} onBlur={()=>onDescribe?.("")}
        role={face?"button":"img"} tabIndex={face?0:undefined} aria-pressed={face?active:undefined}
        onKeyDown={event=>{if (face && ["Enter"," "].includes(event.key)) {event.preventDefault();onSelect(face);}}}>
        <title>{title}</title>
        <polygon points={p.polygon.join(" ")} fill={active?"#2673fa1f":"transparent"} stroke={active?"#135cee":"none"}
          strokeWidth={active?2.5:0} vectorEffect="non-scaling-stroke"/>
        {(showLabel||showArrow) && <g transform={"translate("+(p.x+p.width/2)+" "+(p.y+p.height/2)+") scale("+unit+")"}>
          <rect x={-rw/2} y={-rh/2} width={rw} height={rh} rx="4"
            fill={active?"#154ec7":face?"#142037ec":"#edf2fbf2"} stroke={face?"#ffffffa6":"#bac6d6"} strokeWidth=".75"/>
          {showArrow && <path d="M0,5 V-5 M-3.6,-1.5 L0,-5 L3.6,-1.5"
            transform={"translate("+(showLabel?(-rw/2+10):0)+" 0) rotate("+angle+")"}
            stroke={face?"white":"#22385b"} fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>}
          {showLabel && <text x={showArrow?7:0} y="0.5" textAnchor="middle" dominantBaseline="central"
            fill={face?"#fff":"#263f63"} fontSize={letter} fontWeight="600">{label}</text>}
        </g>}
      </g>;
    })}
  </svg>;
}
