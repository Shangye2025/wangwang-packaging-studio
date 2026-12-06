import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { buildDielineLayout, computeDimensionTriple, DIELINE_TEMPLATES, generateDielineDxf,
  getPressFrame, layoutSignature } from "../src/domain/dieline-engine.js";

const out = path.resolve(process.argv[2] || "test-downloads/structural-fit");
await fs.mkdir(out, { recursive: true });

// Read the saved CAD entities and layer tables back from the file on disk.
function readDxf(text) {
  const records = [];
  const lines = text.trimEnd().split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]), value = lines[i + 1];
    if (code === 0) records.push({ type: value, tags: new Map() });
    else {
      const tags = records.at(-1).tags;
      if (!tags.has(code)) tags.set(code, []);
      tags.get(code).push(value);
    }
  }
  return records;
}

function close(a, b) {
  return Math.abs(a - b) < 0.011;
}

function inspect(layout, dxf) {
  const records = readDxf(dxf);
  const find = (type, name) => records.find(r => r.type === type && r.tags.get(2)?.[0] === name);
  assert.deepEqual(find("LTYPE", "DASHED").tags.get(49), ["3", "-1.5"]);
  assert.deepEqual(find("LAYER", "FOLD").tags.get(6), ["DASHED"]);
  assert.deepEqual(find("LAYER", "CUT").tags.get(6), ["Continuous"]);
  const frame = getPressFrame(layout);
  const segments = records.filter(r => r.type === "LINE").map(({tags}) => ({
    layer: tags.get(8)[0], x1: Number(tags.get(10)[0]) + frame.x,
    x2: Number(tags.get(11)[0]) + frame.x, y1: frame.y + frame.height - Number(tags.get(20)[0]),
    y2: frame.y + frame.height - Number(tags.get(21)[0]),
  }));
  const hasSegment = (layer, x1, y1, x2, y2) => segments.some(s => s.layer === layer
    && close(s.x1,x1) && close(s.y1,y1) && close(s.x2,x2) && close(s.y2,y2));
  const cutCovers = (x1,x2,y) => segments.some(s => s.layer === "CUT" && close(s.y1,y) && close(s.y2,y)
    && Math.min(s.x1,s.x2) <= x1 + 0.011 && Math.max(s.x1,s.x2) >= x2 - 0.011);
  const parts = Object.fromEntries(layout.panels.map(p => [p.id, p]));
  let testedHinges = 0;
  for (const [id, parentId, up] of [["top-tuck","top",true], ["bot-tuck","bottom",false],
    ["lid-tuck","top",true], ["front-rim","front",false]]) {
    if (!parts[id]) continue;
    const p = parts[id], base = parts[parentId], t = layout.boardThickness;
    const inset = layout.templateId === "mailer-0427" ? 3 * t + 0.5 : Math.max(0.5, 1.5 * t);
    assert.ok(close(p.x - base.x, inset) && close(base.x + base.width - p.x - p.width, inset));
    const y = up ? base.y : base.y + base.height;
    const [a,b] = p.polygon;
    assert.ok(close(a[1], y) && close(b[1], y) && a[0] > p.x && b[0] < p.x + p.width);
    assert.ok(hasSegment("FOLD", a[0], y, b[0], y), id + " missing central score");
    assert.ok(cutCovers(base.x, a[0], y), id + " missing left shoulder cut");
    assert.ok(cutCovers(b[0], base.x + base.width, y), id + " missing right shoulder cut");
    testedHinges++;
  }
  if (parts["lid-tuck"]) {
    for (const side of ["left","right"]) {
      const ear = parts["lid-ear-" + side], tongue = parts["lid-tuck"];
      const x = side === "left" ? tongue.x : tongue.x + tongue.width;
      assert.ok(ear.y > tongue.y && ear.y + ear.height < tongue.y + tongue.height);
      assert.ok(hasSegment("FOLD", x, ear.y, x, ear.y + ear.height), side + " ear missing full score");
      testedHinges++;
    }
  }
  return { panels: layout.panels.length, checkedTuckAndEarHinges: testedHinges,
    cutEntities: segments.filter(s => s.layer === "CUT").length, foldEntities: segments.filter(s => s.layer === "FOLD").length };
}

const samples = [];
for (const {id: templateId} of DIELINE_TEMPLATES) {
  const dimensions = templateId === "rsc-0201" ? {length:600, width:450, height:450} : {length:180, width:110, height:65};
  for (const boardThickness of [0.4, 1.5, 3, 5]) {
    const params = { templateId, dimensions, boardThickness, bleedMm: 3 };
    const layout = buildDielineLayout(params);
    const filename = templateId + "-" + boardThickness + "mm.dxf";
    const dest = path.join(out, filename);
    await fs.writeFile(dest, generateDielineDxf(layout));
    const result = inspect(layout, await fs.readFile(dest,"utf8"));
    if (templateId === "rsc-0201") {
      const triple = layout.dimensionTriple;
      assert.equal(triple.mfg.height, dimensions.height);
      assert.ok(close(triple.outer.height - triple.inner.height, 4 * boardThickness));
      for (const mode of ["outer","inner"]) {
        assert.deepEqual(computeDimensionTriple({...params, dimensions: triple[mode], dimMode: mode}).mfg, dimensions);
      }
    }
    samples.push({filename, ...params, ...result});
  }
}
for (const id of ["tuck-straight","tuck-reverse","auto-lock-bottom","hang-tab","mailer-0427"]) {
  const make = height => buildDielineLayout({templateId:id, dimensions:{length:200,width:120,height},boardThickness:3});
  assert.ok(!layoutSignature(make(60)).includes("short-tuck"));
  assert.ok(layoutSignature(make(20)).includes("short-tuck"));
}
await fs.writeFile(path.join(out,"structural-checks.json"), JSON.stringify(samples,null,2));
console.log("Validated " + samples.length + " CAD files, " + samples.reduce((n,s) => n+s.checkedTuckAndEarHinges,0) +
  " insertion/ear hinges, CUT and dashed FOLD layers, and four RSC dimension round trips. " + out);
