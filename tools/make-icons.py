#!/usr/bin/env python3
"""Convert the stroke sources in tools/icons-src/*.svg into filled-outline
symbolic icons in icons/dn-<name>-symbolic.svg.

Why: St recolours a symbolic SVG by forcing `fill: <color> !important` on
rect/path/ellipse/circle/polygon (st-icon-theme.c); strokes are not touched,
so stroke-only line art must become filled outlines.

How: every subpath is flattened to a polyline, cut at sharp corners (and every
~100 deg of turning), and each piece becomes a closed "capsule" polygon (offset
by half the stroke width on both sides, round caps at both ends). All capsules
share one orientation and go into one <path> with nonzero fill, so overlaps
union exactly; round caps at the cut points give round joins. One <path> per
opacity group (".35" = inactive part, e.g. the unlit Wi-Fi arcs).

Self-check: each icon is rendered with rsvg-convert both ways (stroke source vs
outlined output) and the alpha masks are compared; the run fails if they
differ by more than MAX_DIFF.

Needs: python3, svgelements (pip), Pillow, rsvg-convert.
Usage: python3 tools/make-icons.py   (from anywhere)
"""
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import svgelements as se
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'tools' / 'icons-src'
OUT = ROOT / 'icons'
HALF_W = 1.65 / 2       # half the mockup's stroke width
STEP = 0.2              # flattening step along curves, in 24-grid units
SHARP = math.radians(20)  # a turn larger than this is a corner (cut + round join)
MAX_TURN = math.radians(100)  # cut long curves so each capsule stays a simple polygon
CAP_STEPS = 16
MAX_DIFF = 0.02         # max fraction of differing mask pixels vs the stroke render


def sub(a, b): return (a[0] - b[0], a[1] - b[1])
def add(a, b): return (a[0] + b[0], a[1] + b[1])
def mul(a, k): return (a[0] * k, a[1] * k)
def norm(a):
    length = math.hypot(*a)
    return (a[0] / length, a[1] / length)
def perp(t): return (-t[1], t[0])
def turn(t1, t2): return abs(math.atan2(t1[0] * t2[1] - t1[1] * t2[0], t1[0] * t2[0] + t1[1] * t2[1]))


def subpaths(path):
    """Yield (points, closed) per subpath; points are the flattened polyline,
    with segment boundaries kept as vertices."""
    pts, closed = [], False
    for seg in path.segments():
        if isinstance(seg, se.Move):
            if len(pts) > 1:
                yield pts, closed
            pts, closed = [tuple(seg.end)], False
        elif isinstance(seg, se.Close):
            if seg.end is not None and math.dist(pts[-1], tuple(seg.end)) > 1e-6:
                pts.append(tuple(seg.end))
            closed = True
        elif isinstance(seg, se.Line):
            pts.append(tuple(seg.end))
        else:  # Arc / CubicBezier / QuadraticBezier
            n = max(2, math.ceil(seg.length() / STEP))
            pts.extend(tuple(seg.point(i / n)) for i in range(1, n + 1))
    if len(pts) > 1:
        yield pts, closed


def pieces(pts, closed):
    """Cut a polyline at sharp corners and after MAX_TURN of accumulated turning."""
    pts = [p for i, p in enumerate(pts) if i == 0 or math.dist(p, pts[i - 1]) > 1e-6]
    if closed and math.dist(pts[0], pts[-1]) < 1e-6:
        pts[-1] = pts[0]
    if len(pts) < 2:
        return [pts * 2]  # a lone point still gets a round dot
    if closed:
        # start the walk at a sharp corner if there is one, so no piece wraps it
        ring = pts[:-1]
        k = len(ring)
        best = max(range(k), key=lambda i: turn(norm(sub(ring[i], ring[i - 1])), norm(sub(ring[(i + 1) % k], ring[i]))))
        ring = ring[best:] + ring[:best]
        pts = ring + [ring[0]]
    out, cur, acc = [], [pts[0]], 0.0
    for i in range(1, len(pts)):
        cur.append(pts[i])
        if i == len(pts) - 1:
            break
        a = turn(norm(sub(pts[i], pts[i - 1])), norm(sub(pts[i + 1], pts[i])))
        acc += a
        if a > SHARP or acc > MAX_TURN:
            out.append(cur)
            cur, acc = [pts[i]], 0.0
    out.append(cur)
    return out


