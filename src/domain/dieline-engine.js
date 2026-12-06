/**
 * Production-grade 2D dieline layout engine for 8 Chinese packaging industry templates:
 *  1. mailer-0427       翻盖飞机盒 (FEFCO 0427 cross layout: double side walls, lock slots, rounded tuck lid, dust wings)
 *  2. rsc-0201          普通平口箱 (RSC / FEFCO 0201 corrugated shipping box)
 *  3. lid-base          天地盖 (Two-piece telescoping lid + base tray, auto clearance by board thickness)
 *  4. auto-lock-bottom  舌插盖自锁底盒 (Tuck-top snap-lock bottom carton)
 *  5. tuck-straight     直插盒 (Straight Tuck End carton)
 *  6. tuck-reverse      反插盒 (Reverse Tuck End carton — paper-saving layout)
 *  7. hang-tab          化妆品挂孔盒 (Display box with Euro-slot hang tab)
 *  8. paper-bag         手提纸袋 (Turn-top collar, rope holes, gusset creases, bottom fold)
 *
 * Pure ES module (zero DOM dependency): supports manufacturing/inner/outer dimension
 * conversion with board thickness, exact shared-edge CUT/FOLD deduplication, bleed
 * boundary computation, millimeter dimension callouts, vector SVG, and CAD R12 DXF.
 */

const EPS = 1e-3;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function roundMm(v) {
  return Math.round(v * 100) / 100;
}

export const DIELINE_TEMPLATES = [
  {
    id: "mailer-0427",
    label: "翻盖飞机盒",
    category: "折叠纸盒",
    boxType: "mailerBox",
    defaultThickness: 1.5,
    description: "经典 FEFCO 0427 十字展开结构，含双侧折边、锁扣插槽、防尘翼与圆角翻盖插舌。",
  },
  {
    id: "rsc-0201",
    label: "普通平口箱 (RSC)",
    category: "运输纸箱",
    boxType: "foldingCarton",
    defaultThickness: 3.0,
    description: "常规开槽瓦楞纸箱，上下四片对开摇盖结构，适合电商与物流外箱。",
  },
  {
    id: "lid-base",
    label: "天地盖",
    category: "托盘礼盒",
    boxType: "lidBox",
    defaultThickness: 1.5,
    description: "上下分离式盒盖与底托展开图，自动根据纸板厚度为盒盖增加套接间隙。",
  },
  {
    id: "auto-lock-bottom",
    label: "舌插盖自锁底盒",
    category: "折叠纸盒",
    boxType: "foldingCarton",
    defaultThickness: 0.5,
    description: "顶部可复开插舌盖 + 底部互锁承重折底，适合化妆品、食品及中高承重零售盒。",
  },
  {
    id: "tuck-straight",
    label: "直插盒",
    category: "折叠纸盒",
    boxType: "foldingCarton",
    defaultThickness: 0.4,
    description: "经典直插式双插彩盒，上下插舌位于同一侧，结构工整易于展示。",
  },
  {
    id: "tuck-reverse",
    label: "反插盒",
    category: "折叠纸盒",
    boxType: "foldingCarton",
    defaultThickness: 0.4,
    description: "顶盖插舌在正面、底盖插舌在背面的反插结构，拼版印刷更省纸张成本。",
  },
  {
    id: "hang-tab",
    label: "化妆品挂孔盒",
    category: "展示彩盒",
    boxType: "foldingCarton",
    defaultThickness: 0.4,
    description: "顶部带加高挂卡背板与标准欧式飞机挂孔（Euro-Slot），适合货架挂装展示。",
  },
  {
    id: "paper-bag",
    label: "手提纸袋",
    category: "礼品纸袋",
    boxType: "paperBag",
    defaultThickness: 0.35,
    description: "含顶部内折加固边、手提绳孔、侧面中折压痕与折底结构的标准礼品袋。",
  },
];

export function getDielineTemplate(id) {
  return DIELINE_TEMPLATES.find((t) => t.id === id) || DIELINE_TEMPLATES[0];
}

export function defaultTemplateForBoxType(boxType) {
  if (boxType === "mailerBox") return "mailer-0427";
  if (boxType === "lidBox") return "lid-base";
  if (boxType === "paperBag") return "paper-bag";
  return "tuck-straight";
}

/**
 * Computes Manufacturing (制造尺寸), Inner (内尺寸), and Outer (外尺寸)
 * from the active input dimensions + dimMode + boardThickness.
 */
export function computeDimensionTriple({
  dimensions = { length: 300, width: 200, height: 100 },
  dimMode = "mfg",
  boardThickness = 1.5,
  templateId = "tuck-straight",
} = {}) {
  const t = Math.max(0.1, Number(boardThickness) || 1.5);
  const inL = Math.max(20, Number(dimensions.length) || 300);
  const inW = Math.max(20, Number(dimensions.width) || 200);
  const inH = Math.max(20, Number(dimensions.height) || 100);

  // Wall-layer multipliers by template family (e.g., mailer has double-wall sides -> thicker L delta)
  const isMailer = templateId === "mailer-0427";
  const innerDeltaL = isMailer ? t * 4 : t * 1.5;
  const innerDeltaW = isMailer ? t * 1.5 : t * 1.5;
  const innerDeltaH = isMailer ? t * 1.5 : t * 1.5;
  const outerDeltaL = isMailer ? t * 1.0 : t * 1.0;
  const outerDeltaW = isMailer ? t * 1.5 : t * 1.0;
  const outerDeltaH = isMailer ? t * 1.0 : t * 1.5;

  let mfg;
  if (dimMode === "inner") {
    mfg = {
      length: roundMm(inL + innerDeltaL),
      width: roundMm(inW + innerDeltaW),
      height: roundMm(inH + innerDeltaH),
    };
  } else if (dimMode === "outer") {
    mfg = {
      length: roundMm(Math.max(20, inL - outerDeltaL)),
      width: roundMm(Math.max(20, inW - outerDeltaW)),
      height: roundMm(Math.max(20, inH - outerDeltaH)),
    };
  } else {
    mfg = { length: roundMm(inL), width: roundMm(inW), height: roundMm(inH) };
  }

  const inner = {
    length: roundMm(Math.max(10, mfg.length - innerDeltaL)),
    width: roundMm(Math.max(10, mfg.width - innerDeltaW)),
    height: roundMm(Math.max(10, mfg.height - innerDeltaH)),
  };
  const outer = {
    length: roundMm(mfg.length + outerDeltaL),
    width: roundMm(mfg.width + outerDeltaW),
    height: roundMm(mfg.height + outerDeltaH),
  };

  return { mfg, inner, outer, boardThickness: roundMm(t), dimMode };
}

function rectPoly(x, y, w, h) {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

function roundedTuckPoly(x, y, w, h, dir) {
  const r = Math.min(w * 0.08, h * 0.42, 7);
  if (dir === -1) {
    return [
      [x + r, y],
      [x + w - r, y],
      [x + w, y + r],
      [x + w, y + h],
      [x, y + h],
      [x, y + r],
    ];
  }
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h - r],
    [x + w - r, y + h],
    [x + r, y + h],
    [x, y + h - r],
  ];
}

function dustFlapPoly(x, y, w, h, dir) {
  const shoulder = Math.min(w * 0.14, h * 0.32, 8);
  const notch = Math.min(w * 0.04, 2.5);
  if (dir === -1) {
    return [
      [x + shoulder, y],
      [x + w - shoulder, y],
      [x + w - notch, y + h * 0.72],
      [x + w, y + h],
      [x, y + h],
      [x + notch, y + h * 0.72],
    ];
  }
  return [
    [x, y],
    [x + w, y],
    [x + w - notch, y + h * 0.28],
    [x + w - shoulder, y + h],
    [x + shoulder, y + h],
    [x + notch, y + h * 0.28],
  ];
}

function glueTabPoly(x, y, w, h) {
  const chamfer = Math.min(h * 0.12, w * 0.45, 7);
  return [
    [x, y],
    [x + w, y + chamfer],
    [x + w, y + h - chamfer],
    [x, y + h],
  ];
}

