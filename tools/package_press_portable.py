"""Package a verified unpacked Electron build and its corresponding application source."""
import argparse
import io
import zipfile
from pathlib import Path


def package(build, destination):
    repo = Path(__file__).resolve().parents[1]
    required = ["汪汪队包装生成.exe", "resources/app.asar", "作者与许可.txt",
        "resources/press-tools/ghostscript/bin/gswin64c.exe", "resources/press-tools/ghostscript/bin/vcruntime140.dll",
        "resources/press-tools/ghostscript/doc/COPYING", "resources/press-tools/ghostscript/ghostscript-10.08.0.tar.gz"]
    for member in required:
        if not (build/member).is_file(): raise ValueError("Missing required file " + member)
    if (build/"data").exists(): raise ValueError("Package from an unused build directory")
    source = io.BytesIO()
    with zipfile.ZipFile(source, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        roots = ["src", "public", "electron", "tools", "docs", "build/icon.ico", "build/wangwang-icon-source.png",
                 "index.html", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "vite.config.js", ".gitignore",
                 "README.md", "LICENSE", "CONTRIBUTING.md", "SECURITY.md"]
        for name in roots:
            item = repo/name
            for file in sorted(item.rglob("*")) if item.is_dir() else [item]:
                if file.is_file() and "__pycache__" not in file.parts:
                    archive.write(file, file.relative_to(repo))
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED, compresslevel=5) as archive:
        for file in sorted(build.rglob("*")):
            if file.is_file(): archive.write(file,file.relative_to(build))
        archive.writestr("portable.mode","1\n")
        archive.writestr("source/packaging-studio-source.zip", source.getvalue(), compress_type=zipfile.ZIP_STORED)
        for file in sorted((repo/"public/press").glob("*LICENSE*")):
            archive.write(file,"licenses/"+file.name)
    with zipfile.ZipFile(destination) as archive:
        corrupt = archive.testzip()
        if corrupt: raise ValueError("CRC failed for " + corrupt)
    print(destination, destination.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("build",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    package(args.build,args.output)
