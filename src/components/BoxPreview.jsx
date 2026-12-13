import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { renderFaceCanvas } from "../utils/face-canvas.js";
import {cameraPresets,validCamera,installSelection,selectModelFace,faceNormal} from "../utils/preview-tools.js";
import {encodedPng,renderStudioPng} from "../utils/preview-capture.js";
import { buildArticulatedPackageModel, STUDIO_FLOOR_Y, CONTACT_SHADOW_Y } from "../utils/box-rig.js";

const foilRoughnessCache = new Map();
let liveScenes=0;

const DEFAULT_STAGE_BACKDROP = {
  top: "#1b1e24",
  mid: "#30343c",
  bottom: "#17191f",
  bloomInner: "rgba(146, 152, 162, 0.72)",
  bloomMid: "rgba(96, 102, 112, 0.44)",
  vignetteAlpha: 0.44,
  isLight: false,
};

function createStudioBackdropTexture(backdrop = DEFAULT_STAGE_BACKDROP) {
  const cfg = { ...DEFAULT_STAGE_BACKDROP, ...(backdrop || {}) };
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 1000;
  const ctx = canvas.getContext("2d");
  const base = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  base.addColorStop(0, cfg.top);
  base.addColorStop(0.55, cfg.mid);
  base.addColorStop(1, cfg.bottom);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const bloom = ctx.createRadialGradient(740, 490, 45, 740, 490, 720);
  bloom.addColorStop(0, cfg.bloomInner);
  bloom.addColorStop(0.38, cfg.bloomMid);
  bloom.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const vignette = ctx.createRadialGradient(800, 500, 380, 800, 500, 980);
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, `rgba(12, 18, 28, ${cfg.vignetteAlpha})`);
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function seededNoise(seed) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

function getPrintMaterialOptions(settings) {
  const paperProfiles = {
    "白卡纸 / SBS": { color: "#ffffff", roughness: 0.68, clearcoat: 0.08 },
    "灰底白纸": { color: "#f1efe8", roughness: 0.78, clearcoat: 0.03 },
    "铜版纸": { color: "#fffaf0", roughness: 0.44, clearcoat: 0.18 },
    "瓦楞纸": {color:"#f8efe1",roughness:0.84,clearcoat:0.01},
  };
  const finishProfiles = {
    "哑光膜": { roughnessDelta: 0.08, clearcoatDelta: 0.05 },
    "亮膜": { roughnessDelta: -0.28, clearcoatDelta: 0.58 },
    "纸质还原": { roughnessDelta: 0.16, clearcoatDelta: -0.08 },
  };
  const paper = paperProfiles[settings.paper] || paperProfiles["白卡纸 / SBS"];
  const finish = finishProfiles[settings.finish] || finishProfiles["哑光膜"];
  return {
    roughness: THREE.MathUtils.clamp(paper.roughness + finish.roughnessDelta, 0.12, 0.92),
    metalness: 0,
    clearcoat: THREE.MathUtils.clamp(paper.clearcoat + finish.clearcoatDelta, 0, 0.85),
    clearcoatRoughness: settings.finish === "亮膜" ? 0.08 : 0.42,
    envMapIntensity: settings.finish === "亮膜" ? 0.62 : 0.28,
    color: paper.color,
  };
}

function loadFaceMap(material, info, aspect, background, pending, isMask = false) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  const ready = new Promise((resolve, reject) => {
    function detach() {
      image.onload=image.onerror=null;
      material.removeEventListener("dispose",cancelLoad);
    }
    function cancelLoad() {
      detach();
      image.removeAttribute("src");
      resolve();
    }
    material.addEventListener("dispose",cancelLoad);
    image.onload = () => {
      detach();
      try {
        const edge = Math.min(2048, Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = renderFaceCanvas(image, info, edge * Math.min(1, aspect), edge / Math.max(1, aspect), background);
        if (isMask) {
          const ctx = canvas.getContext("2d");
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          for (let i = 0; i < pixels.data.length; i += 4) {
            pixels.data[i + 3] = pixels.data[i + 1];
            pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
          }
          ctx.putImageData(pixels, 0, 0);
        }
        const map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 8;
        material.map = map;
        material.needsUpdate = true;
        resolve();
      } catch (error) { reject(error); }
    };
    image.onerror = () => {
      detach();
      reject(new Error(`无法读取贴图 ${info.name || ""}`));
    };
    image.src = info.url;
  });
  pending.push(ready);
}

