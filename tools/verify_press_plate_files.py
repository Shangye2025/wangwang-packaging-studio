"""Read delivered ZIP bytes independently of the renderer. Coordinates below are physical millimetres."""
import hashlib
import io
import json
import math
import os
import subprocess
import sys
import zipfile
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms, ImageDraw
from pypdf import PdfReader
from pypdf.filters import decode_stream_data

PT = 72 / 25.4
ICC_SHA = '27140d88340e07f0c75e55d42455a471970531a9d4ffd2560ce681cf48a7285e'
K = (0, 0, 0, 1)
REG = (0.75,) * 4
CUT = (1, 0, 0, 0)
FOLD = (0, 1, 0, 0)

def check(ok, message):
    if not ok:
        raise AssertionError(message)

def line(a, b):
    return tuple(sorted([tuple(round(float(v), 3) for v in p) for p in (a, b)]))

def segments(page):
    paths = Counter()
    curves = Counter()
    color = None
    start = last = None
    bezier = []
    for a, op in page.get_contents().operations:
        if op == b'K': color = tuple(map(float, a))
        if op == b'm':
            start = last = tuple(float(v)/PT for v in a)
            bezier = []
        if op == b'l':
            dest = tuple(float(v)/PT for v in a)
            paths[(color,line(last, dest))] += 1
            last = dest
        if op == b're':
            x,y,w,h = [float(v)/PT for v in a]
            pts=[(x,y),(x+w,y),(x+w,y+h),(x,y+h)]
            for p,q in zip(pts,pts[1:]+pts[:1]):
                paths[(color,line(p,q))] += 1
        if op == b'c':
            p=list(map(lambda v: float(v)/PT,a))
            bezier.extend(zip(p[::2],p[1::2]))
        if op == b'S' and bezier:
            xs,ys=zip(*(bezier+[start]))
            curves[(color, round((min(xs)+max(xs))/2,3),round((min(ys)+max(ys))/2,3),round((max(xs)-min(xs))/2,3))]+=1
            bezier=[]
    return paths,curves

def dxf_entities(data):
    values=data.decode().strip().splitlines()
    pairs=list(zip(map(int,values[::2]),[s.strip() for s in values[1::2]]))
    pos=pairs.index((9,'$INSUNITS'))
    check(pairs[pos+1]==(70,'4'),'DXF file does not declare mm')
    i=pairs.index((2,'ENTITIES'))+1
    lines, circles=Counter(),Counter()
    while pairs[i]!=(0,'ENDSEC'):
        check(pairs[i][0]==0,'DXF entity boundary')
        typ=pairs[i][1]; i+=1
        attrs={}
        while pairs[i][0]!=0:
            code,val=pairs[i]; attrs[code]=val; i+=1
        color={'CUT':CUT,'FOLD':FOLD}[attrs[8]]
        x,y=float(attrs[10]),float(attrs[20])
        if typ=='LINE':
            lines[(color,line((x,y),(float(attrs[11]),float(attrs[21]))))]+=1
        elif typ=='CIRCLE':
            circles[(color,round(x,3),round(y,3),round(float(attrs[40]),3))]+=1
        else: raise AssertionError(typ)
    return lines,circles

def check_boxes(page,w,h,bleed,slug):
    width,height=w+2*slug,h+2*slug
    for key,offset in [('mediabox',0),('bleedbox',slug),('trimbox',slug+bleed)]:
        actual=np.asarray(getattr(page,key),dtype=float)/PT
        check(np.allclose(actual,[offset,offset,width-offset,height-offset],atol=0.0001,rtol=0),f'Wrong {key}: {actual}')