function autoLockMajorPoly(x, y, w, h) {
  const stepX = Math.min(w * 0.32, h * 0.65);
  const cutY = h * 0.45;
  return [
    [x, y],
    [x + w, y],
    [x + w, y + cutY],
    [x + w - stepX * 0.4, y + h],
    [x + stepX * 0.4, y + h],
    [x, y + cutY],
  ];
}

function autoLockMinorPoly(x, y, w, h) {
  const inset = Math.min(w * 0.18, h * 0.35, 10);
  return [
    [x, y],
    [x + w, y],
    [x + w - inset, y + h],
    [x + inset, y + h],
  ];
}

function mailerWingPoly(x, y, w, h, side) {
  const bevel = Math.min(w * 0.45, h * 0.16, 12);
  if (side === "left") {
    return [
      [x + bevel, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h - bevel],
      [x, y + bevel],
    ];
  }
  return [
    [x, y],
    [x + w - bevel, y],
    [x + w, y + bevel],
    [x + w, y + h - bevel],
    [x, y + h],
  ];
}

function mailerLidEarPoly(x, y, w, h, side) {
  const r = Math.min(w * 0.35, h * 0.35, 6);
  if (side === "left") {
    return [
      [x + r, y],
      [x + w, y],
      [x + w, y + h],
      [x + r, y + h],
      [x, y + h - r],
      [x, y + r],
    ];
  }
  return [
    [x, y],
    [x + w - r, y],
    [x + w, y + r],
    [x + w, y + h - r],
    [x + w - r, y + h],
    [x, y + h],
  ];
}

function computeCutAndFoldEdges(panels, extraFoldLines = [], extraCutLines = []) {
  const hGroups = new Map();
  const vGroups = new Map();
  const cutLines = [];
  const foldLines = [];

  for (const panel of panels) {
    const pts = panel.polygon;
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      if (Math.hypot(dx, dy) < EPS) continue;

      if (Math.abs(dy) < EPS) {
        const key = roundMm(a[1]);
        if (!hGroups.has(key)) hGroups.set(key, []);
        hGroups.get(key).push([Math.min(a[0], b[0]), Math.max(a[0], b[0])]);
      } else if (Math.abs(dx) < EPS) {
        const key = roundMm(a[0]);
        if (!vGroups.has(key)) vGroups.set(key, []);
        vGroups.get(key).push([Math.min(a[1], b[1]), Math.max(a[1], b[1])]);
      } else {
        cutLines.push({ x1: roundMm(a[0]), y1: roundMm(a[1]), x2: roundMm(b[0]), y2: roundMm(b[1]) });
      }
    }
  }

  function processAxisGroups(groups, isHorizontal) {
    for (const [fixedCoord, intervals] of groups.entries()) {
      const coords = [];
      for (const [s, e] of intervals) coords.push(s, e);
      coords.sort((a, b) => a - b);
      const unique = [];
      for (const c of coords) {
        if (unique.length === 0 || Math.abs(c - unique[unique.length - 1]) > EPS) unique.push(c);
      }

      const atomic = [];
      for (let i = 0; i < unique.length - 1; i += 1) {
        const s = unique[i];
        const e = unique[i + 1];
        if (e - s < EPS) continue;
        const mid = (s + e) / 2;
        let count = 0;
        for (const [is, ie] of intervals) {
          if (mid >= is - EPS && mid <= ie + EPS && ie - is > EPS) count += 1;
        }
        if (count > 0) atomic.push({ s, e, kind: count >= 2 ? "fold" : "cut" });
      }

      const merged = [];
      for (const seg of atomic) {
        const prev = merged[merged.length - 1];
        if (prev && prev.kind === seg.kind && Math.abs(prev.e - seg.s) < EPS) {
          prev.e = seg.e;
        } else {
          merged.push({ ...seg });
        }
      }

      for (const seg of merged) {
        const line = isHorizontal
          ? { x1: roundMm(seg.s), y1: fixedCoord, x2: roundMm(seg.e), y2: fixedCoord }
          : { x1: fixedCoord, y1: roundMm(seg.s), x2: fixedCoord, y2: roundMm(seg.e) };
        if (seg.kind === "fold") foldLines.push(line);
        else cutLines.push(line);
      }
    }
  }

  processAxisGroups(hGroups, true);
  processAxisGroups(vGroups, false);

  for (const extra of extraFoldLines) {
    foldLines.push({ x1: roundMm(extra.x1), y1: roundMm(extra.y1), x2: roundMm(extra.x2), y2: roundMm(extra.y2) });
  }
  for (const extra of extraCutLines) {
    cutLines.push({ x1: roundMm(extra.x1), y1: roundMm(extra.y1), x2: roundMm(extra.x2), y2: roundMm(extra.y2) });
  }

  return { cutLines, foldLines };
}

function annotateArtworkBleedEdges(panels) {
  const artworkPanels = panels.filter((p) => Boolean(p.faceId));
  for (const p of artworkPanels) {
    const sharesSide = (side) => artworkPanels.some((other) => {
      if (other.id === p.id) return false;
      if (side === "top") {
        return Math.abs(other.y + other.height - p.y) < 0.6 && Math.min(p.x + p.width, other.x + other.width) - Math.max(p.x, other.x) > 1;
      }
      if (side === "bottom") {
        return Math.abs(other.y - (p.y + p.height)) < 0.6 && Math.min(p.x + p.width, other.x + other.width) - Math.max(p.x, other.x) > 1;
      }
      if (side === "left") {
        return Math.abs(other.x + other.width - p.x) < 0.6 && Math.min(p.y + p.height, other.y + other.height) - Math.max(p.y, other.y) > 1;
      }
      if (side === "right") {
        return Math.abs(other.x - (p.x + p.width)) < 0.6 && Math.min(p.y + p.height, other.y + other.height) - Math.max(p.y, other.y) > 1;
      }
      return false;
    });
    p.bleedEdges = {
      top: !sharesSide("top"),
      right: !sharesSide("right"),
      bottom: !sharesSide("bottom"),
      left: !sharesSide("left"),
    };
  }
}

