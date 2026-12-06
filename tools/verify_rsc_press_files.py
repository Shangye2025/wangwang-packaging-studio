"""Independently read the 600 x 450 x 450 mm, 200 DPI RSC fixture from the UI."""
import hashlib
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms
from pypdf import PdfReader
from verify_press_plate_files import ICC_SHA, check_boxes, check_pdf_images, dxf_entities, marks, segments

out = Path(sys.argv[1])
archive = out / "rsc-0201-press.zip"
layout = json.loads((out / "rsc-0201-layout.json").read_bytes())
assert layout["dimensions"] == {"length": 600, "width": 450, "height": 450}
assert layout["bleedMm"] == 5 and layout["boardThickness"] == 3
frame = (layout["contentWidth"] + 10, layout["contentHeight"] + 10)
assert frame == (2132, 910)
Image.MAX_IMAGE_PIXELS = 130_000_000
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    job = json.loads(z.read("job.json"))
    assert job["template"] == "rsc-0201" and job["rasterDpiMinimum"] == 200
    assert job["dimensionsMm"] == layout["dimensions"] and job["sourceDpi"]["front"] >= 200
    assert "200 DPI" in z.read("README.txt").decode("utf8")
    ink = Image.open(io.BytesIO(z.read("print/artwork-cmyk.tif")))
    assert ink.mode == "CMYK" and ink.tag_v2[262] == 5 and ink.tag_v2[332] == 1
    assert ink.tag_v2[296] == 2 and ink.tag_v2[277] == 4
    assert hashlib.sha256(ink.info["icc_profile"]).hexdigest() == ICC_SHA
    dpi = [float(ink.tag_v2[key]) for key in (282, 283)]
    raster = job["raster"]
    assert ink.size == (raster["widthPx"], raster["heightPx"])
    assert np.allclose(dpi, [raster["dpiX"], raster["dpiY"]], atol=.00001, rtol=0)
    assert min(dpi) >= 200 and np.allclose([25.4 * n / d for n, d in zip(ink.size, dpi)], frame, atol=.0001, rtol=0)
    files = {}
    for name, slug in [("print/artwork-cmyk.pdf", 0), ("print/artwork-cmyk-marked.pdf", 10), ("proof/overlay.pdf", 0)]:
        data = z.read(name)
        doc = PdfReader(io.BytesIO(data))
        check_boxes(doc.pages[0], *frame, 5, slug)
        count, density = check_pdf_images(doc, ink, *frame, slug, minimum_dpi=200)
        files[name] = {"CMYK_tiles": count, "min_effective_dpi_xy": density, "bytes": len(data)}
        if slug:
            files[name]["marks"] = marks(doc.pages[0], *frame, 5, slug)
    die = PdfReader(io.BytesIO(z.read("die/cut-crease.pdf")))
    assert segments(die.pages[0]) == dxf_entities(z.read("die/cut-crease.dxf"))
    maximum_ink = 0
    for y in range(0, ink.height, 100):
        rows = np.asarray(ink.crop((0, y, ink.width, min(y + 100, ink.height))))
        maximum_ink = max(maximum_ink, int(rows.sum(axis=2, dtype=np.uint16).max()))
    assert 0 < maximum_ink <= 765
    proof = out / "rsc-press.pdf"
    proof.write_bytes(z.read("print/artwork-cmyk.pdf"))
    icc = Path(__file__).resolve().parents[1] / "src/assets/ISOcoated_v2_300_bas.icc"
    subprocess.run(["pdftoppm", "-r", "30", "-png", "-singlefile", "-defaultcmykprofile", str(icc), str(proof), str(out/"rendered-pdf")], check=True)
    rgb = Image.open(out / "rendered-pdf.png").convert("RGB")
    soft = ImageCms.profileToProfile(ink.resize(rgb.size, Image.Resampling.BOX), ImageCms.getOpenProfile(str(icc)),
                                    ImageCms.createProfile("sRGB"), renderingIntent=1, outputMode="RGB", flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)
    soft.save(out / "rendered-tiff.png")
    delta = np.abs(np.asarray(rgb, dtype=np.int16) - np.asarray(soft, dtype=np.int16)).max(axis=2)
    error = float(np.percentile(delta, 95))
    assert error < 16 and np.ptp(np.asarray(rgb)) > 220
    report = {"template": job["template"], "package_sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
              "trim_mm": [n - 10 for n in frame], "media_and_bleed_mm": frame, "marked_media_mm": [n + 20 for n in frame],
              "TIFF_pixels": ink.size, "TIFF_dpi_xy": dpi, "TIFF_bytes": z.getinfo("print/artwork-cmyk.tif").file_size,
              "PDF": files, "source_dpi": job["sourceDpi"], "max_TAC_percent": 100*maximum_ink/255, "ICC_SHA256": ICC_SHA,
              "rendered_PDF_TIFF_max_channel_delta_p95": error}
    if (out / "source-sheet.pdf").is_file():
        original = PdfReader(out / "source-sheet.pdf").pages[0]
        photo = next(obj.get_object() for obj in original["/Resources"]["/XObject"].get_object().values())
        assert np.allclose([float(original.mediabox.width)*25.4/72, float(original.mediabox.height)*25.4/72],
                           (2122, 900), atol=.0001, rtol=0)
        assert photo["/Width"] > 16384
        assert min(job["sourceDpi"].values()) >= 200 and len(job["sourceDpi"]) == 7
        # Three asymmetric color patches on the actual cut blank, after placement, split and separation.
        samples = [rgb.getpixel((int(rgb.width*(5+2122*x)/2132), int(rgb.height*(5+900*y)/910)))
                   for x,y in [(.12,.45), (.34,.38), (.68,.60)]]
        orange, black, cyan = samples
        assert orange[0] > orange[1] + 45 and orange[1] > orange[2] + 45 and max(black) < 80 and cyan[2] > cyan[0] + 80, samples
        report["original_sheet_pixels"] = [photo["/Width"], photo["/Height"]]
        report["registered_printed_RGB_samples"] = samples
    (out / "rsc-file-validation.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    print(json.dumps(report))
