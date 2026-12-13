import React, {useEffect,useRef,useState} from "react";
import "./press-review.css";

export default function PressReviewDialog({review,onLocate}) {
  const ref=useRef(null);
  const [index,setIndex]=useState(0);
  const {issues,layout,respond}=review;
  const current=issues[index];
  useEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  const danger=/^text-|missing|resolution/.test(current.id);
  return <dialog ref={ref} className="press-review" aria-labelledby="press-review-heading"
    onCancel={event=>{event.preventDefault();respond(false);}}>
    <header>
      <span>印前预检 · 1:1 毫米</span>
      <h2 id="press-review-heading">出稿前请确认 {issues.length} 项提示</h2>
    </header>
    <div className="press-review-body">
      <section className="press-review-map">
        <svg viewBox={[0,0,layout.sheetWidth,layout.sheetHeight].join(" ")} role="img" aria-label="预检问题位置">
          {layout.panels.map(p=><polygon key={p.id} points={p.polygon.join(" ")}
            fill={current.face && current.face===p.faceId ? (danger?"#f8a396":"#ffd18a"):"#ebedf0"}/>)}
          {layout.holes.map((h,i)=><circle key={"h"+i} cx={h.cx} cy={h.cy} r={h.r} fill="white" stroke="#04689c"/>)}
          {layout.cutLines.map((e,i)=><line key={"c"+i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="#04689c"/>)}
          {layout.foldLines.map((e,i)=><line key={"f"+i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="#9b2b78" strokeDasharray="4 3"/>)}
          {current.marks.map((points,i)=><polygon key={i} points={points.join(" ")} stroke="#db311c" fill="#f4544099" strokeWidth="2.5"/>)}
        </svg>
        <p>蓝色实线为裁切，紫色虚线为压痕。选中右侧提示可查看对应位置。</p>
        <small>可定位 PDF 活字。位图、转曲文字和条码请对照刀线人工复核。</small>
      </section>
      <section className="press-review-items" aria-label="印前提示">
        {issues.map((item,i)=><button type="button" key={i} aria-pressed={i===index} onClick={()=>setIndex(i)}>
          <strong>{i+1} · {item.label}</strong>
          <span>{item.message}</span>
        </button>)}
      </section>
    </div>
    <footer>
      <button type="button" onClick={()=>{respond(false);onLocate(current.face);}}>返回调整</button>
      <button type="button" className="primary-action" onClick={()=>respond(true)}>已核对，继续导出</button>
    </footer>
  </dialog>;
}
