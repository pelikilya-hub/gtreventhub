# Фото для меню Stone Shop: stone-photos/*.jpg -> public/stone/img/*.webp
#
# Исходники — студийные кадры шишек на белом столе (CC BY / CC BY-SA,
# список в stone-photos/SOURCES.txt). Меню тёмное, «ночь Full Moon», поэтому
# белый стол мы «переосвещаем»: находим шишку маской и гасим всё вокруг до
# тёмно-фиолетовой студии. Ошибка маски не даёт резкого выреза — фон
# остаётся настоящим, только притушенным, поэтому края выглядят живыми.
#
# На выходе для каждого товара:
#   <name>-card.webp — квадрат ~720px, шишка по центру (карточки и шторка);
#   <name>-full.webp — длинная сторона 2048 (Lanczos ×2 + UnsharpMask +
#                      мягкий контраст/насыщенность) для фото-макро с зумом.
# Для атмосферы: <name>-bg.webp — притушенный, чуть размытый, приглушённый
# по цвету кадр; неоновый тон накладывается уже в CSS.
#
# Запуск: python3 scripts/stone-photos.py   (нужны Pillow и numpy)
import os, shutil
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = f"{REPO}/stone-photos"
OUT = f"{REPO}/public/stone/img"

# Шишки на столе: маска + переосвещение.
#   bottom — шишка касается нижнего края, стол там не сэмплируем;
#   chrom  — допуск по оттенку для цветной тени (персиковый стол у Banana Kush);
#   hfrac  — где считать горизонт между задником и столом (доля перепада яркости).
BUDS = {
    "og-kush": {},
    "blue-dream": {},
    "mango-dream": {},
    "banana-kush": {"chrom": 30, "hfrac": 0.5},
    "blackberry-kush": {"bottom": False},
    "white-widow-x-og-kush": {},
}

# Концентраты в баночках: кадр уже «макро», только кадрируем и гасим углы.
#   c — центр кропа (доли), s — сторона квадрата в долях короткой стороны;
#   tame — придавить белые блики стекла, warm — тёплый тон бликам.
JARS = {
    "kief": {"c": (0.52, 0.48), "s": 0.80, "vig": 0.55},
    "rosin-gold": {"c": (0.50, 0.46), "s": 0.70, "vig": 0.70, "tame": 0.80, "warm": (255, 232, 190)},
    "rosin-amber": {"c": (0.52, 0.44), "s": 0.82, "vig": 0.45},
    "rosin-drop": {"c": (0.47, 0.42), "s": 0.74, "vig": 0.62, "tame": 0.74, "warm": (255, 222, 170)},
}

# Атмосфера: фон слайдов, полосы разделов, интро макро.
BG = ["purple-plant", "nugs-frosty", "nugs-orange", "nugs-green", "nugs-purple", "nugs-bowl",
      "jars-preroll", "jars-hemp", "mason-jars", "zookies", "flower-plant", "white-widow-trichomes"]

STUDIO = (9, 6, 15)  # цвет «ночной студии» под шишкой


def kmeans(px, k=16):
    rng = np.random.default_rng(1)
    c = px[rng.choice(len(px), min(k, len(px)), replace=False)].copy()
    for _ in range(10):
        lab = ((px[:, None, :] - c[None]) ** 2).sum(-1).argmin(1)
        for i in range(len(c)):
            m = px[lab == i]
            if len(m):
                c[i] = m.mean(0)
    return c


