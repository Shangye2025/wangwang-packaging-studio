import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const documents = ["README.md", "docs/development-history.md"];
const publicMarkdown = execFileSync("git", ["-c", "core.quotepath=false", "ls-files", "--cached", "--others", "--exclude-standard", "*.md"], {
  cwd: root,
  encoding: "utf8",
}).split(/\r?\n/).filter(Boolean);
const allowedPathRoots = ["src/", "electron/", "tools/", "docs/", "reports/", "screenshots/"];
const standaloneFiles = new Set(["package.json", "pnpm-lock.yaml", "vite.config.js", ".gitignore", ".gitattributes", "LICENSE", "CONTRIBUTING.md", "SECURITY.md"]);
const failures = [];

function fail(message) {
  failures.push(message);
}

function exists(relativePath) {
  return fs.existsSync(path.join(root, relativePath));
}

const contents = new Map(documents.map((file) => [file, fs.readFileSync(path.join(root, file), "utf8")]));
const referencedFiles = new Set();
const sourceFiles = new Set();
const testFiles = new Set();
const commits = new Set();
const localLinks = new Set();

for (const document of publicMarkdown) {
  const content = fs.readFileSync(path.join(root, document), "utf8");
  if (/(?<![A-Za-z])[A-Za-z]:[\\/](?![\\/])/.test(content) || /\/(?:Users|home)\//.test(content)) {
    fail(`${document}: contains a local absolute filesystem path`);
  }

  const credentialPatterns = [
    /sk-[A-Za-z0-9_-]{16,}/,
    /gh[opsu]_[A-Za-z0-9]{20,}/,
    /AKIA[A-Z0-9]{16}/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /(?:api[_-]?key|authorization|cookie|password|secret|token)\s*[:=]\s*["'][^"']{12,}["']/i,
  ];
  for (const pattern of credentialPatterns) {
    if (pattern.test(content)) fail(`${document}: contains a credential-like value matching ${pattern}`);
  }
}

for (const [document, content] of contents) {
  for (const match of content.matchAll(/`([^`\r\n]+)`/g)) {
    const candidate = match[1].replace(/\\/g, "/");
    const isRepositoryPath = allowedPathRoots.some((prefix) => candidate.startsWith(prefix)) || standaloneFiles.has(candidate);
    if (!isRepositoryPath) continue;
    referencedFiles.add(candidate);
    if (!exists(candidate)) fail(`${document}: referenced repository path does not exist: ${candidate}`);
    if (candidate.startsWith("src/") || candidate.startsWith("electron/")) sourceFiles.add(candidate);
    if (candidate.startsWith("tools/verify_")) testFiles.add(candidate);
  }

  for (const match of content.matchAll(/`([0-9a-f]{7,40})`/gi)) {
    const hash = match[1];
    if (!/^[0-9a-f]{7,40}$/i.test(hash)) continue;
    try {
      const resolvedHash = execFileSync("git", ["rev-parse", `${hash}^{commit}`], { cwd: root, encoding: "utf8" }).trim();
      commits.add(resolvedHash);
    } catch {
      fail(`${document}: commit cannot be resolved: ${hash}`);
    }
  }

  for (const match of content.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].trim().replace(/^<|>$/g, "");
    if (!target || /^(?:https?:|mailto:|#)/i.test(target)) continue;
    const cleanTarget = decodeURIComponent(target.split("#")[0]);
    const resolved = path.resolve(root, path.dirname(document), cleanTarget);
    const relative = path.relative(root, resolved).replace(/\\/g, "/");
    localLinks.add(`${document} -> ${cleanTarget}`);
    if (relative.startsWith("../") || path.isAbsolute(relative)) {
      fail(`${document}: local link escapes the repository: ${target}`);
    } else if (!fs.existsSync(resolved)) {
      fail(`${document}: local link target does not exist: ${target}`);
    }
  }

  for (const match of content.matchAll(/<(?:img|a)\b[^>]*(?:src|href)="([^"]+)"[^>]*>/gi)) {
    const target = match[1].trim();
    if (!target || /^(?:https?:|mailto:|#)/i.test(target)) continue;
    const cleanTarget = decodeURIComponent(target.split("#")[0]);
    const resolved = path.resolve(root, path.dirname(document), cleanTarget);
    const relative = path.relative(root, resolved).replace(/\\/g, "/");
    localLinks.add(`${document} -> ${cleanTarget}`);
    if (relative.startsWith("../") || path.isAbsolute(relative)) {
      fail(`${document}: local HTML link escapes the repository: ${target}`);
    } else if (!fs.existsSync(resolved)) {
      fail(`${document}: local HTML link target does not exist: ${target}`);
    }
  }
}

const readme = contents.get("README.md");
const requiredBoundaryStatements = ["MVP / 试运行版", "实验性支持", "明确不支持", "当前不能直接暴露到公网"];
for (const statement of requiredBoundaryStatements) {
  if (!readme.includes(statement)) fail(`README.md: missing required capability boundary: ${statement}`);
}

if (failures.length) {
  console.error("FAIL document traceability verification");
  for (const message of failures) console.error(`- ${message}`);
  process.exit(1);
}

console.log("PASS document traceability verification");
console.log(`Public Markdown documents checked for paths and credentials: ${publicMarkdown.length}`);
console.log(`Core traceability documents checked: ${documents.length}`);
console.log(`Resolvable Git commits cited: ${commits.size}`);
console.log(`Existing source files cited: ${sourceFiles.size}`);
console.log(`Existing test files cited: ${testFiles.size}`);
console.log(`Existing repository paths cited: ${referencedFiles.size}`);
console.log(`Valid local Markdown links and images: ${localLinks.size}`);
console.log("Local absolute paths: 0");
console.log("Credential-like values: 0");
