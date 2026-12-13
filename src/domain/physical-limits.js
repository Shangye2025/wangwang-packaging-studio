// All lengths are in millimetres. User-entered dimensions and derived
// manufacturing dimensions have distinct limits because of board allowances.
export function boundedMm(value,min,max,fallback) {
  const n=value==null || value==="" ? NaN : Number(value);
  return Math.round(Math.min(max,Math.max(min,Number.isFinite(n)?n:fallback))*100)/100;
}
export function dimensionsMm(dimensions={},manufacturing=false) {
  return Object.fromEntries(["length","width","height"].map((key,i)=>
    [key,boundedMm(dimensions?.[key],20,manufacturing?1232:1200,[300,200,100][i])]));
}

export function maximumBoard(dimensions,dimMode="mfg") {
  const min=Math.min(...Object.values(dimensionsMm(dimensions)));
  // Matches the hinge model, including up to 1.5 plies of outer allowance.
  return Math.min(8,Math.floor(Math.max(20,dimMode==="outer"?min/1.12:min)*8+1e-8)/100);
}

export function normalizedPrintSettings(input={}) {
  const settings=input || {};
  return {...settings,bleedMm:boundedMm(settings.bleedMm,3,20,3),
    // Preserve zero from legacy projects and require explicit correction at
    // production time. Otherwise a user could mistake an old zero for 5 mm.
    safeMm:boundedMm(settings.safeMm,0,30,5),unit:settings.unit==="in"?"in":"mm",
    lockRatio:Boolean(settings.lockRatio),pressDpi:Number(settings.pressDpi)===200?200:300,
    tuckMm:settings.tuckMm==null?null:boundedMm(settings.tuckMm,3,36,12)};
}