export function buildDielineLayout({
  boxType = "foldingCarton",
  templateId,
  dimensions = { length: 300, width: 200, height: 100 },
  dimMode = "mfg",
  boardThickness,
  bleedMm = 3,
  safeMm = 5,
  includeFlaps = true,
} = {}) {
  const resolvedTemplateId = templateId || defaultTemplateForBoxType(boxType);
  const template = getDielineTemplate(resolvedTemplateId);
  const t = Math.max(0.1, Number(boardThickness ?? template.defaultThickness) || 1.5);
  const triple = computeDimensionTriple({ dimensions, dimMode, boardThickness: t, templateId: template.id });

  const L = triple.mfg.length;
  const W = triple.mfg.width;
  const H = triple.mfg.height;
  const bleed = Math.max(0, Number(bleedMm) || 0);
  const safe = Math.max(0, Number(safeMm) || 0);

  const panels = [];
  const extraFoldLines = [];
  const extraCutLines = [];
  const holes = [];
  const cutouts = []; // Closed rectangular or custom slots (e.g., mailer lock slots, Euro hang slot)
  const dimensionLines = [];

  const glueW = clamp(Math.round(Math.min(W * 0.45, 22)), 12, 24);
  const tuckH = clamp(Math.round(Math.min(W * 0.42, 24)), 12, 28);
  const dustH = clamp(Math.round(Math.min(L * 0.35, W * 0.72, 46)), 14, 52);

  if (template.id === "mailer-0427" && includeFlaps) {
    // Authentic FEFCO 0427 Roll-End Front Tuck Mailer (matches the reference screenshot!):
    // Center spine top -> bottom:
    //   [Lid Tuck Flap + Left/Right Tuck Ears]
    //   [Top Lid (L x W) + Left/Right Dust Wings]
    //   [Back Wall (L x H) + Left/Right Back Corner Ears]
    //   [Bottom (L x W)] with Left & Right Double-Wall Side Panels (outer H + roll thickness + inner H + lock tabs) + lock slots
    //   [Front Wall (L x H) + Left/Right Front Dust Tabs]
    //   [Front Roll-In Rim (L x H*0.48)]
    const lidTuckH = clamp(Math.round(H * 0.52), 16, 36);
    const earW = clamp(Math.round(Math.min(H * 0.55, W * 0.2)), 14, 34);
    const wingW = clamp(Math.round(H * 0.68), 16, Math.max(20, H));
    const doubleRollW = roundMm(Math.max(3, t * 2.4));
    const innerSideW = roundMm(Math.max(16, H - t * 1.2));
    const frontDustW = clamp(Math.round(H * 0.72), 18, Math.max(22, H));
    const frontRimH = clamp(Math.round(H * 0.45), 14, 30);

    const cx = 0;
    const yLidTuck = 0;
    const yTop = yLidTuck + lidTuckH;
    const yBack = yTop + W;
    const yBottom = yBack + H;
    const yFront = yBottom + W;
    const yFrontRim = yFront + H;

    // Lid tuck + rounded side lock ears
    panels.push(
      { id: "lid-tuck", faceId: null, role: "tuck", label: "前插舌", x: cx, y: yLidTuck, width: L, height: lidTuckH, polygon: roundedTuckPoly(cx, yLidTuck, L, lidTuckH, -1) },
      { id: "lid-ear-left", faceId: null, role: "tuck", label: "插舌耳", x: cx - earW, y: yLidTuck, width: earW, height: lidTuckH, polygon: mailerLidEarPoly(cx - earW, yLidTuck, earW, lidTuckH, "left") },
      { id: "lid-ear-right", faceId: null, role: "tuck", label: "插舌耳", x: cx + L, y: yLidTuck, width: earW, height: lidTuckH, polygon: mailerLidEarPoly(cx + L, yLidTuck, earW, lidTuckH, "right") },
    );

    // Top lid + side tuck dust wings
    // NOTE: the lid's far edge (tuck side) folds to the FRONT of the closed box, so the top artwork
    // is printed upside-down on the flat sheet relative to the box's upright orientation.
    panels.push(
      { id: "top", faceId: "top", role: "top", label: "顶面（盒盖）", x: cx, y: yTop, width: L, height: W, artworkRotate: 180, polygon: rectPoly(cx, yTop, L, W) },
      { id: "wing-left", faceId: null, role: "dust", label: "侧翼", x: cx - wingW, y: yTop + 4, width: wingW, height: Math.max(12, W - 8), polygon: mailerWingPoly(cx - wingW, yTop + 4, wingW, Math.max(12, W - 8), "left") },
      { id: "wing-right", faceId: null, role: "dust", label: "侧翼", x: cx + L, y: yTop + 4, width: wingW, height: Math.max(12, W - 8), polygon: mailerWingPoly(cx + L, yTop + 4, wingW, Math.max(12, W - 8), "right") },
    );

    // Back wall + corner dust tabs
    const backTabW = Math.min(frontDustW, H);
    panels.push(
      { id: "back", faceId: "back", role: "wall", label: "背面（后墙）", x: cx, y: yBack, width: L, height: H, polygon: rectPoly(cx, yBack, L, H) },
      { id: "back-tab-left", faceId: null, role: "dust", label: "后防尘耳", x: cx - backTabW, y: yBack, width: backTabW, height: H, polygon: rectPoly(cx - backTabW, yBack, backTabW, H) },
      { id: "back-tab-right", faceId: null, role: "dust", label: "后防尘耳", x: cx + L, y: yBack, width: backTabW, height: H, polygon: rectPoly(cx + L, yBack, backTabW, H) },
    );

    // Bottom + double-wall folding side walls. Viewed from the printed (outside) side with the
    // front wall below the bottom panel, the sheet-left wall is the box's RIGHT side and vice versa.
    panels.push(
      { id: "bottom", faceId: "bottom", role: "bottom", label: "底面", x: cx, y: yBottom, width: L, height: W, artworkRotate: 180, polygon: rectPoly(cx, yBottom, L, W) },
      // Sheet-left outer wall = box RIGHT face (artwork rotated -90°), roll bridge, inner folding wall
      { id: "right", faceId: "right", role: "wall", label: "右侧面", x: cx - H, y: yBottom, width: H, height: W, artworkRotate: -90, polygon: rectPoly(cx - H, yBottom, H, W) },
      { id: "left-roll", faceId: null, role: "glue", label: "", x: cx - H - doubleRollW, y: yBottom, width: doubleRollW, height: W, polygon: rectPoly(cx - H - doubleRollW, yBottom, doubleRollW, W) },
      { id: "left-inner", faceId: null, role: "lock", label: "内折墙", x: cx - H - doubleRollW - innerSideW, y: yBottom + 3, width: innerSideW, height: Math.max(12, W - 6), polygon: rectPoly(cx - H - doubleRollW - innerSideW, yBottom + 3, innerSideW, Math.max(12, W - 6)) },
      // Sheet-right outer wall = box LEFT face (artwork rotated +90°), roll bridge, inner folding wall
      { id: "left", faceId: "left", role: "wall", label: "左侧面", x: cx + L, y: yBottom, width: H, height: W, artworkRotate: 90, polygon: rectPoly(cx + L, yBottom, H, W) },
      { id: "right-roll", faceId: null, role: "glue", label: "", x: cx + L + H, y: yBottom, width: doubleRollW, height: W, polygon: rectPoly(cx + L + H, yBottom, doubleRollW, W) },
      { id: "right-inner", faceId: null, role: "lock", label: "内折墙", x: cx + L + H + doubleRollW, y: yBottom + 3, width: innerSideW, height: Math.max(12, W - 6), polygon: rectPoly(cx + L + H + doubleRollW, yBottom + 3, innerSideW, Math.max(12, W - 6)) },
    );

    // 2 pairs of lock-tab slots along bottom/side hinges (exact detail from reference!)
    const slotW = roundMm(Math.max(2.6, t * 1.8));
    const slotH = clamp(Math.round(W * 0.16), 14, 34);
    const slotOffset = clamp(Math.round(W * 0.2), 14, W * 0.28);
    cutouts.push(
      { type: "rect", x: cx, y: yBottom + slotOffset, width: slotW, height: slotH },
      { type: "rect", x: cx, y: yBottom + W - slotOffset - slotH, width: slotW, height: slotH },
      { type: "rect", x: cx + L - slotW, y: yBottom + slotOffset, width: slotW, height: slotH },
      { type: "rect", x: cx + L - slotW, y: yBottom + W - slotOffset - slotH, width: slotW, height: slotH },
    );

    // Front wall + front corner dust tabs + roll-in front rim. The front wall folds up from the
    // bottom with its top edge at the sheet's lower side, so its artwork is printed upside-down.
    panels.push(
      { id: "front", faceId: "front", role: "wall", label: "正面（前墙）", x: cx, y: yFront, width: L, height: H, artworkRotate: 180, polygon: rectPoly(cx, yFront, L, H) },
      { id: "front-tab-left", faceId: null, role: "dust", label: "前防尘耳", x: cx - frontDustW, y: yFront, width: frontDustW, height: H, polygon: rectPoly(cx - frontDustW, yFront, frontDustW, H) },
      { id: "front-tab-right", faceId: null, role: "dust", label: "前防尘耳", x: cx + L, y: yFront, width: frontDustW, height: H, polygon: rectPoly(cx + L, yFront, frontDustW, H) },
      { id: "front-rim", faceId: null, role: "tuck", label: "前内折舌", x: cx, y: yFrontRim, width: L, height: frontRimH, polygon: roundedTuckPoly(cx, yFrontRim, L, frontRimH, 1) },
    );

    dimensionLines.push(
      { id: "dim-L", orientation: "h", x1: cx, y1: yFrontRim + frontRimH + 8, x2: cx + L, y2: yFrontRim + frontRimH + 8, label: `L ${Math.round(L)} mm` },
      { id: "dim-W", orientation: "v", x1: cx + L + H + doubleRollW + innerSideW + 8, y1: yBottom, x2: cx + L + H + doubleRollW + innerSideW + 8, y2: yBottom + W, label: `W ${Math.round(W)} mm` },
      { id: "dim-H", orientation: "v", x1: cx + L + backTabW + 8, y1: yBack, x2: cx + L + backTabW + 8, y2: yBack + H, label: `H ${Math.round(H)} mm` },
    );
  } else if (template.id === "lid-base" && includeFlaps) {
    // Two-piece telescoping Lid & Base Box (天地盖双片展开：上盒盖 + 下底托)
    const clearance = roundMm(t * 2 + 1);
    const lidL = roundMm(L + clearance);
    const lidW = roundMm(W + clearance);
    const lidH = clamp(Math.round(H * 0.42), 18, Math.max(24, H - 6));
    const cornerTab = clamp(Math.round(Math.min(lidH * 0.82, 26)), 12, 28);
    const gapBetween = 22;

    // Top piece: Lid (centered at x = 0)
    const lidX = (L - lidL) / 2;
    const lidY = lidH;
    panels.push(
      { id: "top", faceId: "top", role: "top", label: "顶面（上盒盖）", x: lidX, y: lidY, width: lidL, height: lidW, polygon: rectPoly(lidX, lidY, lidL, lidW) },
      { id: "lid-back", faceId: null, role: "wall", label: "盖后侧边", x: lidX, y: lidY - lidH, width: lidL, height: lidH, polygon: rectPoly(lidX, lidY - lidH, lidL, lidH) },
      { id: "lid-front", faceId: null, role: "wall", label: "盖前侧边", x: lidX, y: lidY + lidW, width: lidL, height: lidH, polygon: rectPoly(lidX, lidY + lidW, lidL, lidH) },
      { id: "lid-left", faceId: null, role: "wall", label: "盖左侧边", x: lidX - lidH, y: lidY, width: lidH, height: lidW, polygon: rectPoly(lidX - lidH, lidY, lidH, lidW) },
      { id: "lid-right", faceId: null, role: "wall", label: "盖右侧边", x: lidX + lidL, y: lidY, width: lidH, height: lidW, polygon: rectPoly(lidX + lidL, lidY, lidH, lidW) },
      // 4 corner glue ears on lid
      { id: "lid-c1", faceId: null, role: "glue", label: "折角", x: lidX - cornerTab, y: lidY - lidH, width: cornerTab, height: lidH, polygon: rectPoly(lidX - cornerTab, lidY - lidH, cornerTab, lidH) },
      { id: "lid-c2", faceId: null, role: "glue", label: "折角", x: lidX + lidL, y: lidY - lidH, width: cornerTab, height: lidH, polygon: rectPoly(lidX + lidL, lidY - lidH, cornerTab, lidH) },
      { id: "lid-c3", faceId: null, role: "glue", label: "折角", x: lidX - cornerTab, y: lidY + lidW, width: cornerTab, height: lidH, polygon: rectPoly(lidX - cornerTab, lidY + lidW, cornerTab, lidH) },
      { id: "lid-c4", faceId: null, role: "glue", label: "折角", x: lidX + lidL, y: lidY + lidW, width: cornerTab, height: lidH, polygon: rectPoly(lidX + lidL, lidY + lidW, cornerTab, lidH) },
    );

    // Bottom piece: Base tray. Same orientation rules as the mailer base: viewed from the printed
    // outside, the front wall hangs below the bottom panel, so bottom/front are printed rotated 180°
    // and the sheet-left wall is the box's RIGHT side.
    const baseY = lidY + lidW + lidH + gapBetween + H;
    const baseTab = clamp(Math.round(Math.min(H * 0.72, 32)), 14, 34);
    panels.push(
      { id: "bottom", faceId: "bottom", role: "bottom", label: "底面（下底托）", x: 0, y: baseY, width: L, height: W, artworkRotate: 180, polygon: rectPoly(0, baseY, L, W) },
      { id: "back", faceId: "back", role: "wall", label: "背面", x: 0, y: baseY - H, width: L, height: H, polygon: rectPoly(0, baseY - H, L, H) },
      { id: "front", faceId: "front", role: "wall", label: "正面", x: 0, y: baseY + W, width: L, height: H, artworkRotate: 180, polygon: rectPoly(0, baseY + W, L, H) },
      { id: "right", faceId: "right", role: "wall", label: "右侧", x: -H, y: baseY, width: H, height: W, artworkRotate: -90, polygon: rectPoly(-H, baseY, H, W) },
      { id: "left", faceId: "left", role: "wall", label: "左侧", x: L, y: baseY, width: H, height: W, artworkRotate: 90, polygon: rectPoly(L, baseY, H, W) },
      { id: "base-c1", faceId: null, role: "glue", label: "粘耳", x: -baseTab, y: baseY - H, width: baseTab, height: H, polygon: rectPoly(-baseTab, baseY - H, baseTab, H) },
      { id: "base-c2", faceId: null, role: "glue", label: "粘耳", x: L, y: baseY - H, width: baseTab, height: H, polygon: rectPoly(L, baseY - H, baseTab, H) },
      { id: "base-c3", faceId: null, role: "glue", label: "粘耳", x: -baseTab, y: baseY + W, width: baseTab, height: H, polygon: rectPoly(-baseTab, baseY + W, baseTab, H) },
      { id: "base-c4", faceId: null, role: "glue", label: "粘耳", x: L, y: baseY + W, width: baseTab, height: H, polygon: rectPoly(L, baseY + W, baseTab, H) },
    );

    dimensionLines.push(
      { id: "dim-lid-L", orientation: "h", x1: lidX, y1: lidY - lidH - 7, x2: lidX + lidL, y2: lidY - lidH - 7, label: `盖 L ${Math.round(lidL)} mm` },
      { id: "dim-base-L", orientation: "h", x1: 0, y1: baseY + W + H + 8, x2: L, y2: baseY + W + H + 8, label: `底 L ${Math.round(L)} mm` },
      { id: "dim-base-W", orientation: "v", x1: L + H + 8, y1: baseY, x2: L + H + 8, y2: baseY + W, label: `W ${Math.round(W)} mm` },
    );
  } else {
    // Tube-strip based templates:
    // tuck-straight, tuck-reverse, rsc-0201, auto-lock-bottom, hang-tab, paper-bag, OR clean 6-face net (includeFlaps=false)
    const frontX = 0;
    const rightX = L;
    const backX = L + W;
    const leftX = 2 * L + W;
    const glueX = 2 * L + 2 * W;
    const bodyY = 0;

    panels.push(
      { id: "front", faceId: "front", role: "wall", label: "正面", x: frontX, y: bodyY, width: L, height: H, polygon: rectPoly(frontX, bodyY, L, H) },
      { id: "right", faceId: "right", role: "wall", label: "右侧", x: rightX, y: bodyY, width: W, height: H, polygon: rectPoly(rightX, bodyY, W, H) },
      { id: "back", faceId: "back", role: "wall", label: "背面", x: backX, y: bodyY, width: L, height: H, polygon: rectPoly(backX, bodyY, L, H) },
      { id: "left", faceId: "left", role: "wall", label: "左侧", x: leftX, y: bodyY, width: W, height: H, polygon: rectPoly(leftX, bodyY, W, H) },
    );

    if (!includeFlaps) {
      panels.push(
        { id: "top", faceId: "top", role: "top", label: "顶面", x: frontX, y: bodyY - W, width: L, height: W, polygon: rectPoly(frontX, bodyY - W, L, W) },
        { id: "bottom", faceId: "bottom", role: "bottom", label: "底面", x: frontX, y: bodyY + H, width: L, height: W, polygon: rectPoly(frontX, bodyY + H, L, W) },
      );
    } else if (template.id === "rsc-0201") {
      // Standard RSC shipping carton: 4 meeting flaps on top + 4 on bottom with slot gaps
      const flapH = roundMm(Math.max(16, W / 2));
      const slotGap = roundMm(Math.max(2, t * 1.4));
      // RSC: the top/bottom faces are formed by TWO major flaps meeting in the middle. The front
      // major flap carries the front half of the face artwork; the back major flap carries the back
      // half rotated 180° (its x-axis runs reversed along the back wall).
      panels.push(
        { id: "glue", faceId: null, role: "glue", label: "糊口", x: glueX, y: bodyY, width: glueW, height: H, polygon: glueTabPoly(glueX, bodyY, glueW, H) },
        { id: "top", faceId: "top", role: "top", label: "顶面（前大摇盖）", x: frontX + slotGap / 2, y: bodyY - flapH, width: L - slotGap, height: flapH, artworkRegion: { v0: 0.5, v1: 1 }, polygon: rectPoly(frontX + slotGap / 2, bodyY - flapH, L - slotGap, flapH) },
        { id: "rsc-top-r", faceId: null, role: "dust", label: "上小摇盖", x: rightX + slotGap / 2, y: bodyY - flapH, width: W - slotGap, height: flapH, polygon: rectPoly(rightX + slotGap / 2, bodyY - flapH, W - slotGap, flapH) },
        { id: "rsc-top-b", faceId: "top", role: "top", label: "顶面（后大摇盖）", x: backX + slotGap / 2, y: bodyY - flapH, width: L - slotGap, height: flapH, artworkRegion: { v0: 0, v1: 0.5 }, artworkRotate: 180, polygon: rectPoly(backX + slotGap / 2, bodyY - flapH, L - slotGap, flapH) },
        { id: "rsc-top-l", faceId: null, role: "dust", label: "上小摇盖", x: leftX + slotGap / 2, y: bodyY - flapH, width: W - slotGap, height: flapH, polygon: rectPoly(leftX + slotGap / 2, bodyY - flapH, W - slotGap, flapH) },
        { id: "bottom", faceId: "bottom", role: "bottom", label: "底面（前大摇盖）", x: frontX + slotGap / 2, y: bodyY + H, width: L - slotGap, height: flapH, artworkRegion: { v0: 0, v1: 0.5 }, polygon: rectPoly(frontX + slotGap / 2, bodyY + H, L - slotGap, flapH) },
        { id: "rsc-bot-r", faceId: null, role: "dust", label: "下小摇盖", x: rightX + slotGap / 2, y: bodyY + H, width: W - slotGap, height: flapH, polygon: rectPoly(rightX + slotGap / 2, bodyY + H, W - slotGap, flapH) },
        { id: "rsc-bot-b", faceId: "bottom", role: "bottom", label: "底面（后大摇盖）", x: backX + slotGap / 2, y: bodyY + H, width: L - slotGap, height: flapH, artworkRegion: { v0: 0.5, v1: 1 }, artworkRotate: 180, polygon: rectPoly(backX + slotGap / 2, bodyY + H, L - slotGap, flapH) },
        { id: "rsc-bot-l", faceId: null, role: "dust", label: "下小摇盖", x: leftX + slotGap / 2, y: bodyY + H, width: W - slotGap, height: flapH, polygon: rectPoly(leftX + slotGap / 2, bodyY + H, W - slotGap, flapH) },
      );
    } else if (template.id === "paper-bag") {
      const turnTopH = clamp(Math.round(Math.min(H * 0.14, 34)), 18, 34);
      const bagBotH = clamp(Math.round(W * 0.65), 18, Math.max(22, W));
      panels.push(
        { id: "glue", faceId: null, role: "glue", label: "糊口", x: glueX, y: bodyY, width: glueW, height: H, polygon: glueTabPoly(glueX, bodyY, glueW, H) },
        { id: "turn-f", faceId: null, role: "turnTop", label: "上折口", x: frontX, y: bodyY - turnTopH, width: L, height: turnTopH, polygon: rectPoly(frontX, bodyY - turnTopH, L, turnTopH) },
        { id: "turn-r", faceId: null, role: "turnTop", label: "上折口", x: rightX, y: bodyY - turnTopH, width: W, height: turnTopH, polygon: rectPoly(rightX, bodyY - turnTopH, W, turnTopH) },
        { id: "turn-b", faceId: null, role: "turnTop", label: "上折口", x: backX, y: bodyY - turnTopH, width: L, height: turnTopH, polygon: rectPoly(backX, bodyY - turnTopH, L, turnTopH) },
        { id: "turn-l", faceId: null, role: "turnTop", label: "上折口", x: leftX, y: bodyY - turnTopH, width: W, height: turnTopH, polygon: rectPoly(leftX, bodyY - turnTopH, W, turnTopH) },
        { id: "bottom", faceId: "bottom", role: "bottom", label: "底面", x: frontX, y: bodyY + H, width: L, height: bagBotH, polygon: rectPoly(frontX, bodyY + H, L, bagBotH) },
        { id: "bag-r", faceId: null, role: "dust", label: "侧底折片", x: rightX, y: bodyY + H, width: W, height: bagBotH, polygon: dustFlapPoly(rightX, bodyY + H, W, bagBotH, 1) },
        { id: "bag-b", faceId: null, role: "bottom", label: "后底折片", x: backX, y: bodyY + H, width: L, height: bagBotH, polygon: rectPoly(backX, bodyY + H, L, bagBotH) },
        { id: "bag-l", faceId: null, role: "dust", label: "侧底折片", x: leftX, y: bodyY + H, width: W, height: bagBotH, polygon: dustFlapPoly(leftX, bodyY + H, W, bagBotH, 1) },
      );
      extraFoldLines.push(
        { x1: rightX + W / 2, y1: bodyY - turnTopH, x2: rightX + W / 2, y2: bodyY + H + bagBotH },
        { x1: leftX + W / 2, y1: bodyY - turnTopH, x2: leftX + W / 2, y2: bodyY + H + bagBotH },
      );
      const holeOffset = Math.min(L * 0.22, 45);
      const holeY = bodyY + Math.min(turnTopH * 0.72, 22);
      holes.push(
        { cx: roundMm(frontX + L / 2 - holeOffset), cy: roundMm(holeY), r: 3 },
        { cx: roundMm(frontX + L / 2 + holeOffset), cy: roundMm(holeY), r: 3 },
        { cx: roundMm(backX + L / 2 - holeOffset), cy: roundMm(holeY), r: 3 },
        { cx: roundMm(backX + L / 2 + holeOffset), cy: roundMm(holeY), r: 3 },
      );
    } else if (template.id === "tuck-reverse") {
      // Reverse Tuck End: Top lid + tuck on FRONT; Bottom lid + tuck on BACK!
      panels.push(
        { id: "glue", faceId: null, role: "glue", label: "糊口", x: glueX, y: bodyY, width: glueW, height: H, polygon: glueTabPoly(glueX, bodyY, glueW, H) },
        { id: "top", faceId: "top", role: "top", label: "顶面", x: frontX, y: bodyY - W, width: L, height: W, polygon: rectPoly(frontX, bodyY - W, L, W) },
        { id: "top-tuck", faceId: null, role: "tuck", label: "顶插舌", x: frontX, y: bodyY - W - tuckH, width: L, height: tuckH, polygon: roundedTuckPoly(frontX, bodyY - W - tuckH, L, tuckH, -1) },
        { id: "top-dust-r", faceId: null, role: "dust", label: "防尘翼", x: rightX, y: bodyY - dustH, width: W, height: dustH, polygon: dustFlapPoly(rightX, bodyY - dustH, W, dustH, -1) },
        { id: "top-dust-l", faceId: null, role: "dust", label: "防尘翼", x: leftX, y: bodyY - dustH, width: W, height: dustH, polygon: dustFlapPoly(leftX, bodyY - dustH, W, dustH, -1) },
        { id: "bottom", faceId: "bottom", role: "bottom", label: "底面（反插）", x: backX, y: bodyY + H, width: L, height: W, artworkRotate: 180, polygon: rectPoly(backX, bodyY + H, L, W) },
        { id: "bot-tuck", faceId: null, role: "tuck", label: "底插舌", x: backX, y: bodyY + H + W, width: L, height: tuckH, polygon: roundedTuckPoly(backX, bodyY + H + W, L, tuckH, 1) },
        { id: "bot-dust-r", faceId: null, role: "dust", label: "防尘翼", x: rightX, y: bodyY + H, width: W, height: dustH, polygon: dustFlapPoly(rightX, bodyY + H, W, dustH, 1) },
        { id: "bot-dust-l", faceId: null, role: "dust", label: "防尘翼", x: leftX, y: bodyY + H, width: W, height: dustH, polygon: dustFlapPoly(leftX, bodyY + H, W, dustH, 1) },
      );
    } else if (template.id === "auto-lock-bottom") {
      // Tuck-Top Auto-Lock Bottom (舌插盖自锁底盒)
      const lockH = clamp(Math.round(W * 0.68), 22, Math.max(28, W));
      panels.push(
        { id: "glue", faceId: null, role: "glue", label: "糊口", x: glueX, y: bodyY, width: glueW, height: H, polygon: glueTabPoly(glueX, bodyY, glueW, H) },
        { id: "top", faceId: "top", role: "top", label: "顶面", x: frontX, y: bodyY - W, width: L, height: W, polygon: rectPoly(frontX, bodyY - W, L, W) },
        { id: "top-tuck", faceId: null, role: "tuck", label: "顶插舌", x: frontX, y: bodyY - W - tuckH, width: L, height: tuckH, polygon: roundedTuckPoly(frontX, bodyY - W - tuckH, L, tuckH, -1) },
        { id: "top-dust-r", faceId: null, role: "dust", label: "防尘翼", x: rightX, y: bodyY - dustH, width: W, height: dustH, polygon: dustFlapPoly(rightX, bodyY - dustH, W, dustH, -1) },
        { id: "top-dust-l", faceId: null, role: "dust", label: "防尘翼", x: leftX, y: bodyY - dustH, width: W, height: dustH, polygon: dustFlapPoly(leftX, bodyY - dustH, W, dustH, -1) },
        { id: "bottom", faceId: "bottom", role: "bottom", label: "底面（自锁主片）", x: frontX, y: bodyY + H, width: L, height: lockH, polygon: autoLockMajorPoly(frontX, bodyY + H, L, lockH) },
        { id: "lock-r", faceId: null, role: "lock", label: "锁底侧片", x: rightX, y: bodyY + H, width: W, height: Math.round(lockH * 0.85), polygon: autoLockMinorPoly(rightX, bodyY + H, W, Math.round(lockH * 0.85)) },
        { id: "lock-b", faceId: null, role: "lock", label: "锁底辅片", x: backX, y: bodyY + H, width: L, height: lockH, polygon: autoLockMajorPoly(backX, bodyY + H, L, lockH) },
        { id: "lock-l", faceId: null, role: "lock", label: "锁底侧片", x: leftX, y: bodyY + H, width: W, height: Math.round(lockH * 0.85), polygon: autoLockMinorPoly(leftX, bodyY + H, W, Math.round(lockH * 0.85)) },
      );
      // 45-degree auto-lock fold creases on side bottom lock flaps
      extraFoldLines.push(
        { x1: rightX, y1: bodyY + H, x2: rightX + Math.min(W, lockH * 0.85), y2: bodyY + H + Math.min(W, lockH * 0.85) },
        { x1: leftX, y1: bodyY + H, x2: leftX + Math.min(W, lockH * 0.85), y2: bodyY + H + Math.min(W, lockH * 0.85) },
      );
    } else {
      // Straight Tuck End (`tuck-straight`) & Cosmetics Hang-Tab (`hang-tab`)
      panels.push(
        { id: "glue", faceId: null, role: "glue", label: "糊口", x: glueX, y: bodyY, width: glueW, height: H, polygon: glueTabPoly(glueX, bodyY, glueW, H) },
        { id: "top", faceId: "top", role: "top", label: "顶面", x: frontX, y: bodyY - W, width: L, height: W, polygon: rectPoly(frontX, bodyY - W, L, W) },
        { id: "top-tuck", faceId: null, role: "tuck", label: "顶插舌", x: frontX, y: bodyY - W - tuckH, width: L, height: tuckH, polygon: roundedTuckPoly(frontX, bodyY - W - tuckH, L, tuckH, -1) },
        { id: "top-dust-r", faceId: null, role: "dust", label: "防尘翼", x: rightX, y: bodyY - dustH, width: W, height: dustH, polygon: dustFlapPoly(rightX, bodyY - dustH, W, dustH, -1) },
        { id: "top-dust-l", faceId: null, role: "dust", label: "防尘翼", x: leftX, y: bodyY - dustH, width: W, height: dustH, polygon: dustFlapPoly(leftX, bodyY - dustH, W, dustH, -1) },
        { id: "bottom", faceId: "bottom", role: "bottom", label: "底面", x: frontX, y: bodyY + H, width: L, height: W, polygon: rectPoly(frontX, bodyY + H, L, W) },
        { id: "bot-tuck", faceId: null, role: "tuck", label: "底插舌", x: frontX, y: bodyY + H + W, width: L, height: tuckH, polygon: roundedTuckPoly(frontX, bodyY + H + W, L, tuckH, 1) },
        { id: "bot-dust-r", faceId: null, role: "dust", label: "防尘翼", x: rightX, y: bodyY + H, width: W, height: dustH, polygon: dustFlapPoly(rightX, bodyY + H, W, dustH, 1) },
        { id: "bot-dust-l", faceId: null, role: "dust", label: "防尘翼", x: leftX, y: bodyY + H, width: W, height: dustH, polygon: dustFlapPoly(leftX, bodyY + H, W, dustH, 1) },
      );

      if (template.id === "hang-tab") {
        // Extended header card on top of BACK panel with standard Euro-slot hang cutout
        const hangH = clamp(Math.round(Math.max(30, W * 0.85)), 28, 46);
        panels.push({
          id: "hang-card",
          faceId: null,
          role: "tuck",
          label: "飞机挂卡",
          x: backX,
          y: bodyY - hangH,
          width: L,
          height: hangH,
          polygon: roundedTuckPoly(backX, bodyY - hangH, L, hangH, -1),
        });
        const slotW = clamp(Math.round(L * 0.36), 24, 34);
        const slotH = 7;
        const slotCx = backX + L / 2;
        const slotCy = bodyY - hangH * 0.55;
        cutouts.push({ type: "euro-slot", cx: roundMm(slotCx), cy: roundMm(slotCy), width: slotW, height: slotH });
      }
    }

    // Standard horizontal/vertical wall dimension annotations
    const wallPanels = panels.filter((p) => p.role === "wall" || p.role === "glue");
    const dimY = roundMm(bodyY + H / 2);
    for (const wp of wallPanels) {
      if (wp.width >= 14) {
        dimensionLines.push({
          id: `dim-w-${wp.id}`,
          orientation: "h",
          x1: roundMm(wp.x + 2),
          y1: dimY,
          x2: roundMm(wp.x + wp.width - 2),
          y2: dimY,
          label: `${Math.round(wp.width)}`,
        });
      }
    }
    dimensionLines.push({
      id: "dim-h-wall",
      orientation: "v",
      x1: roundMm(frontX + Math.min(18, L * 0.18)),
      y1: roundMm(bodyY + 2),
      x2: roundMm(frontX + Math.min(18, L * 0.18)),
      y2: roundMm(bodyY + H - 2),
      label: `H ${Math.round(H)}`,
    });
  }

  annotateArtworkBleedEdges(panels);

  // Compute bounding box & normalize with generous clean engineering margin
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of panels) {
    for (const [px, py] of p.polygon) {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
  }

  const margin = Math.max(22, bleed + 18);
  const shiftX = margin - minX;
  const shiftY = margin - minY;

  for (const p of panels) {
    p.x = roundMm(p.x + shiftX);
    p.y = roundMm(p.y + shiftY);
    p.polygon = p.polygon.map(([px, py]) => [roundMm(px + shiftX), roundMm(py + shiftY)]);
  }
  for (const f of extraFoldLines) {
    f.x1 = roundMm(f.x1 + shiftX);
    f.y1 = roundMm(f.y1 + shiftY);
    f.x2 = roundMm(f.x2 + shiftX);
    f.y2 = roundMm(f.y2 + shiftY);
  }
  for (const c of extraCutLines) {
    c.x1 = roundMm(c.x1 + shiftX);
    c.y1 = roundMm(c.y1 + shiftY);
    c.x2 = roundMm(c.x2 + shiftX);
    c.y2 = roundMm(c.y2 + shiftY);
  }
  for (const h of holes) {
    h.cx = roundMm(h.cx + shiftX);
    h.cy = roundMm(h.cy + shiftY);
  }
  for (const cut of cutouts) {
    if (cut.type === "rect") {
      cut.x = roundMm(cut.x + shiftX);
      cut.y = roundMm(cut.y + shiftY);
    } else if (cut.type === "euro-slot") {
      cut.cx = roundMm(cut.cx + shiftX);
      cut.cy = roundMm(cut.cy + shiftY);
    }
  }
  for (const d of dimensionLines) {
    d.x1 = roundMm(d.x1 + shiftX);
    d.y1 = roundMm(d.y1 + shiftY);
    d.x2 = roundMm(d.x2 + shiftX);
    d.y2 = roundMm(d.y2 + shiftY);
  }

  const contentWidth = roundMm(maxX - minX);
  const contentHeight = roundMm(maxY - minY);
  const sheetWidth = roundMm(contentWidth + margin * 2);
  const sheetHeight = roundMm(contentHeight + margin * 2);

  // Add overall sheet dimension callouts at top & left margin
  dimensionLines.unshift(
    {
      id: "overall-w",
      orientation: "h",
      x1: margin,
      y1: margin - 10,
      x2: roundMm(margin + contentWidth),
      y2: margin - 10,
      label: `${Math.round(contentWidth)} mm`,
    },
    {
      id: "overall-h",
      orientation: "v",
      x1: margin - 10,
      y1: margin,
      x2: margin - 10,
      y2: roundMm(margin + contentHeight),
      label: `${Math.round(contentHeight)} mm`,
    },
  );

  const { cutLines, foldLines } = computeCutAndFoldEdges(panels, extraFoldLines, extraCutLines);

  return {
    boxType: template.boxType,
    templateId: template.id,
    templateLabel: template.label,
    dimensions: triple.mfg,
    dimensionTriple: triple,
    boardThickness: t,
    bleedMm: bleed,
    safeMm: safe,
    includeFlaps,
    margin,
    contentX: margin,
    contentY: margin,
    contentWidth,
    contentHeight,
    sheetWidth,
    sheetHeight,
    panels,
    cutLines,
    foldLines,
    holes,
    cutouts,
    dimensionLines,
  };
}