def check_pdf_images(reader,reference,width_mm,height_mm,slug,minimum_dpi=300):
    pg=reader.pages[0]; sx=reference.width/width_mm; sy=reference.height/height_mm
    intent=reader.trailer['/Root']['/OutputIntents'][0].get_object()
    check(intent['/OutputConditionIdentifier']=='FOGRA39','Output intent FOGRA39')
    check(hashlib.sha256(intent['/DestOutputProfile'].get_data()).hexdigest()==ICC_SHA,'PDF ICC hash')
    coverage=Image.new('1',reference.size)
    cover=ImageDraw.Draw(coverage)
    resolution=[]
    for a,op in pg.get_contents().operations:
        if op==b'cm': m=list(map(float,a))
        if op!=b'Do': continue
        xobj=pg['/Resources']['/XObject'][a[0]]
        check(xobj['/Subtype']=='/Image' and xobj['/ColorSpace']=='/DeviceCMYK','Missing DeviceCMYK image')
        check(xobj['/Filter']=='/FlateDecode' and '/Decode' not in xobj and xobj['/BitsPerComponent']==8,'Lossless four-channel polarity')
        ww,hh=xobj['/Width'],xobj['/Height']
        check(m[1]==0 and m[2]==0 and m[0]>0 and m[3]>0,'Reflected or rotated print tile')
        dpi=[72*ww/m[0],72*hh/m[3]]; resolution.append(dpi)
        check(min(dpi)>=minimum_dpi-1e-5,f'Under-resolution PDF tile {dpi}')
        left=round((m[4]/PT-slug)*sx); top=round((height_mm+slug-(m[5]+m[3])/PT)*sy)
        box=(left,top,left+ww,top+hh)
        check(min(left,top)>=0 and box[2]<=reference.width and box[3]<=reference.height,'Tile extends outside image')
        check(coverage.crop(box).getbbox() is None,'PDF tiles overlap')
        # Decode only this tile. get_data() on a pypdf image caches its entire
        # raster for the lifetime of the reader, which is wasteful on large sheets.
        check(reference.crop(box).tobytes()==decode_stream_data(xobj),'PDF image differs from matching TIFF pixels')
        cover.rectangle((left,top,box[2]-1,box[3]-1),fill=1)
    check(coverage.getextrema()==(1,1),'Gap in PDF tiles')
    return len(resolution),np.min(resolution,axis=0).tolist()

def marks(page,w,h,bleed,slug):
    W,H=w+slug*2,h+slug*2
    expected=Counter()
    for x in [slug+bleed,W-slug-bleed]:
        for a,b in [(1.5,slug-1.5),(H-slug+1.5,H-1.5)]:
            expected[(K,line((x,a),(x,b)))]+=1
    for y in [slug+bleed,H-slug-bleed]:
        for a,b in [(1.5,slug-1.5),(W-slug+1.5,W-1.5)]:
            expected[(K,line((a,y),(b,y)))]+=1
    for x in [slug/2,W-slug/2]:
        y=H/2
        expected[(REG,line((x-3,y),(x+3,y)))]+=1
        expected[(REG,line((x,y-3),(x,y+3)))]+=1
    observed,circles=segments(page)
    check(observed==expected,'Crop or registration-mark positions/colors differ from specification')
    check(circles==Counter({(REG,round(x,3),round(H/2,3),1.8):1 for x in [slug/2,W-slug/2]}),'Registration ring positions')
    return {"pure_K_crop_lines":8,"crop_line_length_mm":7,"crop_to_bleed_mm":1.5,"crop_to_trim_mm":bleed+1.5,
            "four_plate_registration_targets":2,"registration_CMYK_percent":[75]*4}

