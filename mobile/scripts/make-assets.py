# Talos brand assets for the mobile app, drawn to match public/styles.css:
# void #04050A, violet/cyan light field, spectral diamond mark (conic cyan→violet→rose→gold).
import numpy as np
from PIL import Image, ImageFilter
OUT = '/var/www/talos/mobile/assets/'
VOID = np.array([4, 5, 10], float)
SPEC = [(0x5C, 0xF2, 0xFF), (0x9B, 0x7B, 0xFF), (0xFF, 0x7A, 0xD0), (0xFF, 0xD2, 0x7A), (0x5C, 0xF2, 0xFF)]

def radial(w, h, cx, cy, rx, ry, color, alpha):
    y, x = np.mgrid[0:h, 0:w].astype(float)
    d = np.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2)
    a = np.clip(1 - d / 0.6, 0, 1) ** 1.6 * alpha
    return a[..., None], np.array(color, float)

def sky(w, h):
    img = np.broadcast_to(VOID, (h, w, 3)).copy()
    for cx, cy, rx, ry, col, al in [(0.75, 0.2, 0.9, 0.55, (155, 123, 255), 0.30), (0.15, 0.85, 0.8, 0.45, (92, 242, 255), 0.14)]:
        a, c = radial(w, h, cx * w, cy * h, rx * w, ry * h, col, al)
        img = img * (1 - a) + c * a
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))

def conic(size):
    y, x = np.mgrid[0:size, 0:size].astype(float)
    ang = (np.degrees(np.arctan2(x - size / 2, -(y - size / 2))) % 360) / 360 * 4
    i = np.floor(ang).astype(int); t = (ang - i)[..., None]
    c0 = np.array(SPEC, float)[i]; c1 = np.array(SPEC, float)[i + 1]
    return c0 * (1 - t) + c1 * t

def mark(size, glow=True, bg=None):
    """Rounded square of spectrum, rotated 45° (the .mark diamond), with a violet halo."""
    s = int(size * 0.5)
    sq = Image.fromarray(conic(s).astype(np.uint8)).convert('RGBA')
    m = Image.new('L', (s, s), 0)
    from PIL import ImageDraw
    ImageDraw.Draw(m).rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.3), fill=255)
    sq.putalpha(m)
    sq = sq.rotate(45, resample=Image.BICUBIC, expand=True)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0) if bg is None else bg)
    if glow:
        halo = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        h = Image.new('RGBA', sq.size, (155, 123, 255, 0)); h.putalpha(sq.getchannel('A').point(lambda v: int(v * 0.85)))
        halo.paste(h, ((size - sq.width) // 2, (size - sq.height) // 2), h)
        halo = halo.filter(ImageFilter.GaussianBlur(size * 0.07))
        canvas = Image.alpha_composite(canvas, halo)
    canvas.alpha_composite(sq, ((size - sq.width) // 2, (size - sq.height) // 2))
    return canvas

sky(1290, 2796).save(OUT + 'sky.png', optimize=True)
mark(192).save(OUT + 'mark.png', optimize=True)
icon = sky(1024, 1024).convert('RGBA'); icon = Image.alpha_composite(icon, mark(1024).resize((1024, 1024)))
icon.convert('RGB').save(OUT + 'icon.png', optimize=True)
mark(1024).save(OUT + 'splash-icon.png', optimize=True)
fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)); fg.alpha_composite(mark(680), (172, 172)); fg.save(OUT + 'android-icon-foreground.png', optimize=True)
sky(1024, 1024).save(OUT + 'android-icon-background.png', optimize=True)
mono = mark(680, glow=False).getchannel('A'); mf = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0)); w = Image.new('RGBA', (680, 680), (255, 255, 255, 255)); w.putalpha(mono); mf.alpha_composite(w, (172, 172)); mf.save(OUT + 'android-icon-monochrome.png', optimize=True)
mark(64).save(OUT + 'favicon.png', optimize=True)
print('ok')
