// Millimetres, measured from the central hinge towards the insertion tip.
// The mailer needs space for the two plies of its rolled wall and its dust ear.
export function tuckDepth(width, height, mailer = false, thickness = 0) {
  const nominal = mailer
    ? Math.min(36, Math.max(16, Math.round(height * 0.52)))
    : Math.min(24, Math.max(12, Math.round(width * 0.42)));
  // Leave a top score and the overlapping bottom closure below the tip.
  return Math.round(Math.min(nominal, Math.max(3, height - 4 * thickness)) * 100) / 100;
}

export function tuckProfile(span, depth, thickness, mailer = false) {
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