function makeImageMaterial(info, faceId, settings, aspect, pending) {
  const opts = getPrintMaterialOptions(settings);
  const fill = settings.boardFillColor || "#f5efe4";
  const material = new THREE.MeshPhysicalMaterial({ ...opts, color: info?.url ? opts.color : fill });
  material.userData.faceId = faceId;
  if (info?.url) loadFaceMap(material, info, aspect, fill, pending);
  return material;
}

function makeFoilRoughnessTexture(type = "gold") {
  if (foilRoughnessCache.has(type)) {
    return foilRoughnessCache.get(type).clone();
  }

  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const base = type === "uv" ? 210 : 118;
  const random = seededNoise(type === "silver" ? 19 : type === "roseGold" ? 37 : 11);
  ctx.fillStyle = `rgb(${base},${base},${base})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = -256; y < 512; y += 9) {
    const shade = type === "uv" ? 245 : 160 + ((y / 9) % 3) * 18;
    ctx.strokeStyle = `rgba(${shade},${shade},${shade},0.42)`;
    ctx.lineWidth = type === "uv" ? 2 : 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + 90);
    ctx.stroke();
  }
  for (let i = 0; i < 1600; i += 1) {
    const value = Math.floor(base + random() * 45);
    ctx.fillStyle = `rgba(${value},${value},${value},0.18)`;
    ctx.fillRect(random() * 256, random() * 256, 1, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.4, 2.4);
  texture.colorSpace = THREE.NoColorSpace;
  foilRoughnessCache.set(type, texture);
  return texture.clone();
}

function makeCraftMaterial(layerInfo, settings, faceAspect, pending) {
  if (layerInfo.kind !== "mask") return null;
  const palette = {
    gold: { color: "#e1b64a", emissive: "#4c2600", metalness: 1, roughness: 0.11, opacity: 0.98 },
    roseGold: { color: "#d98a70", emissive: "#531810", metalness: 1, roughness: 0.13, opacity: 0.94 },
    silver: { color: "#f0f3f7", emissive: "#25364b", metalness: 1, roughness: 0.1, opacity: 0.92 },
    uv: { color: "#d9f1ff", emissive: "#78c7ff", metalness: 0, roughness: 0.01, opacity: 0.62 },
  };
  const selected = palette[settings.craftType] || palette.gold;

  const material = new THREE.MeshPhysicalMaterial({
    color: selected.color,
    emissive: selected.emissive,
    emissiveIntensity: settings.craftType === "uv" ? 0.55 : 0.16,
    metalness: selected.metalness,
    roughness: selected.roughness,
    clearcoat: settings.craftType === "uv" ? 1 : 0.7,
    clearcoatRoughness: settings.craftType === "uv" ? 0.02 : 0.12,
    roughnessMap: settings.craftType === "uv" ? null : makeFoilRoughnessTexture(settings.craftType),
    transparent: true,
    opacity: selected.opacity * (settings.craftIntensity ?? 0.78),
    envMapIntensity: settings.craftType === "uv" ? 1.3 : 1.75,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  loadFaceMap(material, layerInfo, faceAspect, "#000", pending, true);
  return material;
}

function disposeMaterial(material) {
  if (material?.map && !material.userData?.sharedMap) {
    material.map.dispose();
    material.map=null;
  }
  if (material?.alphaMap) material.alphaMap.dispose();
  if (material?.roughnessMap) material.roughnessMap.dispose();
  material?.dispose();
}

function disposeObjectTree(object) {
  const seenMaterials = new Set();
  const seenGeometries = new Set();
  object.traverse((child) => {
    if (child.isMesh || child.isLine || child.isLineSegments) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((mat) => {
        if (mat && !seenMaterials.has(mat)) {
          seenMaterials.add(mat);
          disposeMaterial(mat);
        }
      });
      if (child.geometry && !seenGeometries.has(child.geometry)) {
        seenGeometries.add(child.geometry);
        child.geometry.dispose();
      }
    }
  });
}

function createGuideLine(points, material, name) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points.map((point) => new THREE.Vector3(...point)));
  const line = new THREE.Line(geometry, material);
  line.name = name;
  return line;
}

function createDielineGuides(length, height, width, settings = {}) {
  const group = new THREE.Group();
  group.name = "dieline-guides";
  group.userData.excludeFromExport = true;
  const edgeMaterial = new THREE.LineBasicMaterial({ color: "#172033", transparent: true, opacity: 0.72 });
  const foldMaterial = new THREE.LineBasicMaterial({ color: "#b7b1a6", transparent: true, opacity: 0.42 });
  const edgeBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(length * 1.006, height * 1.006, width * 1.006)), edgeMaterial);
  edgeBox.name = "cut-outline";
  group.add(edgeBox);
  const bleedScale = Math.max(0, Number(settings.bleedMm) || 0) / 480;
  const safeScale = Math.max(0, Number(settings.safeMm) || 0) / 480;
  if (bleedScale > 0) {
    const bleed = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(length + bleedScale, height + bleedScale, width + bleedScale)), new THREE.LineBasicMaterial({ color: "#d35f68", transparent: true, opacity: 0.66 }));
    bleed.name = "bleed-guide";
    group.add(bleed);
  }
  if (safeScale > 0 && length > safeScale && height > safeScale && width > safeScale) {
    const safe = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(length - safeScale, height - safeScale, width - safeScale)), new THREE.LineBasicMaterial({ color: "#4b9a78", transparent: true, opacity: 0.6 }));
    safe.name = "safe-zone-guide";
    group.add(safe);
  }

  const z = width / 2 + 0.008;
  group.add(createGuideLine([[-length / 2, 0, z], [length / 2, 0, z]], foldMaterial, "front-horizontal-fold"));
  group.add(createGuideLine([[0, -height / 2, z], [0, height / 2, z]], foldMaterial, "front-vertical-fold"));
  group.add(createGuideLine([[-length / 2, height / 2 + 0.018, -width / 2], [-length / 2, height / 2 + 0.018, width / 2]], foldMaterial, "left-top-fold"));
  group.add(createGuideLine([[length / 2, height / 2 + 0.018, -width / 2], [length / 2, height / 2 + 0.018, width / 2]], foldMaterial, "right-top-fold"));
  return group;
}

const contactShadowTextureCache = { texture: null };

function getContactShadowTexture() {
  if (contactShadowTextureCache.texture) return contactShadowTextureCache.texture;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  // Rounded-rectangle core blurred outward: dense right under the box, feathering to zero.
  ctx.filter = "blur(18px)";
  ctx.fillStyle = "rgba(0,0,0,1)";
  const inset = 52;
  ctx.beginPath();
  ctx.roundRect(inset, inset, size - inset * 2, size - inset * 2, 22);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  contactShadowTextureCache.texture = texture;
  return texture;
}

function createContactShadow(length, width, strength) {
  const material = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    color: "#000000",
    transparent: true,
    opacity: THREE.MathUtils.clamp(0.25 + strength * 0.55, 0, 0.85),
    depthWrite: false,
  });
  material.userData.sharedMap = true;
  // The opaque core (inset 52/256) is sized to the footprint; the feather extends beyond it.
  const spread = 256 / (256 - 52 * 2);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(length * spread, width * spread), material);
  mesh.name = "contact-shadow";
  mesh.rotation.x = -Math.PI / 2;
  // The exterior bottom mask can extend 0.001 units below the board.
  // Put contact shading between that surface and the receiving floor at -0.002.
  mesh.position.y = CONTACT_SHADOW_Y;
  mesh.renderOrder = -1;
  mesh.userData.excludeFromExport = true;
  return mesh;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function BoxPreview({
  boxType,
  dielineTemplate,
  boardThickness = 1.5,
  dimensions,
  textures,
  craftLayers,
  settings,
  openAmount = 0,
  stageBackdrop,
  transparentPreview,
  onReady,
  onSelectFace,
  selectedFaceId,
  cameraState,
  onCameraChange,
}) {
  const hostRef = useRef(null);
  const sceneRef = useRef(null);
  const activeModelRef = useRef(null);
  const pendingModelRef = useRef(null);
  const modelReadyRef = useRef(null);
  const selectFaceRef = useRef(onSelectFace);
  selectFaceRef.current = onSelectFace;
  const selectedRef = useRef(selectedFaceId);
  selectedRef.current=selectedFaceId;
  const poseRef=useRef(cameraState);
  poseRef.current=cameraState;
  const poseChanged=useRef(onCameraChange);
  poseChanged.current=onCameraChange;
  const openAmountRef = useRef(openAmount);
  openAmountRef.current = openAmount;

  useEffect(() => {
    const host = hostRef.current;
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = THREE.MathUtils.clamp(settings.exposure ?? 0.78, 0.35, 1.2);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const backdropTexture = createStudioBackdropTexture(stageBackdrop);
    scene.background = transparentPreview ? null : backdropTexture;
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const environment = pmremGenerator.fromScene(room, 0.04);
    room.dispose();
    scene.environment = environment.texture;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    camera.position.set(4.4, 3.1, 5.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.18, 0);
    controls.maxPolarAngle = Math.PI - 1e-5;
    let currentView="hero";
    const focus = new THREE.Sphere(new THREE.Vector3(0, 0.18, 0), 2.6);

    const ambient = new THREE.HemisphereLight("#f4f4f1", "#20242a", 0.86);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight("#fffdf8", 1.7);
    keyLight.position.set(4, 7, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    // Models are normalised to a 4.2-unit longest edge, so a fixed frustum that covers the
    // tallest box plus its cast shadow avoids clipping without wasting shadow-map texels.
    keyLight.shadow.camera.left = -7.5;
    keyLight.shadow.camera.right = 7.5;
    keyLight.shadow.camera.top = 7.5;
    keyLight.shadow.camera.bottom = -7.5;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    keyLight.shadow.radius = 6;
    keyLight.shadow.camera.updateProjectionMatrix();
    keyLight.target.position.set(0, 0, 0);
    scene.add(keyLight);
    scene.add(keyLight.target);

    const fillLight = new THREE.DirectionalLight("#bec5cc", 0.42);
    fillLight.position.set(-5, 3, -2);
    scene.add(fillLight);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 14),
        new THREE.ShadowMaterial({ color: "#020304", opacity: settings.shadow }),
    );
    floor.rotation.x = -Math.PI / 2;
    // The box bottom is anchored at y = 0; the floor sits a hair below to avoid z-fighting.
    floor.position.y = STUDIO_FLOOR_Y;
    floor.receiveShadow = true;
    scene.add(floor);

    function fitDistance(aspect = camera.aspect) {
      const vfov = THREE.MathUtils.degToRad(camera.fov);
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
      return focus.radius / Math.sin(Math.min(vfov, hfov) / 2) * 1.06;
    }

    function framePose(model, reset = false) {
      const body = model.getObjectByName("package-body");
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3();
      const box = new THREE.Box3();
      body.traverseVisible((child) => {
        if (!child.isMesh || child.userData.excludeFromExport) return;
        if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        bounds.union(box.copy(child.geometry.boundingBox).applyMatrix4(child.matrixWorld));
      });
      if (bounds.isEmpty()) return;
      const oldCenter = focus.center.clone();
      const previousFit = fitDistance();
      bounds.getBoundingSphere(focus);
      const direction = camera.position.clone().sub(controls.target);
      const distance = reset ? fitDistance() : direction.length() * fitDistance() / previousFit;
      const saved=reset && validCamera(poseRef.current);
      if (reset) controls.target.copy(focus.center);
      else controls.target.sub(oldCenter).multiplyScalar(fitDistance()/previousFit).add(focus.center);
      camera.position.copy(controls.target).addScaledVector(direction.normalize(), distance);
      if (saved) {
        currentView=saved.view;
        controls.target.addScaledVector(new THREE.Vector3(...saved.offset),focus.radius);
        camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(...saved.direction),saved.distance*fitDistance());
      } else if(reset) {
        currentView="hero";
        positionPreset(camera,"hero");
      }
      controls.minDistance = Math.max(0.1, focus.radius * 0.3);
      controls.maxDistance = Math.max(focus.radius * 16, fitDistance() * 3);
      camera.far = Math.max(100, controls.maxDistance + focus.radius * 2);
      camera.updateProjectionMatrix();
      controls.update();
    }

    let animationFrame = 0, capturing=false;
    function invalidate() {
      if (animationFrame) return;
      animationFrame = requestAnimationFrame(() => {
        animationFrame = 0;
        if (capturing) return;
        controls.update();
        const groundVisible=camera.position.y-controls.target.y>focus.radius*.1;
        floor.visible=groundVisible;
        const shadow=activeModelRef.current?.getObjectByName("contact-shadow");
        if (shadow) shadow.visible=groundVisible;
        renderer.render(scene, camera);
      });
    }
    controls.addEventListener("change", invalidate);
    const resize = () => {
      if(capturing) return;
      const rect = host.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const previousFit = fitDistance();
      renderer.setSize(rect.width, rect.height, false);
      camera.aspect = rect.width / rect.height;
      camera.position.sub(controls.target).multiplyScalar(fitDistance() / previousFit).add(controls.target);
      camera.updateProjectionMatrix();
      invalidate();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    function positionPreset(targetCamera, viewId) {
      const dir = new THREE.Vector3(...(cameraPresets[viewId] || cameraPresets.hero)).normalize();
      const model = activeModelRef.current;
      if (model && viewId !== "hero") dir.applyQuaternion(model.quaternion);
      targetCamera.position.copy(focus.center).addScaledVector(dir, fitDistance(targetCamera.aspect));
      targetCamera.lookAt(focus.center);
    }

    function getCameraState() {
      const dir=camera.position.clone().sub(controls.target);
      const rounded=values=>values.map(n=>Number(n.toFixed(7)));
      return {view:currentView,distance:Number((dir.length()/fitDistance()).toFixed(7)),
        direction:rounded(dir.normalize().toArray()),
        offset:rounded(controls.target.clone().sub(focus.center).divideScalar(focus.radius).toArray())};
    }
    function savePose() {
      const state=getCameraState();
      if(JSON.stringify(state)!==JSON.stringify(poseRef.current)) {
        poseRef.current=state;
        poseChanged.current?.(state);
      }
    }
    let beforeInteraction;
    const startInteraction=()=>{beforeInteraction=JSON.stringify(getCameraState());};
    const endInteraction=()=>{
      if(!beforeInteraction || beforeInteraction===JSON.stringify(getCameraState())) return;
      beforeInteraction=null;
      currentView="custom";
      controls.enableDamping=false;
      controls.update();
      controls.enableDamping=true;
      savePose();
    };
    controls.addEventListener("start",startInteraction);
    controls.addEventListener("end",endInteraction);

    const setCameraView = (viewId = "hero", face=false) => {
      const normal=face && faceNormal(activeModelRef.current,viewId);
      if (normal) {
        if(Math.abs(normal.y)>.9999) normal.add(new THREE.Vector3(0,0,.0001).applyQuaternion(activeModelRef.current.quaternion)).normalize();
        camera.position.copy(focus.center).addScaledVector(normal,fitDistance());
        camera.lookAt(focus.center);
      } else positionPreset(camera, viewId);
      currentView=face?"custom":viewId;
      controls.target.copy(focus.center);
      controls.update();
      savePose();
      invalidate();
    };

    async function readyModel() {
      let ready;
      do {
        ready = modelReadyRef.current;
        if (!ready) throw new Error("3D 预览尚未就绪");
        await ready;
      } while (ready !== modelReadyRef.current);
      if (!activeModelRef.current) throw new Error("3D 模型尚未就绪");
      return activeModelRef.current;
    }

    const capturePng = async (options = {}) => {
      const model = await readyModel();
      if(capturing) throw new Error("高清渲染进行中，请稍后再试。");
      if(renderer.getContext().isContextLost()) throw new Error("3D 预览暂不可用，请重新打开项目。");
      const size = options.width ? options : options.size;
      const transparent = options.background === "transparent";
      const originalSize = renderer.getSize(new THREE.Vector2());
      const pixelRatio = renderer.getPixelRatio();
      const background = scene.background;
      const floorVisible = floor.visible;
      const contact = model.getObjectByName("contact-shadow");
      const contactVisible = contact?.visible;
      const guides=model.getObjectByName("dieline-guides");
      const guidesVisible=guides?.visible;
      const outputCamera = camera.clone();
      const studio=Boolean(options.studioPng);
      const amount=openAmountRef.current, revision=sceneRef.current?.revision;
      try {
        selectModelFace(model,null);
        if (guides) guides.visible=false;
        if (!studio && size?.width && size?.height) {
          if (![size.width,size.height].every(n=>Number.isInteger(n) && n>0 && n<=8000) || size.width*size.height>36_000_000) {
            throw new Error("自定义长边请控制在 8000 像素内，总像素不超过 3600 万。");
          }
          renderer.setPixelRatio(1);
          renderer.setSize(size.width, size.height, false);
          outputCamera.aspect = size.width / size.height;
          outputCamera.position.sub(controls.target).multiplyScalar(fitDistance(outputCamera.aspect) / fitDistance()).add(controls.target);
          outputCamera.updateProjectionMatrix();
        }
        if (options.view) positionPreset(outputCamera, options.view);
        scene.background = transparent ? null : sceneRef.current.backdropTexture;
        floor.visible = !transparent && outputCamera.position.y-(options.view?focus.center.y:controls.target.y)>focus.radius*.1;
        if (contact) contact.visible = floor.visible;
        if (studio) {
          capturing=true;
          const result=await renderStudioPng({scene,renderer,controls,camera:outputCamera,host,options,
            isCurrent:()=>model===activeModelRef.current && amount===openAmountRef.current && revision===sceneRef.current?.revision});
          return result.encoded.then(blob=>({blob,width:result.width,height:result.height}));
        }
        renderer.render(scene, outputCamera);
        const prefix = transparent ? "packaging-render-transparent" : "packaging-render";
        const view = options.view ? `-${options.view}` : "";
        const pixels = size?.width ? `-${size.width}x${size.height}` : "";
        return encodedPng(renderer.domElement).then(dataUrl=>({
          dataUrl,
          filename: options.filename || `${prefix}${view}${pixels}.png`,
        }));
      } finally {
        capturing=false;
        scene.background = background;
        floor.visible = floorVisible;
        if (contact) contact.visible = contactVisible;
        if (guides) guides.visible=guidesVisible;
        selectModelFace(model,selectedRef.current);
        if (sceneRef.current && (studio || (size?.width && size?.height))) {
          renderer.setPixelRatio(pixelRatio);
          renderer.setSize(originalSize.x, originalSize.y, false);
        }
        if (sceneRef.current && studio) resize();
        if (sceneRef.current) renderer.render(scene, camera);
      }
    };

    const downloadDataUrl = (dataUrl, filename) => {
      const link = document.createElement("a");
      link.download = filename;
      link.href = dataUrl;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
    };

    const captureGlb = async () => {
      const model = (await readyModel()).clone(true);
      model.traverse((child) => {
        if (child.userData.excludeFromExport) child.visible = false;
      });
      const data = await new GLTFExporter().parseAsync(model, { binary: true, onlyVisible: true });
      return { blob: new Blob([data], { type: "model/gltf-binary" }), filename: "packaging-model.glb" };
    };

    const canvas = renderer.domElement;
    const raycaster = new THREE.Raycaster();
    let press = null;
    function pointerDown(event) {
      if (!event.isPrimary || event.button !== 0) { press = null; return; }
      press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }
    function pointerMove(event) {
      if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) press = null;
    }
    function clearPress() { press = null; }
    function pointerUp(event) {
      pointerMove(event);
      if (press?.id !== event.pointerId) return;
      press = null;
      const body = activeModelRef.current?.getObjectByName("package-body");
      if (!body) return;
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera({
        x: (event.clientX - rect.left) / rect.width * 2 - 1,
        y: 1 - (event.clientY - rect.top) / rect.height * 2,
      }, camera);
      const hit = raycaster.intersectObject(body).find(({ object }) => object.isMesh && object.visible);
      for (let node = hit?.object; node && node !== body; node = node.parent) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        const id = materials.find((mat) => mat?.userData.faceId)?.userData.faceId;
        if (id) { selectFaceRef.current?.(id); break; }
      }
    }
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", clearPress);
    const lost=event=>{
      event.preventDefault();
      host.dataset.context="lost";
      status.hidden=false;
    };
    const restored=()=>{
      status.hidden=true;
      host.dataset.context="ready";
      invalidate();
    };
    const status=document.createElement("div");
    status.className="preview-boot webgl-interrupted";
    status.textContent="显卡连接中断。正在等待恢复，也可以切换到 2D 刀模后再打开 3D。";
    status.hidden=true;
    status.setAttribute("role","alert");
    host.appendChild(status);
    canvas.addEventListener("webglcontextlost",lost);
    canvas.addEventListener("webglcontextrestored",restored);
    host.dataset.context="ready";
    liveScenes++;

    const api = {
      resetView: () => {
        setCameraView("hero");
      },
      setView: setCameraView,
      showFace:id=>setCameraView(id,true),
      getCameraState,
      capturePng: (options = {}) => capturePng(options),
      exportPng: async (options = {}) => {
        const result = await capturePng(options);
        if (options.download !== false) {
          downloadDataUrl(result.dataUrl, result.filename);
        }
        return result;
      },
      exportMultiViewPng: async (options = {}) => {
        const views = options.views?.length ? options.views : [{ id: "hero" }, { id: "front" }, { id: "top" }, { id: "back" }];
        let size = 0;
        for (const view of views) {
          const result = await capturePng({ ...options, view: view.id });
          size += Math.max(0, Math.floor((result.dataUrl.length - result.dataUrl.indexOf(",") - 1) * 0.75));
          downloadDataUrl(result.dataUrl, result.filename);
        }
        return { count: views.length, filename: `${views.length} 张多视角 PNG`, size };
      },
      captureGlb,
      exportGlb: async () => {
        const result = await captureGlb();
        if (!result?.blob) return result;
        downloadBlob(result.blob, result.filename);
        return { filename: result.filename, size: result.blob.size };
      },
    };
    onReady(api);

    invalidate();

    sceneRef.current = {
      scene,
      floor,
      renderer,
      backdropTexture,
      keyLight,
      fillLight,ambient,revision:0,
      framePose,
      invalidate,
      lastFitKey: "",
      isLightBackdrop: Boolean(stageBackdrop?.isLight),
    };

    return () => {
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      controls.removeEventListener("change", invalidate);
      controls.removeEventListener("start",startInteraction);
      controls.removeEventListener("end",endInteraction);
      controls.dispose();
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", clearPress);
      canvas.removeEventListener("webglcontextlost",lost);
      canvas.removeEventListener("webglcontextrestored",restored);
      status.remove();
      modelReadyRef.current = null;
      [activeModelRef.current, pendingModelRef.current].filter(Boolean).forEach((model) => {
        disposeObjectTree(model);
        scene.remove(model);
      });
      activeModelRef.current = null;
      pendingModelRef.current = null;
      environment.dispose();
      sceneRef.current?.backdropTexture?.dispose();
      pmremGenerator.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      keyLight.shadow.dispose();
      if (--liveScenes===0) {
        for(const texture of foilRoughnessCache.values()) texture.dispose();
        foilRoughnessCache.clear();
        contactShadowTextureCache.texture?.dispose();
        contactShadowTextureCache.texture=null;
      }
      scene.clear();
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      sceneRef.current=null;
      onReady(null);
    };
  }, []);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs) return undefined;
    const { scene } = refs;
    const pending = [];
    const oldPending = pendingModelRef.current;
    if (oldPending) {
      disposeObjectTree(oldPending);
      scene.remove(oldPending);
    }
    const model = buildArticulatedPackageModel({
      templateId: dielineTemplate,
      boxType,
      dimensions,
      boardThickness,
      textures,
      craftLayers,
      settings,
      makeImageMaterial: (...args) => makeImageMaterial(...args, pending),
      makeCraftMaterial: (...args) => makeCraftMaterial(...args, pending),
      createDielineGuides,
      createContactShadow,
    });
    model.userData?.applyOpenAmount?.(openAmountRef.current);
    model.name = "package-model-pending";
    model.visible = false;
    scene.add(model);
    pendingModelRef.current = model;
    const ready = Promise.allSettled(pending).then((results) => {
      if (pendingModelRef.current !== model) return;
      const previous = activeModelRef.current;
      model.userData?.applyOpenAmount?.(openAmountRef.current);
      model.visible = true;
      model.name = "package-model";
      installSelection(model);
      selectModelFace(model,selectedRef.current);
      activeModelRef.current = model;
      hostRef.current.dataset.model=dielineTemplate;
      pendingModelRef.current = null;
      const fitKey = model.userData?.fitKey || "";
      if (fitKey !== refs.lastFitKey) {
        refs.lastFitKey = fitKey;
        refs.framePose(model, true);
      }
      const contact = model.getObjectByName("contact-shadow");
      if (contact?.material) {
        const isLight = Boolean(refs.isLightBackdrop);
        contact.material.opacity = THREE.MathUtils.clamp(
          (isLight ? 0.16 : 0.25) + (settings.shadow ?? 0.62) * (isLight ? 0.36 : 0.55),
          0,
          isLight ? 0.52 : 0.85,
        );
      }
      if (previous) {
        disposeObjectTree(previous);
        scene.remove(previous);
      }
      refs.invalidate();
      const failed = results.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
    });
    modelReadyRef.current = ready;
    ready.catch((error) => console.warn("贴图加载失败", error));
  }, [boxType, dielineTemplate, boardThickness, dimensions, textures, craftLayers, settings.boardFillColor, settings.paper, settings.finish, settings.craftType, settings.craftIntensity, settings.showGuides, settings.bleedMm, settings.safeMm,settings.tuckMm]);

  useEffect(()=>{
    selectModelFace(activeModelRef.current,selectedFaceId);
    sceneRef.current?.invalidate();
  },[selectedFaceId]);

  // Update hinge poses without rebuilding panel geometry.
  useEffect(() => {
    const model = activeModelRef.current;
    if (model) {
      model.userData.applyOpenAmount(openAmount);
      sceneRef.current.framePose(model);
      sceneRef.current.invalidate();
    }
    pendingModelRef.current?.userData?.applyOpenAmount?.(openAmount);
  }, [openAmount]);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs?.floor?.material) return;
    const isLightBackdrop = Boolean(stageBackdrop?.isLight);
    refs.isLightBackdrop = isLightBackdrop;
    refs.floor.material.opacity = THREE.MathUtils.clamp((settings.shadow ?? 0.62) * (isLightBackdrop ? .36 : .44),0,.46);
    refs.revision++;
    const contact = activeModelRef.current?.getObjectByName("contact-shadow");
    if (contact?.material) {
      contact.material.opacity = THREE.MathUtils.clamp(
        (isLightBackdrop ? 0.16 : 0.25) + (settings.shadow ?? 0.62) * (isLightBackdrop ? 0.36 : 0.55),
        0,
        isLightBackdrop ? 0.52 : 0.85,
      );
    }
    refs.invalidate();
  }, [settings.shadow, stageBackdrop?.isLight]);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs?.renderer) return;
    refs.renderer.toneMappingExposure = THREE.MathUtils.clamp(settings.exposure ?? 0.78, 0.35, 1.2);
    refs.revision++;
    refs.invalidate();
  }, [settings.exposure]);

  useEffect(()=>{
    const refs=sceneRef.current;
    if(!refs) return;
    const setups={
      soft:{key:"#fffaf3",fill:"#d7e6fc",sky:"#f6f7fb",power:1.52,hemi:.9,bounce:.56,environment:.85,position:[4,7,5]},
      daylight:{key:"#f4f9ff",fill:"#fff4df",sky:"#dfefff",power:1.92,hemi:1.08,bounce:.72,environment:1.12,position:[-4,9,5]},
      warm:{key:"#ffddad",fill:"#dfecff",sky:"#ffefda",power:2.12,hemi:.68,bounce:.4,environment:.78,position:[6,6,2]},
      rim:{key:"#e4edff",fill:"#ffe7c7",sky:"#cbd5e9",power:2.8,hemi:.55,bounce:.96,environment:.66,position:[-5,5,-3]},
    };
    const light=setups[settings.lighting]||setups.soft;
    refs.keyLight.color.set(light.key);
    refs.keyLight.position.set(...light.position);
    refs.keyLight.intensity=light.power;
    refs.ambient.color.set(light.sky);
    refs.ambient.intensity=light.hemi;
    refs.fillLight.color.set(light.fill);
    refs.fillLight.intensity=light.bounce;
    refs.fillLight.position.set(-light.position[0],3,light.position[2]<0?6:-2);
    refs.scene.environmentIntensity=light.environment;
    refs.revision++;
    refs.invalidate();
  },[settings.lighting]);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs?.scene) return;
    const nextBackdrop = createStudioBackdropTexture(stageBackdrop);
    const prevBackdrop = refs.backdropTexture;
    refs.backdropTexture = nextBackdrop;
    refs.scene.background = transparentPreview ? null : nextBackdrop;
    if (prevBackdrop && prevBackdrop !== nextBackdrop) {
      prevBackdrop.dispose();
    }
    refs.invalidate();
  }, [stageBackdrop, transparentPreview]);

  return <div className={`preview-host ${transparentPreview ? "transparent-preview" : ""}`} data-selected-face={selectedFaceId}
    data-view={cameraState?.view||"hero"} ref={hostRef} />;
}
