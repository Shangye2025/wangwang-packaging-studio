import * as THREE from "three";

export const cameraPresets = {
  hero:[4.4,2.92,5.2], front:[0,0,1], back:[0,0,-1], left:[-1,0,0], right:[1,0,0],
  top:[0,1,.00001], bottom:[0,-1,.00001], iso:[1,1,1],
};

export function validCamera(state) {
  const triple=v=>Array.isArray(v) && v.length===3 && v.every(n=>Number.isFinite(n) && Math.abs(n)<1000);
  if (!triple(state?.direction) || !triple(state?.offset) || !Number.isFinite(state?.distance)) return null;
  const dir=new THREE.Vector3(...state.direction);
  if (dir.lengthSq()<1e-9) return null;
  return {
    view:Object.hasOwn(cameraPresets,state.view)?state.view:"custom",
    direction:dir.normalize().toArray(), distance:THREE.MathUtils.clamp(state.distance,.03,6),
    offset:state.offset.map(n=>THREE.MathUtils.clamp(n,-10,10)),
  };
}

// A separate editor-only surface follows the moving board. The border is
// measured in screen pixels, so the mark stays readable on narrow flaps.
export function installSelection(model) {
  const meshes=[];
  model.getObjectByName("package-body")?.traverse(node=>{
    if (!node.isMesh) return;
    const material=[].concat(node.material).find(m=>m?.userData.faceId);
    if (material) meshes.push([node,material.userData.faceId]);
  });
  for (const [mesh,id] of meshes) {
    mesh.geometry.computeBoundingBox();
    const box=mesh.geometry.boundingBox;
    const size=box.getSize(new THREE.Vector3());
    const surface=new THREE.Mesh(new THREE.PlaneGeometry(size.x,size.y),new THREE.ShaderMaterial({
      depthWrite:false,transparent:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
      toneMapped:false,side:THREE.DoubleSide,
      vertexShader:"varying vec2 p; void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
      fragmentShader:"varying vec2 p; void main(){vec2 q=min(p,1.0-p)/max(fwidth(p),vec2(.00001));float d=min(q.x,q.y);vec3 c=mix(vec3(.08,.30,.91),vec3(.42,.88,1.),smoothstep(1.0,1.7,d));gl_FragColor=vec4(c,mix(.99,.065,smoothstep(2.7,3.5,d)));}",
    }));
    surface.name="selection-"+mesh.name;
    surface.userData.excludeFromExport=true;
    surface.userData.selectionFor=id;
    surface.renderOrder=8;
    surface.raycast=()=>{};
    surface.visible=false;
    box.getCenter(surface.position);
    surface.position.z=box.max.z+.00008;
    mesh.add(surface);
  }
}

export function selectModelFace(model,id) {
  model?.traverse(node=>{
    if (node.userData.selectionFor) node.visible=node.userData.selectionFor===id;
  });
}

export function faceNormal(model,faceId) {
  model?.updateMatrixWorld(true);
  let normal;
  model?.traverse(node=>{
    if(!normal && node.userData.selectionFor===faceId) {
      normal=new THREE.Vector3(0,0,1).transformDirection(node.matrixWorld);
    }
  });
  return normal;
}
