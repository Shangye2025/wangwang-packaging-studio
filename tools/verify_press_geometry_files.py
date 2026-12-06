"""Inspect actual output with Pillow/libtiff, pypdf, ezdxf and GEOS (shapely)."""
import json
import math
import sys
from pathlib import Path

import ezdxf
from PIL import Image
from pypdf import PdfReader
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

root = Path(sys.argv[1] if len(sys.argv)>1 else "test-downloads/press-geometry")
summary = []
for directory in sorted(p for p in root.iterdir() if p.is_dir()):
    lay = json.loads((directory/"layout.json").read_text(encoding="utf-8"))
    paper = unary_union([Polygon(p["polygon"]) for p in lay["panels"]])
    glue = [Polygon(p["polygon"]) for p in lay["panels"] if p["role"]=="glue"]
    glue += [Polygon(p) for p in lay["glueAreas"]]
    trim_w, trim_h = lay["contentWidth"], lay["contentHeight"]
    bleed = lay["bleedMm"]
    x0, y0 = lay["contentX"]-bleed, lay["contentY"]-bleed
    w, h = trim_w + 2*bleed, trim_h + 2*bleed
    image = Image.open(directory/"inks.tif")
    image.load()
    assert image.mode=="CMYK"
    px,py = image.size
    def sample(x,y):
        return image.getpixel((max(0,min(px-1,int((x-x0)*px/w))),max(0,min(py-1,int((y-y0)*py/h)))))
    dpi = [float(image.tag_v2[i]) for i in [282,283]]
    assert min(dpi)>=300 and abs(px*25.4/dpi[0]-w)<0.001 and abs(py*25.4/dpi[1]-h)<0.001
    for panel in glue:
        for frac in [0.15,0.5,0.85]:
            inside=panel.representative_point()
            a=panel.exterior.interpolate(frac,normalized=True)
            assert sum(sample(a.x*0.3+inside.x*0.7,a.y*0.3+inside.y*0.7))==0
    outlines = [paper] if paper.geom_type=="Polygon" else paper.geoms
    bleed_checks=white_checks=0
    for part in outlines:
        coords=list(part.exterior.coords)
        for a,b in zip(coords,coords[1:]):
            dx,dy=b[0]-a[0],b[1]-a[1]
            length=math.hypot(dx,dy)
            if length<8: continue
            nx,ny=-dy/length,dx/length
            for t in [0.06,0.15,0.24,0.56,0.77,0.93]:
                x,y=a[0]+dx*t,a[1]+dy*t
                if not paper.contains(Point(x-nx*0.4,y-ny*0.4)): nx,ny=-nx,-ny
                edge_color=sample(x-nx*0.35,y-ny*0.35)
                # At colour transitions the exactly cut pixel can legitimately carry the
                # other stripe. Demand a constant near-edge run before testing colour identity.
                stable = all(sample(x-nx*depth+s*dx/length, y-ny*depth+s*dy/length)==edge_color
                             for depth in [0.12,0.7] for s in [-0.4,0,0.4])
                if stable and sum(edge_color):
                    tx,ty=x+nx*2.55,y+ny*2.55
                    if abs(paper.distance(Point(tx,ty))-2.55)<0.01:
                        assert max(abs(k-v) for k,v in zip(edge_color,sample(tx,ty)))<=4,(directory.name,"bleed",x,y,edge_color,sample(tx,ty))
                        bleed_checks+=1
                tx,ty=x+nx*3.65,y+ny*3.65
                if x0<tx<x0+w and y0<ty<y0+h and paper.distance(Point(tx,ty))>3.3:
                    assert sum(sample(tx,ty))==0,(directory.name,"outside",tx,ty,sample(tx,ty))
                    white_checks+=1
    assert bleed_checks>0 and white_checks>0
    dxf=ezdxf.readfile(directory/"knife.dxf")
    audit = dxf.audit()
    assert dxf.dxfversion=="AC1021" and dxf.units==4 and not audit.errors and not audit.fixes
    layers={e.dxf.layer for e in dxf.modelspace()}
    assert layers=={"CUT","FOLD"}
    cuts=[]
    for e in dxf.modelspace().query('LINE[layer=="CUT"]'):
        cuts.append(LineString([(e.dxf.start.x+x0,h-e.dxf.start.y+y0),(e.dxf.end.x+x0,h-e.dxf.end.y+y0)]))
    knife=unary_union(cuts)
    for part in outlines:
        assert part.exterior.difference(knife.buffer(0.011)).length<0.04,(directory.name,"missing outside knife")
    folds=[]
    for e in dxf.modelspace().query('LINE[layer=="FOLD"]'):
        folds.append(LineString([(e.dxf.start.x+x0,h-e.dxf.start.y+y0),(e.dxf.end.x+x0,h-e.dxf.end.y+y0)]))
    creases=unary_union(folds)
    assert creases.intersection(knife).length < 0.011,(directory.name,"cut/crease overlap")
    assert creases.difference(paper.buffer(0.011)).length<0.04,(directory.name,"crease off stock")
    drawing = ezdxf.readfile(directory/"reference-bleed.dxf")
    guide = unary_union([LineString([(e.dxf.start.x+x0,h-e.dxf.start.y+y0),(e.dxf.end.x+x0,h-e.dxf.end.y+y0)])
                         for e in drawing.modelspace().query('LINE[layer=="BLEED"]')])
    exact_offset=paper.buffer(bleed,quad_segs=128).boundary
    deviation=exact_offset.hausdorff_distance(guide)
    assert deviation<0.05,(directory.name,"vector bleed contour deviation in mm",deviation)
    pdf=PdfReader(directory/"knife.pdf").pages[0]
    assert abs(float(pdf.mediabox.width)*25.4/72-w)<0.001
    assert abs(float(pdf.trimbox.width)*25.4/72-trim_w)<0.001
    assert not pdf.images and len(pdf.get_contents().get_data())>100
    summary.append(dict(template=directory.name,parts=len(outlines),pageMm=[w,h],dpi=dpi,
                        edgeColorSamples=bleed_checks,wasteSamples=white_checks,gluePolygons=len(glue),
                        cutLines=len(cuts),foldLines=len(folds),dxfVersion=dxf.dxfversion,
                        vectorBleedMaxDeviationMm=round(deviation,4)))
