const DOCUMENT_KIND = "wangwang-packaging-project";
const DOCUMENT_VERSION = 2;
const SECRET_KEY = /(api[-_]?key|authorization|access[-_]?token|secret|password)/i;

function withoutSecrets(value) {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !SECRET_KEY.test(key))
    .map(([key, child]) => [key, withoutSecrets(child)]));
}

function assertProject(project) {
  if (!project || typeof project !== "object") throw new Error("无效的项目文档");
  if (!project.dimensions || !project.textures || !project.renderSettings) throw new Error("无效的项目结构");
  const dimensions = [project.dimensions.length, project.dimensions.width, project.dimensions.height];
  if (!dimensions.every((value) => Number.isFinite(Number(value)) && Number(value) > 0)) throw new Error("项目尺寸无效");
}

export function createProjectDocument(project) {
  assertProject(project);
  return {
    kind: DOCUMENT_KIND,
    version: DOCUMENT_VERSION,
    savedAt: new Date().toISOString(),
    project: withoutSecrets(project),
  };
}

export function serializeProject(project) {
  return JSON.stringify(createProjectDocument(project), null, 2);
}

export function parseProjectDocument(raw) {
  let value;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    throw new Error("无效的项目 JSON");
  }
  const project = value?.kind === DOCUMENT_KIND && value?.project ? value.project : value;
  assertProject(project);
  return {
    kind: DOCUMENT_KIND,
    version: DOCUMENT_VERSION,
    savedAt: value?.savedAt || new Date().toISOString(),
    project: withoutSecrets(project),
  };
}

export function createRecoveryRecord(project) {
  return {
    kind: "packaging-studio-recovery",
    version: 1,
    savedAt: new Date().toISOString(),
    document: createProjectDocument(project),
  };
}
