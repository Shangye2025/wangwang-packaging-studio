import * as THREE from "three";

export function pngBlob(canvas) {
  return new Promise((resolve,reject)=>{
    canvas.toBlob(blob=>blob?.size?resolve(blob):reject(new Error("PNG 编码失败，请检查图像尺寸与可用内存。")),"image/png");
  });
}

export async function encodedPng(canvas) {
  const blob=await pngBlob(canvas);
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Tile a single camera frustum at 1.5x. A guard on all four edges keeps
// antialiasing and the downsampling kernel continuous across tile boundaries.
export async function renderStudioPng({scene,renderer,controls,camera,host,options,isCurrent}) {
  const {signal,onProgress}=options;
  const edge=3840;
  const width=camera.aspect>=1?edge:Math.max(1,Math.round(edge*camera.aspect));
  const height=camera.aspect<=1?edge:Math.max(1,Math.round(edge/camera.aspect));
  const output=document.createElement("canvas");
  output.width=width;output.height=height;
  const ctx=output.getContext("2d",{alpha:options.background==="transparent"});
  if (!ctx) throw new Error("本机可用内存不足，无法准备高清效果图。");
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality="high";
  const gl=renderer.getContext();
  const limit=Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
  if (gl.isContextLost() || limit<512) throw new Error("显卡未就绪，请重新打开预览或更新显卡驱动。");
  const guard=2, scale=1.5, max=Math.min(1280,2*Math.floor((limit/scale-2*guard)/2));
  const cols=Math.ceil(width/max), rows=Math.ceil(height/max);
  const w=2*Math.ceil(width/cols/2), h=2*Math.ceil(height/rows/2);
  const live=renderer.domElement;
  const freeze=document.createElement("canvas");
  freeze.width=live.width;freeze.height=live.height;
  freeze.getContext("2d").drawImage(live,0,0);
  freeze.style.cssText="position:absolute;inset:0;pointer-events:none";
  const wasVisible=live.style.visibility, enabled=controls.enabled;
  const auto=renderer.shadowMap.autoUpdate;
  try {
    host.appendChild(freeze);
    live.style.visibility="hidden";
    controls.enabled=false;
    renderer.setPixelRatio(1);
    renderer.setSize((w+2*guard)*scale,(h+2*guard)*scale,false);
    renderer.shadowMap.autoUpdate=false;
    renderer.shadowMap.needsUpdate=true;
    if(options.background!=="transparent") {
      const color=/^#[0-9a-f]{6}$/i.test(options.studioColor)?options.studioColor:"#f3f1ed";
      scene.background=new THREE.Color(color);
    }
    for(let row=0;row<rows;row++) {
      for(let col=0;col<cols;col++) {
        signal?.throwIfAborted();
        if(!isCurrent()) throw new Error("模型已变更，请在开合、贴图和灯光调整完成后重新出图。");
        camera.setViewOffset(width,height,col*w-guard,row*h-guard,w+guard*2,h+guard*2);
        renderer.render(scene,camera);
        if(gl.isContextLost() || gl.drawingBufferWidth!==live.width || gl.drawingBufferHeight!==live.height) {
          throw new Error("显存不足，高清渲染中断。请关闭其他图形程序后重试。");
        }
        ctx.drawImage(live,guard*scale,guard*scale,w*scale,h*scale,col*w,row*h,w,h);
        onProgress?.((1+col+row*cols)/(rows*cols));
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    signal?.throwIfAborted();
    return {encoded:pngBlob(output),width,height};
  } finally {
    renderer.shadowMap.autoUpdate=auto;
    controls.enabled=enabled;
    live.style.visibility=wasVisible;
    freeze.remove();
    freeze.width=freeze.height=1;
  }
}