def capsule(pts):
    """Closed polygon of a stroked open polyline: left side, end cap, right side back, start cap."""
    if math.dist(pts[0], pts[-1]) < 1e-9 and len(pts) <= 2:
        c = pts[0]
        return [add(c, mul((math.cos(a), math.sin(a)), HALF_W))
                for a in (2 * math.pi * i / (2 * CAP_STEPS) for i in range(2 * CAP_STEPS))]
    left, right = [], []
    n = len(pts)
    for i, p in enumerate(pts):
        if i == 0:
            off = mul(perp(norm(sub(pts[1], p))), HALF_W)
        elif i == n - 1:
            off = mul(perp(norm(sub(p, pts[i - 1]))), HALF_W)
        else:
            n1, n2 = perp(norm(sub(p, pts[i - 1]))), perp(norm(sub(pts[i + 1], p)))
            bis = norm(add(n1, n2))
            off = mul(bis, HALF_W / max(0.2, bis[0] * n1[0] + bis[1] * n1[1]))
        left.append(add(p, off))
        right.append(sub(p, off))

    def cap(center, from_pt):
        a0 = math.atan2(from_pt[1] - center[1], from_pt[0] - center[0])
        return [add(center, mul((math.cos(a0 - math.pi * k / CAP_STEPS), math.sin(a0 - math.pi * k / CAP_STEPS)), HALF_W))
                for k in range(1, CAP_STEPS)]

    return left + cap(pts[-1], left[-1]) + right[::-1] + cap(pts[0], right[0])


def area(poly):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1])) / 2


def outline(src):
    """{opacity: [polygons]} for one source file."""
    groups = {}
    for el in se.SVG.parse(str(src)).elements():
        if not isinstance(el, se.Shape):
            continue
        op = float(el.values.get('opacity', 1))
        for pts, closed in subpaths(se.Path(el)):
            for piece in pieces(pts, closed):
                poly = capsule(piece)
                groups.setdefault(op, []).append(poly if area(poly) > 0 else poly[::-1])
    return groups


def fmt(v):
    s = f'{v:.3f}'.rstrip('0').rstrip('.')
    return '0' if s in ('', '-0') else s


def to_svg(groups):
    paths = []
    for op in sorted(groups, reverse=True):  # opaque first, dimmed parts after
        d = ''.join('M' + 'L'.join(f'{fmt(x)} {fmt(y)}' for x, y in poly) + 'Z' for poly in groups[op])
        attr = '' if op == 1 else f' opacity="{fmt(op)}"'
        paths.append(f'<path{attr} d="{d}"/>')
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">'
            + ''.join(paths) + '</svg>\n')


def mask(svg_path, tmp):
    png = Path(tmp) / (svg_path.stem + '.png')
    subprocess.run(['rsvg-convert', '-w', '240', '-h', '240', '-o', str(png), str(svg_path)], check=True)
    return Image.open(png).getchannel('A')


def main():
    OUT.mkdir(exist_ok=True)
    worst = 0.0
    with tempfile.TemporaryDirectory() as tmp:
        for src in sorted(SRC.glob('*.svg')):
            dst = OUT / f'dn-{src.stem}-symbolic.svg'
            dst.write_text(to_svg(outline(src)))
            a, b = mask(src, tmp).getdata(), mask(dst, tmp).getdata()
            ink = sum(1 for v in a if v > 40) or 1  # > 40 so the .35-opacity parts count too
            diff = sum(1 for u, v in zip(a, b) if abs(u - v) > 64) / ink
            worst = max(worst, diff)
            print(f'{dst.name:40s} {dst.stat().st_size:6d} B  mask diff {diff:.4f}')
    print(f'worst mask diff {worst:.4f} (limit {MAX_DIFF})')
    if worst > MAX_DIFF:
        sys.exit(1)


if __name__ == '__main__':
    main()
