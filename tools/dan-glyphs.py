"""Draws the letters of the dan icons as paths, so the site needs no font for them: web/src/ui/ladder/glyphs.ts
Font: M PLUS Rounded 1c Black (SIL Open Font License 1.1), from the npm package @fontsource/m-plus-rounded-1c.
Needs fonttools and brotli. Usage: python3 tools/dan-glyphs.py <the package's files folder>"""
import sys
from fontTools.misc.transform import Transform
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

fonts = [TTFont(f"{sys.argv[1]}/m-plus-rounded-1c-{s}-900-normal.woff2") for s in ("latin", "greek")]
out = []
for text in [str(n) for n in range(1, 18)] + list("αβγδεζηθικJ"):
    font = next(f for f in fonts if ord(text[0]) in f.getBestCmap())
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    def draw(pen, t):
        x = 0
        for ch in text:
            g = glyphs[cmap[ord(ch)]]
            g.draw(TransformPen(pen, t.translate(x, 0)))
            x += g.width - 40  # two digits stand a little closer
    box = BoundsPen(glyphs)
    draw(box, Transform())
    x0, y0, x1, y1 = box.bounds
    # its box is centred on 0,0; digits are 100 high, letters as high as they are beside a digit, but no wider or higher than 100 or so
    digit = 730
    k = min(100 / digit, 104 / (x1 - x0), 112 / (y1 - y0))
    if text in "αεικ": k *= 1.22
    pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
    draw(pen, Transform(k, 0, 0, -k, -k * (x0 + x1) / 2, k * (y0 + y1) / 2))
    out.append(f'  "{text}": "{pen.getCommands()}",')
open("web/src/ui/ladder/glyphs.ts", "w").write("// Made by tools/dan-glyphs.py from M PLUS Rounded 1c (SIL Open Font License 1.1). Each is centred on 0,0, and a digit is 100 high.\nexport const GLYPHS: Record<string, string> = {\n" + "\n".join(out) + "\n};\n")
