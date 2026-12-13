import assert from "node:assert/strict";
import * as THREE from "three";
import { OBB } from "three/addons/math/OBB.js";
import { buildArticulatedPackageModel, STRUCTURE_OPEN_META, CONTACT_SHADOW_Y, STUDIO_FLOOR_Y } from "../src/utils/box-rig.js";

const fixtures = [
  [484, 354, 99, 1.5], [220, 65, 320, 0.4], [75, 75, 75, 3],
  [1200, 20, 20, 8], [20, 1200, 20, 8], [20, 20, 1200, 8], [750, 650, 20, 0.2],
  [90,64,54,.55,18.5],[160,110,65,.4,3],[180,120,65,3,36],
  [20,20,20,1.6,36],[25,62,35,1.5,3],[320,210,85,5,18],
];
const EPS = 1e-6;
const material = new THREE.MeshBasicMaterial();
const textureFaces = Object.fromEntries(["front", "back", "left", "right", "top", "bottom"].map((face) => [face, { url: "sample" }]));
const craftFaces = Object.fromEntries(Object.keys(textureFaces).map((face) => [face, { kind: "mask", url: "sample" }]));
const objects = Object.keys(STRUCTURE_OPEN_META);
const conflicts = new Set();

function solidBox(mesh) {
  const geometry = mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  const center = bounds.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  // Allow the score line or two closed faces to touch. A positive-volume overlap
  // of the two shrunken oriented bounds is a collision, even between sampling axes.
  const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  half.set(Math.max(EPS, half.x - EPS), Math.max(EPS, half.y - EPS), Math.max(EPS, half.z - EPS));
  const rotation = new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld);
  return new OBB(center, half, rotation);
}

function horizontalPolygon(mesh) {
  const attr = mesh.geometry.attributes.position;
  const ring = new Map();
  const point = new THREE.Vector3();
  for (let i = 0; i < attr.count; i++) {
    point.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld);
    ring.set(`${point.x.toFixed(7)}|${point.z.toFixed(7)}`, new THREE.Vector2(point.x, point.z));
  }
  const points = [...ring.values()];
  const center = points.reduce((sum, p) => sum.add(p), new THREE.Vector2()).multiplyScalar(1 / points.length);
  return points.sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x));
}

function intersectPolygons(a, b) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const edge = poly[(i + 1) % poly.length].clone().sub(poly[i]);
      const axis = new THREE.Vector2(-edge.y, edge.x).normalize();
      const pa = a.map((p) => p.dot(axis));
      const pb = b.map((p) => p.dot(axis));
      if (Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)) <= EPS) return false;
    }
  }
  return true;
}

function verifyPose(model, template, snapshotName) {
  const body = model.getObjectByName("package-body");
  const bounds = new THREE.Box3().setFromObject(body, true);
  assert.ok(STUDIO_FLOOR_Y < CONTACT_SHADOW_Y && CONTACT_SHADOW_Y < bounds.min.y && bounds.min.y <= EPS,
    `${snapshotName}: contact shadow must be below the lowest surface and the package must rest on the floor (${bounds.min.y})`);
  const parts = [];
  body.traverse((mesh) => {
    if (!mesh.isMesh || mesh.name.endsWith("-craft")) return;
    assert.ok(mesh.matrixWorld.elements.every(Number.isFinite), `${snapshotName}: invalid transform`);
    if (template === "paper-bag") {
      // The four gussets are sheared prisms. Their exact footprints are convex
      // quadrilaterals. Test upright walls/collars at their common top section.
      if (mesh.name.includes("handle") || mesh.name === "face-bottom") return;
      parts.push({ name: mesh.name || mesh.parent.name + "-collar", bounds: horizontalPolygon(mesh) });
    } else {
      parts.push({ name: mesh.name, bounds: solidBox(mesh) });
    }
  });
  for (let a = 0; a < parts.length; a++) {
    for (let b = a + 1; b < parts.length; b++) {
      const first = parts[a], second = parts[b];
      const intersects = template === "paper-bag" ? intersectPolygons(first.bounds, second.bounds) : first.bounds.intersectsOBB(second.bounds);
      if (intersects) {
        const key = template + " / " + first.name + " / " + second.name;
        if (!conflicts.has(key)) console.error(snapshotName, first.name, second.name);
        conflicts.add(key);
      }
    }
  }
}

function movingPanel(model, template) {
  if (template === "paper-bag") return model.getObjectByName("face-front");
  if (template === "rsc-0201") return model.getObjectByName("rsc-top-front");
  return model.getObjectByName(template === "lid-base" ? "lid-top" : "face-top");
}

let poses = 0;
for (const template of objects) {
  for (const [length, width, height, boardThickness,tuckMm] of fixtures) {
    const guides = new THREE.Group();
    const model = buildArticulatedPackageModel({
      templateId: template, dimensions: { length, width, height }, boardThickness,
      settings: { showGuides:true, tuckMm,paper:boardThickness>=1.5?"瓦楞纸":"白卡纸 / SBS" }, makeImageMaterial: () => material, textures: textureFaces,
      craftLayers: craftFaces, makeCraftMaterial: () => material,
      createDielineGuides: () => guides,
    });
    model.updateMatrixWorld(true);
    const panel = movingPanel(model, template);
    const closed = panel.matrixWorld.clone();
    for (let i = 0; i <= 200; i++) {
      const progress = i / 200;
      model.userData.applyOpenAmount(progress);
      model.updateMatrixWorld(true);
      verifyPose(model, template, `${template} ${length}x${width}x${height} ${i / 2}%`);
      assert.equal(guides.visible, template === "paper-bag" ? progress === 1 : progress === 0);
      poses++;
    }
    assert.ok(!closed.equals(panel.matrixWorld), `${template}: panel never opened`);
    // Slider jumps must reproduce the same pose without replaying the path.
    model.userData.applyOpenAmount(0);
    model.updateMatrixWorld(true);
    assert.ok(closed.equals(panel.matrixWorld), `${template}: closed pose did not return`);
    for(const invalid of [NaN,Infinity,-1,undefined]) {
      model.userData.applyOpenAmount(invalid);
      model.updateMatrixWorld(true);
      assert.ok(closed.equals(panel.matrixWorld),template+" invalid opening value");
    }
    assert.ok(model.getObjectByName("face-bottom-craft"));
    if (template === "paper-bag") {
      const geo = model.getObjectByName("face-bottom").geometry;
      assert.equal(geo.groups.length, 3);
      assert.equal(geo.attributes.uv.count, geo.attributes.position.count);
      assert.equal(geo.attributes.normal.getY(0), -1);
    }
    verifyPose(model, template, `${template} return to closed`);
    model.traverse((node) => { if (node.isMesh) node.geometry.dispose(); });
  }
}
assert.equal(conflicts.size, 0, [...conflicts].join("\n"));
console.log(`Passed ${poses} poses across ${objects.length} structures and ${fixtures.length} dimension/thickness combinations.`);