def check_ink(image,layout,w,h):
    bleed=layout['bleedMm']; fx=layout['contentX']-bleed; fy=layout['contentY']-bleed
    sx,sy=image.width/w,image.height/h
    pix=lambda p:(round((p[0]-fx)*sx-0.5),round((p[1]-fy)*sy-0.5))
    panels=Image.new('1',image.size); glue=Image.new('1',image.size)
    draw_panel,draw_glue=ImageDraw.Draw(panels),ImageDraw.Draw(glue)
    glue_polys=[p['polygon'] for p in layout['panels'] if p['role']=='glue']+layout.get('glueAreas',[])
    for panel in layout['panels']: draw_panel.polygon(list(map(pix,panel['polygon'])),fill=1)
    for poly in glue_polys:
        points=list(map(pix,poly));draw_glue.polygon(points,fill=1)
        draw_glue.line(points+points[:1],fill=0,width=5)
    max_total,glue_pixels,k_black,white=0,0,0,0
    for y in range(0,image.height,128):
        box=(0,y,image.width,min(image.height,y+128)); data=np.asarray(image.crop(box))
        max_total=max(max_total,int(data.sum(axis=2,dtype=np.uint16).max()))
        area=np.asarray(glue.crop(box),dtype=bool)
        check(not data[area].any(),'Ink in glue keep-out')
        glue_pixels+=int(area.sum())
        k_black+=int(np.all(data==[0,0,0,255],axis=2).sum())
        white+=int(np.all(data==0,axis=2).sum())
    check(max_total<=765 and k_black>0 and white>0,'TAC or K-only/white controls failed')
    if glue_polys: check(glue_pixels>0,'Empty glue mask')
    samples=[]
    def classify(x,y):
        if not(0<=x<image.width and 0<=y<image.height): return None
        return bool(panels.getpixel((x,y)))
    for edge in layout['cutLines']:
        ax,ay,bx,by=[edge[k] for k in ('x1','y1','x2','y2')]
        length=math.hypot(bx-ax,by-ay)
        if length<12: continue
        for fraction in [0.25,0.5,0.75]:
            cx=ax+(bx-ax)*fraction;cy=ay+(by-ay)*fraction
            nx=(by-ay)/length;ny=-(bx-ax)/length
            for sign in (-1,1):
                coord=lambda distance:pix((cx+distance*nx*sign,cy+distance*ny*sign))
                inward,near,outward=coord(-0.65),coord(-0.25),coord(bleed-0.3)
                if classify(*inward) is not True or classify(*near) is not True or classify(*outward) is not False: continue
                if classify(*coord(0.4)) is not False: continue
                cin=image.getpixel(inward)
                if sum(cin)<40 or image.getpixel(near)!=cin: continue
                field=image.getpixel(outward)
                check(max(abs(a-b) for a,b in zip(cin,field))<15, f'Bleed does not extend edge ink at {(ax,ay,bx,by,fraction,sign)}: {cin} => {field}')
                samples.append({'cut_mm':[cx,cy],'outward_mm':[round(cx+(bleed-0.3)*nx*sign,3),round(cy+(bleed-0.3)*ny*sign,3)],
                                'inside_CMYK8':cin,'bleed_CMYK8':field})
    check(len(samples)>=5,'Insufficient colored external cut-edge samples')
    return {'max_TAC_pct':round(max_total*100/255,3),'K100_pixels':k_black,'paper_white_pixels':white,
            'glue_polygons':len(glue_polys),'glue_interior_pixels_no_ink':glue_pixels,'colored_bleed_samples':len(samples),'bleed_measurements':samples}

