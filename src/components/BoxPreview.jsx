import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const faceOrder = ["right", "left", "top", "bottom", "front", "back"];
const faceColors = {
  right: "#b43b35",
  left: "#9f312d",
  top: "#f3ead3",
  bottom: "#ece7dd",
  front: "#b13632",
  back: "#8f2b29",
};

const overlayFaceSpecs = {
  right: { position: (l, h, w) => [l / 2 + 0.004, 0, 0], rotation: [0, Math.PI / 2, 0], size: (l, h, w) => [w, h] },
  left: { position: (l, h, w) => [-l / 2 - 0.004, 0, 0], rotation: [0, -Math.PI / 2, 0], size: (l, h, w) => [w, h] },
  top: { position: (l, h, w) => [0, h / 2 + 0.004, 0], rotation: [-Math.PI / 2, 0, 0], size: (l, h, w) => [l, w] },
  bottom: { position: (l, h, w) => [0, -h / 2 - 0.004, 0], rotation: [Math.PI / 2, 0, 0], size: (l, h, w) => [l, w] },
  front: { position: (l, h, w) => [0, 0, w / 2 + 0.004], rotation: [0, 0, 0], size: (l, h, w) => [l, h] },
  back: { position: (l, h, w) => [0, 0, -w / 2 - 0.004], rotation: [0, Math.PI, 0], size: (l, h, w) => [l, h] },
};

const foilRoughnessCache = new Map();

function createStudioBackdropTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 1000;
  const ctx = canvas.getContext("2d");
  const base = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  base.addColorStop(0, "#1c1f24");
  base.addColorStop(0.55, "#34373d");
  base.addColorStop(1, "#191b20");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const bloom = ctx.createRadialGradient(720, 525, 45, 720, 525, 690);
  bloom.addColorStop(0, "rgba(142, 148, 157, .74)");
  bloom.addColorStop(0.35, "rgba(96, 102, 111, .48)");
  bloom.addColorStop(1, "rgba(20, 22, 26, 0)");
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const vignette = ctx.createRadialGradient(800, 500, 380, 800, 500, 980);
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(0, 0, 0, .43)");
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

