"""Prepare an embedded, redistributable Vera font fixture, or verify the actual exported sheets.

python tools/verify_outline_files.py fixtures <directory>
node tools/verify_outline_delivery.mjs <directory>
python tools/verify_outline_files.py verify <directory>
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import numpy as np
from PIL import Image
from pypdf import PdfReader
from pypdf.generic import ContentStream


def fixtures(directory):
    import reportlab
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen.canvas import Canvas
    pdfmetrics.registerFont(TTFont("VeraEmbedded", str(Path(reportlab.__file__).parent/"fonts"/"Vera.ttf")))
    for name in ["color-lettering", "unembedded", "with-bitmap","transparent"]:
        dst = Canvas(str(directory/(name+".pdf")), pagesize=(100*mm,60*mm))
        dst.setFont("Helvetica" if name=="unembedded" else "VeraEmbedded", 24)
        if name=="transparent": dst.setFillAlpha(.42)
        dst.setFillColorRGB(.8,.3,.14)
        dst.drawString(9*mm,36*mm,"Orange 235")
        dst.setFillColorCMYK(0,0,0,1)
        dst.setFont("Helvetica" if name=="unembedded" else "VeraEmbedded", 7)
        dst.drawString(12*mm,22*mm,"Black only: small type 123456")
        dst.setStrokeColorCMYK(0,0,0,1)
        dst.line(13*mm,18*mm,83*mm,18*mm)
        dst.setFillColorRGB(.8,.3,.14)
        dst.rect(11*mm,7*mm,12*mm,6*mm,fill=1,stroke=0)
        if name=="with-bitmap":
            from reportlab.lib.utils import ImageReader
            dst.drawImage(ImageReader(Image.new("RGB",(240,120),(0,90,235))),65*mm,40*mm,16*mm,8*mm)
        dst.showPage(); dst.save()


def render(pdf, path, dpi=216):
    subprocess.run(["pdftoppm","-r",str(dpi),"-png","-singlefile",str(pdf),str(path)],check=True,capture_output=True)
    return np.asarray(Image.open(str(path)+".png").convert("RGB"),dtype=np.int16)


def operations(page, reader):
    contents = page.get_contents()
    return contents.operations if contents is not None else []


def verify(out):
    vector=out/"print/artwork-outlined-cmyk.pdf"
    independent=out/"outlines/original-size/a12.pdf"
    src=PdfReader(out/"color-lettering.pdf")
    original=PdfReader(independent)
    press=PdfReader(vector); master=PdfReader(out/"plate-raster.pdf")
    pg=press.pages[0]
    assert all(op not in {b"Tj",b"TJ",b"Tf"} for _,op in operations(original.pages[0],original))
    assert any(op==b"c" for _,op in operations(original.pages[0],original))
    assert any(op==b"Tj" for _,op in operations(src.pages[0],src))
    for k in ["mediabox","trimbox","bleedbox","cropbox"]:
        assert list(getattr(pg,k))==list(getattr(master.pages[0],k))
    forms = [obj.get_object() for obj in pg["/Resources"]["/XObject"].values()]
    assert len(forms)==2
    pindex = next(i for i,f in enumerate(forms) if len(f.get("/Resources",{}).get("/XObject",{})))
    top = list(operations(pg,press))
    assert sum(op==b"W*" for _,op in top)==2 and sum(op==b"Do" for _,op in top)==2
    paths = ContentStream(forms[1-pindex], press).operations
    assert any(op==b"c" for _,op in paths) and not any(op in {b"Tf",b"Tj",b"TJ",b"rg",b"RG",b"g",b"G",b"Do"} for _,op in paths)
    inks=[list(map(float,a)) for a,op in paths if op in {b"k",b"K"}]
    assert [0,0,0,1] in inks and any(c+m+y>.3 for c,m,y,k in inks)
    assert all(max(v)<=1 and min(v)>=0 and sum(v)<=3 for v in inks)
    icc = pg.pdf.trailer["/Root"]["/OutputIntents"][0].get_object()["/DestOutputProfile"].get_data()
    assert icc == master.trailer["/Root"]["/OutputIntents"][0].get_object()["/DestOutputProfile"].get_data()
    marked=PdfReader(out/"print/artwork-outlined-cmyk-marked.pdf")
    mp=marked.pages[0]
    assert abs(float(mp.mediabox.width-pg.mediabox.width) - 20*72/25.4)<.02
    assert abs(float(mp.trimbox.left-pg.trimbox.left) - 10*72/25.4)<.02
    mf=next(f.get_object() for f in mp["/Resources"]["/XObject"].values() if len(f.get_object()["/Resources"].get("/XObject",{})))
    marked_ops=ContentStream(mf,marked).operations
    assert sum(op==b"S" for _,op in marked_ops)>=14
    assert [0.75]*4 in [list(map(float,a)) for a,op in marked_ops if op==b"K"]
    def proportion(a,b):
        assert a.shape==b.shape
        return float((np.abs(a-b).max(axis=2)>28).mean())
    with TemporaryDirectory() as temp:
        temp=Path(temp)
        before=render(out/"color-lettering.pdf",temp/"source")
        after=render(independent,out/"outlined-source-preview")
        standalone=proportion(before,after)
        raster=render(out/"plate-raster.pdf",temp/"raster")
        placed=render(vector,out/"outlined-press-preview")
        sheet=proportion(raster,placed)
        # Compare silhouettes and centroids of the colored title, independently of the
        # antialias method and small color-management differences in PDF renderers.
        def title(image):
            r,g,b=image.transpose(2,0,1)
            return (r>g+55)&(r>b+70)&(g<170)
        rasterInk,placedInk=title(raster),title(placed)
        counts=[int(rasterInk.sum()),int(placedInk.sum())]
        intersection=int((rasterInk&placedInk).sum())
        iou=intersection/int((rasterInk|placedInk).sum())
        # Text placed from true Béziers and 300dpi rasterized text use different hinting.
        # The asymmetric solid orange 12x6 mm rectangle is the registration fiducial.
        def fiducial(mask):
            ys,xs=np.where(mask);top=int(ys.min())
            y,x=np.where(mask & (np.indices(mask.shape)[0]<top+34))
            return [int(x.min()),int(y.min()),int(x.max()),int(y.max())]
        a,b=fiducial(rasterInk),fiducial(placedInk)
        assert max(abs(x-y) for x,y in zip(a,b))<=1,(a,b)
        assert min(counts)>350 and iou>.70,(counts,iou)
        assert standalone<.012 and sheet<.006,(standalone,sheet)
    result=dict(fonts_on_source=sum(op==b"Tf" for _,op in operations(src.pages[0],src)),
      type_show_after=0,cubic_segments=sum(op==b"c" for _,op in paths),DeviceCMYK=inks,
      image_region_knockout=True,page_boxes_match=True,icc_sha256=hashlib.sha256(icc).hexdigest(),
      max_Tac_percent=round(100*max(map(sum,inks)),4), at_216dpi_difference_over_28_full_page=sheet,
      at_216dpi_difference_over_28_source=standalone, colored_geometry_pixel_IoU=iou,
      raster_fiducial_bbox=a, outlined_fiducial_bbox=b,marked_20mm_slug_verified=True)
    (out/"verified-vector-delivery.json").write_text(json.dumps(result,indent=2),encoding="utf8")
    print(json.dumps(result))


if __name__=="__main__":
    directory=Path(sys.argv[2]);directory.mkdir(parents=True,exist_ok=True)
    (fixtures if sys.argv[1]=="fixtures" else verify)(directory)
