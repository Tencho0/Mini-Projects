"""Рендер на корици: пейзаж от височинна карта, без хора и без външни услуги.
python landscape.py <сцена> <ширина> <височина> <изход.webp>
"""
import sys
import numpy as np
from PIL import Image, ImageFilter
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter, map_coordinates

hx = lambda s: np.array([int(s[i:i + 2], 16) for i in (1, 3, 5)]) / 255.0

SCENES = {
    # небе: (позиция от зенита до хоризонта, цвят); lit/shade: осветена и сенчеста страна
    'dawn': dict(seed=52, kind='dune', amp=34, cam=46, pitch=.44, sky=[(0, '#0c2730'), (.42, '#1d4650'), (.72, '#8a5f74'), (.9, '#e59a8c'), (1, '#f9d8c2')],
                 lit='#f7b59b', mid='#8d4f63', shade='#123440', fog='#e39f92', sun=(.70, .985, .046), moon=(.20, .20, .026), stars=11, path=True),
    'mountains': dict(seed=21, kind='ridge', amp=95, cam=62, pitch=.42, sky=[(0, '#2a1730'), (.45, '#66283f'), (.76, '#c25b58'), (1, '#f7cda6')],
                      lit='#e08d74', mid='#7d3246', shade='#2a1830', fog='#dc9a85', sun=(.30, .93, .036), moon=None, stars=0, path=True),
    'water': dict(seed=33, kind='sea', amp=5.5, cam=16, pitch=.46, sky=[(0, '#0b2433'), (.5, '#245a69'), (.82, '#8fb9b4'), (1, '#e9ecd9')],
                  lit='#d3e8dd', mid='#4d8f97', shade='#0e3444', fog='#a9c9c2', sun=None, moon=(.66, .52, .055), stars=0, path=False),
}


# Началната страница: същият пейзаж, но небето е чисто там, където стои текстът.
SCENES['hero'] = dict(SCENES['dawn'], moon=None, stars=0, sun=(.74, .985, .036), pitch=.35,
                       sky=[(0, '#0c2730'), (.6, '#143945'), (.78, '#2f4a5b'), (.88, '#87607a'), (.95, '#e59a8c'), (1, '#f9d8c2')])
SCENES['hero-wide'] = dict(SCENES['dawn'], moon=(.735, .20, .030), sun=(.80, .985, .050), pitch=.36,
                           sky=[(0, '#0c2730'), (.6, '#143945'), (.78, '#2f4a5b'), (.88, '#87607a'), (.95, '#e59a8c'), (1, '#f9d8c2')],
                           pts=[(.665, .66), (.68, .10), (.79, .10), (.745, .50), (.80, .33), (.86, .15), (.84, .52), (.89, .27), (.93, .12), (.95, .44), (.98, .30)])
# Пътят излиза долу точно в средата, за да се свърже със списъка с уроци.
SCENES['hero']['way'] = ([6, 60, 125, 165, 215, 290, 400, 540, 900], [0, 0, 0, 9, -9, 16, 0, 34, 70])
SCENES['hero-wide']['way'] = ([6, 100, 200, 270, 330, 400, 500, 620, 900], [0, 0, 0, 0, 9, -12, 20, 4, 60])
SCENES['poster'] = dict(SCENES['dawn'], seed=27)            # друг кадър от същия свят
SCENES['valley'] = dict(SCENES['mountains'], sun=(.80, .93, .034), pitch=.46)
SCENES['dawn']['seed'] = 5                                     # корицата: голямата осветена дюна


def noise(rng, n, scale):
    f = np.fft.fft2(rng.standard_normal((n, n)))
    k = np.hypot(np.fft.fftfreq(n)[:, None], np.fft.fftfreq(n)[None]) * n
    out = np.fft.ifft2(f * np.exp(-(k / scale) ** 2)).real
    return (out - out.mean()) / out.std()


def terrain(s, n=2048):
    rng = np.random.default_rng(s['seed'])
    y, x = np.mgrid[0:n, 0:n] / n
    warp = noise(rng, n, 5)
    if s['kind'] == 'dune':
        def dunes(freq, slant, w):
            p = (y * freq + slant * np.sin(2 * np.pi * x) * .35 + w * warp * .22 + x * round(freq * .3)) % 1
            crest = np.where(p < .72, (p / .72) ** 1.6, ((1 - p) / .28) ** 1.15)   # полегат към вятъра, стръмен зад билото
            return crest
        big = dunes(9, 1, 2.0) * (.6 + .4 * np.clip(noise(rng, n, 4), -1, 1.4))
        h = big + .16 * dunes(19, -.8, 3) + .006 * np.sin(2 * np.pi * (y * 210 + 7 * warp))
        return gaussian_filter(h, 3.2, mode='wrap')
    if s['kind'] == 'ridge':
        h = sum((1 - np.abs(np.clip(noise(rng, n, 5 * 2 ** o), -2, 2)) / 2) ** 2.4 * .52 ** o for o in range(5))
        return gaussian_filter(h / 1.6, 1.6, mode='wrap')
    waves = sum(np.sin(2 * np.pi * (y * f + x * g) + p + 1.3 * warp) / f ** .62 for f, g, p in ((26, 3, 0), (41, -5, 1), (67, 8, 2), (103, -11, 4)))
    return waves / 2.2 * 9 + .1 * noise(rng, n, 160)