function makeLabelTexture(label, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(255,255,255,.1)";
  for (let i = 0; i < 16; i += 1) {
    ctx.fillRect(i * 80 - 160, 0, 32, canvas.height);
  }
  ctx.fillStyle = "rgba(255,255,255,.82)";
  ctx.font = "700 84px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function getPrintMaterialOptions(settings) {
  const paperProfiles = {
    "白卡纸 / SBS": { color: "#ffffff", roughness: 0.68, clearcoat: 0.08 },
    "灰底白纸": { color: "#f1efe8", roughness: 0.78, clearcoat: 0.03 },
    "铜版纸": { color: "#fffaf0", roughness: 0.44, clearcoat: 0.18 },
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

function makeContainedTexture(textureInfo, faceAspect, material) {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    const canvasWidth = 2048;
    const canvasHeight = Math.max(512, Math.round(canvasWidth / Math.max(faceAspect, 0.1)));
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const context = canvas.getContext("2d");
    context.fillStyle = "#f2f0e8";
    context.fillRect(0, 0, canvasWidth, canvasHeight);

    const scale = Math.min(canvasWidth / image.naturalWidth, canvasHeight / image.naturalHeight) * (textureInfo.scale || 1);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    context.save();
    context.translate(
      canvasWidth / 2 + (textureInfo.offsetX || 0) * canvasWidth,
      canvasHeight / 2 - (textureInfo.offsetY || 0) * canvasHeight,
    );
    context.rotate(THREE.MathUtils.degToRad(textureInfo.rotation || 0));
    context.scale(textureInfo.flipX ? -1 : 1, textureInfo.flipY ? -1 : 1);
    context.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    context.restore();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 16;
    material.map?.dispose();
    material.map = texture;
    material.needsUpdate = true;
  };
  image.src = textureInfo.url;
}

function makeImageMaterial(textureInfo, faceId, settings, faceAspect = 1) {
  const materialOptions = getPrintMaterialOptions(settings);

  if (!textureInfo?.url) {
    return new THREE.MeshPhysicalMaterial({
      ...materialOptions,
      color: "#e9e7df",
    });
  }

  if (textureInfo.fit === "contain") {
    const material = new THREE.MeshPhysicalMaterial(materialOptions);
    makeContainedTexture(textureInfo, faceAspect, material);
    return material;
  }

  const texture = new THREE.TextureLoader().load(textureInfo.url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  applyTextureTransforms(texture, textureInfo);

  return new THREE.MeshPhysicalMaterial({
    ...materialOptions,
    map: texture,
  });
}

function applyTextureTransforms(texture, textureInfo) {
  texture.center.set(0.5, 0.5);
  texture.rotation = THREE.MathUtils.degToRad(textureInfo.rotation || 0);
  const flipX = textureInfo.flipX ? -1 : 1;
  const flipY = textureInfo.flipY ? -1 : 1;
  const baseScale = textureInfo.fit === "contain" ? 0.82 : 1;
  const scale = baseScale * (textureInfo.scale || 1);
  texture.repeat.set(scale * flipX, scale * flipY);
  texture.offset.set(textureInfo.offsetX || 0, textureInfo.offsetY || 0);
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

function makeCraftMaterial(layerInfo, settings, faceAspect) {
  if (layerInfo.kind !== "mask") return null;
  const mask = new THREE.TextureLoader().load(layerInfo.url);
  mask.colorSpace = THREE.SRGBColorSpace;
  mask.anisotropy = 16;
  mask.wrapS = THREE.ClampToEdgeWrapping;
  mask.wrapT = THREE.ClampToEdgeWrapping;
  applyTextureTransforms(mask, layerInfo);

  const palette = {
    gold: { color: "#e1b64a", emissive: "#4c2600", metalness: 1, roughness: 0.11, opacity: 0.98 },
    roseGold: { color: "#d98a70", emissive: "#531810", metalness: 1, roughness: 0.13, opacity: 0.94 },
    silver: { color: "#f0f3f7", emissive: "#25364b", metalness: 1, roughness: 0.1, opacity: 0.92 },
    uv: { color: "#d9f1ff", emissive: "#78c7ff", metalness: 0, roughness: 0.01, opacity: 0.62 },
  };
  const selected = palette[settings.craftType] || palette.gold;

  return new THREE.MeshPhysicalMaterial({
    color: selected.color,
    emissive: selected.emissive,
    emissiveIntensity: settings.craftType === "uv" ? 0.55 : 0.16,
    metalness: selected.metalness,
    roughness: selected.roughness,
    clearcoat: settings.craftType === "uv" ? 1 : 0.7,
    clearcoatRoughness: settings.craftType === "uv" ? 0.02 : 0.12,
    alphaMap: mask,
    roughnessMap: settings.craftType === "uv" ? null : makeFoilRoughnessTexture(settings.craftType),
    transparent: true,
    opacity: selected.opacity * (settings.craftIntensity ?? 0.78),
    envMapIntensity: settings.craftType === "uv" ? 1.3 : 1.75,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}

function disposeMaterial(material) {
  if (material?.map) material.map.dispose();
  if (material?.alphaMap) material.alphaMap.dispose();
  if (material?.roughnessMap) material.roughnessMap.dispose();
  material?.dispose();
}

function disposeObjectTree(object) {
  object.traverse((child) => {
    if (child.isMesh) {
      if (Array.isArray(child.material)) {
        child.material.forEach(disposeMaterial);
      } else {
        disposeMaterial(child.material);
      }
      child.geometry?.dispose();
    }
  });
}

function makeBoxMesh({ length, height, width, textures, settings, name = "package-box", scale = [1, 1, 1], position = [0, 0, 0] }) {
  const geometry = new THREE.BoxGeometry(length * scale[0], height * scale[1], width * scale[2], 3, 3, 3);
  const scaledLength = length * scale[0];
  const scaledHeight = height * scale[1];
  const scaledWidth = width * scale[2];
  const faceAspects = {
    right: scaledWidth / scaledHeight,
    left: scaledWidth / scaledHeight,
    top: scaledLength / scaledWidth,
    bottom: scaledLength / scaledWidth,
    front: scaledLength / scaledHeight,
    back: scaledLength / scaledHeight,
  };
  const materials = faceOrder.map((faceId) => makeImageMaterial(textures[faceId], faceId, settings, faceAspects[faceId]));
  const box = new THREE.Mesh(geometry, materials);
  box.name = name;
  box.position.set(...position);
  box.castShadow = true;
  box.receiveShadow = true;
  return box;
}

function makeTexturePlane({ width, height, textureInfo, faceId, settings, name, position, rotation }) {
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    makeImageMaterial(textureInfo, faceId, settings),
  );
  plane.name = name;
  plane.position.set(...position);
  plane.rotation.set(...rotation);
  plane.castShadow = true;
  plane.receiveShadow = true;
  return plane;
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

function getScaledDimensions(dimensions) {
  const longest = Math.max(dimensions.length, dimensions.width, dimensions.height);
  return {
    length: (dimensions.length / longest) * 4.2,
    width: (dimensions.width / longest) * 4.2,
    height: (dimensions.height / longest) * 4.2,
  };
}

function createPackageModel({ boxType, dimensions, textures, craftLayers, settings }) {
  const { length, width, height } = getScaledDimensions(dimensions);
  const group = new THREE.Group();
  group.name = "package-model";
  group.rotation.y = -0.42;
  group.rotation.x = -0.08;

  const box = makeBoxMesh({ length, height, width, textures, settings });
  group.add(box);

  if (settings.showGuides) {
    group.add(createDielineGuides(length, height, width, settings));
  }

  if (boxType === "lidBox") {
    const lid = makeBoxMesh({
      length,
      height,
      width,
      textures,
      settings,
      name: "lid-box-cover",
      scale: [1.06, 0.24, 1.06],
      position: [0, height * 0.56, 0],
    });
    group.add(lid);
  }

  if (boxType === "mailerBox") {
    const flap = makeTexturePlane({
      width: length * 0.94,
      height: width * 0.58,
      textureInfo: textures.top,
      faceId: "top",
      settings,
      name: "mailer-open-flap",
      position: [0, height * 0.56, -width * 0.46],
      rotation: [THREE.MathUtils.degToRad(-58), 0, 0],
    });
    group.add(flap);
  }

  if (boxType === "paperBag") {
    const handleMaterial = new THREE.MeshStandardMaterial({ color: "#f3efe7", roughness: 0.72, metalness: 0 });
    const handleGeometry = new THREE.TorusGeometry(length * 0.16, 0.018, 10, 32, Math.PI);
    const frontHandle = new THREE.Mesh(handleGeometry, handleMaterial);
    frontHandle.name = "paper-bag-front-handle";
    frontHandle.position.set(0, height * 0.58, width * 0.52);
    frontHandle.rotation.set(0, 0, Math.PI);
    group.add(frontHandle);
    const backHandle = frontHandle.clone();
    backHandle.name = "paper-bag-back-handle";
    backHandle.position.z = -width * 0.52;
    group.add(backHandle);
  }

  const craftGroup = new THREE.Group();
  craftGroup.name = "craft-overlays";
  faceOrder.forEach((faceId) => {
    const layerInfo = craftLayers?.[faceId];
    if (!layerInfo?.url) return;
    const spec = overlayFaceSpecs[faceId];
    const [planeWidth, planeHeight] = spec.size(length, height, width);
    const overlayGeometry = new THREE.PlaneGeometry(planeWidth, planeHeight);
    if (!textures?.[faceId]?.url || layerInfo.kind !== "mask") return;
    const overlayMaterial = makeCraftMaterial(layerInfo, settings, planeWidth / planeHeight);
    if (!overlayMaterial) return;
    const mesh = new THREE.Mesh(overlayGeometry, overlayMaterial);
    mesh.name = `${faceId}-craft-overlay`;
    mesh.position.set(...spec.position(length, height, width));
    mesh.rotation.set(...spec.rotation);
    mesh.renderOrder = 5;
    craftGroup.add(mesh);
  });
  group.add(craftGroup);

  return group;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function BoxPreview({ boxType, dimensions, textures, craftLayers, settings, transparentPreview, onReady }) {
  const hostRef = useRef(null);
  const sceneRef = useRef(null);
  const activeModelRef = useRef(null);
  const pendingModelRef = useRef(null);
  const modelSwapTimerRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = THREE.MathUtils.clamp(settings.exposure ?? 0.78, 0.35, 1.2);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const backdropTexture = createStudioBackdropTexture();
    scene.background = backdropTexture;
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = environment;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    camera.position.set(4.4, 3.1, 5.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.18, 0);

    const ambient = new THREE.HemisphereLight("#f4f4f1", "#20242a", 0.86);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight("#fffdf8", 1.7);
    keyLight.position.set(4, 7, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight("#bec5cc", 0.42);
    fillLight.position.set(-5, 3, -2);
    scene.add(fillLight);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 14),
        new THREE.ShadowMaterial({ color: "#020304", opacity: settings.shadow }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.72;
    floor.receiveShadow = true;
    scene.add(floor);

    const resize = () => {
      const rect = host.getBoundingClientRect();
      renderer.setSize(rect.width, rect.height, false);
      camera.aspect = rect.width / Math.max(1, rect.height);
      camera.updateProjectionMatrix();
    };
    resize();

    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const setCameraView = (viewId = "hero") => {
      const distance = 6.2;
      const views = {
        hero: [4.4, 3.1, 5.2],
        front: [0, 1.2, distance],
        back: [0, 1.2, -distance],
        top: [0.2, distance, 0.2],
      };
      camera.position.set(...(views[viewId] || views.hero));
      controls.target.set(0, 0.18, 0);
      controls.update();
    };

    const capturePng = (options = {}) => {
      const size = options?.width ? options : options?.size;
      const background = options?.background || "studio";
      const originalSize = new THREE.Vector2();
      renderer.getSize(originalSize);
      const originalPixelRatio = renderer.getPixelRatio();
      const originalBackground = scene.background;
      const originalFloorVisible = floor.visible;
      const originalClearAlpha = renderer.getClearAlpha();
      if (options.view) {
        setCameraView(options.view);
      }
      if (background === "transparent") {
        scene.background = null;
        floor.visible = false;
        renderer.setClearAlpha(0);
      }
      if (size?.width && size?.height) {
        renderer.setPixelRatio(1);
        renderer.setSize(size.width, size.height, false);
        camera.aspect = size.width / size.height;
        camera.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
      const namePrefix = background === "transparent" ? "packaging-render-transparent" : "packaging-render";
      const viewSuffix = options.view ? `-${options.view}` : "";
      const filename = options.filename || (size?.width
        ? `${namePrefix}${viewSuffix}-${size.width}x${size.height}.png`
        : `${namePrefix}${viewSuffix}.png`);
      const dataUrl = renderer.domElement.toDataURL("image/png");
      if (background === "transparent") {
        scene.background = originalBackground;
        floor.visible = originalFloorVisible;
        renderer.setClearAlpha(originalClearAlpha);
      }
      if (size?.width && size?.height) {
        renderer.setPixelRatio(originalPixelRatio);
        renderer.setSize(originalSize.x, originalSize.y, false);
        camera.aspect = originalSize.x / Math.max(1, originalSize.y);
        camera.updateProjectionMatrix();
      }
      return { dataUrl, filename };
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

    const captureGlb = () => {
      const model = scene.getObjectByName("package-model");
      if (!model) return Promise.resolve(null);
      const exporter = new GLTFExporter();
      return new Promise((resolve) => {
        exporter.parse(
          model,
          (result) => {
            const blob = result instanceof ArrayBuffer
              ? new Blob([result], { type: "model/gltf-binary" })
              : new Blob([JSON.stringify(result, null, 2)], { type: "model/gltf+json" });
            const filename = result instanceof ArrayBuffer ? "packaging-model.glb" : "packaging-model.gltf";
            resolve({ blob, filename });
          },
          (error) => {
            console.error("GLB export failed", error);
            resolve({ error: error.message });
          },
          { binary: true },
        );
      });
    };

    const api = {
      resetView: () => {
        setCameraView("hero");
      },
      setView: setCameraView,
      capturePng: (options = {}) => capturePng(options),
      exportPng: (options = {}) => {
        const result = capturePng(options);
        if (options.download !== false) {
          downloadDataUrl(result.dataUrl, result.filename);
        }
        return result;
      },
      exportMultiViewPng: (options = {}) => {
        const views = options.views?.length ? options.views : [{ id: "hero" }, { id: "front" }, { id: "top" }, { id: "back" }];
        let size = 0;
        views.forEach((view) => {
          const result = capturePng({ ...options, view: view.id });
          size += Math.max(0, Math.floor((result.dataUrl.length - result.dataUrl.indexOf(",") - 1) * 0.75));
          downloadDataUrl(result.dataUrl, result.filename);
        });
        setCameraView("hero");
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

    let animationFrame = 0;
    const tick = () => {
      controls.update();
      renderer.render(scene, camera);
      animationFrame = requestAnimationFrame(tick);
    };
    tick();

    sceneRef.current = { scene, floor, renderer, backdropTexture };

    return () => {
      cancelAnimationFrame(animationFrame);
      observer.disconnect();
      controls.dispose();
      window.clearTimeout(modelSwapTimerRef.current);
      [activeModelRef.current, pendingModelRef.current].filter(Boolean).forEach((model) => {
        disposeObjectTree(model);
        scene.remove(model);
      });
      activeModelRef.current = null;
      pendingModelRef.current = null;
      environment.dispose();
      backdropTexture.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      host.removeChild(renderer.domElement);
      onReady(null);
    };
  }, []);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs) return undefined;
    const { scene } = refs;
    window.clearTimeout(modelSwapTimerRef.current);
    const oldPending = pendingModelRef.current;
    if (oldPending) {
      disposeObjectTree(oldPending);
      scene.remove(oldPending);
    }
    const model = createPackageModel({ boxType, dimensions, textures, craftLayers, settings });
    model.name = "package-model-pending";
    model.visible = false;
    scene.add(model);
    pendingModelRef.current = model;
    modelSwapTimerRef.current = window.setTimeout(() => {
      if (pendingModelRef.current !== model) return;
      const previous = activeModelRef.current;
      model.visible = true;
      model.name = "package-model";
      activeModelRef.current = model;
      pendingModelRef.current = null;
      if (previous) {
        disposeObjectTree(previous);
        scene.remove(previous);
      }
    }, activeModelRef.current ? 160 : 0);
  }, [boxType, dimensions, textures, craftLayers, settings.paper, settings.finish, settings.craftType, settings.craftIntensity, settings.showGuides, settings.bleedMm, settings.safeMm]);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs?.floor?.material) return;
    refs.floor.material.opacity = settings.shadow;
  }, [settings.shadow]);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs?.renderer) return;
    refs.renderer.toneMappingExposure = THREE.MathUtils.clamp(settings.exposure ?? 0.78, 0.35, 1.2);
  }, [settings.exposure]);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs?.scene) return;
    refs.scene.background = transparentPreview ? null : refs.backdropTexture;
  }, [transparentPreview]);

  return <div className={`preview-host ${transparentPreview ? "transparent-preview" : ""}`} ref={hostRef} />;
}
