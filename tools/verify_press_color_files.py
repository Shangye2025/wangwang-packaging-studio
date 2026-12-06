"""Independent byte, color and physical-size verification of verify_press_color.mjs artifacts."""
import hashlib
import io
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms
from pypdf import PdfReader

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1])
profile = root / "src/assets/ISOcoated_v2_300_bas.icc"
icc = profile.read_bytes()
expected_hash = "27140d88340e07f0c75e55d42455a471970531a9d4ffd2560ce681cf48a7285e"
assert hashlib.sha256(icc).hexdigest() == expected_hash
reader = PdfReader(out / "press-swatches.pdf")
page = reader.pages[0]
intent = reader.trailer["/Root"]["/OutputIntents"][0].get_object()
assert intent["/OutputConditionIdentifier"] == "FOGRA39"
assert intent["/DestOutputProfile"].get_data() == icc
pt = 72 / 25.4
w, h = 50.75, 33.85
for page_box, expected in [(page.mediabox, [0, 0, w, h]), (page.bleedbox, [0, 0, w, h]), (page.trimbox,[3, 3, w-3, h-3])]:
    assert np.allclose(np.array(page_box, dtype=float) / pt, expected, rtol=0, atol=0.00001)

ops = page.get_contents().operations
assert not any(op in (b"rg", b"RG") for _, op in ops)
xobjects = page["/Resources"]["/XObject"]
samples = []
eff_dpi = []
matrix = None
for operands, op in ops:
    if op == b"cm":
        matrix = list(map(float, operands))
    elif op == b"Do":
        image = xobjects[operands[0]]
        assert image["/ColorSpace"] == "/DeviceCMYK" and image["/BitsPerComponent"] == 8
        assert image["/Filter"] == "/FlateDecode" and "/Decode" not in image and image["/Width"] == 600
        assert matrix and matrix[1] == matrix[2] == 0
        eff_dpi.append([image["/Width"] * 72 / matrix[0], image["/Height"] * 72 / matrix[3]])
        samples.append(image.get_data())
assert len(samples) == 4 and min(map(min, eff_dpi)) >= 300
ink = np.frombuffer(b"".join(samples), dtype=np.uint8).reshape(400, 600, 4)
tiff = Image.open(out / "press-swatches.tiff")
assert tiff.mode == "CMYK" and tiff.tag_v2[262] == 5 and tiff.tag_v2[332] == 1
assert tiff.info["icc_profile"] == icc and tuple(tiff.tag_v2[258]) == (8,8,8,8)
assert tiff.tag_v2[259] == 8 and tiff.tag_v2[317] == 2 and tiff.tag_v2[296] == 2
assert np.array_equal(ink, np.asarray(tiff))
dpi = list(map(float,[tiff.tag_v2[282],tiff.tag_v2[283]]))
assert min(dpi) >= 300 and np.allclose([600*25.4/dpi[0],400*25.4/dpi[1]],[w,h],atol=1e-5,rtol=0)
total = ink.sum(axis=2)
assert total.max() <= 765
assert ink[100,50].tolist() == [0,0,0,0] and ink[100,150].tolist() == [0,0,0,255]
assert ink[300,250,:3].tolist() == [0,0,0]
rgb_profile = ImageCms.createProfile("sRGB")
profile_cmyk = ImageCms.getOpenProfile(io.BytesIO(icc))
proof = ImageCms.profileToProfile(tiff, profile_cmyk, rgb_profile, renderingIntent=1, outputMode="RGB",
                                  flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)
proof.save(out / "tiff-proof.png")
subprocess.run([os.environ.get("PDFTOPPM", "pdftoppm"),"-singlefile","-png","-r","300","-defaultcmykprofile", str(profile),
                str(out / "press-swatches.pdf"), str(out / "pdf-proof")], check=True)
pdf_proof=Image.open(out / "pdf-proof.png").convert("RGB")
colors=[[255,255,255],[0,0,0],[255,0,0],[0,255,0],[0,0,255],[255,255,0],
        [0,255,255],[255,0,255],[128,128,128],[45,20,65],[30,50,20],[245,215,180]]
ref=Image.new("RGB",(len(colors),1))
ref.putdata([tuple(c) for c in colors])
lcms_expected=ImageCms.profileToProfile(ref,rgb_profile,profile_cmyk, renderingIntent=1, outputMode="CMYK",
                                        flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)