/** Expands a Euro-slot cutout into polygon points (used by SVG, Canvas, PDF, DXF). */
export const FACE_IDS = ["top", "front", "right", "left", "back", "bottom"];

/** Physical millimetre size of a 3D box face (matches the 3D BoxGeometry face aspect). */
export function getFaceSizeMm(layout, faceId) {
  const { length: L, width: W, height: H } = layout.dimensions;
  if (faceId === "front" || faceId === "back") return { width: L, height: H };
  if (faceId === "left" || faceId === "right") return { width: W, height: H };
  return { width: L, height: W };
}

/**
 * Describes where each 3D face's texture lives on the flat sheet:
 *   faceId -> [{ panel, region: { v0, v1 }, rotate }]
 * `region` is the vertical slice of the face texture (0 = texture top) printed on that panel and
 * `rotate` is the clockwise degrees the texture is turned when printed on the sheet. This is the
 * single source of truth used by both the 2D renderer and the full-sheet auto-split importer.
 */
export function getFaceSlots(layout) {
  const slots = {};
  for (const faceId of FACE_IDS) slots[faceId] = [];
  for (const panel of layout.panels) {
    if (!panel.faceId || !slots[panel.faceId]) continue;
    slots[panel.faceId].push({
      panel,
      region: panel.artworkRegion || { v0: 0, v1: 1 },
      rotate: Number(panel.artworkRotate) || 0,
    });
  }
  return slots;
}

