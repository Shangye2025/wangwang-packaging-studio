import { useRef } from "react";
import { createPortal } from "react-dom";
import "./release-notes.css";

// Keep the published tag and its user-facing changes together, newest first.
const releasesByDate = [
  {
    date: "2026-12-06",
    versions: [
      {
        tag: "v0.1.0-portable.3",
        changes: [
          "在一个窗口用标签切换多个包装。按 Ctrl+O 打开可编辑源包 ZIP，之前未保存的改动会留在原标签。",
          "修复开发预览启动时反复弹出独立开发者工具窗口的问题。",
          "新增四色印刷包和免字体转曲包。印刷净稿、裁切标记稿与刀模分开交付，导出时可查看进度和错误原因。",
          "改善 JPG 深灰小字的单黑分色，为插舌增加纸厚让位，并用虚线标出 DXF 压痕。",
          "平口瓦楞箱可选 200 DPI。厚板显示 5 mm 出血建议，生产导出前检查安全区。",
        ],
      },
      {
        tag: "v0.1.0-portable.2",
        changes: [
          "重写二创版首页和使用手册，标明原作者 Elana、原项目链接及本分支的改动。",
          "便携包附带使用说明、作者署名与许可证，解压后可离线查阅。",
        ],
      },
      {
        tag: "v0.1.0-portable.1",
        changes: [
          "加入八种盒型的开合预览、2D 刀模分屏和整版图对齐。",
          "修复飞机盒插舌、浅天地盖与窄纸袋开合时的穿模，发布 Windows x64 便携版。",
        ],
      },
    ],
  },
];

export function ReleaseNotes() {
  const dialog = useRef(null);
  return <>
    <button className="release-notes-trigger" type="button" aria-haspopup="dialog"
      onClick={() => dialog.current.showModal()}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 3.5h12.5A1.5 1.5 0 0 1 19 5v15H6.5A2.5 2.5 0 0 1 4 17.5V5a1.5 1.5 0 0 1 1-1.5Z"/>
        <path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H19M8 7.5h7M8 11h4"/>
      </svg>
      更新日志
    </button>
    {createPortal(<dialog ref={dialog} className="release-notes" aria-labelledby="release-notes-title" closedby="any">
      <header>
        <h2 id="release-notes-title">更新日志</h2>
        <form method="dialog"><button type="submit" aria-label="关闭更新日志">×</button></form>
      </header>
      <div className="release-notes-body" tabIndex={0} aria-label="版本记录" role="region">
        {releasesByDate.map(({date, versions}) => <section key={date} className="release-notes-day">
          <h3><time dateTime={date}>{Number(date.slice(5,7))}.{Number(date.slice(8))}<small>{date.slice(0,4)}</small></time></h3>
          <div>{versions.map(({tag, changes}) => <section key={tag} className="release-notes-version">
            <h4>{tag}</h4>
            <ol>{changes.map(change => <li key={change}>{change}</li>)}</ol>
          </section>)}</div>
        </section>)}
      </div>
    </dialog>, document.body)}
  </>;
}
