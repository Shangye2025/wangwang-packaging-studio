"""Independent disk-level CMYK, ink and geometry assertions for verify_studio_flow.mjs."""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from pypdf import PdfReader

root = Path(__file__).resolve().parents[1]
folder = Path(sys.argv[1]).resolve()
report = json.loads((folder/"flow.json").read_text(encoding="utf-8"))
engine = Path(os.environ.get("GS_EXE", root/"build/press-tools/ghostscript/bin/gswin64c.exe")).resolve()
profile = (root/"src/assets/ISOcoated_v2_300_bas.icc").read_bytes()
result = {"engine": subprocess.check_output([str(engine), "--version"], text=True).strip(), "sheets":[]}
for job in report["exports"]:
    name = job["filename"]
    if not name.lower().endswith(".pdf"):
        continue
    src = folder/name
    ink = "die" not in name
    proof = "proof" in name
    variant = "proof" if proof else "clean" if ink else "die"
    assert hashlib.sha256(src.read_bytes()).hexdigest() == job["sha256"]
    reader = PdfReader(src)
    assert len(reader.pages) == 1
    page = reader.pages[0]
    mm = 25.4/72
    media = [float(page.mediabox.width)*mm, float(page.mediabox.height)*mm]
    if report["project"].get("tuck")==18.5:
        assert np.allclose(media,[336,225],atol=.01),media
    margins = [float(page.trimbox[i]-page.bleedbox[i]) * (1 if i < 2 else -1)*mm for i in range(4)]
    assert all(abs(v-3) < .01 for v in margins), margins
    operators = page.get_contents().operations
    lines = sum(op == b"l" for _,op in operators)
    colors = {tuple(map(float,args)) for args,op in operators if op == b"K"}
    if variant != "clean":
        assert lines > 15 and {(0.,1.,0.,0.),(1.,0.,0.,0.)} <= colors
        assert any(op==b"d" and args[0] for args,op in operators)
    else:
        assert lines == 0 and not colors
    info = {"variant":variant, "bytes":src.stat().st_size,"mm":[round(v,2) for v in media],
            "bleedMm":[round(v,2) for v in margins], "vectorSegments":lines}
    if ink:
        intent = reader.trailer["/Root"]["/OutputIntents"][0].get_object()
        assert intent["/OutputConditionIdentifier"]=="FOGRA39"
        assert intent["/DestOutputProfile"].get_data()==profile
        images=page["/Resources"]["/XObject"]
        total=black=max_ink=0
        pixels=hashlib.sha256()
        for ref in images.values():
            tile=ref.get_object()
            assert tile["/ColorSpace"]=="/DeviceCMYK" and tile["/BitsPerComponent"]==8
            raw = tile.get_data()
            pixels.update(raw)
            color=np.frombuffer(raw,dtype="uint8").reshape(-1,4)
            assert len(color)==int(tile["/Width"])*int(tile["/Height"])
            black+=int(np.count_nonzero((color[:,3]==255) & (np.max(color[:,:3],axis=1)==0)))
            max_ink=max(max_ink,int(np.max(color.sum(axis=1))))
            total+=len(color)
        assert black>1200 and max_ink<=765, (black,max_ink)
        dpi=(total/(media[0]*media[1]))**.5*25.4
        assert 299.99 <= dpi < 301
        info.update(profile="FOGRA39", rasterSha256=pixels.hexdigest(), megapixels=round(total/1e6,3),
                    blackOnlyPx=black, maxInkPercent=round(max_ink*100/255,1),dpi=round(dpi,3))
        if variant=="proof":
            assert result["sheets"][0]["rasterSha256"]==info["rasterSha256"]
    else:
        assert not page["/Resources"].get("/XObject", {})
    output=variant+".png"
    subprocess.run([str(engine), "-dSAFER", "-dBATCH", "-dNOPAUSE", "-q", "-dPDFSTOPONERROR",
                    "-sDEVICE=png16m", "-dGraphicsAlphaBits=4", "-r100", "-sOutputFile="+output, "-f", name],
                   cwd=folder, check=True, timeout=90)
    rgb=np.asarray(Image.open(folder/output).convert("RGB"))
    assert rgb.std()>8 and rgb.min()<100
    if ink:
        assert np.mean(rgb[:,:,0]<155)>.15
    result["sheets"].append(info)
    print("PASS", json.dumps(info))
assert result["sheets"] and result["sheets"][0]["variant"]=="clean"
if report.get("engine"):
    outlined = PdfReader(folder/"outlined.pdf").pages[0]
    assert not outlined["/Resources"].get("/Font") and not outlined.extract_text().strip()
    assert sum(op in {b"c",b"l"} for _,op in outlined.get_contents().operations) > 40
    subprocess.run([str(engine), "-dSAFER", "-dBATCH", "-dNOPAUSE", "-q", "-dPDFSTOPONERROR",
                    "-sDEVICE=png16m", "-dGraphicsAlphaBits=4", "-r144", "-sOutputFile=outlined.png",
                    "-f", "outlined.pdf"], cwd=folder, check=True, timeout=90)
    assert np.asarray(Image.open(folder/"outlined.png")).std()>10
    result["outlined"]=True
    print("PASS embedded Chinese text replaced by real vector paths")
renders={}
for job in report["exports"]:
    name=job["filename"]
    if not name.endswith(".png"):
        continue
    src=folder/name
    assert hashlib.sha256(src.read_bytes()).hexdigest()==job["sha256"]
    image=Image.open(src).convert("RGBA")
    assert max(image.size)==3840 and min(image.size)>900
    variant="transparent" if "-transparent-" in name else "studio"
    corner=image.getpixel((0,0))
    rgba=np.asarray(image)
    alpha=rgba[:,:,3]
    assert rgba[:,:,:3].std()>15
    if variant=="transparent":
        assert corner[3]==0 and .04<np.mean(alpha==255)<.9
        assert np.sum((alpha>0) & (alpha<255))>1000
    else:
        assert np.all(alpha==255) and np.allclose(corner,(243,241,237,255),atol=1),corner
    result[variant]={"pixels":image.size,"corner":corner,"bytes":job["bytes"],"partialAlpha":int(np.sum((alpha>0)&(alpha<255)))}
    renders[variant]=rgba
    image.thumbnail((1024,820),Image.Resampling.LANCZOS)
    image.save(folder/(variant+".png"))
    print("PASS",variant,result[variant])
if renders:
    a,b=renders["transparent"],renders["studio"]
    assert a.shape==b.shape
    select=a[:,:,3]==255
    delta=np.abs(a[select,:3].astype(float)-b[select,:3].astype(float))
    assert delta.mean()<1.4,delta.mean()
    result["renderMeanError"]=round(float(delta.mean()),3)
(folder/"inspection.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
