export const MAX_ORDINARY_VERSIONS = 50;
export const TRASH_RETENTION_DAYS = 30;

const FACE_IDS = ["top", "front", "right", "left", "back", "bottom"];
const SENSITIVE_KEY = /api[-_]?key|access[-_]?key|access[-_]?token|refresh[-_]?token|authorization|password|secret|bearer|token/i;
const BEARER_CREDENTIAL = /^Bearer\s+\S+/i;

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cloneValue(child)]));
}

function readInjected(value) {
  return typeof value === "function" ? value() : value;
}

function isValidId(value) {
  return (typeof value === "string" && value.trim().length > 0)
    || (typeof value === "number" && Number.isFinite(value));
}

function generatedId(prefix) {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function resolveId(options, fallback, prefix) {
  const explicit = readInjected(options.id);
  if (isValidId(explicit)) return explicit;
  const factory = options.idFactory || options.createId;
  const generated = readInjected(factory);
  if (isValidId(generated)) return generated;
  if (isValidId(fallback)) return fallback;
  return generatedId(prefix);
}

function toTimestamp(value) {
  const resolved = readInjected(value);
  if (resolved instanceof Date) return Number.isNaN(resolved.getTime()) ? null : resolved.toISOString();
  if (typeof resolved === "number") return Number.isFinite(resolved) && !Number.isNaN(new Date(resolved).getTime())
    ? new Date(resolved).toISOString()
    : null;
  if (typeof resolved === "string" && !Number.isNaN(Date.parse(resolved))) return resolved;
  return null;
}

function nowTimestamp(now) {
  return toTimestamp(now) || new Date().toISOString();
}

function firstTimestamp(now, ...values) {
  for (const value of values) {
    const timestamp = toTimestamp(value);
    if (timestamp) return timestamp;
  }
  return nowTimestamp(now);
}

function countAssigned(layers) {
  return Object.values(layers || {}).filter((layer) => layer != null).length;
}

function dimensionsOf(project) {
  return cloneValue(project?.dimensions || {});
}

function normalizedSummary(summary) {
  if (summary == null) return [];
  return Array.isArray(summary) ? cloneValue(summary) : [String(summary)];
}

export function createLibraryMetadata(project, options = {}) {
  const source = project || {};
  const now = options.now;
  const updatedAt = firstTimestamp(now, options.updatedAt, source.updatedAt);
  return {
    id: resolveId(options, source.id, "project"),
    name: source.name ?? "",
    boxType: source.boxType ?? "",
    dimensions: dimensionsOf(source),
    createdAt: firstTimestamp(now, options.createdAt, source.createdAt),
    updatedAt,
    lastSavedAt: firstTimestamp(now, options.lastSavedAt, source.lastSavedAt, updatedAt),
    printCount: countAssigned(source.textures),
    craftCount: countAssigned(source.craftLayers),
    sizeBytes: options.sizeBytes ?? source.sizeBytes ?? 0,
    thumbnailPath: options.thumbnailPath ?? source.thumbnailPath ?? null,
    trashedAt: toTimestamp(options.trashedAt ?? source.trashedAt),
  };
}

export function createVersionMetadata(project, options = {}) {
  const source = project || {};
  const summary = options.summary ?? (options.before ? summarizeProjectChanges(options.before, source) : []);
  return {
    id: resolveId(options, null, "version"),
    projectId: options.projectId ?? source.id ?? null,
    createdAt: firstTimestamp(options.now, options.createdAt),
    source: options.source ?? "manual",
    name: options.name ?? source.name ?? "",
    note: options.note ?? "",
    pinned: Boolean(options.pinned),
    summary: normalizedSummary(summary),
    printCount: countAssigned(source.textures),
    craftCount: countAssigned(source.craftLayers),
    dimensions: dimensionsOf(source),
    boxType: source.boxType ?? "",
  };
}

function valuesEqual(left, right) {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length || leftKeys.some((key, index) => key !== rightKeys[index])) return false;
  return leftKeys.every((key) => valuesEqual(left[key], right[key]));
}

function formatDimensions(dimensions) {
  return `${dimensions?.length ?? ""} × ${dimensions?.width ?? ""} × ${dimensions?.height ?? ""} mm`;
}

function changedFaces(beforeLayers, afterLayers) {
  const extraFaces = new Set([...Object.keys(beforeLayers || {}), ...Object.keys(afterLayers || {})]
    .filter((face) => !FACE_IDS.includes(face)));
  return [...FACE_IDS, ...[...extraFaces].sort()].filter((face) => {
    const before = beforeLayers?.[face] ?? null;
    const after = afterLayers?.[face] ?? null;
    return !valuesEqual(before, after);
  });
}

export function summarizeProjectChanges(before = {}, after = {}) {
  const changes = [];
  if (!valuesEqual(before.name, after.name)) changes.push(`项目名称由「${before.name ?? ""}」改为「${after.name ?? ""}」`);
  if (!valuesEqual(before.boxType, after.boxType)) changes.push(`盒型由 ${before.boxType ?? ""} 改为 ${after.boxType ?? ""}`);
  if (!valuesEqual(before.dimensions || {}, after.dimensions || {})) {
    changes.push(`尺寸由 ${formatDimensions(before.dimensions)} 改为 ${formatDimensions(after.dimensions)}`);
  }
  changedFaces(before.textures, after.textures).forEach((face) => changes.push(`印刷面 ${face} 已更换`));
  changedFaces(before.craftLayers, after.craftLayers).forEach((face) => changes.push(`工艺面 ${face} 已更换`));
  return changes;
}

function timestampMilliseconds(value) {
  const resolved = readInjected(value);
  if (resolved instanceof Date) return resolved.getTime();
  if (typeof resolved === "number") return Number.isFinite(resolved) ? resolved : Number.NEGATIVE_INFINITY;
  if (typeof resolved === "string") {
    const parsed = Date.parse(resolved);
    return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
  }
  return Number.NEGATIVE_INFINITY;
}

export function applyVersionRetention(versions, limit = MAX_ORDINARY_VERSIONS) {
  const ordinaryLimit = Number.isFinite(Number(limit))
    ? Math.min(MAX_ORDINARY_VERSIONS, Math.max(0, Math.floor(Number(limit))))
    : MAX_ORDINARY_VERSIONS;
  const indexed = (Array.isArray(versions) ? versions : []).map((version, index) => ({ version, index }));
  indexed.sort((left, right) => timestampMilliseconds(right.version?.createdAt) - timestampMilliseconds(left.version?.createdAt) || left.index - right.index);
  let ordinaryCount = 0;
  return indexed
    .filter(({ version }) => version?.pinned || ordinaryCount++ < ordinaryLimit)
    .map(({ version }) => version);
}

export function isTrashExpired(record, now = Date.now()) {
  const trashedAt = timestampMilliseconds(record?.trashedAt);
  const currentTime = timestampMilliseconds(now);
  if (!Number.isFinite(trashedAt) || !Number.isFinite(currentTime)) return false;
  return currentTime - trashedAt >= TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
}

function sanitizeValue(value) {
  if (typeof value === "string" && BEARER_CREDENTIAL.test(value)) return undefined;
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key, child]) => !SENSITIVE_KEY.test(key) && !(typeof child === "string" && BEARER_CREDENTIAL.test(child)))
    .map(([key, child]) => [key, sanitizeValue(child)]));
}

export function sanitizeLibraryRecord(value) {
  return sanitizeValue(value);
}
