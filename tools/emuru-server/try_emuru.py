"""Quality and speed check on invented lines.

  python try_emuru.py           whole new lines           -> emuru-check.png
  python try_emuru.py --short   words and amounts only    -> emuru-check-short.png
                                (what Bide would ask for: the part of a line that changes)

Each group of three rows: the style line, Emuru's redraw, the real font.
EMURU_PRECISION=fp32 compares with the GPU default (bf16). EMURU_STYLE sets the style line.
"""
import os
import sys
import time
from PIL import Image, ImageDraw, ImageFont
from common import load, redraw

SHORT = '--short' in sys.argv
# The default has no digits; EMURU_STYLE sets a line like a document's own (digits, capitals).
STYLE = os.environ.get('EMURU_STYLE', 'Invoice total due by Friday')
TEXTS = ['1 450', 'août', 'Lundi 14', 'Garnier', '2027'] if SHORT else ['Réglé le 3 août : 1 450 euros']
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
    for text in TEXTS:
        t = time.time()
        out = redraw(model, style, STYLE, text)
        times.append(time.time() - t)
        print(f'{name} "{text}": {times[-1]:.1f} s', flush=True)
        rows += [style, (out or Image.new('RGB', (8, 64), 'red')).convert('RGB'), line(text, f)]
out_name = 'emuru-check-short.png' if SHORT else 'emuru-check.png'
grid = Image.new('RGB', (max(r.width for r in rows), sum(r.height + 6 for r in rows)), '#ddd')
y = 0
for r in rows:
    grid.paste(r, (0, y))
    y += r.height + 6
grid.save(out_name)
print(f'average {sum(times) / len(times):.1f} s per redraw; see {out_name}')