def horizon(s, frac=0.2):
    """Строка, где тёмный задник переходит в светлый стол (по боковым полосам)."""
    h, w, _ = s.shape
    b = max(4, w // 40)
    side = np.concatenate([s[:, :b], s[:, -b:]], 1).mean((1, 2))
    sm = np.convolve(side, np.ones(9) / 9, "same")
    top, bot = np.median(sm[: h // 8]), np.median(sm[-h // 4 :])
    idx = np.where(sm[h // 10 :] > top + frac * (bot - top))[0]
    return int(idx[0] + h // 10) if len(idx) else h // 3


def fill_from(m, seeds):
    """Заливаем фон от краёв: всё, куда заливка не дошла, — шишка (закрывает дыры)."""
    inv = m.point(lambda v: 255 - v)
    for p in seeds:
        if inv.getpixel(p) == 255:
            ImageDraw.floodfill(inv, p, 128)
    return inv.point(lambda v: 0 if v == 128 else 255)


def bud_alpha(im, bottom=True, thr=40, chroma=24, chrom=9, hfrac=0.2):
    """Мягкая маска шишки. Ниже горизонта — ключ по цвету стола и серым теням,
    выше — мягкий ключ по яркости (задник и так тёмный, ошибки там не видны)."""
    small = im.resize((im.width // 2, im.height // 2), Image.BILINEAR)
    s = np.asarray(small).astype(np.float32)
    h, w, _ = s.shape
    hy = horizon(s, hfrac)
    b = max(4, w // 40)
    parts = [s[hy + 6 :, :b].reshape(-1, 3), s[hy + 6 :, -b:].reshape(-1, 3)]
    if bottom:
        parts.append(s[-b:].reshape(-1, 3))
    pal = kmeans(np.concatenate(parts), 16)
    lum = s.mean(-1)
    ch = s.max(-1) - s.min(-1)
    d = np.full((h, w), 1e9, np.float32)
    for c in pal:
        d = np.minimum(d, np.sqrt(((s - c) ** 2).sum(-1)))
    # хроматичность: тень на столе того же оттенка, только темнее
    cs = s / (s.sum(-1, keepdims=True) + 1)
    cp = pal / (pal.sum(-1, keepdims=True) + 1)
    dc = np.full((h, w), 1e9, np.float32)
    for c in cp:
        dc = np.minimum(dc, np.sqrt(((cs - c) ** 2).sum(-1)) * 255)
    k1 = np.clip((thr + 12 - d) / 24, 0, 1)
    k2 = np.clip((chroma + 8 - ch) / 16, 0, 1) * (lum > 30)
    k3 = np.clip((chrom - dc) / 6, 0, 1) * (lum > 45)
    obj = 1 - np.maximum.reduce([k1, k2, k3])
    yy = np.arange(h)[:, None] * np.ones((1, w))
    hard = Image.fromarray((((obj > 0.5) | (yy < hy - 6)) * 255).astype(np.uint8))
    hard = hard.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))   # закрыть щели
    hard = hard.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(9))   # убрать крошки
    seeds = [(0, y) for y in range(hy + 8, h, 8)] + [(w - 1, y) for y in range(hy + 8, h, 8)]
    if bottom:
        seeds += [(x, h - 1) for x in range(0, w, 8)]
    hard = fill_from(hard, seeds)
    core = np.asarray(hard.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(4))).astype(np.float32) / 255
    near = np.asarray(hard.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(2))).astype(np.float32) / 255
    a_tab = np.maximum(core, obj * near)
    lb = np.percentile(lum[: max(6, hy // 3)], 92)
    a_back = Image.fromarray((np.clip((lum - (lb + 8)) / 50, 0, 1) * 255).astype(np.uint8))
    a_back = np.asarray(a_back.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.5))).astype(np.float32) / 255
    t = np.clip((yy - (hy - 8)) / 10, 0, 1)
    a = a_back * (1 - t) + a_tab * t
    A = Image.fromarray((a * 255).astype(np.uint8)).resize(im.size, Image.BICUBIC)
    return A.filter(ImageFilter.GaussianBlur(1.0))


def relight(im, A, keep=0.16):
    """Шишка как есть, вокруг — притушенный и приглушённый по цвету исходный фон."""
    g = im.convert("L").convert("RGB")
    dark = Image.blend(Image.new("RGB", im.size, STUDIO), Image.blend(g, im, 0.35), keep)
    return Image.composite(im, dark, A)


def vignette(im, strength=0.5, power=2.2):
    """Мягко гасим края — кадр растворяется в тёмном интерфейсе."""
    w, h = im.size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2) / np.sqrt(2)
    k = 1 - strength * np.clip(r, 0, 1) ** power
    a = np.asarray(im).astype(np.float32)
    base = np.array(STUDIO, np.float32)
    a = base + (a - base) * k[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def tame(im, white=0.86):
    """Придавить белые: на тёмном экране чистый белый режет глаз."""
    knee, top = 150, 255 * white
    lut = [i if i <= knee else round(knee + (i - knee) * (top - knee) / (255 - knee)) for i in range(256)]
    return im.point(lut * 3)


def grade(im, contrast=1.06, color=1.08):
    im = ImageEnhance.Contrast(im).enhance(contrast)
    return ImageEnhance.Color(im).enhance(color)


def square(im, cx, cy, side):
    """Квадратный кроп; если квадрат больше кадра — поля из размытого кадра."""
    side = int(side)
    if side <= min(im.size):
        x0 = int(min(max(cx - side / 2, 0), im.width - side))
        y0 = int(min(max(cy - side / 2, 0), im.height - side))
        return im.crop((x0, y0, x0 + side, y0 + side))
    amb = im.resize((side, side), Image.BILINEAR).filter(ImageFilter.GaussianBlur(side / 24))
    amb = ImageEnhance.Brightness(amb).enhance(0.8)
    x0, y0 = int(round(side / 2 - cx)), int(round(side / 2 - cy))
    x0 = min(max(x0, side - im.width), 0) if im.width >= side else (side - im.width) // 2
    y0 = min(max(y0, side - im.height), 0) if im.height >= side else (side - im.height) // 2
    edge = max(8, side // 40)
    mm = Image.new("L", (im.width - 2 * edge, im.height - 2 * edge), 255)
    m = Image.new("L", im.size, 0)
    m.paste(mm, (edge, edge))
    m = m.filter(ImageFilter.GaussianBlur(edge / 2))
    amb.paste(im, (x0, y0), m)
    return amb


def subject_box(A):
    """Центр и габариты шишки по маске (для квадратного кропа)."""
    a = np.asarray(A) > 128
    ys, xs = np.where(a)
    if not len(xs):
        return A.width / 2, A.height / 2, A.width, A.height
    x0, x1 = np.percentile(xs, [1, 99])
    y0, y1 = np.percentile(ys, [1, 99])
    return (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0


def save(im, name, q=85):
    path = f"{OUT}/{name}.webp"
    im.save(path, "WEBP", quality=q, method=6)
    return os.path.getsize(path)


def upscale(im, long=2048):
    k = long / max(im.size)
    if k > 1.001:
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        im = im.filter(ImageFilter.UnsharpMask(radius=2.2, percent=70, threshold=2))
    elif k < 0.999:
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    return im


def main():
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for name, kw in BUDS.items():
        im = Image.open(f"{SRC}/{name}.jpg").convert("RGB")
        A = bud_alpha(im, **kw)
        cx, cy, bw, bh = subject_box(A)
        size = max(bh, min(bw, bh * 1.45))  # длинную шишку чуть подрезаем по краям, чтобы заполнила кадр
        card = relight(im, A, 0.16)
        card = square(card, cx, cy + size * 0.02, size * 1.2)
        card = vignette(grade(card.resize((720, 720), Image.LANCZOS), 1.05, 1.06), 0.55)
        total += save(card, f"{name}-card", 85)
        full = relight(im, A, 0.22)
        full = vignette(grade(upscale(full), 1.06, 1.08), 0.5, 2.6)
        total += save(full, f"{name}-full", 85)
        print(f"bud  {name}: card+full ok")
    for name, o in JARS.items():
        im = Image.open(f"{SRC}/{name}.jpg").convert("RGB")
        if o.get("tame"):
            im = tame(im, o["tame"])
        if o.get("warm"):  # белое стекло -> тёплое золото, в тон розину
            im = ImageChops.multiply(im, Image.new("RGB", im.size, o["warm"]))
        side = min(im.size) * o["s"]
        card = square(im, im.width * o["c"][0], im.height * o["c"][1], side)
        card = vignette(grade(card.resize((720, 720), Image.LANCZOS), 1.06, 1.06), o["vig"] + 0.15)
        total += save(card, f"{name}-card", 85)
        full = vignette(grade(upscale(im), 1.05, 1.06), o["vig"], 2.6)
        total += save(full, f"{name}-full", 85)
        print(f"jar  {name}: card+full ok")
    for name in BG:
        im = Image.open(f"{SRC}/{name}.jpg").convert("RGB")
        k = 1400 / max(im.size)
        if k < 1:
            im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        im = im.filter(ImageFilter.GaussianBlur(0.8))
        im = ImageEnhance.Color(im).enhance(0.6)
        im = ImageEnhance.Brightness(im).enhance(0.62)
        im = ImageEnhance.Contrast(im).enhance(1.12)
        total += save(im, f"{name}-bg", 68)
        print(f"bg   {name}: ok")
    shutil.copy(f"{SRC}/SOURCES.txt", f"{OUT}/SOURCES.txt")
    print(f"итого {total / 1e6:.2f} MB в {OUT}")


if __name__ == "__main__":
    main()