def render(s, W, H):
    ss = 2
    w, h = W * ss, H * ss
    hm = terrain(s) * s['amp']
    n = hm.shape[0]
    cell = 1024 / n
    gy, gx = np.gradient(hm, cell)
    horizon = int(h * (1 - s['pitch']))
    focal = max(w, h) * .95
    z = np.geomspace(6, 900, 2600)
    cols = (np.arange(w) - w / 2) / focal
    X = cols[None] * z[:, None] + 300
    Y = np.repeat(z[:, None], w, 1) + 120
    samp = lambda a: map_coordinates(a, [(Y / cell) % n, (X / cell) % n], order=1, mode='grid-wrap')
    height = samp(hm)
    if s['kind'] == 'ridge':   # долина в средата, за да има накъде да се гледа
        height *= np.clip(np.abs(cols[None]) * 2.0 + .22, 0, 1) * np.clip(z[:, None] / 260, .25, 1)
    top = horizon + (s['cam'] + (0 if s['kind'] != 'dune' else 12) - height) * focal / z[:, None]
    front = np.minimum.accumulate(top, 0)
    nx, ny = -samp(gx), -samp(gy)
    nz = np.ones_like(nx) * (1.0 if s['kind'] != 'sea' else .9)
    L = np.sqrt(nx ** 2 + ny ** 2 + nz ** 2)
    sx = ((s['sun'] or s['moon'])[0] - .5) * 1.7
    sun = np.array([sx if s['kind'] != 'dune' else .95, .5, .30]); sun /= np.linalg.norm(sun)
    light = np.clip((nx * sun[0] + ny * sun[1] + nz * sun[2]) / L, 0, 1)
    light = np.clip(light * 1.25 - .06, 0, 1) ** 1.25 if s['kind'] != 'sea' else np.clip(light * 1.6 - .55, 0, 1) ** 1.5
    fog = np.clip((z / z[-1])[:, None] ** (.75 if s['kind'] != 'sea' else .9), 0, 1) * .92
    ramp = [hx(s[k]) for k in ('shade', 'mid', 'lit')]
    col = np.stack([np.interp(light, [0, .5, 1], [c[k] for c in ramp]) for k in range(3)], -1)
    if s['path']:
        t = z / 260
        centre = CubicSpline(*s.get('way', ([6, 50, 110, 190, 300, 480, 900], [-4, 6, -10, 18, 0, 34, 70])))(z)
        off = np.abs(X - 300 - centre[:, None])
        width = .32 + z[:, None] * .0032
        line = np.clip(1.35 - off / width, 0, 1) * np.clip(1.15 - t[:, None] * .45, 0, 1)
        col = col + (np.array([1, .95, .9]) - col) * (line * .92)[..., None]
    col = col + (hx(s['fog']) - col) * fog[..., None]

    yy = np.linspace(0, 1, h)
    pos = np.clip(yy * h / horizon, 0, 1)
    stops = s['sky']
    sky = np.stack([np.interp(pos, [a for a, _ in stops], [hx(c)[k] for _, c in stops]) for k in range(3)], -1)
    img = np.repeat(sky[:, None], w, 1)
    py, px = np.mgrid[0:h, 0:w]
    m = min(w, h)
    for body, tint, glow in ((s['sun'], '#fff1df', .5), (s['moon'], '#f2f1ea', .16)):
        if body:
            cx, cy, r = body[0] * w, body[1] * horizon, body[2] * m
            d = np.hypot(px - cx, py - cy)
            img += (hx(tint) - img) * (glow * np.exp(-(d / (r * 5)) ** 1.1))[..., None]
            img += (hx(tint) - img) * np.clip((r - d) / 1.5 + .5, 0, 1)[..., None]
    if s['stars']:   # единадесетте звезди от съня в сура Юсуф, 12:4
        pts = s.get('pts') or [(.36, .12), (.47, .24), (.58, .09), (.66, .21), (.76, .11), (.87, .19), (.93, .07), (.81, .32), (.55, .37), (.40, .36), (.10, .39)]
        for i, (a, b) in enumerate(pts):
            d = np.hypot(px - a * w, py - b * horizon); r = m * (.0032 + .0014 * (i % 3))
            img += (1 - img) * (np.exp(-(d / r) ** 2) + .22 * np.exp(-d / (r * 3)))[..., None].clip(0, 1)
    rows = np.arange(h)
    for c in range(w):
        f = front[:, c]
        first = np.searchsorted(-f, -rows, side='left')     # първата дълбочина, която покрива реда
        hit = first < len(z)
        img[hit, c] = col[first[hit], c]
    out = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).resize((W, H), Image.LANCZOS)
    a = np.asarray(out).astype(float)
    a += np.random.default_rng(1).normal(0, 2.2, (H, W, 1))   # фино зърно, без ивици в небето
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


if __name__ == '__main__':
    name, W, H, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
    render(SCENES[name], W, H).save(out, quality=86, method=6)