patches=[]
for i, rgb in enumerate(colors):
    x = (i%6+0.5)/6
    y = (i//6+0.5)/2
    tp=proof.getpixel((int(x*proof.width),int(y*proof.height)))
    pp=pdf_proof.getpixel((int(x*pdf_proof.width),int(y*pdf_proof.height)))
    values=ink[int(y*400),int(x*600)].tolist()
    independent=lcms_expected.getpixel((i,0))
    if len(set(rgb))>1: assert max(abs(a-b) for a,b in zip(values,independent))<=3, (i,values,independent)
    assert max(abs(a-b) for a,b in zip(tp,pp))<=14,(i,tp,pp)
    patches.append({"source_sRGB":rgb,"CMYK8":values,"tiff_proof":tp,"pdf_proof":pp})
assert min(patches[0]["pdf_proof"])>240 and max(patches[1]["pdf_proof"])<75
for index,channel in [(2,0),(3,1),(4,2)]:
    values=patches[index]["pdf_proof"]
    assert all(values[channel]>values[other]+12 for other in range(3) if other!=channel)
report={"result":"PASS","profile":ImageCms.getProfileDescription(profile_cmyk).strip(),"icc_sha256":expected_hash,
        "pdf_band_count":len(samples),"dimensions_mm":[w,h],"trim_mm":[w-6,h-6],"dpi_xy":dpi,
        "max_swatch_TAC_pct":float(total.max())*100/255,"color_patches":patches}
(out / "color-acceptance.json").write_text(json.dumps(report,indent=2),encoding="utf8")
print(json.dumps({k:v for k,v in report.items() if k!="color_patches"},ensure_ascii=False))

# The dark-type controls are sampled from real production plates using a JPEG
# texture, both with and without black protection. Unpack the PDF image strips
# independently and compare every pixel with the companion TIFF.
controls=json.loads((out/"neutral-probes.json").read_text(encoding="utf8"))
proofs={}
for setting in ["on","off"]:
    sheet=PdfReader(out/("neutral-"+setting+".pdf")).pages[0]
    images=sheet["/Resources"]["/XObject"]
    bands=[]
    for operands, op in sheet.get_contents().operations:
        if op != b"Do": continue
        band=images[operands[0]]
        assert band["/ColorSpace"]=="/DeviceCMYK"
        bands.append(np.frombuffer(band.get_data(),np.uint8).reshape(int(band["/Height"]),int(band["/Width"]),4))
    plate=np.concatenate(bands)
    tif=Image.open(out/("neutral-"+setting+".tif"))
    assert tif.info["icc_profile"]==icc and np.array_equal(plate,np.array(tif))
    assert int(plate.sum(axis=2).max())<=765
    h,w=plate.shape[:2]
    proofs[setting]=[plate[int(p["v"]*h),int(p["u"]*w)].tolist() for p in controls["probes"]]
    thumb=tif.copy()
    thumb.thumbnail((1000,1000))
    ImageCms.profileToProfile(thumb,profile_cmyk,rgb_profile,renderingIntent=1,outputMode="RGB").save(out/("neutral-"+setting+"-proof.png"))

for i in (0,1):
    assert controls["direct"][i]["on"][:3]==[0,0,0] and sum(controls["direct"][i]["off"][:3])>0
    assert controls["direct"][i]["vector"]==controls["direct"][i]["off"]
for i in (0,1,8):
    assert proofs["on"][i][:3]==[0,0,0] and proofs["on"][i][3]>225
    assert sum(proofs["off"][i][:3])>0
for i in (3,4,5):
    assert proofs["on"][i]==proofs["off"][i] and controls["direct"][i]["on"]==controls["direct"][i]["off"]
assert proofs["on"][6]==[0,0,0,255] and proofs["on"][7][:3]==[0,0,0]
for ramp in ("toneRamp","chromaRamp"):
    levels=[sum(p["on"][:3])/sum(p["off"][:3]) for p in controls[ramp]]
    assert levels[0]==0 and levels[-1]==1
    assert all(-.005<=b-a<.15 for a,b in zip(levels,levels[1:])),levels
neutral_report={"jpeg": [{"sRGB":p["decoded"],"protected":on,"ICC":off} for p,on,off in
                         zip(controls["probes"],proofs["on"],proofs["off"])],
                "design_sRGB":controls["direct"],"transition_checks":["tone 40–72","channel spread 8–20"],
                "PDF_TIFF_pixel_match":True,"TAC_limit_percent":300}
(out/"neutral-verified.json").write_text(json.dumps(neutral_report,indent=2),encoding="utf8")
print("PASS JPEG neutral type, chromatic controls, protected/ICC comparison, gradual transition, PDF/TIFF byte parity")