/** Stable signature of everything that affects sheet coordinates (used to validate aligned sheets). */
export function layoutSignature(layout) {
  const d = layout.dimensions;
  return [layout.templateId, d.length, d.width, d.height, layout.boardThickness, layout.includeFlaps ? 1 : 0, layout.bleedMm].join("|");
}

export function euroSlotPolygon(cut) {
  const { cx, cy, width: w, height: h } = cut;
  const hw = w / 2;
  const hh = h / 2;
  const bumpW = Math.min(w * 0.28, 9) / 2;
  const bumpH = hh + 3.2;
  return [
    [cx - hw, cy - hh],
    [cx - bumpW, cy - hh],
    [cx - bumpW * 0.7, cy - bumpH],
    [cx + bumpW * 0.7, cy - bumpH],
    [cx + bumpW, cy - hh],
    [cx + hw, cy - hh],
    [cx + hw, cy + hh],
    [cx - hw, cy + hh],
  ].map(([x, y]) => [roundMm(x), roundMm(y)]);
}

export function generateDielineDxf(layout, { includeBleed = false } = {}) {
  const lines = [];
  const push = (code, val) => lines.push(String(code), String(val));

  push(0, "SECTION");
  push(2, "HEADER");
  push(9, "$ACADVER");
  push(1, "AC1009");
  push(9, "$INSUNITS");
  push(70, 4);
  push(0, "ENDSEC");

  push(0, "SECTION");
  push(2, "TABLES");
  push(0, "TABLE");
  push(2, "LTYPE");
  push(70, 2);
  push(0, "LTYPE");
  push(2, "CONTINUOUS");
  push(70, 0);
  push(3, "Solid line");
  push(72, 65);
  push(73, 0);
  push(40, 0.0);
  push(0, "LTYPE");
  push(2, "DASHED");
  push(70, 0);
  push(3, "Dashed __ __ __");
  push(72, 65);
  push(73, 2);
  push(40, 6.0);
  push(49, 4.0);
  push(49, -2.0);
  push(0, "ENDTAB");

  push(0, "TABLE");
  push(2, "LAYER");
  push(70, includeBleed ? 3 : 2);
  const addLayer = (name, color, ltype) => {
    push(0, "LAYER");
    push(2, name);
    push(70, 0);
    push(62, color);
    push(6, ltype);
  };
  addLayer("CUT", 1, "CONTINUOUS");
  addLayer("FOLD", 3, "DASHED");
  if (includeBleed) addLayer("BLEED", 6, "DASHED");
  push(0, "ENDTAB");
  push(0, "ENDSEC");

  push(0, "SECTION");
  push(2, "ENTITIES");

  const flipY = (y) => roundMm(layout.sheetHeight - y);
  const emitLine = (layer, x1, y1, x2, y2) => {
    push(0, "LINE");
    push(8, layer);
    push(10, roundMm(x1));
    push(20, flipY(y1));
    push(30, 0);
    push(11, roundMm(x2));
    push(21, flipY(y2));
    push(31, 0);
  };
  const emitPoly = (layer, pts) => {
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      emitLine(layer, a[0], a[1], b[0], b[1]);
    }
  };

  for (const seg of layout.cutLines) emitLine("CUT", seg.x1, seg.y1, seg.x2, seg.y2);
  for (const seg of layout.foldLines) emitLine("FOLD", seg.x1, seg.y1, seg.x2, seg.y2);
  for (const hole of layout.holes || []) {
    push(0, "CIRCLE");
    push(8, "CUT");
    push(10, roundMm(hole.cx));
    push(20, flipY(hole.cy));
    push(30, 0);
    push(40, roundMm(hole.r));
  }
  for (const cut of layout.cutouts || []) {
    if (cut.type === "rect") {
      emitPoly("CUT", rectPoly(cut.x, cut.y, cut.width, cut.height));
    } else if (cut.type === "euro-slot") {
      emitPoly("CUT", euroSlotPolygon(cut));
    }
  }
  if (includeBleed && layout.bleedMm > 0) {
    const b = layout.bleedMm;
    for (const p of layout.panels) {
      if (!p.faceId || !p.bleedEdges) continue;
      const x1 = p.x - (p.bleedEdges.left ? b : 0);
      const y1 = p.y - (p.bleedEdges.top ? b : 0);
      const x2 = p.x + p.width + (p.bleedEdges.right ? b : 0);
      const y2 = p.y + p.height + (p.bleedEdges.bottom ? b : 0);
      if (p.bleedEdges.top) emitLine("BLEED", x1, y1, x2, y1);
      if (p.bleedEdges.right) emitLine("BLEED", x2, y1, x2, y2);
      if (p.bleedEdges.bottom) emitLine("BLEED", x2, y2, x1, y2);
      if (p.bleedEdges.left) emitLine("BLEED", x1, y2, x1, y1);
    }
  }

  push(0, "ENDSEC");
  push(0, "EOF");
  return `${lines.join("\r\n")}\r\n`;
}

