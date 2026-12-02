"""Quality and speed check on invented lines: python try_emuru.py  ->  emuru-check.png

Each group of three rows: the style line, Emuru's redraw of new text, the real font.
"""
import time
from PIL import Image, ImageDraw, ImageFont
from common import load, redraw

STYLE = 'Invoice total due by Friday'
TEXT = 'Réglé le 3 août : 1 450 euros'
FONTS = ['DejaVuSerif.ttf', 'arial.ttf', 'times.ttf', 'georgia.ttf', 'cour.ttf', 'verdana.ttf']


def font(name, px):
    for candidate in (name, 'C:/Windows/Fonts/' + name, '/usr/share/fonts/truetype/dejavu/' + name):
        try:
            return ImageFont.truetype(candidate, px)
        except OSError:
            pass


def line(text, f):
    im = Image.new('RGB', (int(f.getlength(text)) + 16, 64), 'white')
    ImageDraw.Draw(im).text((8, 8), text, font=f, fill='black')
    return im


model = load()
rows, times = [], []
for name in FONTS:
    f = font(name, 44)
    if not f:
        continue
    style = line(STYLE, f)
    t = time.time()
    out = redraw(model, style, STYLE, TEXT)
    times.append(time.time() - t)
    print(f'{name}: {times[-1]:.1f} s', flush=True)
    rows += [style, out.convert('RGB'), line(TEXT, f)]
grid = Image.new('RGB', (max(r.width for r in rows), sum(r.height + 6 for r in rows)), '#ddd')
y = 0
for r in rows:
    grid.paste(r, (0, y))
    y += r.height + 6
grid.save('emuru-check.png')
print(f'average {sum(times) / len(times):.1f} s per line; see emuru-check.png')