def verify(directory,typ):
    package=directory/(typ+'-press.zip')
    layout=json.loads((directory/(typ+'-layout.json')).read_text(encoding='utf8'))
    bleed=layout['bleedMm']; w=layout['contentWidth']+bleed*2; h=layout['contentHeight']+bleed*2
    check(bleed==3,'Fixture 3mm bleed')
    with zipfile.ZipFile(package) as z:
        members=set(z.namelist()); standalone=directory/(typ+'.tif'); encoded=z.read('print/artwork-cmyk.tif')
        if standalone.exists(): check(encoded==standalone.read_bytes(),'Standalone export differs from press TIFF')
        job=json.loads(z.read('job.json'))
        check(job['template']==typ and job['sourceDpi'] and min(job['sourceDpi'].values())>=300,'Effective source image DPI')
        tiff=Image.open(io.BytesIO(encoded));icc=tiff.info['icc_profile']
        check(tiff.mode=='CMYK' and tiff.tag_v2[262]==5 and tiff.tag_v2[332]==1 and tiff.tag_v2[259]==8 and tiff.tag_v2[317]==2,'Native CMYK TIFF with lossless Deflate and horizontal prediction')
        check(hashlib.sha256(icc).hexdigest()==ICC_SHA,'TIFF ICC profile')
        dpi=list(map(float,[tiff.tag_v2[282],tiff.tag_v2[283]]))
        check(min(dpi)>=300 and np.allclose([tiff.width*25.4/dpi[0],tiff.height*25.4/dpi[1]],[w,h],atol=1e-4,rtol=0),'TIFF 1:1 dimensions')
        imgs={}
        readers={}
        for name,slug in [('print/artwork-cmyk.pdf',0),('print/artwork-cmyk-marked.pdf',10),('proof/overlay.pdf',0),('die/cut-crease.pdf',0)]:
            reader=PdfReader(io.BytesIO(z.read(name)));pg=reader.pages[0];readers[name]=reader
            check(len(reader.pages)==1,'One sheet per file')
            check_boxes(pg,w,h,bleed,slug)
            if name.startswith('die/'):
                check('/XObject' not in pg['/Resources'] or not pg['/Resources']['/XObject'],'Die includes bitmap')
            else: imgs[name]=check_pdf_images(reader,tiff,w,h,slug)
        clean=readers['print/artwork-cmyk.pdf'].pages[0]
        clean_ops={op for _,op in clean.get_contents().operations}
        check(clean_ops.issubset({b'q',b'Q',b'cm',b'Do',b'w',b'G'}),'Clean art paints annotations/marks')
        mark_report=marks(readers['print/artwork-cmyk-marked.pdf'].pages[0],w,h,bleed,10)
        die=segments(readers['die/cut-crease.pdf'].pages[0]);cut_and_fold=dxf_entities(z.read('die/cut-crease.dxf'))
        check(die==cut_and_fold,'PDF and DXF die geometry disagree')
        check(segments(readers['proof/overlay.pdf'].pages[0])==die,'Overlay die geometry does not register')
        ref=Image.open(io.BytesIO(z.read('proof/3d.png'))).convert('RGB')
        check(min(ref.size)>100 and np.asarray(ref.resize((64,64))).std()>5,'3D preview is empty')
        ink_report=check_ink(tiff,layout,w,h)
        # Rasterize the actual PDF through Poppler and separately soft-proof the TIFF with its embedded ICC.
        target=directory/(typ+'-audit'); target.mkdir(exist_ok=True)
        (target/'bleed-measurements.json').write_text(json.dumps(ink_report.pop('bleed_measurements'),indent=2),encoding='utf8')
        sheet=target/'paper.pdf'; sheet.write_bytes(z.read('print/artwork-cmyk.pdf'))
        icc_file=Path(__file__).resolve().parents[1]/'src/assets/ISOcoated_v2_300_bas.icc'
        subprocess.run([os.environ.get('PDFTOPPM','pdftoppm'),'-r','72','-singlefile','-png','-defaultcmykprofile',str(icc_file),str(sheet),str(target/'pdf')],check=True)
        sheet.unlink()
        proof=Image.open(target/'pdf.png').convert('RGB')
        tiff_read=ImageCms.profileToProfile(tiff.resize(proof.size,Image.Resampling.BOX),ImageCms.getOpenProfile(io.BytesIO(icc)),ImageCms.createProfile('sRGB'),renderingIntent=1,outputMode='RGB',flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)
        tiff_read.save(target/'tiff.png')
        dif=np.abs(np.asarray(proof,dtype=np.int16)-np.asarray(tiff_read,dtype=np.int16)).max(axis=2)
        p95=float(np.percentile(dif,95));check(p95<16,'Rendered PDF/TIFF exhibit material color/polarity difference')
        return {'template':typ,'members':sorted(members),'zip_sha256':hashlib.sha256(package.read_bytes()).hexdigest(),
            'page_mm':[w,h],'trim_mm':[w-6,h-6],'marked_media_mm':[w+20,h+20],'tiff_pixels':list(tiff.size),'dpi_xy':dpi,
            'ICC_SHA256':ICC_SHA,'source_dpi_by_face':job['sourceDpi'],'standalone_tiff_compared':standalone.exists(),'PDF_images_dpi':imgs,'marks':mark_report,
            'line_or_rect_edges':sum(die[0].values()),'circle_entities':sum(die[1].values()),'rendered_max_channel_error_p95':p95,**ink_report}

if __name__=='__main__':
    directory=Path(sys.argv[1]);result=[]
    for candidate in (sys.argv[2:] or ['tuck-straight','mailer-0427','lid-base']):
        entry=verify(directory,candidate);result.append(entry);print(json.dumps(entry))
    (directory/'verified-files.json').write_text(json.dumps(result,indent=2),encoding='utf8')
