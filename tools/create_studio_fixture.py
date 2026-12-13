from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase import pdfmetrics
from reportlab.lib.units import mm
import sys
pdfmetrics.registerFont(TTFont("Chinese","C:/Windows/Fonts/msyh.ttc",subfontIndex=0))
c=Canvas(sys.argv[1],pagesize=(90*mm,54*mm))
c.setFillColorRGB(.08,.28,.28)
c.rect(0,0,90*mm,54*mm,fill=1,stroke=0)
c.setFillColorRGB(1,.89,.64)
c.setFont("Chinese",23)
c.drawCentredString(45*mm,29*mm,"春茶礼盒 · 云雾")
c.setFont("Chinese",11)
c.drawCentredString(45*mm,15*mm,"净含量 120 克    2026")
c.showPage()
c.save()
