import * as THREE from "three";
import { boundedMm, dimensionsMm } from "../domain/physical-limits.js";
import { mailerEarWidth, mailerRimDepth, tuckDepth, tuckProfile } from "../domain/tuck-profile.js";

export const STUDIO_FLOOR_Y = -0.002;
export const CONTACT_SHADOW_Y = -0.0015;

export const STRUCTURE_OPEN_META = {
  "mailer-0427": { label: "翻盖飞机盒", closeLabel: "合拢", openLabel: "展开" },
  "rsc-0201": { label: "普通平口箱", closeLabel: "合拢", openLabel: "展开" },
  "lid-base": { label: "天地盖", closeLabel: "合盖", openLabel: "开盖" },
  "auto-lock-bottom": { label: "自锁底盒", closeLabel: "合拢", openLabel: "展开" },
  "tuck-straight": { label: "直插盒", closeLabel: "合拢", openLabel: "展开" },
  "tuck-reverse": { label: "反插盒", closeLabel: "合拢", openLabel: "展开" },
  "hang-tab": { label: "挂孔盒", closeLabel: "合拢", openLabel: "展开" },
  "paper-bag": { label: "手提纸袋", closeLabel: "合拢", openLabel: "撑开" },
};

export function getStructureOpenMeta(templateId) {
  return STRUCTURE_OPEN_META[templateId] || STRUCTURE_OPEN_META["tuck-straight"];
}

function clamp01(v) {
  return Number.isFinite(v)?Math.max(0,Math.min(1,v)):0;
}

/** Maps progress `t` over `[start, end]` into a smooth cubic ease-in-out `[0, 1]`. */
function stageEase(t, start, end) {
  const x = clamp01((t - start) / Math.max(1e-5, end - start));
  return x * x * (3 - 2 * x);
}

function remapFrontFaceUv(geometry, subRect) {
  if (!subRect) return geometry;
  const { u0 = 0, u1 = 1, v0 = 0, v1 = 1 } = subRect;
  const uv = geometry.attributes.uv;
  if (!uv) return geometry;
  // BoxGeometry(w, h, d, 1, 1, 1) puts the +Z face on vertices 16..19; PlaneGeometry uses 0..3.
  const isBox = uv.count === 24;
  const start = isBox ? 16 : 0;
  const end = isBox ? 20 : uv.count;
  for (let i = start; i < end; i += 1) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, u0 + u * (u1 - u0), v0 + v * (v1 - v0));
  }
  uv.needsUpdate = true;
  return geometry;
}

function getPaperBoardColors(templateId, settings) {
  const isCorrugated = settings?.paper==="瓦楞纸" || templateId === "rsc-0201" || templateId === "mailer-0427";
  if (isCorrugated) {
    return { inner: "#d7c2a3", edge: "#bfa580", flap: "#e4d4bc" };
  }
  if (settings?.paper === "灰底白纸") {
    return { inner: "#c8cacd", edge: "#b0b4b9", flap: "#e3e2dc" };
  }
  return { inner: "#ebe6dc", edge: "#d4cec2", flap: "#f1ede4" };
}

function makeBoardMaterial(color, roughness = 0.84) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness: 0,
    clearcoat: 0.02,
    envMapIntensity: 0.2,
  });
}

/**
 * Builds a realistic cardboard panel with thickness.
 * Local coordinates: exterior printed face on +Z (UV upright: +X right, +Y up),
 * interior cardboard face on -Z. Craft foil overlay (if any) rides along on +Z.
 */
function createCardboardPanel({
  width,
  height,
  thickness,
  outerMaterial,
  innerMaterial,
  edgeMaterial,
  craftMaterial = null,
  uvSubRect = null,
  name = "panel",
}) {
  const w = width;
  const h = height;
  const d = thickness;
  const geo = remapFrontFaceUv(new THREE.BoxGeometry(w, h, d, 1, 1, 1), uvSubRect);
  const materials = [
    edgeMaterial,
    edgeMaterial,
    edgeMaterial,
    edgeMaterial,
    outerMaterial,
    innerMaterial,
  ];
  const mesh = new THREE.Mesh(geo, materials);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  if (craftMaterial) {
    const overlayGeo = remapFrontFaceUv(new THREE.PlaneGeometry(w, h), uvSubRect);
    const overlay = new THREE.Mesh(overlayGeo, craftMaterial);
    overlay.name = `${name}-craft`;
    overlay.position.z = d / 2 + Math.min(0.001, d * 0.05);
    overlay.renderOrder = 5;
    mesh.add(overlay);
  }
  return mesh;
}

