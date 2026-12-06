import React, {useEffect, useRef} from "react";

export function ProjectTabBar({workspace, name, dirty}) {
  const list = useRef(null);
  const {tabs, activeId} = workspace;
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:"nearest", inline:"nearest"});
  }, [activeId]);

  async function move(event, index) {
    const count = tabs.length;
    const next = {ArrowRight:(index+1)%count, ArrowLeft:(index+count-1)%count, Home:0, End:count-1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = tabs[next].id;
    if (await workspace.activate(target)) document.getElementById("project-tab-"+target)?.focus();
  }

  return <div className="project-tabbar">
    <div ref={list} className="project-tab-list" role="tablist" aria-label="打开的项目">
      {tabs.map((tab, index) => {
        const current = tab.id === activeId;
        const title = (current ? name : tab.name) || "未命名包装";
        const modified = current ? dirty : tab.dirty;
        return <div key={tab.id} className={"project-tab"+(current ? " is-active" : "")}>
          <button id={"project-tab-"+tab.id} className="project-tab-select" type="button" role="tab"
            aria-selected={current} tabIndex={current ? 0 : -1} aria-label={title+(modified ? "（未保存）" : "")}
            title={title+(modified ? " · 未保存" : "")} onClick={() => workspace.activate(tab.id)} onKeyDown={event => move(event,index)}>
            {modified && <span className="tab-dirty-dot" aria-hidden="true"/>}
            <span>{title}</span>
          </button>
          <button type="button" className="project-tab-close" tabIndex={current ? 0 : -1} aria-label={`关闭项目标签「${title}」`}
            title="关闭标签" onClick={() => workspace.close(tab.id)}>×</button>
        </div>;
      })}
    </div>
    <button type="button" className="project-tab-add" onClick={workspace.newTab} aria-label="新建项目标签" title="新建项目标签">+</button>
  </div>;
}
