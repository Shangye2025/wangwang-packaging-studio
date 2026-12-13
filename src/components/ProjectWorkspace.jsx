import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRecoveryRecord, parseProjectDocument } from "../domain/project-document.js";
import { portableProject } from "../utils/project-assets.js";
import "./project-tabs.css";

function emptyTab() {
  return {id: crypto.randomUUID(), project: null, identity: null, projectId: null, name: "未命名包装", dirty: false, blank: true};
}

function identityKey(identity) {
  if (!identity) return null;
  const key = String(identity);
  return /^(?:file:|folder:|[a-z]:[\\/]|\\\\)/i.test(key) ? key.replaceAll("\\", "/").toLowerCase() : key;
}

function CloseTabPrompt({name, resolve}) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog className="project-close-dialog" ref={dialog} aria-labelledby="close-project-heading"
    onCancel={event => { event.preventDefault(); resolve("cancel"); }}>
    <h2 id="close-project-heading">关闭「{name || "未命名包装"}」？</h2>
    <p>此项目有未保存的修改。</p>
    <div className="project-close-actions">
      <button type="button" onClick={() => resolve("cancel")} autoFocus>取消</button>
      <button type="button" onClick={() => resolve("discard")}>放弃修改</button>
      <button type="button" className="primary-action" onClick={() => resolve("save")}>保存并关闭</button>
    </div>
  </dialog>;
}

