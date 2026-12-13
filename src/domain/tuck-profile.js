import { boundedMm } from "./physical-limits.js";

export const tuckTemplates=["tuck-straight","tuck-reverse","auto-lock-bottom","hang-tab","mailer-0427"];

export function tuckLimit(width,height,mailer=false,thickness=0) {
  const w=boundedMm(width,20,1232,200), h=boundedMm(height,20,1232,100);
  const t=boundedMm(thickness,0,8,0);
  const reach=w-(mailer?2.7:1.65)*t;
  return Math.max(3,Math.floor(100*Math.min(mailer?36:24,h-4*t,reach*.65)+1e-6)/100);
}

// Millimetres, measured from the central hinge towards the insertion tip.
// The mailer needs space for the two plies of its rolled wall and its dust ear.
export function tuckDepth(width, height, mailer = false, thickness = 0, requested = null) {
  width=boundedMm(width,20,1232,200);
  height=boundedMm(height,20,1232,100);
  const nominal = mailer
    ? Math.min(36, Math.max(16, Math.round(height * 0.52)))
    : Math.min(24, Math.max(12, Math.round(width * 0.42)));
  // Leave a top score and the overlapping bottom closure below the tip.
  return boundedMm(requested,3,tuckLimit(width,height,mailer,thickness),nominal);
}

export function tuckProfile(span, depth, thickness, mailer = false) {
  span=boundedMm(span,20,1232,300);
  depth=boundedMm(depth,3,36,12);
  thickness=boundedMm(thickness,0,8,.4);
  const round = value => Math.round(value * 100) / 100;
  const clearance = mailer ? 3 * thickness + 0.5 : Math.max(0.5, 1.5 * thickness);
  const inset = round(Math.min(clearance, span / 4));
  const width = round(span - 2 * inset);
  const shoulder = round(Math.min(Math.max(0.4, thickness * (mailer ? 1.25 : 0.5)), width * 0.08, depth * 0.14));
  const tip = round(Math.min(7, width * 0.08, depth * 0.35));
  return {
    inset, width, shoulder, tip,
    points: [
      [shoulder, 0], [width - shoulder, 0],
      [width, shoulder], [width, depth - tip],
      [width - tip, depth], [tip, depth],
      [0, depth - tip], [0, shoulder],
    ],
  };
}

export function mailerEarWidth(width, height, tongueWidth) {
  return Math.min(34, (tongueWidth - 1) / 2, Math.max(14, Math.round(Math.min(height * 0.55, width * 0.2))));
}

export function mailerRimDepth(height) {
  return Math.min(30, Math.max(14, Math.round(height * 0.45)));
}
