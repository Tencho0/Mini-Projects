"""Прави снимките на сайта от одобрените в docs/design/img. Пуска се от src: python scripts/images.py"""
from pathlib import Path
from PIL import Image

SRC, OUT = Path('../docs/design/img'), Path('public/img')
COURSE = 'ot-adem-do-yusuf'
LESSONS = 'adem idris nuh hud salih ibrahim lut ismail yakub yusuf'.split()

def save(name, to, width, q=76, ratio=None):
    im = Image.open(SRC / f'{name}.webp').convert('RGB')
    if ratio:  # кадър точно като видеото, за да няма черни ивици
        h = round(im.width / ratio)
        top = (im.height - h) // 2
        im = im.crop((0, top, im.width, top + h)) if h <= im.height else im
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    (OUT / to).parent.mkdir(parents=True, exist_ok=True)
    im.save(OUT / to, quality=q, method=6)

for w, q in ((900, 74), (1500, 66), (2000, 62)): save('quran-light', f'hero-{w}.webp', w, q)
for n in ('family', 'prayer', 'quran-stand'): save(n, f'{n}.webp', 1100)
save('cover-adem-yusuf', f'{COURSE}/cover.webp', 720)
for n in LESSONS:
    save(n, f'{COURSE}/{n}.webp', 1100, ratio=16 / 9)
    save(n, f'{COURSE}/{n}-s.webp', 300)
