import {useEffect, useRef, useState} from "react";
import {faces} from "../utils/studio.js";
import {reassign} from "../domain/face-assignment.js";
import "./face-import.css";

function FilePreview({file}) {
  const [url,setUrl] = useState("");
  useEffect(()=>{
    if (!/^image\/(png|jpeg|bmp|gif|webp|avif|svg\+xml)$/i.test(file.type)) return;
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return ()=>URL.revokeObjectURL(preview);
  },[file]);
  const ext = file.name.split(".").pop().slice(0,4).toUpperCase();
  return url ? <img src={url} alt="" onError={()=>setUrl("")}/> : <span className="import-type">{ext}</span>;
}

export function FaceImportDialog({plan, textures, onApply, onClose}) {
  const dialog = useRef(null);
  const [rows,setRows] = useState(plan);
  const [progress,setProgress] = useState(0);
  const [error,setError] = useState("");
  const busy = progress > 0;
  const replacing = rows.filter(row=>textures[row.faceId]).length;
  useEffect(()=>{
    const element=dialog.current;
    element.showModal();
    return ()=>element.close();
  },[]);
  async function apply() {
    if (busy) return;
    setError("");
    try {
      await onApply(rows, setProgress);
      onClose();
    } catch (issue) {
      setError(issue.message || "无法读取图片，原有贴图已保留。");
      setProgress(0);
    }
  }
  return <dialog className="project-close-dialog face-import" ref={dialog} aria-labelledby="face-import-title"
    onCancel={event=>{event.preventDefault();if (!busy) onClose();}}>
    <h2 id="face-import-title">核对分面图</h2>
    <p>每张图对应一个面。选择已分配的面时，两张图会交换位置。</p>
    <div className="face-import-list">
      {rows.map(({file,faceId,reason},index)=><label key={index}>
        <FilePreview file={file}/>
        <span className="import-file"><strong title={file.name}>{file.name}</strong>
          <small className={reason.includes("核对") ? "check" : ""}>{reason}{textures[faceId] && " · 将替换原图"}</small></span>
        <select aria-label={"第 " + (index+1) + " 张图的包装面"} value={faceId} disabled={busy}
          onChange={event=>setRows(reassign(rows,index,event.target.value))}>
          {faces.map(face=><option key={face.id} value={face.id}>{face.label}</option>)}
        </select>
      </label>)}
    </div>
    {error && <div role="alert">{error}</div>}
    <div className="project-close-actions">
      <span role="status">{busy ? "读取原图 " + progress + " / " + rows.length : replacing ? "将替换 " + replacing + " 面，支持整批撤销" : "只更新所选包装面"}</span>
      <button type="button" disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className="primary-action" disabled={busy} onClick={apply}>确认导入 {rows.length} 张</button>
    </div>
  </dialog>;
}
