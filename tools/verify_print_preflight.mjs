import assert from "node:assert/strict";
import { applyDimensionPreset, convertUnit, createDielineSvg, evaluatePrintPreflight, updateDimensionWithRatio } from "../src/domain/print-preflight.js";

assert.equal(convertUnit(25.4, "mm", "in"), 1);
assert.equal(convertUnit(1, "in", "mm"), 25.4);
assert.deepEqual(applyDimensionPreset("mailer-medium"), { length: 300, width: 220, height: 100 });
assert.deepEqual(updateDimensionWithRatio({ length: 300, width: 200, height: 100 }, "length", 600, true), { length: 600, width: 400, height: 200 });
assert.deepEqual(updateDimensionWithRatio({ length: 300, width: 200, height: 100 }, "length", 600, false), { length: 600, width: 200, height: 100 });

assert.deepEqual(updateDimensionWithRatio({ length: 600, width: 200, height: 100 }, "width", 1200, true), { length: 1200, width: 400, height: 200 });
assert.deepEqual(updateDimensionWithRatio({ length: 100, width: 40, height: 20 }, "length", 20, true), { length: 100, width: 40, height: 20 });
assert.deepEqual(updateDimensionWithRatio({ length: 100, width: 50, height: 30 }, "length", 101.5, true), { length: 101.5, width: 50.75, height: 30.45 });

const printResult = evaluatePrintPreflight({
  dimensions: { length: 300, width: 200, height: 100 },
  textures: { front: { url: "data:image/png;base64,dGVzdA==", pixelWidth: 3600, pixelHeight: 1600 } },
  bleedMm: 3,
  safeMm: 5,
});
assert.ok(printResult.faces.front.dpi > 250);
assert.equal(printResult.faces.front.state, "good");

const rotated = evaluatePrintPreflight({
  dimensions: { length: 254, width: 254, height: 127 },
  textures: { front: { url: "image.png", pixelWidth: 3000, pixelHeight: 1500, rotation: 90, scale: 2 } },
});
assert.equal(rotated.faces.front.dpi, 75);

const svg = createDielineSvg({ dimensions: { length: 300, width: 200, height: 100 }, bleedMm: 3, safeMm: 5 });
assert.match(svg, /<svg/);
assert.match(svg, /data-line="cut"/);
assert.match(svg, /data-line="fold"/);
assert.match(svg, /data-zone="bleed"/);
assert.match(svg, /data-zone="safe"/);
assert.match(svg, /正面|front/);

console.log("PASS print presets, ratio lock, unit conversion, DPI and dieline SVG");
