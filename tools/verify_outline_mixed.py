"""Build an embedded-font/photo fixture or inspect the actual exported press ZIP."""
import argparse
import io
import json
import subprocess
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image
from pypdf import PdfReader
from pypdf.generic import ContentStream


def fixture(out, font, chinese=False):
    from reportlab.lib.units import mm
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen.canvas import Canvas
    pdfmetrics.registerFont(TTFont("SourceFont", font))
    page = Canvas(str(out / "mixed-source.pdf"), pagesize=(64*mm, 32*mm), pageCompression=1)
    pixels = np.empty((240, 480, 3), dtype=np.uint8)
    yy, xx = np.indices(pixels.shape[:2])
    pixels[:,:,0] = 45 + xx // 3
    pixels[:,:,1] = 17 + yy // 2
    pixels[:,:,2] = 220 - xx // 4
    page.drawImage(ImageReader(Image.fromarray(pixels)), 3*mm, 2*mm, 24*mm, 12*mm)
    page.setFont("SourceFont", 16)
    page.drawString(2*mm, 21*mm, "云雾春茶  420" if chinese else "NORTH  420")
    page.setFillColorRGB(.05,.3,.75)
    page.setFont("SourceFont", 8)
    page.drawString(30*mm, 6*mm, "明前采摘 7" if chinese else "COLOR 7")
    page.save()


def verify(out):
    folder = out / "press"
    with zipfile.ZipFile(out / "mixed-outlined.zip") as archive:
        assert archive.testzip() is None
        manifest = json.loads(archive.read("job.json"))["outline"]
        assert manifest["status"] == "outlined-production", manifest
        assert manifest["sources"][0]["fonts"], manifest
        archive.extractall(folder)
    main = folder / manifest["productionFile"]
    doc = PdfReader(main)
    page = doc.pages[0]
    stats = {"paths": 0, "text": 0, "font_resources": 0, "images": []}

    def walk(stream, res):
        stats["font_resources"] += len(res.get("/Font", {}))
        for args, op in ContentStream(stream, doc).operations:
            if op in (b"Tj", b"TJ", b"'", b'"'): stats["text"] += 1
            if op in (b"c", b"v", b"y"): stats["paths"] += 1
            if op != b"Do": continue
            obj = res["/XObject"][args[0]].get_object()
            if obj["/Subtype"] == "/Form":
                walk(obj, obj.get("/Resources", res))
            else:
                w,h = int(obj["/Width"]),int(obj["/Height"])
                assert obj["/ColorSpace"] == "/DeviceCMYK"
                samples = np.frombuffer(obj.get_data(), np.uint8).reshape((h,w,4))
                ink = int(samples.sum(axis=2).max())
                assert ink <= 765
                stats["images"].append([w,h,round(ink*100/255,3)])
    walk(page.get_contents(),page["/Resources"])
    assert not stats["font_resources"] and not stats["text"] and stats["paths"] >= 10, stats
    assert any(row[:2] == [480,240] for row in stats["images"]), stats
    assert doc.trailer["/Root"]["/OutputIntents"][0].get_object()["/DestOutputProfile"]["/N"] == 4
    master = folder / "print/artwork-cmyk.pdf"
    boxes = lambda p: [[float(x) for x in getattr(p,k)] for k in ("mediabox","trimbox","bleedbox")]
    assert np.allclose(boxes(page), boxes(PdfReader(master).pages[0]), atol=.001)
    images=[]
    for label,pdf in [("outlined", main),("reference",master)]:
        subprocess.run(["pdftoppm","-r","150","-png","-singlefile",str(pdf),str(out/label)],check=True)
        images.append(np.asarray(Image.open(out/(label+".png")).convert("RGB")).astype(np.int16))
    delta = np.max(abs(images[0]-images[1]),axis=2)
    ink = np.any(images[1] < 242,axis=2)
    assert int(ink.sum()) > 4000
    assert float(delta[ink].mean()) < 9, float(delta[ink].mean())
    # Center of the embedded gradient must survive re-separation, not disappear under a clip.
    photo = (images[1][:,:,0] > 40) & (images[1][:,:,2] > images[1][:,:,0]+14) & (images[1][:,:,1] < 150)
    assert int(photo.sum()) > 500 and np.quantile(delta[photo],.90) < 12
    report = {"status":manifest["status"],"production_file":manifest["productionFile"],"source_fonts":manifest["sources"][0]["fonts"],
              "engine":manifest["sources"][0]["engine"],"outlined_pdf":stats,"ink_mean_RGB_difference":round(float(delta[ink].mean()),3),
              "photo_p90_RGB_difference":float(np.quantile(delta[photo],.90)),"matched_page_boxes":True}
    (out/"mixed-verified.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(report))


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=["fixture","verify"])
    parser.add_argument("output",type=Path)
    parser.add_argument("--font")
    parser.add_argument("--chinese",action="store_true")
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    if args.mode=="fixture": fixture(args.output,args.font,args.chinese)
    else: verify(args.output)
