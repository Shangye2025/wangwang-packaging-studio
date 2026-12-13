import React,{Component,lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from "react";

const BoxPreview=lazy(()=>import("./BoxPreview.jsx").then(module=>({default:module.BoxPreview})));

class PreviewBoundary extends Component {
  state={failed:false};
  static getDerivedStateFromError() {return {failed:true};}
  componentDidCatch() {this.props.onFailure();}
  render() {
    if(!this.state.failed) return this.props.children;
    return <div className="preview-boot webgl-fallback" role="alert">
      <strong>暂时无法加载 3D 预览</strong>
      <span>请检查显卡驱动或关闭其他图形程序。仍可编辑刀模并导出四色 PDF。</span>
      <button type="button" onClick={this.props.onRetry}>重试 3D</button>
      <button type="button" onClick={this.props.onOpen2d}>切换到 2D 刀模</button>
    </div>;
  }
}

// A 2D-only editor should not retain a hidden WebGL context. Capture jobs can
// temporarily acquire a preview even when the user stays in the dieline view.
export default function PreviewSurface({visible,onReady,onOpen2d,exporting,...props}) {
  const [generation,setGeneration]=useState(0);
  const [needed,setNeeded]=useState(false);
  const active=useRef(null), requests=useRef(new Set()), failed=useRef(false);
  const jobs=useRef(0), closed=useRef(false);
  const unavailable=()=>new Error("3D 渲染不可用，请检查显卡后重试 3D 预览。");
  const receive=useCallback(api=>{
    active.current=api;
    if(!api) return;
    failed.current=false;
    for(const entry of requests.current) entry.resolve(api);
    requests.current.clear();
  },[]);
  const fail=useCallback(()=>{
    failed.current=true;
    active.current=null;
    for(const entry of requests.current) entry.reject(unavailable());
    requests.current.clear();
  },[]);
  const bridge=useMemo(()=>{
    async function capture(method,options) {
      if (closed.current || failed.current) throw unavailable();
      jobs.current++;
      setNeeded(true);
      try {
        const api=active.current||await new Promise((resolve,reject)=>{
          const entry={resolve,reject};
          requests.current.add(entry);
          const timer=setTimeout(()=>{
            if(requests.current.delete(entry)) reject(unavailable());
          },20000);
          entry.resolve=value=>{clearTimeout(timer);resolve(value);};
          entry.reject=error=>{clearTimeout(timer);reject(error);};
        });
        return await api[method](options);
      } finally {
        if (--jobs.current===0 && !closed.current) setNeeded(false);
      }
    }
    return {
      capturePng:options=>capture("capturePng",options),
      captureGlb:options=>capture("captureGlb",options),
      setView:view=>active.current?.setView(view),
      showFace:face=>active.current?.showFace(face),
      getCameraState:()=>active.current?.getCameraState(),
    };
  },[]);
  useEffect(()=>{
    closed.current=false;failed.current=false;
    onReady(bridge);
    return ()=>{closed.current=true;fail();onReady(null);};
  },[bridge,onReady,fail]);
  const [retained,setRetained]=useState(false);
  useEffect(()=>{
    if(needed && exporting) setRetained(true);
    if(!exporting) setRetained(false);
  },[needed,exporting]);
  const mounted=visible||needed||retained;
  useEffect(()=>{if(!mounted) failed.current=false;},[mounted]);
  if(!mounted) return null;
  return <PreviewBoundary key={generation} onFailure={fail} onOpen2d={onOpen2d}
    onRetry={()=>{failed.current=false;setGeneration(n=>n+1);}}>
    <Suspense fallback={<div className="preview-boot" role="status">正在加载 3D 预览</div>}>
      <BoxPreview {...props} onReady={receive}/>
    </Suspense>
  </PreviewBoundary>;
}
