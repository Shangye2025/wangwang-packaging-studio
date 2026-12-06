"""Verify the 484 mm UI export from its press-ready files, independently of the JS renderer."""
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import zipfile

import numpy as np
from PIL import Image, ImageCms
from pypdf import PdfReader
from verify_press_plate_files import ICC_SHA, check_boxes, check_pdf_images, dxf_entities, segments

directory = Path(sys.argv[1])
layout = json.loads((directory / "mailer-0427-layout.json").read_text(encoding="utf8"))
frame = [layout["contentWidth"] + 6, layout["contentHeight"] + 6]
origin = [layout["contentX"] - 3, layout["contentY"] - 3]
front = next(p for p in layout["panels"] if p["id"] == "front")
package = directory / "mailer-0427-press.zip"
with zipfile.ZipFile(package) as z:
    assert z.testzip() is None
    job = json.loads(z.read("job.json"))
    assert job["dimensionsMm"] == {"length": 484, "width": 354, "height": 99}
    assert job["sourceDpi"]["front"] >= 300
    # This intentionally generated test sheet is 122 MP. Permit this fixture only.
    Image.MAX_IMAGE_PIXELS = 160_000_000
    ink = Image.open(io.BytesIO(z.read("print/artwork-cmyk.tif")))
    assert ink.mode == "CMYK" and ink.tag_v2[259] == 8 and ink.tag_v2[317] == 2
    assert ink.tag_v2[262] == 5 and ink.tag_v2[332] == 1
    icc = ink.info["icc_profile"]
    assert hashlib.sha256(icc).hexdigest() == ICC_SHA
    dpi = [float(ink.tag_v2[i]) for i in [282, 283]]
    assert min(dpi) >= 300 and np.allclose([25.4 * n / d for n, d in zip(ink.size, dpi)], frame, atol=.0001, rtol=0)
    clean = z.read("print/artwork-cmyk.pdf")
    pdf = PdfReader(io.BytesIO(clean))
    check_boxes(pdf.pages[0], *frame, 3, 0)
    tile_dpi = check_pdf_images(pdf, ink, *frame, 0)
    del pdf
    marked = PdfReader(io.BytesIO(z.read("print/artwork-cmyk-marked.pdf")))
    check_boxes(marked.pages[0], *frame, 3, 10)
    die = PdfReader(io.BytesIO(z.read("die/cut-crease.pdf")))
    assert segments(die.pages[0]) == dxf_entities(z.read("die/cut-crease.dxf"))
    total_ink = 0
    k_only = 0
    for y in range(0, ink.height, 120):
        strip = np.asarray(ink.crop((0, y, ink.width, min(y + 120, ink.height))))
        total_ink = max(total_ink, int(strip.sum(axis=2, dtype=np.uint16).max()))
        k_only += int(((strip[:, :, 3] == 255) & (strip[:, :, :3] == 0).all(axis=2)).sum())
    assert total_ink <= 765 and k_only > 1_000
    def coords(u,v,size):
        # On a face-up mailer blank the front wall is rotated through 180°.
        return tuple(int(round(n * ((front[d] - off) + (1-f) * front[span]) / mm))
                     for n, d, off, f, span, mm in zip(size, ("x","y"), origin, (u,v), ("width","height"), frame))
    line_k=ink.getpixel(coords(.5,.71,ink.size))
    assert line_k == (0,0,0,255), line_k
    source = Image.open(directory/"source-front.png").convert("RGB")
    # Independently count the interior K-only pixels of the source label, not just the thick K line.
    glyph_matches = 0
    for y in range(int(source.height*.30), int(source.height*.56), 11):
        for x in range(int(source.width*.25), int(source.width*.70), 11):
            if source.getpixel((x,y)) != (0,0,0): continue
            if ink.getpixel(coords(x/source.width,y/source.height,ink.size)) == (0,0,0,255): glyph_matches += 1
    assert glyph_matches > 200, glyph_matches
    icc_path=Path(__file__).resolve().parents[1]/"src/assets/ISOcoated_v2_300_bas.icc"
    clean_path=directory/"large-pdf-verification.pdf"
    clean_path.write_bytes(clean)
    try:
        subprocess.run([os.environ.get("PDFTOPPM","pdftoppm"),"-r","40","-singlefile","-png","-defaultcmykprofile",
                        str(icc_path),str(clean_path),str(directory/"rendered-pdf")],check=True)
    finally:
        clean_path.unlink()
    preview=Image.open(directory/"rendered-pdf.png").convert("RGB")
    soft=ImageCms.profileToProfile(ink.resize(preview.size,Image.Resampling.BOX),ImageCms.getOpenProfile(io.BytesIO(icc)),
                                  ImageCms.createProfile("sRGB"),renderingIntent=1,outputMode="RGB",flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)
    soft.save(directory/"rendered-tiff.png")
    diff=np.abs(np.asarray(preview,dtype=np.int16)-np.asarray(soft,dtype=np.int16)).max(axis=2)
    p95=float(np.percentile(diff,95)); assert p95 <= 15,p95
    colors=[list(preview.getpixel(coords(u,v,preview.size))) for u,v in [(.1,.15),(.9,.15),(.9,.85),(.1,.85)]]
    white, cyan, magenta, yellow=colors
    assert min(white)>235 and cyan[0]+30<cyan[1] and magenta[1]+30<magenta[0] and yellow[2]+30<yellow[0], colors
    report={"template":job["template"],"mfgMm":job["dimensionsMm"],"PDF_MediaBox_mm":frame,
            "PDF_TrimBox_mm":[n-6 for n in frame],"TIFF_pixels":ink.size,"TIFF_dpi":dpi,
            "ink_source_dpi":job["sourceDpi"],"ImageXObject_count":tile_dpi[0],
            "PDF_image_dpi":tile_dpi,"CMYK_ICC_sha256":ICC_SHA,"tiffCompression":8,"totalInkMaximumPercent":100*total_ink/255,
            "exact_K100_pixels":k_only,"label_samples_at_K100":glyph_matches,"black_rule_CMYK":line_k,
            "four_corner_rendered_RGB":colors,"render_delta_p95":p95,"bundle_sha256":hashlib.sha256(package.read_bytes()).hexdigest()}
    (directory/"large-file-validation.json").write_text(json.dumps(report,indent=2),encoding="utf8")
    print(json.dumps(report))