function escapeXml(text = "") {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildDimensionSvg(dimensionLines) {
  const headLen = 2.6;
  const headHalfW = 1.25;
  const parts = [];
  for (const d of dimensionLines) {
    const dx = d.x2 - d.x1;
    const dy = d.y2 - d.y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    const arrow = (tx, ty, outX, outY) => {
      const bx = tx - outX * headLen;
      const by = ty - outY * headLen;
      return `<polygon points="${roundMm(tx)},${roundMm(ty)} ${roundMm(bx + px * headHalfW)},${roundMm(by + py * headHalfW)} ${roundMm(bx - px * headHalfW)},${roundMm(by - py * headHalfW)}" fill="#2563eb"/>`;
    };
    const mx = roundMm((d.x1 + d.x2) / 2);
    const my = roundMm((d.y1 + d.y2) / 2);
    const bgW = Math.max(11, d.label.length * 2.4 + 3.5);
    parts.push(`<line x1="${d.x1}" y1="${d.y1}" x2="${d.x2}" y2="${d.y2}" stroke="#2563eb" stroke-width="0.3"/>`);
    parts.push(arrow(d.x1, d.y1, -ux, -uy));
    parts.push(arrow(d.x2, d.y2, ux, uy));
    if (d.orientation === "h") {
      parts.push(`<rect x="${roundMm(mx - bgW / 2)}" y="${roundMm(my - 2.6)}" width="${roundMm(bgW)}" height="5.2" rx="1" fill="#ffffff" fill-opacity="0.9"/>`);
      parts.push(`<text x="${mx}" y="${roundMm(my + 1.2)}" text-anchor="middle" font-size="3.6" font-family="Arial, sans-serif" fill="#2563eb">${escapeXml(d.label)}</text>`);
    } else {
      parts.push(`<g transform="rotate(-90 ${mx} ${my})"><rect x="${roundMm(mx - bgW / 2)}" y="${roundMm(my - 2.6)}" width="${roundMm(bgW)}" height="5.2" rx="1" fill="#ffffff" fill-opacity="0.9"/><text x="${mx}" y="${roundMm(my + 1.2)}" text-anchor="middle" font-size="3.6" font-family="Arial, sans-serif" fill="#2563eb">${escapeXml(d.label)}</text></g>`);
    }
  }
  return parts.join("\n    ");
}

export function buildDielineSvgString(layout, {
  artworkDataUrl = "",
  title = "WangWang Packaging Dieline",
  includeBleed = true,
  includeSafe = true,
  includeDimensions = true,
  showLabels = true,
  hasArtworkOnFace = () => false,
} = {}) {
  const { sheetWidth, sheetHeight, bleedMm, safeMm } = layout;

  const artworkMarkup = artworkDataUrl
    ? `<image href="${artworkDataUrl}" x="0" y="0" width="${sheetWidth}" height="${sheetHeight}" preserveAspectRatio="none"/>`
    : "";

  const bleedMarkup = includeBleed && bleedMm > 0
    ? layout.panels
      .filter((p) => p.faceId && p.bleedEdges)
      .map((p) => {
        const bx = roundMm(p.x - (p.bleedEdges.left ? bleedMm : 0));
        const by = roundMm(p.y - (p.bleedEdges.top ? bleedMm : 0));
        const bw = roundMm(p.width + (p.bleedEdges.left ? bleedMm : 0) + (p.bleedEdges.right ? bleedMm : 0));
        const bh = roundMm(p.height + (p.bleedEdges.top ? bleedMm : 0) + (p.bleedEdges.bottom ? bleedMm : 0));
        return `<rect data-zone="bleed" x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="#16a34a" stroke-width="0.32" stroke-dasharray="2.5 1.8"/>`;
      })
      .join("\n    ")
    : "";

  const safeMarkup = includeSafe && safeMm > 0
    ? layout.panels
      .filter((p) => p.faceId && p.width > safeMm * 2 && p.height > safeMm * 2)
      .map((p) => `<rect data-zone="safe" x="${roundMm(p.x + safeMm)}" y="${roundMm(p.y + safeMm)}" width="${roundMm(p.width - safeMm * 2)}" height="${roundMm(p.height - safeMm * 2)}" fill="none" stroke="#0891b2" stroke-width="0.28" stroke-dasharray="2 2"/>`)
      .join("\n    ")
    : "";

  const foldMarkup = layout.foldLines
    .map((f) => `<line data-line="fold" x1="${f.x1}" y1="${f.y1}" x2="${f.x2}" y2="${f.y2}" stroke="#e11d48" stroke-width="0.36" stroke-dasharray="2.5 1.8"/>`)
    .join("\n    ");

  const cutoutMarkup = (layout.cutouts || []).map((cut) => {
    if (cut.type === "rect") {
      return `<rect data-line="cut" x="${cut.x}" y="${cut.y}" width="${cut.width}" height="${cut.height}" fill="#e2e8f0" fill-opacity="0.55" stroke="#2563eb" stroke-width="0.42"/>`;
    }
    const pts = euroSlotPolygon(cut).map(([x, y]) => `${x},${y}`).join(" ");
    return `<polygon data-line="cut" points="${pts}" fill="#ffffff" stroke="#2563eb" stroke-width="0.42"/>`;
  });

  const cutMarkup = [
    ...layout.cutLines.map((c) => `<line data-line="cut" x1="${c.x1}" y1="${c.y1}" x2="${c.x2}" y2="${c.y2}" stroke="#2563eb" stroke-width="0.48" stroke-linecap="round"/>`),
    ...(layout.holes || []).map((h) => `<circle data-line="cut" cx="${h.cx}" cy="${h.cy}" r="${h.r}" fill="#ffffff" stroke="#2563eb" stroke-width="0.42"/>`),
    ...cutoutMarkup,
  ].join("\n    ");

  const labelMarkup = showLabels
    ? layout.panels
      .filter((p) => p.label && (!p.faceId || !hasArtworkOnFace(p.faceId)))
      .map((p) => {
        const cx = roundMm(p.x + p.width / 2);
        const cy = roundMm(p.y + p.height / 2);
        const fontSize = clamp(Math.min(p.width, p.height) * 0.14, 3.2, 7.2);
        return `<text x="${cx}" y="${roundMm(cy + fontSize * 0.35)}" text-anchor="middle" font-size="${roundMm(fontSize)}" font-family="Microsoft YaHei, PingFang SC, Arial, sans-serif" fill="#64748b">${escapeXml(p.label)}</text>`;
      })
      .join("\n    ")
    : "";

  const dimMarkup = includeDimensions ? buildDimensionSvg(layout.dimensionLines) : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${sheetWidth}mm" height="${sheetHeight}mm" viewBox="0 0 ${sheetWidth} ${sheetHeight}">
  <title>${escapeXml(title)}</title>
  <rect width="${sheetWidth}" height="${sheetHeight}" fill="#ffffff"/>
  <g id="artwork">
    ${artworkMarkup}
  </g>
  <g id="bleed-lines">
    ${bleedMarkup}
  </g>
  <g id="safe-zones">
    ${safeMarkup}
  </g>
  <g id="fold-lines">
    ${foldMarkup}
  </g>
  <g id="cut-lines">
    ${cutMarkup}
  </g>
  <g id="labels">
    ${labelMarkup}
  </g>
  <g id="dimensions">
    ${dimMarkup}
  </g>
  <metadata>WangWang Packaging Studio 1:1 print dieline (${escapeXml(layout.templateLabel)}); verify tolerances with print vendor before mass production.</metadata>
</svg>`;
}