print(json.dumps(summary,ensure_ascii=False,indent=2))
(root/"geometry-checks.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding="utf-8")

large_pdf = PdfReader(root/"mailer-484x354x99-marked.pdf")
page = large_pdf.pages[0]
def box_mm(box):
    return [round(float(coord)*25.4/72,4) for coord in box]
assert box_mm(page.mediabox)==[0,0,917.1,998]
assert box_mm(page.bleedbox)==[10,10,907.1,988]
assert box_mm(page.trimbox)==[13,13,904.1,985]
eff_dpi=[]
tiles=[]
for operands,op in page.get_contents().operations:
    if op==b"cm": matrix=list(map(float,operands))
    if op!=b"Do": continue
    im=page["/Resources"]["/XObject"][operands[0]]
    assert im["/ColorSpace"]=="/DeviceCMYK" and im["/Filter"]=="/FlateDecode"
    eff_dpi.append(min(im["/Width"]*72/matrix[0],im["/Height"]*72/matrix[3]))
    x,y=matrix[4]*25.4/72,matrix[5]*25.4/72
    w,h=matrix[0]*25.4/72,matrix[3]*25.4/72
    tiles.append(Polygon([(x,y),(x+w,y),(x+w,y+h),(x,y+h)]))
assert min(eff_dpi)>=300-1e-7
exact=Polygon([(10,10),(907.1,10),(907.1,988),(10,988)])
assert exact.symmetric_difference(unary_union(tiles)).area<0.0001
large=dict(sizesMm=[484,354,99],imagePixels=[10596,11552],tiles=len(tiles),
           minEffectiveDpi=round(min(eff_dpi),5),trimBoxMm=box_mm(page.trimbox),
           bleedBoxMm=box_mm(page.bleedbox),mediaBoxMm=box_mm(page.mediabox))
(root/"large-mailer-checks.json").write_text(json.dumps(large,indent=2),encoding="utf-8")
print(large)