/** Builds a rounded-corner flap / tuck tongue panel (extruded along Z, centered in Z). */
function createRoundedFlapPanel({
  width,
  height,
  thickness,
  material,
  cornerRadius = 0.06,
  taper = 0,
  name = "flap",
}) {
  const w = width;
  const h = height;
  const r = Math.min(cornerRadius, w * 0.25, h * 0.45);
  const tp = Math.min(taper, w * 0.16);
  const hw = w / 2;
  const hh = h / 2;

  // Shape sits in XY with hinge edge at y = -hh and rounded tip at y = +hh.
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw - tp, hh - r);
  shape.quadraticCurveTo(hw - tp, hh, hw - tp - r, hh);
  shape.lineTo(-hw + tp + r, hh);
  shape.quadraticCurveTo(-hw + tp, hh, -hw + tp, hh - r);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 8 });
  geo.translate(0, 0, -thickness / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Builds a cosmetic hang-tab header card with an actual Euro-slot cutout hole. */
function createEuroHangCard({ width, height, thickness, material }) {
  const hw = width / 2;
  const r = Math.min(0.08, width * 0.1, height * 0.25);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height - r);
  shape.quadraticCurveTo(hw, height, hw - r, height);
  shape.lineTo(-hw + r, height);
  shape.quadraticCurveTo(-hw, height, -hw, height - r);
  shape.closePath();

  // Standard Euro-slot (sombrero) cutout centered on the hang card
  const slotW = Math.min(width * 0.34, 0.72);
  const slotH = Math.min(height * 0.18, width * 0.10, 0.12);
  const crownR = slotH * 0.92;
  const cy = height * 0.56;
  const hwSlot = slotW / 2;
  const hhSlot = slotH / 2;
  const hole = new THREE.Path();
  hole.moveTo(-hwSlot, cy - hhSlot);
  hole.lineTo(hwSlot, cy - hhSlot);
  hole.absarc(hwSlot, cy, hhSlot, -Math.PI / 2, Math.PI / 2, false);
  hole.lineTo(crownR, cy + hhSlot);
  hole.absarc(0, cy + hhSlot, crownR, 0, Math.PI, false);
  hole.lineTo(-hwSlot, cy + hhSlot);
  hole.absarc(-hwSlot, cy, hhSlot, Math.PI / 2, (Math.PI * 3) / 2, false);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 10 });
  geo.translate(0, 0, -thickness / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = "hang-tab-header";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function getScaledDimensions(dimensions) {
  const longest = Math.max(dimensions.length, dimensions.width, dimensions.height, 1);
  return {
    longest,
    length: (dimensions.length / longest) * 4.2,
    width: (dimensions.width / longest) * 4.2,
    height: (dimensions.height / longest) * 4.2,
  };
}

function resolveTemplateId(templateId, boxType) {
  if (templateId && STRUCTURE_OPEN_META[templateId]) return templateId;
  if (boxType === "mailerBox") return "mailer-0427";
  if (boxType === "lidBox") return "lid-base";
  if (boxType === "paperBag") return "paper-bag";
  return "tuck-straight";
}

export function buildArticulatedPackageModel({
  templateId,
  boxType,
  dimensions,
  boardThickness = 1.5,
  textures,
  craftLayers,
  settings,
  makeImageMaterial,
  makeCraftMaterial,
  createDielineGuides,
  createContactShadow,
}) {
  const activeTemplate = resolveTemplateId(templateId, boxType);
  dimensions=dimensionsMm(dimensions,true);
  boardThickness=boundedMm(boardThickness,.2,8,1.5);
  const { longest, length: L, width: W, height: H } = getScaledDimensions(dimensions);
  const rawTh = ((Number(boardThickness) || 1.2) / longest) * 4.2;
  const th = Math.min(rawTh, Math.min(L, W, H) * 0.08);

  const colors = getPaperBoardColors(activeTemplate, settings);
  const innerMat = makeBoardMaterial(colors.inner, 0.86);
  const edgeMat = makeBoardMaterial(colors.edge, 0.88);
  const flapMat = makeBoardMaterial(settings?.boardFillColor || colors.flap, 0.82);

  const faceAspects = {
    top: L / W,
    bottom: L / W,
    front: L / H,
    back: L / H,
    left: W / H,
    right: W / H,
  };
  const faceOuterMat = (faceId) => makeImageMaterial(textures?.[faceId], faceId, settings, faceAspects[faceId]);
  const faceCraftMat = (faceId) => {
    const layer = craftLayers?.[faceId];
    if (!layer?.url || !textures?.[faceId]?.url || layer.kind !== "mask") return null;
    return makeCraftMaterial(layer, settings, faceAspects[faceId]);
  };

  // Outer group stays strictly level (yaw only, zero pitch tilt) so bottom sits flat on y = 0.
  const outer = new THREE.Group();
  outer.name = "package-model";
  outer.rotation.y = -0.42;
  outer.userData.modelHeight = H;
  const radiusBoost = activeTemplate === "paper-bag" ? 1.12 : 1.24;
  outer.userData.boundingRadius = 0.5 * Math.sqrt(L * L + W * W + H * H) * radiusBoost;
  outer.userData.fitKey = [activeTemplate, L.toFixed(3), W.toFixed(3), H.toFixed(3)].join("|");

  // Body center is at y = H / 2 -> bottom outer face is strictly at y = 0.
  const body = new THREE.Group();
  body.name = "package-body";
  body.position.y = H / 2;
  outer.add(body);

  let applyOpenAmount = () => {};
  let contactShadow = null;

  // Helper to mount the standard hollow base (bottom + 4 side walls) with zero corner overlap.
  function addStandardHollowWalls({ topGap = th, sideTopGap = topGap } = {}) {
    const wallH = H - th - topGap;
    const wallCenterY = -H / 2 + th + wallH / 2;

    const bottom = createCardboardPanel({
      width: L,
      height: W,
      thickness: th,
      outerMaterial: faceOuterMat("bottom"),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("bottom"),
      name: "face-bottom",
    });
    bottom.rotation.x = Math.PI / 2;
    bottom.position.set(0, -H / 2 + th / 2, 0);
    body.add(bottom);

    const front = createCardboardPanel({
      width: L,
      height: wallH,
      thickness: th,
      outerMaterial: faceOuterMat("front"),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("front"),
      name: "face-front",
    });
    front.position.set(0, wallCenterY, W / 2 - th / 2);
    body.add(front);

    const back = createCardboardPanel({
      width: L,
      height: wallH,
      thickness: th,
      outerMaterial: faceOuterMat("back"),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("back"),
      name: "face-back",
    });
    back.rotation.y = Math.PI;
    back.position.set(0, wallCenterY, -W / 2 + th / 2);
    body.add(back);

    const sideW = W - th * 2;
    const sideH = H - th - sideTopGap;
    const sideCenterY = -H / 2 + th + sideH / 2;
    const right = createCardboardPanel({
      width: sideW,
      height: sideH,
      thickness: th,
      outerMaterial: faceOuterMat("right"),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("right"),
      name: "face-right",
    });
    right.rotation.y = Math.PI / 2;
    right.position.set(L / 2 - th / 2, sideCenterY, 0);
    body.add(right);

    const left = createCardboardPanel({
      width: sideW,
      height: sideH,
      thickness: th,
      outerMaterial: faceOuterMat("left"),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("left"),
      name: "face-left",
    });
    left.rotation.y = -Math.PI / 2;
    left.position.set(-L / 2 + th / 2, sideCenterY, 0);
    body.add(left);
  }

  /** Helper: left & right inner dust flaps hinged just below the top lid. */
  function addSideDustFlaps(hingeY, dustW, centerZ) {
    const dustLen = Math.min(L * 0.32, W * 0.42, 0.52);
    const dustTh = th * 0.72;

    const leftPivot = new THREE.Group();
    leftPivot.name = "dust-left-pivot";
    leftPivot.position.set(-L / 2 + th * 0.5, hingeY, centerZ);
    const leftMesh = createRoundedFlapPanel({
      width: dustW,
      height: dustLen,
      thickness: dustTh,
      material: flapMat,
      cornerRadius: Math.min(0.06, dustLen * 0.25),
      taper: Math.min(0.08, dustW * 0.08),
      name: "dust-left",
    });
    // Local flap lies flat in XZ extending from x=0 to x=+dustLen
    leftMesh.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    leftMesh.position.set(dustLen / 2, 0, 0);
    leftPivot.add(leftMesh);
    body.add(leftPivot);

    const rightPivot = new THREE.Group();
    rightPivot.name = "dust-right-pivot";
    rightPivot.position.set(L / 2 - th * 0.5, hingeY, centerZ);
    const rightMesh = createRoundedFlapPanel({
      width: dustW,
      height: dustLen,
      thickness: dustTh,
      material: flapMat,
      cornerRadius: Math.min(0.06, dustLen * 0.25),
      taper: Math.min(0.08, dustW * 0.08),
      name: "dust-right",
    });
    // Local flap lies flat in XZ extending from x=0 to x=-dustLen
    rightMesh.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    rightMesh.position.set(-dustLen / 2, 0, 0);
    rightPivot.add(rightMesh);
    body.add(rightPivot);

    return { leftPivot, rightPivot };
  }

  const mmScale = 4.2 / longest;
  function makeTuck(profile, depthMm, modelDepth, thickness) {
    const shape = new THREE.Shape(profile.points.map(([x, y]) =>
      new THREE.Vector2((x - profile.width / 2) * mmScale, (y / depthMm - 0.5) * modelDepth)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
    geo.translate(0, 0, -thickness / 2);
    const mesh = new THREE.Mesh(geo, flapMat);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  // Keep the tongue vertical in world space until its tip clears the rim.
  // Both folding directions use the same trajectory, including when scrubbing backwards.
  function addTuckLid({ direction, mailer = false, header = false }) {
    const lidPivot = new THREE.Group();
    lidPivot.name = mailer ? "mailer-lid-pivot" : "carton-lid-pivot";
    lidPivot.position.set(0, H / 2 - th / 2, -direction * W / 2);
    body.add(lidPivot);

    const lidDepth = header ? W - th * 1.12 : W;
    const lid = createCardboardPanel({
      width: L, height: lidDepth, thickness: th,
      outerMaterial: faceOuterMat("top"), innerMaterial: innerMat, edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("top"), name: "face-top",
    });
    lid.rotation.x = -Math.PI / 2;
    lid.position.z = direction * lidDepth / 2;
    lidPivot.add(lid);

    const reach = W - th * (mailer ? 2.7 : 1.65);
    const tongueThickness = th * 0.72;
    const depthMm = tuckDepth(dimensions.width, dimensions.height, mailer, boardThickness,settings?.tuckMm);
    const profile = tuckProfile(dimensions.length, depthMm, boardThickness, mailer);
    const tongueLength = Math.min(depthMm * mmScale, H - th * 2, reach * 0.65);
    const tuck = new THREE.Group();
    tuck.name = mailer ? "mailer-tuck-pivot" : "carton-tuck-pivot";
    tuck.position.z = direction * reach;
    lidPivot.add(tuck);
    const tongue = makeTuck(profile, depthMm, tongueLength, tongueThickness);
    tongue.name = mailer ? "mailer-front-tuck" : "carton-tuck-tongue";
    tongue.rotation.x = direction * Math.PI / 2;
    tongue.position.z = direction * tongueLength / 2;
    tuck.add(tongue);
    if (mailer) {
      const earDepth = mailerEarWidth(dimensions.width, dimensions.height, profile.width) * mmScale;
      const earLength = (depthMm - profile.shoulder - profile.tip) * tongueLength / depthMm;
      for (const side of [-1, 1]) {
        const ear = createRoundedFlapPanel({ width: earLength, height: earDepth, thickness: th * 0.65,
          cornerRadius: earDepth * 0.24, material: flapMat, name: "mailer-lock-ear-" + (side < 0 ? "left" : "right") });
        // The ears stay folded on the two straight side scores of the front tongue.
        ear.rotation.z = side * Math.PI / 2;
        ear.position.set(side * (profile.width * mmScale - earDepth) / 2,
          (profile.shoulder - profile.tip) * tongueLength / (2 * depthMm), (th * 0.65 + tongueThickness) / 2);
        tongue.add(ear);
      }
    }

    const depthToClear = tongueLength + (th + tongueThickness) / 2 + th;
    const rimClearAngle = Math.asin(Math.min(1, depthToClear / reach));
    // A standing hang card also needs horizontal room for the tongue to straighten.
    const headerClearAngle = header ? Math.acos(1 - (tongueLength + th) / reach) : 0;
    const release = Math.max(rimClearAngle, headerClearAngle);
    const fullyOpen = THREE.MathUtils.degToRad(104);
    const turnLid = (angle) => {
      lidPivot.rotation.x = -direction * angle;
      const unfold = stageEase(angle, release, fullyOpen);
      tuck.rotation.x = direction * THREE.MathUtils.lerp(Math.PI / 2 + angle, 0.14, unfold);
      // The inner score line stays in contact with the lid underside as the board turns.
      tuck.position.y = -(th + tongueThickness * Math.abs(Math.cos(tuck.rotation.x))) / 2;
      if (mailer) {
        // A folded lock ear adds a second ply just beyond the shoulder. Reserve
        // its projected thickness while the tongue pulls round the lid score.
        const shoulderRun = profile.shoulder * tongueLength / depthMm;
        tuck.position.y -= Math.max(0, -th * 0.65 * Math.cos(tuck.rotation.x) - shoulderRun * Math.sin(tuck.rotation.x));
      }
    };
    // The inserted tongue sweeps toward the hinge as it rises. Leave this strip
    // clear of the underlying dust flaps until the tongue has passed them.
    const tongueSweep = W - reach * Math.cos(rimClearAngle) + th;
    return { lidPivot, turnLid, tongueSweep, fullyOpen };
  }

  // =========================================================================
  // 1. 翻盖飞机盒 (FEFCO 0427 Mailer Box)
  // =========================================================================
  if (activeTemplate === "mailer-0427") {
    addStandardHollowWalls({ topGap: th });
    const rimDepth = mailerRimDepth(dimensions.height);
    const rimLength = Math.min(rimDepth * mmScale, H - th * 2);
    const rim = makeTuck(tuckProfile(dimensions.length, rimDepth, boardThickness, true), rimDepth, rimLength, th * 0.8);
    rim.name = "mailer-front-rim";
    rim.rotation.x = Math.PI;
    rim.position.set(0, H / 2 - th - rimLength / 2, W / 2 - th * 1.4);
    body.add(rim);

    // Double-walled inner side-wall ledges inside the mailer base tray for realism
    const wallH = Math.max(0.02, H - th * 2);
    const innerRailGeo = new THREE.BoxGeometry(th * 0.85, wallH * 0.96, Math.max(0.02, W - th * 3.2));
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(innerRailGeo, innerMat);
      rail.name = side < 0 ? "mailer-rail-left" : "mailer-rail-right";
      rail.position.set(side * (L / 2 - th * 1.55), -H / 2 + th + wallH * 0.48, 0);
      body.add(rail);
    }

    const { lidPivot, turnLid, fullyOpen } = addTuckLid({ direction: 1, mailer: true });

    // Left & right lid dust wings attached to the sides of the lid (tuck inside side walls when closed)
    const wingLen = Math.min(H * 0.66, L * 0.2, W * 0.30, 0.5);
    // Keep the swept radius inside the front wall even on tall, narrow mailers.
    const wingStart = W * 0.20;
    const wingEnd = Math.min(W * 0.86, Math.sqrt((W - th * 1.6) ** 2 - (wingLen + th * 1.2) ** 2));
    const wingSpan = wingEnd - wingStart;
    const wingCenter = (wingStart + wingEnd) / 2;
    const wingLeftPivot = new THREE.Group();
    wingLeftPivot.position.set(-L / 2 + th * 2.52, -th * 0.85, wingCenter);
    const wingLeftMesh = createRoundedFlapPanel({
      width: wingSpan,
      height: wingLen,
      thickness: th * 0.65,
      material: flapMat,
      cornerRadius: 0.05,
      taper: 0.07,
      name: "mailer-wing-left",
    });
    // Extend along -X from x=0 to x=-wingLen (at rotation.z = +90° it hangs straight down along -Y)
    wingLeftMesh.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    wingLeftMesh.position.set(-wingLen / 2, 0, 0);
    wingLeftPivot.add(wingLeftMesh);
    lidPivot.add(wingLeftPivot);

    const wingRightPivot = new THREE.Group();
    wingRightPivot.position.set(L / 2 - th * 2.52, -th * 0.85, wingCenter);
    const wingRightMesh = createRoundedFlapPanel({
      width: wingSpan,
      height: wingLen,
      thickness: th * 0.65,
      material: flapMat,
      cornerRadius: 0.05,
      taper: 0.07,
      name: "mailer-wing-right",
    });
    // Extend along +X from x=0 to x=+wingLen (at rotation.z = -90° it hangs straight down along -Y)
    wingRightMesh.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    wingRightMesh.position.set(wingLen / 2, 0, 0);
    wingRightPivot.add(wingRightMesh);
    lidPivot.add(wingRightPivot);

    // 0427 tray sides roll over and lock into the floor. They stay on the tray
    // while the two lid wings pull free of the double walls.
    applyOpenAmount = (t) => {
      const angle = fullyOpen * stageEase(t, 0, 1);
      turnLid(angle);
      const flare = stageEase(angle, THREE.MathUtils.degToRad(70), fullyOpen);
      const wingAngle = THREE.MathUtils.degToRad(90 - 68 * flare);
      wingLeftPivot.rotation.z = wingAngle;
      wingRightPivot.rotation.z = -wingAngle;
      const creaseY = -(th + th * 0.65 * Math.cos(wingAngle)) / 2;
      wingLeftPivot.position.y = wingRightPivot.position.y = creaseY;
    };
  }

  // =========================================================================
  // 2. 普通平口箱 (RSC 0201 — 4 Meeting Top Flaps!)
  // =========================================================================
  else if (activeTemplate === "rsc-0201") {
    addStandardHollowWalls({ sideTopGap: th * 2 });

    const majorH = W / 2 - th * 0.12;
    const topOuter = faceOuterMat("top");
    const topCraft = faceCraftMat("top");

    // Front major flap (carries front half v: 0..0.5 of top artwork)
    const frontFlapPivot = new THREE.Group();
    frontFlapPivot.name = "rsc-front-flap-pivot";
    frontFlapPivot.position.set(0, H / 2 - th / 2, W / 2);
    const frontFlap = createCardboardPanel({
      width: L - th * 0.25,
      height: majorH,
      thickness: th,
      outerMaterial: topOuter,
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: topCraft,
      uvSubRect: { u0: 0, u1: 1, v0: 0, v1: 0.5 },
      name: "rsc-top-front",
    });
    frontFlap.rotation.x = -Math.PI / 2;
    frontFlap.position.set(0, 0, -majorH / 2);
    frontFlapPivot.add(frontFlap);
    body.add(frontFlapPivot);

    // Back major flap (carries back half v: 0.5..1.0 of top artwork)
    const backFlapPivot = new THREE.Group();
    backFlapPivot.name = "rsc-back-flap-pivot";
    backFlapPivot.position.set(0, H / 2 - th / 2, -W / 2);
    const backFlap = createCardboardPanel({
      width: L - th * 0.25,
      height: majorH,
      thickness: th,
      outerMaterial: topOuter,
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: topCraft,
      uvSubRect: { u0: 0, u1: 1, v0: 0.5, v1: 1.0 },
      name: "rsc-top-back",
    });
    backFlap.rotation.x = -Math.PI / 2;
    backFlap.position.set(0, 0, majorH / 2);
    backFlapPivot.add(backFlap);
    body.add(backFlapPivot);

    // Left & right inner minor flaps tucked cleanly underneath the major flaps
    const minorDepth = Math.min(L * 0.44, W * 0.46);
    const minorW = Math.max(0.04, W - th * 2.8);
    const leftMinorPivot = new THREE.Group();
    leftMinorPivot.position.set(-L / 2 + th * 0.5, H / 2 - th * 1.55, 0);
    const leftMinor = createCardboardPanel({
      width: minorDepth,
      height: minorW,
      thickness: th * 0.88,
      outerMaterial: flapMat,
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      name: "rsc-minor-left",
    });
    leftMinor.rotation.x = -Math.PI / 2;
    leftMinor.position.set(minorDepth / 2, 0, 0);
    leftMinorPivot.add(leftMinor);
    body.add(leftMinorPivot);

    const rightMinorPivot = new THREE.Group();
    rightMinorPivot.position.set(L / 2 - th * 0.5, H / 2 - th * 1.55, 0);
    const rightMinor = createCardboardPanel({
      width: minorDepth,
      height: minorW,
      thickness: th * 0.88,
      outerMaterial: flapMat,
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      name: "rsc-minor-right",
    });
    rightMinor.rotation.x = -Math.PI / 2;
    rightMinor.position.set(-minorDepth / 2, 0, 0);
    rightMinorPivot.add(rightMinor);
    body.add(rightMinorPivot);

    applyOpenAmount = (rawT) => {
      const t = clamp01(rawT);
      const majorAngle = THREE.MathUtils.degToRad(132 * stageEase(t, 0.0, 0.64));
      const minorAngle = THREE.MathUtils.degToRad(118 * stageEase(t, 0.50, 1.0));
      frontFlapPivot.rotation.x = majorAngle;
      backFlapPivot.rotation.x = -majorAngle;
      leftMinorPivot.rotation.z = minorAngle;
      rightMinorPivot.rotation.z = -minorAngle;
    };
  }

  // =========================================================================
  // 3. 天地盖 (Two-Piece Telescoping Lid & Base Gift Box)
  // =========================================================================
  else if (activeTemplate === "lid-base") {
    // Open-top hollow base tray resting firmly on y = 0
    addStandardHollowWalls({ topGap: 0 });

    const modelUnitsPerMm = 4.2 / longest;
    const clearance = (2 * boardThickness + 1) * modelUnitsPerMm;
    const lidL = L + clearance;
    const lidW = W + clearance;
    const lidH = THREE.MathUtils.clamp(Math.round(dimensions.height * 0.42), 18, Math.max(24, dimensions.height - 6)) * modelUnitsPerMm;

    const lidGroup = new THREE.Group();
    lidGroup.name = "lid-box-cover";
    const lidRestY = H / 2 + th * 0.55;
    lidGroup.position.set(0, lidRestY, 0);

    // Lid top surface
    const lidTop = createCardboardPanel({
      width: lidL,
      height: lidW,
      thickness: th,
      outerMaterial: faceOuterMat("top"),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("top"),
      name: "lid-top",
    });
    lidTop.rotation.x = -Math.PI / 2;
    lidTop.position.set(0, 0, 0);
    lidGroup.add(lidTop);

    // On the die these are four independent lid panels; base-wall artwork belongs to the base.
    const skirtY = -th / 2 - lidH / 2;
    const skirtMaterial = (face, width) => makeImageMaterial(textures?.[face]?.lidSkirt, face, settings, width / lidH);

    const lidFront = createCardboardPanel({
      width: lidL,
      height: lidH,
      thickness: th,
      outerMaterial: skirtMaterial("front", lidL),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      name: "lid-skirt-front",
    });
    lidFront.position.set(0, skirtY, lidW / 2 - th / 2);
    lidGroup.add(lidFront);

    const lidBack = createCardboardPanel({
      width: lidL,
      height: lidH,
      thickness: th,
      outerMaterial: skirtMaterial("back", lidL),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      name: "lid-skirt-back",
    });
    lidBack.rotation.y = Math.PI;
    lidBack.position.set(0, skirtY, -lidW / 2 + th / 2);
    lidGroup.add(lidBack);

    const lidRight = createCardboardPanel({
      width: Math.max(0.02, lidW - th * 2),
      height: lidH,
      thickness: th,
      outerMaterial: skirtMaterial("right", lidW - th * 2),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      name: "lid-skirt-right",
    });
    lidRight.rotation.y = Math.PI / 2;
    lidRight.position.set(lidL / 2 - th / 2, skirtY, 0);
    lidGroup.add(lidRight);

    const lidLeft = createCardboardPanel({
      width: Math.max(0.02, lidW - th * 2),
      height: lidH,
      thickness: th,
      outerMaterial: skirtMaterial("left", lidW - th * 2),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      name: "lid-skirt-left",
    });
    lidLeft.rotation.y = -Math.PI / 2;
    lidLeft.position.set(-lidL / 2 + th / 2, skirtY, 0);
    lidGroup.add(lidLeft);

    body.add(lidGroup);

    const liftClearance = lidH + Math.max(0.12, H * 0.32);
    applyOpenAmount = (t) => {
      const lift = stageEase(t, 0, 0.58);
      const tilt = stageEase(t, 0.54, 1);
      const angle = THREE.MathUtils.degToRad(24) * tilt;
      // Tilting a wide shallow lid drops its rear rim by (lidW/2)*sin(angle).
      lidGroup.position.y = lidRestY + liftClearance * lift + lidW / 2 * Math.sin(angle);
      lidGroup.position.z = -W * 0.24 * tilt;
      lidGroup.rotation.x = -angle;
    };
  }

  // =========================================================================
  // 4. 手提纸袋 (Paper Gift Bag — Accordion Side Gussets + Rope Handles)
  // =========================================================================
  else if (activeTemplate === "paper-bag") {
    const wallH = Math.max(0.04, H - th);
    const wallCenterY = -H / 2 + th + wallH / 2;
    const turnH = Math.min(H * 0.12, 0.28);

    // The base follows the same six folds as the walls. Include the short ends
    // of the front/back boards in its perimeter so thick stock also meets cleanly.
    const floorRingSize = 10;
    const floorLayerSize = floorRingSize + 1;
    const floorGeo = new THREE.BufferGeometry();
    const floorVertexCount = floorLayerSize * 2 + floorRingSize * 4;
    const floorPositions = new THREE.Float32BufferAttribute(floorVertexCount * 3, 3);
    const floorUvs = new THREE.Float32BufferAttribute(floorVertexCount * 2, 2);
    floorGeo.setAttribute("position", floorPositions);
    floorGeo.setAttribute("uv", floorUvs);
    const floorIndices = [];
    for (let layer = 0; layer < 2; layer++) {
      const offset = layer * floorLayerSize;
      for (let i = 0; i < floorRingSize; i++) {
        const a = offset + 1 + i;
        const b = offset + 1 + (i + 1) % floorRingSize;
        floorIndices.push(offset, layer ? a : b, layer ? b : a);
      }
      floorGeo.addGroup(layer * floorRingSize * 3, floorRingSize * 3, layer);
    }
    for (let i = 0; i < floorRingSize; i++) {
      const off = 2 * floorLayerSize + 4 * i;
      floorIndices.push(off, off + 1, off + 2, off + 2, off + 1, off + 3);
    }
    floorGeo.addGroup(floorRingSize * 6, floorRingSize * 6, 2);
    floorGeo.setIndex(floorIndices);
    const bottom = new THREE.Mesh(floorGeo, [faceOuterMat("bottom"), innerMat, edgeMat]);
    bottom.name = "face-bottom";
    bottom.position.y = -H / 2;
    bottom.castShadow = true;
    bottom.receiveShadow = true;
    body.add(bottom);

    const bottomCraft = faceCraftMat("bottom");
    let floorOverlay = null;
    if (bottomCraft) {
      // Only the exterior fan carries the mask; its indices share the board's animated UVs.
      const overlayGeo = new THREE.BufferGeometry();
      overlayGeo.setAttribute("position", floorPositions);
      overlayGeo.setAttribute("uv", floorUvs);
      overlayGeo.setIndex(floorIndices.slice(0, floorRingSize * 3));
      floorOverlay = new THREE.Mesh(overlayGeo, bottomCraft);
      floorOverlay.name = "face-bottom-craft";
      floorOverlay.renderOrder = 5;
      floorOverlay.position.y = -Math.min(0.001, th * 0.05);
      bottom.add(floorOverlay);
    }

    function updateFloor(halfOpening, creaseX) {
      const x = L / 2;
      const z = halfOpening + th;
      const ring = [[-x, z], [x, z], [x, halfOpening], [creaseX, 0], [x, -halfOpening],
        [x, -z], [-x, -z], [-x, -halfOpening], [-creaseX, 0], [-x, halfOpening]];
      function vertex(index, px, py, pz) {
        floorPositions.setXYZ(index, px, py, pz);
        floorUvs.setXY(index, 0.5 + px / L, 0.5 + pz / (2 * z));
      }
      vertex(0, 0, 0, 0);
      vertex(floorLayerSize, 0, th, 0);
      ring.forEach(([px, pz], i) => {
        const [nx, nz] = ring[(i + 1) % ring.length];
        vertex(i + 1, px, 0, pz);
        vertex(i + 1 + floorLayerSize, px, th, pz);
        const edge = floorLayerSize * 2 + i * 4;
        vertex(edge, px, 0, pz);
        vertex(edge + 1, nx, 0, nz);
        vertex(edge + 2, px, th, pz);
        vertex(edge + 3, nx, th, nz);
      });
      floorPositions.needsUpdate = true;
      floorUvs.needsUpdate = true;
      floorGeo.computeVertexNormals();
      floorGeo.computeBoundingBox();
      floorGeo.computeBoundingSphere();
      if (floorOverlay) {
        floorOverlay.geometry.setAttribute("normal", floorGeo.attributes.normal);
        floorOverlay.geometry.computeBoundingBox();
        floorOverlay.geometry.computeBoundingSphere();
      }
    }

    // Front wall assembly (wall + inner turn-top collar + arched rope handle)
    const frontGroup = new THREE.Group();
    frontGroup.name = "paper-bag-front";
    const frontPanel = createCardboardPanel({
      width: L,
      height: wallH,
      thickness: th,
      outerMaterial: faceOuterMat("front"),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("front"),
      name: "face-front",
    });
    frontPanel.position.set(0, wallCenterY, -th / 2);
    frontGroup.add(frontPanel);

    const turnCollarGeo = new THREE.BoxGeometry(L - th * 5, turnH, th * 0.5);
    const frontCollar = new THREE.Mesh(turnCollarGeo, flapMat);
    frontCollar.position.set(0, H / 2 - turnH / 2 - 0.004, -th * 1.25);
    frontGroup.add(frontCollar);

    const handleRadius = Math.min(L * 0.17, 0.56);
    const handleTube = Math.min(0.026, L * 0.008, W * 0.08);
    const handleMat = new THREE.MeshStandardMaterial({ color: "#f3efe7", roughness: 0.72, metalness: 0 });
    const handleGeo = new THREE.TorusGeometry(handleRadius, handleTube, 10, 32, Math.PI);

    const frontHandlePivot = new THREE.Group();
    frontHandlePivot.position.set(0, H / 2 - 0.004, -th * 0.5);
    const frontHandle = new THREE.Mesh(handleGeo, handleMat);
    frontHandle.name = "paper-bag-front-handle";
    frontHandle.castShadow = true;
    frontHandlePivot.add(frontHandle);
    frontGroup.add(frontHandlePivot);
    body.add(frontGroup);

    // Back wall assembly
    const backGroup = new THREE.Group();
    backGroup.name = "paper-bag-back";
    const backPanel = createCardboardPanel({
      width: L,
      height: wallH,
      thickness: th,
      outerMaterial: faceOuterMat("back"),
      innerMaterial: innerMat,
      edgeMaterial: edgeMat,
      craftMaterial: faceCraftMat("back"),
      name: "face-back",
    });
    backPanel.rotation.y = Math.PI;
    backPanel.position.set(0, wallCenterY, th / 2);
    backGroup.add(backPanel);

    const backCollar = new THREE.Mesh(turnCollarGeo, flapMat);
    backCollar.position.set(0, H / 2 - turnH / 2 - 0.004, th * 1.25);
    backGroup.add(backCollar);

    const backHandlePivot = new THREE.Group();
    backHandlePivot.position.set(0, H / 2 - 0.004, th * 0.5);
    const backHandle = new THREE.Mesh(handleGeo, handleMat);
    backHandle.name = "paper-bag-back-handle";
    backHandle.castShadow = true;
    backHandlePivot.add(backHandle);
    backGroup.add(backHandlePivot);
    body.add(backGroup);

    // Miter the four gusset panels at the center creases. Their inside and
    // outside edges meet throughout the fold and the six artwork UVs stay fixed.
    const halfW = W / 2 - th;
    const gussets = [];
    for (const side of [-1, 1]) {
      const face = side < 0 ? "left" : "right";
      const outerMaterial = faceOuterMat(face);
      const craftMaterial = faceCraftMat(face);
      for (const end of [-1, 1]) {
        const u0 = side * end < 0 ? 0.5 : 0;
        const panel = createCardboardPanel({
          width: halfW, height: wallH, thickness: th, outerMaterial, innerMaterial: innerMat,
          edgeMaterial: edgeMat, craftMaterial, uvSubRect: { u0, u1: u0 + 0.5 },
          name: `bag-${face}-${end > 0 ? "front" : "back"}`,
        });
        panel.rotation.y = side * Math.PI / 2;
        body.add(panel);
        const layers = [panel, ...panel.children].map((mesh) => {
          const base = mesh.geometry.attributes.position.clone();
          const offset = mesh === panel ? 0 : mesh.position.z;
          if (mesh !== panel) mesh.position.z = 0;
          return { geometry: mesh.geometry, base, offset };
        });
        gussets.push({ side, end, panel, layers });
      }
    }
    // On a narrow front face the two opposing creases run out of room before 36°.
    const maxFold = Math.asin(Math.min(Math.sin(Math.PI / 5), (L / 2 - th * 1.5) / halfW));
    applyOpenAmount = (t) => {
      const openEase = stageEase(t, 0, 1);
      const beta = maxFold * (1 - openEase);
      const sine = Math.sin(beta);
      const cosine = Math.cos(beta);
      const halfOpening = halfW * cosine;
      frontGroup.position.z = halfOpening + th;
      backGroup.position.z = -frontGroup.position.z;
      if (contactShadow) contactShadow.scale.y = 2 * frontGroup.position.z / W;
      updateFloor(halfOpening, L / 2 - halfW * sine);
      for (const { side, end, panel, layers } of gussets) {
        panel.position.set(side * (L / 2 - halfW * sine / 2), wallCenterY, end * halfOpening / 2);
        for (const { geometry, base, offset } of layers) {
          const positions = geometry.attributes.position;
          for (let i = 0; i < base.count; i++) {
            const u = base.getX(i);
            const z = (base.getZ(i) + offset - th / 2) / cosine - side * end * u * sine;
            positions.setXYZ(i, u * cosine, base.getY(i), z);
          }
          positions.needsUpdate = true;
          geometry.computeVertexNormals();
          geometry.computeBoundingBox();
          geometry.computeBoundingSphere();
        }
      }

      // Handles stay upright when carried/closed, gently angle outward when bag opens wide
      const handleFlare = THREE.MathUtils.degToRad(10 * openEase);
      frontHandlePivot.rotation.x = handleFlare;
      backHandlePivot.rotation.x = -handleFlare;
    };
  }

  // =========================================================================
  // 5–8. Folding Cartons: 直插盒 / 反插盒 / 舌插盖自锁底盒 / 化妆品挂孔盒
  // =========================================================================
  else {
    addStandardHollowWalls({ sideTopGap: th * 1.92 });

    // Auto-lock bottom: show interlocking inner floor flaps when peering inside
    if (activeTemplate === "auto-lock-bottom") {
      const insideWidth = W - th * 2.4;
      const lockPanelGeo = new THREE.PlaneGeometry(L - th * 2.4, insideWidth * 0.54);
      const lockFront = new THREE.Mesh(lockPanelGeo, flapMat);
      lockFront.name = "lock-front";
      lockFront.rotation.x = -Math.PI / 2;
      lockFront.position.set(0, -H / 2 + th * 1.15, insideWidth * 0.23);
      body.add(lockFront);
      const lockBack = new THREE.Mesh(lockPanelGeo, innerMat);
      lockBack.name = "lock-back";
      lockBack.rotation.x = -Math.PI / 2;
      lockBack.position.set(0, -H / 2 + th * 1.32, -insideWidth * 0.23);
      body.add(lockBack);
    }

    // Cosmetics hang-tab: real extruded Euro-slot hang card rising behind the top edge
    if (activeTemplate === "hang-tab") {
      const hangH = THREE.MathUtils.clamp(Math.max(30, Number(dimensions.width) * 0.85), 28, 46) * 4.2 / longest;
      const hangCard = createEuroHangCard({
        width: L,
        height: hangH,
        thickness: th,
        material: flapMat,
      });
      hangCard.position.set(0, H / 2 - th, -W / 2 + th / 2);
      body.add(hangCard);
    }

    // The top attaches to the front in all four cutting patterns. The reverse
    // tuck changes the bottom hinge; the hang card rises from the rear panel.
    const { turnLid, tongueSweep, fullyOpen } = addTuckLid({
      direction: -1,
      header: activeTemplate === "hang-tab",
    });
    const hingeInset = th * 1.4;
    const { leftPivot, rightPivot } = addSideDustFlaps(
      H / 2 - th * 1.55, W - tongueSweep - hingeInset, (tongueSweep - hingeInset) / 2,
    );

    applyOpenAmount = (t) => {
      const lidAngle = fullyOpen * stageEase(t, 0, 0.82);
      turnLid(lidAngle);
      const dustAngle = THREE.MathUtils.degToRad(86) * stageEase(t, 0.65, 1);
      leftPivot.rotation.z = dustAngle;
      rightPivot.rotation.z = -dustAngle;
    };
  }

  let guidesGroup = null;
  if (settings?.showGuides && createDielineGuides) {
    guidesGroup = createDielineGuides(L, H, W, settings);
    body.add(guidesGroup);
  }

  // Contact shadow hugging the ground footprint (excluded from GLB export)
  if (createContactShadow) {
    contactShadow = createContactShadow(L, W, settings?.shadow ?? 0.62);
    outer.add(contactShadow);
  }

  const wrappedApply = (rawT) => {
    rawT=clamp01(rawT);
    applyOpenAmount(rawT);
    if (guidesGroup) {
      guidesGroup.visible = activeTemplate === "paper-bag" ? rawT >= 1 : rawT <= 0;
    }
  };

  // Default closed state (`0`) applied immediately before first render
  wrappedApply(0);
  outer.userData.applyOpenAmount = wrappedApply;
  return outer;
}
