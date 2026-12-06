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
  throw new Error("此电脑未找到 64 位 Ghostscript。请安装官方 Ghostscript 10 或 PDF24 Creator，重新导出带字 PDF。已经转曲的交付文件可直接打开。");
}

async function outlinePdf(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 8 ||
      !Buffer.from(bytes.subarray(0, 1024)).includes(Buffer.from("%PDF-"))) {
    throw new Error("请选择原始 PDF 文件。");
  }
  const exe = await findGhostscript();
  const { stdout: version } = await run(exe, ["--version"], { windowsHide: true, timeout: 10000 });
  if (parseInt(version, 10) < 10) throw new Error("转曲引擎需要 Ghostscript 10 或更高版本。");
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
    const { stdout, stderr } = await run(exe, flags, { cwd: folder, windowsHide: true, timeout: 240000, maxBuffer: 2 ** 20 });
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

module.exports = { outlinePdf };