export function ProjectWorkspace({Editor}) {
  const desktop = window.packagingStudioDesktop;
  const [model, setModel] = useState(() => {
    const tab = emptyTab();
    return {tabs: [tab], activeId: tab.id};
  });
  const current = useRef(model);
  const editorRef = useRef(null);
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const [closePrompt, setClosePrompt] = useState(null);
  const [recoveries, setRecoveries] = useState([]);
  const windowClose = useRef(null);

  function commit(tabs, activeId) {
    current.current = {tabs, activeId};
    // Mount the destination editor before callers try to save or capture it.
    flushSync(() => setModel(current.current));
  }

  function captureActive() {
    const {tabs, activeId} = current.current;
    const tab = tabs.find(item => item.id === activeId);
    const captured = editorRef.current?.capture();
    if (!captured) return tab;
    const projectId = captured.projectId ?? captured.id ?? null;
    return {...tab, ...captured, id: tab.id, projectId,
      name: captured.name || captured.project?.name || tab.name, blank: tab.blank && !captured.dirty && !projectId};
  }

  async function run(operation) {
    if (locked.current || editorRef.current?.busy) {
      editorRef.current?.notice?.("请等待当前操作完成。");
      return false;
    }
    locked.current = true;
    flushSync(() => {
      if (document.activeElement?.matches("input, textarea, [contenteditable=true]")) document.activeElement.blur();
      setPending(true);
    });
    try {
      return await operation();
    } catch (error) {
      editorRef.current?.notice?.("项目标签操作失败：" + (error?.message || error));
      return false;
    } finally {
      locked.current = false;
      flushSync(() => setPending(false));
    }
  }

  async function parkedTabs() {
    await editorRef.current?.flushRecovery?.();
    const active = captureActive();
    return current.current.tabs.map(tab => tab.id === active.id ? active : tab);
  }

  async function switchTo(id) {
    if (!current.current.tabs.some(tab => tab.id === id)) return false;
    if (id !== current.current.activeId) commit(await parkedTabs(), id);
    return true;
  }

  async function open(project, options = {}) {
    const tabs = await parkedTabs();
    const active = tabs.find(tab => tab.id === current.current.activeId);
    let identity = identityKey(options.identity), projectId = options.projectId ?? null;
    // A crash draft may refer to a project that is already open. Never give
    // two tabs permission to autosave over the same library entry.
    if (options.recovery && tabs.some(tab => (projectId && tab.projectId === projectId) || (identity && tab.identity === identity))) {
      projectId = null;
      identity = null;
      project = {...project, name: (project.name || "未命名包装") + "（恢复副本）"};
    }
    const existing = !options.recovery && tabs.find(tab => (identity && tab.identity === identity) || (projectId && tab.projectId === projectId));
    if (existing && !options.replace) {
      if (existing.id !== active.id) commit(tabs, existing.id);
      editorRef.current?.showDesign?.();
      return existing.id;
    }
    if (project) {
      const portable = await portableProject(project, desktop);
      project = portable.project;
      if (portable.relinked) {
        options = {...options, dirty:true, ui:{...options.ui, desktopMessage:"原图已关联。请核对画面后保存为便携工程。"}};
      }
    }
    const tab = {...emptyTab(), project, projectId, identity, blank: !project,
      dirty: Boolean(options.dirty), name: project?.name || "未命名包装", ui: options.ui, history: options.history};
    if (options.tabId && !tabs.some(item => item.id === options.tabId)) tab.id = options.tabId;
    let replace = existing || (project && active.blank ? active : null);
    if (existing?.dirty && options.replace) {
      // If the user edited during a version read, keep their work detached.
      const draft = {...existing, projectId:null, identity:null};
      tabs[tabs.indexOf(existing)] = draft;
      await desktop?.writeRecovery?.({...createRecoveryRecord(draft.project), activeProjectId:null}, draft.id);
      replace = null;
    }
    const next = replace ? tabs.map(item => item.id === replace.id ? tab : item) : [...tabs, tab];
    commit(next, tab.id);
    if (!project && active.dirty) editorRef.current?.notice?.("原项目尚未保存，修改已保留在原标签。", "busy");
    return tab.id;
  }

  async function clearSlot(id) {
    const result = await desktop?.clearRecovery?.(id);
    if (result?.error) throw new Error(result.error);
  }

  async function closeTab(id) {
    const originalId = current.current.activeId;
    let tabs = await parkedTabs();
    const tab = tabs.find(item => item.id === id);
    if (!tab) return false;
    if (tab.dirty) {
      const choice = await new Promise(resolve => setClosePrompt({name: tab.name, resolve}));
      if (choice === "cancel") return false;
      if (choice === "save") {
        if (tab.id !== current.current.activeId) commit(tabs, tab.id);
        if (!(await editorRef.current.save())) return false;
      }
    }
    if (id === current.current.activeId) await editorRef.current?.discard?.();
    await clearSlot(id);
    const index = tabs.findIndex(item => item.id === id);
    tabs = tabs.filter(item => item.id !== id);
    if (!tabs.length) tabs.push(emptyTab());
    const selected = originalId === id ? tabs[Math.min(index, tabs.length-1)].id : originalId;
    commit(tabs, selected);
    return true;
  }

  async function closeAll(action) {
    const tabs = await parkedTabs();
    for (const tab of tabs.filter(item => item.dirty)) {
      if (action === "save") {
        await switchTo(tab.id);
        if (!(await editorRef.current.save())) return false;
      } else if (tab.id === current.current.activeId) {
        await editorRef.current.discard?.();
      }
      await clearSlot(tab.id);
    }
    await desktop?.forceCloseWindow?.();
    return true;
  }
  windowClose.current = action => run(() => closeAll(action));

  useEffect(() => {
    let mounted = true;
    const checkClose = event => {
      if (document.activeElement?.matches("input, textarea")) flushSync(() => document.activeElement.blur());
      const dirty = current.current.tabs.some(tab => tab.id !== current.current.activeId && tab.dirty);
      if (dirty || captureActive().dirty || locked.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", checkClose);
    const unsub = desktop?.onSaveAndCloseRequest?.(action => windowClose.current(action));
    if (desktop?.listTabRecoveries) {
      desktop.listTabRecoveries().then(entries => {
        if (mounted && Array.isArray(entries)) setRecoveries(entries.filter(entry => entry.record?.document?.project));
      }).catch(error => editorRef.current?.notice?.("读取恢复记录失败：" + error.message));
    }
    return () => { mounted = false; unsub?.(); window.removeEventListener("beforeunload", checkClose); };
  }, [desktop]);

  async function resolveRecovery(restore) {
    const entry = recoveries[0];
    if (!entry) return false;
    if (restore) {
      const project = parseProjectDocument(entry.record.document).project;
      const id = await open(project, {tabId: entry.tabId, dirty: true, recovery: true,
        projectId: entry.record.activeProjectId ?? null, identity: entry.record.identity, ui: entry.record.ui});
      await editorRef.current?.flushRecovery?.();
      if (id !== entry.tabId) await clearSlot(entry.tabId);
    } else {
      await clearSlot(entry.tabId);
    }
    setRecoveries(items => items.filter(item => item !== entry));
    return true;
  }

  function hasUnsavedProject(projectId) {
    if (!projectId) return false;
    const {tabs, activeId} = current.current;
    return tabs.some(item => {
      const tab = item.id === activeId ? captureActive() : item;
      return tab.dirty && tab.projectId === projectId;
    });
  }

  function updateLibraryTabs(projectId, renameTo) {
    const {tabs, activeId} = current.current;
    const changed = [];
    let resetActive = false;
    const next = tabs.map(tab => {
      if (!projectId) return tab;
      if (tab.id === activeId) {
        if (!renameTo && captureActive().projectId === projectId) {
          resetActive = true;
          return {...emptyTab(), id: tab.id};
        }
        return tab;
      }
      if (tab.projectId !== projectId) return tab;
      const updated = renameTo
        ? {...tab, name: renameTo, project: {...tab.project, name: renameTo}}
        : {...tab, projectId: null, identity: null, dirty: true, project: {...tab.project, id: tab.id}};
      changed.push(updated);
      return updated;
    });
    if (!changed.length && !resetActive) return;
    commit(next, activeId);
    return Promise.all(changed.filter(tab => tab.dirty).map(tab => desktop?.writeRecovery?.({
      ...createRecoveryRecord(tab.project), activeProjectId: tab.projectId, identity: tab.identity,
    }, tab.id))).catch(error => editorRef.current?.notice?.("更新后台草稿恢复记录失败：" + error.message));
  }

  const workspace = {
    editorRef, activeId: model.activeId, tabs: model.tabs, pending, hasUnsavedProject,
    changeLibrary: run,
    newTab: () => run(() => open(null)), openProject: (project, options) => run(() => open(project, options)),
    activate: id => run(() => switchTo(id)), close: id => run(() => closeTab(id)),
    libraryRenamed: (projectId, name) => updateLibraryTabs(projectId, name),
    libraryRemoved: projectId => updateLibraryTabs(projectId, null),
    closeWindow: () => desktop?.closeWindow?.(), recovery: recoveries[0]?.record || null, recoveryCount: recoveries.length,
    restoreRecovery: () => run(() => resolveRecovery(true)), discardRecovery: () => run(() => resolveRecovery(false)),
  };
  const active = model.tabs.find(tab => tab.id === model.activeId);
  return <>
    <div className="project-editor-host" inert={pending || undefined}>
      <Editor key={active.id} workspace={workspace} initialTab={active}/>
    </div>
    {closePrompt && <CloseTabPrompt name={closePrompt.name} resolve={answer => {
      closePrompt.resolve(answer); setClosePrompt(null);
    }}/>}
  </>;
}
