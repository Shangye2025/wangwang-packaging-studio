const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const run = promisify(execFile);

async function findGhostscript() {
  if (process.resourcesPath) {
    const packaged = path.join(process.resourcesPath, "press-tools", "ghostscript", "bin", "gswin64c.exe");
    if (await fs.access(packaged).then(() => true, () => false)) return packaged;
  }
  const staged = path.join(__dirname, "..", "build", "press-tools", "ghostscript", "bin", "gswin64c.exe");
  if (await fs.access(staged).then(() => true, () => false)) return staged;
  for (const base of [process.env.ProgramW6432, process.env.ProgramFiles].filter(Boolean)) {
    const gs = path.join(base, "gs");
    const versions = (await fs.readdir(gs, { withFileTypes: true }).catch(() => []))
      .filter(entry => entry.isDirectory() && /^gs\d+(?:\.\d+)+$/i.test(entry.name))
      .map(entry => entry.name).sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
    const candidates = [...versions.map(v => path.join(gs, v)), path.join(base, "PDF24", "gs")];
    for (const dir of candidates) {
      const exe = path.join(dir, "bin", "gswin64c.exe");
      if (await fs.access(exe).then(() => true, () => false)) return exe;
    }
  }
  throw new Error("未找到 64 位 Ghostscript。请完整解压含 press-tools 的便携版，或安装 Ghostscript 10 x64 到默认目录，再重新检测。普通四色 PDF 不受影响。");
}

async function inspectEngine() {
  const exe = await findGhostscript();
  let version;
  try {
    const result = await run(exe, ["--version"], { windowsHide: true, timeout: 10000 });
    version = result.stdout.trim();
  } catch {
    throw new Error("无法启动转曲引擎，请完整解压程序并保留 resources/press-tools 中的运行库。");
  }
  if (!/^\d+\.\d+/.test(version) || parseInt(version, 10) < 10) throw new Error("转曲引擎需要 Ghostscript 10 或更高版本。");
  return {exe, version};
}

async function getPressEngineStatus() {
  try {
    const {exe,version} = await inspectEngine();
    return {ok:true, version, bundled:exe.includes(path.sep + "press-tools" + path.sep)};
  } catch (error) {
    return {ok:false, error:error.message};
  }
}

async function outlinePdf(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 8 ||
      !Buffer.from(bytes.subarray(0, 1024)).includes(Buffer.from("%PDF-"))) {
    throw new Error("请选择原始 PDF 文件。");
  }
  const {exe, version} = await inspectEngine();
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "wangwang-outlines-"));
  try {
    await fs.writeFile(path.join(folder, "input.pdf"), bytes);
    const flags = ["-dSAFER", "-dBATCH", "-dNOPAUSE", "-dPDFSTOPONERROR", "-dNoOutputFonts",
      "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.7", "-dAutoRotatePages=/None", "-dMaxInlineImageSize=0",
      "-sColorConversionStrategy=LeaveColorUnchanged", "-dDownsampleColorImages=false",
      "-dDownsampleGrayImages=false", "-dDownsampleMonoImages=false", "-dPassThroughJPEGImages=true",
      "-dPassThroughJPXImages=true", "-dAutoFilterColorImages=false", "-dColorImageFilter=/FlateEncode",
      "-dAutoFilterGrayImages=false", "-dGrayImageFilter=/FlateEncode",
      "-sOutputFile=out.pdf", "-f", "input.pdf"];
    const { stdout, stderr } = await run(exe, flags, { cwd: folder, windowsHide: true, timeout: 240000, maxBuffer: 2 ** 20 })
      .catch(error => { throw new Error(error.killed ? "转曲超时，请简化源 PDF 或分面处理。" : "PDF 转曲失败，请检查文件完整性、字体嵌入和磁盘可用空间。"); });
    const diagnostic = stdout + stderr;
    // Ghostscript 10.04 warns about long ToUnicode CMaps written by ReportLab. This
    // concerns text extraction only. Glyph outlines are taken from the embedded program.
    const warnings = diagnostic.split(/\r?\n/).filter(line => /^\t/.test(line)).map(line => line.trim());
    const harmlessCmap = warnings.length === 1 && warnings[0] === "A CMap has too many code maps.";
    if (/substitut(?:ing|ed)|(?:cannot|can't|could not) find.*font|warning:|\*\*\*\* Error/i.test(diagnostic) ||
        (!harmlessCmap && /repair(?:ing|ed)|warnings were encountered/i.test(diagnostic))) {
      throw new Error("转曲引擎报告字体替代或 PDF 内容异常。请检查字体嵌入并重新输出原稿。");
    }
    return { bytes: new Uint8Array(await fs.readFile(path.join(folder, "out.pdf"))), engine: "Ghostscript " + version.trim() };
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
}

module.exports = { outlinePdf, getPressEngineStatus };
