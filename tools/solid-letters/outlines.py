"""The outlines the solid letters are cut from: Literata's capitals, digits, and ampersand, at one weight.

    uv run --with 'fonttools[woff]' --with skia-pathops tools/solid-letters/outlines.py

Reads the variable font the site already ships and writes apps/web/src/rooms/turnabout/outlines.json: for each
character its advance and its contours, in units of the capitals' height with y up. A contour is a list of points
[x, y] on straight and curved runs already divided finely enough to draw.
"""
import json
from pathlib import Path

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
FONT = ROOT / "apps/web/node_modules/@fontsource-variable/literata/files/literata-latin-opsz-normal.woff2"
OUT = ROOT / "apps/web/src/rooms/turnabout/outlines.json"
CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&"
STEPS = 7  # straight pieces in a curve


def main() -> None:
    font = TTFont(FONT)
    axes = {a.axisTag: (a.minValue, a.maxValue) for a in font["fvar"].axes}
    place = {"wght": 700}
    if "opsz" in axes:
        place["opsz"] = axes["opsz"][1]
    font = instancer.instantiateVariableFont(font, place)
    font.flavor = None
    names = font.getBestCmap()
    glyphs = font.getGlyphSet()
    removeOverlaps(font, [names[ord(c)] for c in CHARACTERS])
    cap = font["OS/2"].sCapHeight or 700

    out = {}
    for c in CHARACTERS:
        name = names[ord(c)]
        pen = DecomposingRecordingPen(glyphs)
        glyphs[name].draw(pen)
        contours, points = [], []
        at = (0, 0)
        for op, args in pen.value:
            if op == "moveTo":
                points = [args[0]]
                at = args[0]
            elif op == "lineTo":
                points.append(args[0])
                at = args[0]
            elif op == "qCurveTo":
                # A run of off-curve points implies on-curve ones half way between them.
                off, last = list(args[:-1]), args[-1]
                for i, control in enumerate(off):
                    end = last if i == len(off) - 1 else tuple((a + b) / 2 for a, b in zip(control, off[i + 1]))
                    for k in range(1, STEPS + 1):
                        t = k / STEPS
                        points.append(tuple((1 - t) ** 2 * p + 2 * (1 - t) * t * q + t * t * r for p, q, r in zip(at, control, end)))
                    at = end
            elif op in ("closePath", "endPath"):
                if points[0] == points[-1]:
                    points.pop()
                contours.append([[round(x / cap, 4), round(y / cap, 4)] for x, y in points])
        out[c] = {"advance": round(glyphs[name].width / cap, 4), "contours": contours}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"{len(out)} characters, {OUT.stat().st_size:,} bytes -> {OUT.relative_to(ROOT)}")


main()
