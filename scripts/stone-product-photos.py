# Фото товаров (всё, что не сорта) для меню Stone Shop:
#   stone-photos/products/p-<name>.jpg -> public/stone/img/p-<name>-card.webp + p-<name>-full.webp
#
# Исходники — настоящие фото со свободными лицензиями (CC0 / PD / CC BY / CC BY-SA,
# Wikimedia Commons). Кто, что и по какой лицензии — stone-photos/products/SOURCES.txt;
# этот список скрипт вливает отдельным блоком в public/stone/img/SOURCES.txt
# (и в stone-photos/SOURCES.txt, если он есть — его копирует scripts/stone-photos.py).
# В интерфейсе подписей нет — только в SOURCES.
#
# Обработка одна на всех, в тон карточкам гашиша (rosin-*, kief):
#   кроп в квадрат вокруг товара -> придавить чистый белый (tame) ->
#   по желанию притушить светлый ненасыщенный фон (dim, для студийных кадров
#   на белом/сером) -> лёгкий контраст/насыщенность -> виньетка в графит GTR.
#   Цвет товара не трогаем: без фильтров и «неона».
#
# Фирменные бонги, зажигалка: знак GTR (public/brand/GTR_symbol_dark.svg и
# GTR_horizontal_dark.svg — рисуем сами, без внешних растеризаторов) кладём
# на стекло/пластик как настоящую печать:
#   frost — пескоструй по стеклу: матово-белый, яркость берёт из света под ним;
#   ink   — краска (красная полоса знака, белая печать на пластике): тон × свет;
#   знак «оборачивается» вокруг цилиндра (ось, радиус, наклон, взгляд сверху),
#   у краёв трубы сжимается и бледнеет; блики стекла остаются поверх печати.
#
# На выходе для каждого товара:
#   p-<name>-card.webp — квадрат 720 (карточка и шторка), q82, ~40–90 КБ
#                        (гладкий тёмный кадр меньше 30 КБ пересохраняем с q90);
#   p-<name>-full.webp — тот же товар чуть свободнее, длинная сторона до 2048,
#                        если исходник позволяет (иначе не больше ×1.4 от кропа),
#                        для фото-макро с зумом; не больше 400 КБ (качество
#                        80→62, потом сторона 1600).
#
# Нет исходника — товар пропускается; в data.js ему ...ph("p-<name>") не ставим,
# остаётся рисунок (art). Пути ph() сборка не проверяет — сверяй файлы сам.
#
# Запуск: python3 scripts/stone-product-photos.py [имя ...]   (нужны Pillow и numpy)
import os, re, sys
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = f"{REPO}/stone-photos/products"
OUT = f"{REPO}/public/stone/img"
BRAND = f"{REPO}/public/brand"

GRAPHITE = (10, 11, 13)  # #0a0b0d — фон интерфейса, сюда уходят края кадра
RED = (229, 35, 27)      # #e5231b
FULL_BUDGET = 400 * 1024  # потолок веса -full.webp

# c — центр кропа (доли кадра); s — сторона квадрата в долях короткой стороны
#   (больше 1 — поля из размытого кадра); full — во сколько раз свободнее кроп для -full;
# vig — сила виньетки; tame — потолок белого; dim — насколько гасить светлый
#   ненасыщенный фон (0..1); color/contrast — мягкая коррекция;
# brand — фирменная печать (см. BRANDING).
ITEMS = {
    # коктейли
    "bucket":        {"c": (0.53, 0.58), "s": 0.80, "vig": 0.55},
    "mojito":        {"c": (0.50, 0.53), "s": 0.96, "vig": 0.55},
    "pina":          {"c": (0.52, 0.52), "s": 0.92, "vig": 0.55},
    "mule":          {"c": (0.47, 0.52), "s": 0.94, "vig": 0.55},
    "sunrise":       {"c": (0.48, 0.50), "s": 0.98, "vig": 0.40},
    "margarita":     {"c": (0.50, 0.49), "s": 1.05, "vig": 0.5},
    "espresso-tini": {"c": (0.50, 0.42), "s": 1.00, "vig": 0.55, "tame": 0.84},
    "chang":         {"c": (0.55, 0.47), "s": 0.95, "vig": 0.45},
    # напитки
    "thai-tea":      {"c": (0.50, 0.45), "s": 1.25, "vig": 0.5},
    "coconut":       {"c": (0.50, 0.60), "s": 0.98, "vig": 0.55},
    "mango":         {"c": (0.48, 0.37), "s": 0.62, "vig": 0.6},
    "cbd-lemonade":  {"c": (0.47, 0.50), "s": 1.0, "vig": 0.5},
    "butterfly-pea": {"c": (0.50, 0.66), "s": 0.95, "vig": 0.5},
    "kombucha":      {"c": (0.53, 0.50), "s": 1.0, "vig": 0.5},
    # еда
    "brownie":       {"c": (0.45, 0.50), "s": 0.95, "vig": 0.55, "dim": 0.5},
    "gummies":       {"c": (0.50, 0.50), "s": 0.85, "vig": 0.55},
    "cookie":        {"c": (0.50, 0.58), "s": 0.90, "vig": 0.55},
    # косяки, гашиш
    "cone":          {"c": (0.55, 0.52), "s": 0.95, "vig": 0.5},
    "thai-stick":    {"c": (0.505, 0.50), "s": 1.35, "vig": 0.55},
    "mini-prerolls": {"c": (0.53, 0.55), "s": 0.92, "vig": 0.55},
    "morocco":       {"c": (0.30, 0.40), "s": 0.80, "vig": 0.55},
    # табак
    "golden-virginia": {"c": (0.52, 0.28), "s": 0.52, "vig": 0.55},
    "shag":          {"c": (0.52, 0.50), "s": 0.80, "vig": 0.6},
    "cigarettes":    {"c": (0.71, 0.28), "s": 0.52, "vig": 0.55},
    "cigar":         {"c": (0.50, 0.50), "s": 1.0, "vig": 0.55, "dim": 0.6},
    "shisha":        {"c": (0.55, 0.41), "s": 1.1, "vig": 0.55, "dim": 0.5},
    # аксессуары
    "grinder":       {"c": (0.54, 0.50), "s": 1.0, "vig": 0.55, "dim": 0.5},
    "raw":           {"c": (0.42, 0.50), "s": 1.15, "vig": 0.55},
    "clipper":       {"c": (0.50, 0.48), "s": 1.1, "vig": 0.6, "dim": 0.8, "lum0": 0.5, "full": 1.0},
    "bong-beaker":   {"c": (0.50, 0.667), "s": 1.0, "vig": 0.6},
    "bong-ice":      {"c": (0.50, 0.58), "s": 1.25, "vig": 0.55, "full": 1.0},
    "bong-perc":     {"c": (0.50, 0.515), "s": 1.55, "vig": 0.6, "dim": 0.85, "lum0": 0.45, "full": 1.0},
}

# Печать знака GTR. Координаты — в пикселях исходника (stone-photos/products/p-<name>.jpg).
#   mark  — symbol (квадрат с G) | horizontal (рамка GTR);
#   axis  — (x, y) верх центра знака на оси трубы; R — радиус трубы в этом месте, px;
#   w     — ширина знака по дуге, px; rot — наклон оси (°, по часовой); elev — взгляд сверху (0..0.3);
#   style — frost (пескоструй) | ink (краска); white/red — цвета частей знака;
#   op    — непрозрачность печати; text — подпись под знаком (Inter Bold).
BRANDING = {
    # бикер: на светлом тёплом стекле белый пескоструй не читается — печать в цветах
    # светлой версии знака (графит + красная полоса), по низу колбы, под шахтой
    "bong-beaker": {"mark": "horizontal", "crop_mark": 0.465, "axis": (1095, 2515), "R": 395, "w": 470, "elev": 0.2,
                    "style": "ink", "white": (18, 18, 20), "op": 0.9, "op_red": 0.88, "soft": 2.0, "warmth": 0.5,
                    "falloff": 0.3, "detail": 0.6},
    # айс-бонг: матовый пескоструй на камере под ледоловкой, фон — тёмное дерево
    "bong-ice": {"mark": "symbol", "axis": (874, 1030), "R": 172, "w": 250, "elev": 0.18, "style": "frost",
                 "white": (245, 243, 238), "red": (214, 40, 32), "op": 0.9, "op_red": 0.78, "soft": 1.4, "warmth": 0.6,
                 "falloff": 0.35, "detail": 0.9},
    # дабл-перк: белая печать вдоль синей горловины (как у фабричных бонгов)
    "bong-perc": {"mark": "horizontal", "crop_mark": 0.465, "turn": 1, "axis": (905, 400), "R": 112, "w": 215,
                  "elev": 0.0, "style": "ink", "white": (226, 229, 236), "op": 0.86, "op_red": 0.9, "soft": 1.4,
                  "warmth": 0.25, "falloff": 0.45},
    # Clipper: стираем заводской логотип и печатаем белым «GTR / STONE SHOP»,
    # красная полоса на красном пластике не видна — она графитовая
    "clipper": {"erase": (450, 975, 1150, 1310), "mark": "horizontal", "crop_mark": 0.465, "text": "STONE SHOP",
                "text_h": 0.17, "axis": (805, 1000), "R": 300, "w": 390, "elev": 0.08, "style": "ink",
                "white": (244, 240, 236), "red_as": (22, 22, 26), "op": 0.92, "op_red": 0.9, "soft": 2.2,
                "warmth": 0.35, "falloff": 0.4, "detail": 0.5},
}


# ——— знак GTR из SVG (path M/L/H/V/C/Z + translate/scale) ———

def _affine(t):
    m = np.eye(3)
    for fn, args in re.findall(r"(translate|scale|matrix)\(([^)]*)\)", t or ""):
        v = [float(x) for x in re.split(r"[ ,]+", args.strip()) if x]
        if fn == "translate":
            a = np.array([[1, 0, v[0]], [0, 1, v[1] if len(v) > 1 else 0], [0, 0, 1]])
        elif fn == "scale":
            a = np.array([[v[0], 0, 0], [0, v[1] if len(v) > 1 else v[0], 0], [0, 0, 1]])
        else:
            a = np.array([[v[0], v[2], v[4]], [v[1], v[3], v[5]], [0, 0, 1]])
        m = m @ a
    return m


def _subpaths(d):
    toks = re.findall(r"[MLHVCZmlhvcz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?", d)
    out, cur, i, cmd = [], [], 0, None
    x = y = sx = sy = 0.0
    def num():
        nonlocal i
        i += 1
        return float(toks[i - 1])
    while i < len(toks):
        if re.match(r"[A-Za-z]", toks[i]):
            cmd = toks[i]; i += 1
            if cmd in "Zz":
                if cur: out.append(cur)
                cur, x, y = [], sx, sy
                continue
        rel = cmd.islower()
        c = cmd.upper()
        if c == "M":
            nx, ny = num(), num()
            if rel: nx, ny = nx + x, ny + y
            if cur: out.append(cur)
            cur, x, y, sx, sy = [(nx, ny)], nx, ny, nx, ny
            cmd = "l" if rel else "L"
        elif c == "L":
            nx, ny = num(), num()
            if rel: nx, ny = nx + x, ny + y
            x, y = nx, ny; cur.append((x, y))
        elif c == "H":
            nx = num(); x = nx + x if rel else nx; cur.append((x, y))
        elif c == "V":
            ny = num(); y = ny + y if rel else ny; cur.append((x, y))
        elif c == "C":
            p = [num() for _ in range(6)]
            if rel: p = [p[k] + (x if k % 2 == 0 else y) for k in range(6)]
            x0, y0 = x, y
            for t in np.linspace(0, 1, 25)[1:]:
                u = 1 - t
                cur.append((u**3 * x0 + 3 * u * u * t * p[0] + 3 * u * t * t * p[2] + t**3 * p[4],
                            u**3 * y0 + 3 * u * u * t * p[1] + 3 * u * t * t * p[3] + t**3 * p[5]))
            x, y = p[4], p[5]
        else:
            raise ValueError("svg: команда " + cmd)
    if cur: out.append(cur)
    return out


def svg_layers(name, height, ss=4):
    """Растр знака: {цвет '#RRGGBB': альфа float32 (h, w)} высотой height px."""
    s = open(f"{BRAND}/{name}").read()
    vw, vh = [float(v) for v in re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', s).groups()]
    k = height * ss / vh
    W, H = int(round(vw * k)), int(round(height * ss))
    layers, stack = {}, [("#000000", np.eye(3))]
    for close, tag, attrs in re.findall(r"<(/?)(\w+)([^>]*)>", s):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', attrs))
        if close:
            if tag == "g": stack.pop()
            continue
        fill = a.get("fill", stack[-1][0]).upper()
        m = stack[-1][1] @ _affine(a.get("transform"))
        if tag == "g":
            if not attrs.rstrip().endswith("/"): stack.append((fill, m))
            continue
        if tag == "rect":
            x0, y0 = float(a["x"]), float(a["y"])
            polys = [[(x0, y0), (x0 + float(a["width"]), y0), (x0 + float(a["width"]), y0 + float(a["height"])), (x0, y0 + float(a["height"]))]]
        elif tag == "path":
            polys = _subpaths(a["d"])
        else:
            continue
        if fill in ("NONE", "TRANSPARENT"):
            continue
        mask = Image.new("1", (W, H), 0)
        for poly in polys:
            pts = np.c_[np.array(poly), np.ones(len(poly))] @ m.T
            one = Image.new("1", (W, H), 0)
            ImageDraw.Draw(one).polygon([(px * k, py * k) for px, py, _ in pts], fill=1)
            mask = ImageChops.logical_xor(mask, one)   # even-odd: дырки в G, R, рамке
        prev = layers.get(fill)
        layers[fill] = ImageChops.logical_or(prev, mask) if prev else mask
    out = {}
    for fill, mk in layers.items():
        small = mk.convert("L").resize((W // ss, H // ss), Image.BOX)
        out[fill] = np.asarray(small).astype(np.float32) / 255
    return out


def text_layer(text, height, width=None, tracking=0.18):
    """Подпись (Inter Bold, разрядка) как альфа-маска заданной высоты строки."""
    font = None
    for p in ["/usr/share/fonts/opentype/inter/Inter-Bold.otf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]:
        if os.path.exists(p):
            font = ImageFont.truetype(p, int(height * 4)); break
    font = font or ImageFont.load_default()
    adv = [font.getlength(ch) for ch in text]
    gap = height * 4 * tracking
    W = int(sum(adv) + gap * (len(text) - 1)) + 8
    im = Image.new("L", (W, int(height * 4 * 1.25)), 0)
    g = ImageDraw.Draw(im)
    x = 4
    for ch, a in zip(text, adv):
        g.text((x, 0), ch, font=font, fill=255); x += a + gap
    im = im.crop(im.getbbox())
    h = max(1, int(round(im.height / 4)))
    return np.asarray(im.resize((max(1, int(round(im.width / 4))), h), Image.BOX)).astype(np.float32) / 255


# ——— печать на цилиндре ———

def _bilinear(a, xs, ys):
    h, w = a.shape[:2]
    x0 = np.floor(xs).astype(int); y0 = np.floor(ys).astype(int)
    fx, fy = xs - x0, ys - y0
    ok = (x0 >= 0) & (y0 >= 0) & (x0 < w - 1) & (y0 < h - 1)
    x0c, y0c = np.clip(x0, 0, w - 2), np.clip(y0, 0, h - 2)
    v = (a[y0c, x0c] * (1 - fx) * (1 - fy) + a[y0c, x0c + 1] * fx * (1 - fy) +
         a[y0c + 1, x0c] * (1 - fx) * fy + a[y0c + 1, x0c + 1] * fx * fy)
    return np.where(ok, v, 0)


def wrap(alpha, axis, R, w, rot=0.0, elev=0.12, shape=None):
    """Плоская маска знака -> маска на кадре: знак шириной w (по дуге) на трубе радиуса R.
    axis — точка оси на верхнем крае знака; rot — наклон оси трубы; elev — взгляд сверху
    (горизонтали знака на цилиндре выгибаются дугой вниз)."""
    H, W = shape
    hd, wd = alpha.shape
    k = w / wd                       # px кадра на px знака
    hpx = hd * k
    span = R * np.sin(min(np.pi / 2 * 0.98, w / 2 / R)) + 2
    cx, cy = axis
    yy, xx = np.mgrid[int(cy - span - 4):int(cy + hpx + span + 6), int(cx - span - hpx - 4):int(cx + span + hpx + 4)]
    yy = yy.astype(np.float32); xx = xx.astype(np.float32)
    t = np.radians(rot)
    # в систему трубы: u — поперёк оси, v — вдоль оси вниз
    du, dv = xx - cx, yy - cy
    u = du * np.cos(t) + dv * np.sin(t)
    v = -du * np.sin(t) + dv * np.cos(t)
    s = np.clip(u / R, -1, 1)
    th = np.arcsin(s)
    arc = R * th
    v2 = v - elev * R * (1 - np.cos(th))
    a = _bilinear(alpha, arc / k + wd / 2, v2 / k)
    a *= (np.abs(u) < R * 0.995) * np.clip(np.cos(th), 0, 1) ** 0.35
    out = np.zeros(shape, np.float32)
    cosm = np.ones(shape, np.float32)
    y0, x0 = int(yy[0, 0]), int(xx[0, 0])
    ys, xs = slice(max(0, y0), min(H, y0 + a.shape[0])), slice(max(0, x0), min(W, x0 + a.shape[1]))
    out[ys, xs] = a[ys.start - y0:ys.stop - y0, xs.start - x0:xs.stop - x0]
    cosm[ys, xs] = np.cos(th)[ys.start - y0:ys.stop - y0, xs.start - x0:xs.stop - x0]
    return out, cosm


def _box(x, r, axis):
    if r < 1:
        return x
    p = np.pad(x, [(r + 1, r) if i == axis else (0, 0) for i in range(x.ndim)], mode="edge")
    c = np.cumsum(p, axis=axis, dtype=np.float64)
    n = x.shape[axis]
    hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, np.arange(0, n), axis=axis)
    return ((hi - lo) / (2 * r + 1)).astype(np.float32)


def _blur(x, sigma):
    """Почти-гаусс по float-маске (три прохода box-фильтра) — без потерь на 8 бит."""
    r = max(0, int(round(np.sqrt(12 * sigma * sigma / 3 + 1) / 2 - 0.5)))
    if sigma < 0.8:   # маленький радиус: простая 3×3 свёртка
        k = np.array([0.25, 0.5, 0.25], np.float32) if sigma > 0.3 else np.array([0, 1, 0], np.float32)
        p = np.pad(x, 1, mode="edge")
        y = p[:, :-2] * k[0] + p[:, 1:-1] * k[1] + p[:, 2:] * k[2]
        return (y[:-2] * k[0] + y[1:-1] * k[1] + y[2:] * k[2]).astype(np.float32)
    for _ in range(3):
        x = _box(_box(x, r, 0), r, 1)
    return x


def stamp(im, A, style, color=(240, 240, 236), op=0.85, soft=0.6, warmth=0.6, edge=None, falloff=0.3, detail=0.7):
    """Наложить маску A (0..1) печатью: frost — матовое стекло, ink — краска. Блики — поверх.
    soft — размытие печати под резкость кадра; warmth — сколько цвета света сцены берёт печать."""
    a = np.asarray(im).astype(np.float32)
    lum = a.mean(-1) / 255
    ys, xs = np.where(A > 0.01)
    if not len(ys):
        return im
    pad = 60
    y0, y1, x0, x1 = max(0, ys.min() - pad), min(a.shape[0], ys.max() + pad), max(0, xs.min() - pad), min(a.shape[1], xs.max() + pad)
    sa, sl, sA = a[y0:y1, x0:x1], lum[y0:y1, x0:x1], A[y0:y1, x0:x1]
    # к краям трубы печать уходит из света (поворот поверхности от зрителя)
    turn = (1 - falloff + falloff * edge[y0:y1, x0:x1])[..., None] if edge is not None else 1
    light = _blur(sl, 5)
    tint = np.stack([_blur(sa[..., c], 24) for c in range(3)], -1)
    tint = np.clip(tint / (tint.mean(-1, keepdims=True) + 1), 0.7, 1.35)
    tint = tint * warmth + (1 - warmth)
    Ab = np.clip(_blur(np.clip(sA, 0, 1), soft), 0, 1)
    rng = np.random.default_rng(7)
    if style == "frost":
        # пескоструй рассеивает свет: светлее там, где светлее стекло, но никогда не чисто белый
        grain = 1 + (rng.random(sl.shape).astype(np.float32) - 0.5) * 0.10
        lvl = np.clip(0.42 + 0.62 * light, 0, 1)[..., None]
        tone = np.array(color, np.float32) * lvl * tint
        tone = tone * turn * 0.86 + sa * 0.14
        alpha = Ab * op * grain
    else:
        ref = np.median(light[Ab > 0.3]) if (Ab > 0.3).any() else 0.5
        shade = np.clip(light / max(ref, 1e-3), 0.5, 1.25)[..., None]
        tone = np.array(color, np.float32) * shade * tint
        tone = tone * turn * 0.88 + sa * 0.12   # глянец краски: в ней чуть отражается сцена
        alpha = Ab * op
    out = sa * (1 - alpha[..., None]) + tone * alpha[..., None]
    # мелкая фактура поверх печати: капли, грани, царапины лежат на внешней поверхности стекла
    hp = sa - np.stack([_blur(sa[..., c], 2.5) for c in range(3)], -1)
    out = out + hp * (Ab * detail)[..., None]
    spec = np.clip((sl - 0.80) / 0.16, 0, 1) * Ab
    out = out + (sa - out) * spec[..., None] * 0.85
    a = a.copy()
    a[y0:y1, x0:x1] = out
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def erase(im, box, band=24, feather=12, edge_rg=40):
    """Стереть чужую печать на гладком цветном корпусе (зажигалка). Корпус — цилиндр,
    чуть сужается в перспективе: строим поперечный профиль цвета в долях ширины корпуса
    (u = 0 у левой кромки, 1 у правой) по чистым полосам над и под печатью и тянем его
    сверху вниз. Кромки и фон за корпусом не трогаем."""
    a = np.asarray(im).astype(np.float32)
    x0, y0, x1, y1 = box
    ys = np.arange(y0 - band, y1 + band)
    L, R = [], []
    for y in ys:
        rg = a[y, x0:x1, 0] - a[y, x0:x1, 1]
        idx = np.where(rg > edge_rg)[0]
        L.append(x0 + idx[0]); R.append(x0 + idx[-1])
    kl, kr = np.polyfit(ys, L, 1), np.polyfit(ys, R, 1)
    left, right = lambda y: np.polyval(kl, y) + 3, lambda y: np.polyval(kr, y) - 3
    U = np.linspace(0, 1, 400)
    def prof(rows):
        acc = []
        for y in rows:
            xs = left(y) + U * (right(y) - left(y))
            acc.append(np.stack([np.interp(xs, np.arange(a.shape[1]), a[y, :, c]) for c in range(3)], -1))
        m = np.mean(acc, 0)
        k = np.ones(11) / 11   # без полос: профиль корпуса гладкий
        return np.stack([np.convolve(np.pad(m[:, c], 5, mode="edge"), k, "valid") for c in range(3)], -1)
    top, bot = prof(range(y0 - band, y0)), prof(range(y1, y1 + band))
    rng = np.random.default_rng(3)
    for y in range(y0, y1):
        t = (y - y0) / max(1, y1 - y0 - 1)
        pr = top * (1 - t) + bot * t
        lx, rx = left(y), right(y)
        xa, xb = int(np.ceil(lx)), int(np.floor(rx))
        u = (np.arange(xa, xb + 1) - lx) / (rx - lx)
        fill = np.stack([np.interp(u, U, pr[:, c]) for c in range(3)], -1) + rng.normal(0, 1.4, (len(u), 3))
        wy = min(1.0, (y - y0) / feather, (y1 - 1 - y) / feather)
        wx = np.clip(np.minimum(u, 1 - u) * (rx - lx) / 6, 0, 1)[:, None]   # к самой кромке — плавно
        k = wy * wx
        a[y, xa:xb + 1] = a[y, xa:xb + 1] * (1 - k) + fill * k
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def apply_brand(im, b):
    if b.get("erase"):
        im = erase(im, b["erase"])
    H, W = im.height, im.width
    if b["mark"] == "symbol":
        L = svg_layers("GTR_symbol_dark.svg", 400)
    else:
        L = svg_layers("GTR_horizontal_dark.svg", 300)
    hd, wd = next(iter(L.values())).shape
    whites = np.maximum.reduce([v for c, v in L.items() if c != "#E5231B"])
    red = L.get("#E5231B", np.zeros_like(whites))
    if b.get("crop_mark"):  # горизонтальный: только рамка GTR без подписи справа
        x1 = int(wd * b["crop_mark"])
        whites, red = whites[:, :x1], red[:, :x1]
    if b.get("text"):
        tl = text_layer(b["text"], whites.shape[0] * b.get("text_h", 0.16))
        pad = int(whites.shape[0] * 0.14)
        Wn = max(whites.shape[1], tl.shape[1])
        Hn = whites.shape[0] + pad + tl.shape[0]
        def place(m, y):
            o = np.zeros((Hn, Wn), np.float32); x = (Wn - m.shape[1]) // 2
            o[y:y + m.shape[0], x:x + m.shape[1]] = m; return o
        txt = place(tl, whites.shape[0] + pad)
        whites, red = place(whites, 0), place(red, 0)
        whites = np.maximum(whites, txt)
    if b.get("turn"):  # повернуть знак на 90° (печать вдоль корпуса)
        whites, red = np.rot90(whites, b["turn"]).copy(), np.rot90(red, b["turn"]).copy()
    if b.get("red_as"):  # красная полоса на красном пластике не видна — печатаем её другим цветом
        whites_c, red_c = b["white"], b["red_as"]
    else:
        whites_c, red_c = b.get("white", (238, 238, 232)), b.get("red", RED)
    kw = dict(axis=b["axis"], R=b["R"], w=b["w"], rot=b.get("rot", 0), elev=b.get("elev", 0.12), shape=(H, W))
    Aw, cosm = wrap(whites, **kw)
    Ar, _ = wrap(red, **kw)
    if b.get("red_knock", True):  # белое под красной полосой выбито, как у знака
        Aw = Aw * (1 - Ar)
    soft, warmth = b.get("soft", 0.6), b.get("warmth", 0.6)
    fo, dt = b.get("falloff", 0.3), b.get("detail", 0.7)
    im = stamp(im, Aw, b.get("style", "frost"), whites_c, b.get("op", 0.8), soft, warmth, cosm, fo, dt)
    im = stamp(im, Ar, b.get("red_style", "ink"), red_c, b.get("op_red", 0.9), soft, warmth, cosm, fo, dt)
    return im


# ——— грейдинг (как у карточек гашиша) ———

def vignette(im, strength=0.5, power=2.2):
    w, h = im.size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.sqrt(((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2) / np.sqrt(2)
    k = 1 - strength * np.clip(r, 0, 1) ** power
    a = np.asarray(im).astype(np.float32)
    base = np.array(GRAPHITE, np.float32)
    a = base + (a - base) * k[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def tame(im, white=0.88):
    knee, top = 150, 255 * white
    lut = [i if i <= knee else round(knee + (i - knee) * (top - knee) / (255 - knee)) for i in range(256)]
    return im.point(lut * 3)


def dim_bg(im, amount=0.5, lum0=0.55, sat0=0.16, protect=None):
    """Притушить светлый ненасыщенный фон (белый стол, серая ткань) к графиту.
    Мягкая маска без выреза: ошибка видна только как чуть более тёмная тень."""
    a = np.asarray(im).astype(np.float32) / 255
    mx, mn = a.max(-1), a.min(-1)
    sat = (mx - mn) / (mx + 1e-3)
    lum = a.mean(-1)
    m = np.clip((lum - lum0) / 0.25, 0, 1) * np.clip((sat0 - sat) / 0.08, 0, 1)
    m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32) / 255
    if protect is not None:
        m = m * (1 - protect)
    base = np.array(GRAPHITE, np.float32) / 255
    k = (m * amount)[..., None]
    # фон темнеет, но фактура остаётся (умножение, а не заливка)
    out = a * (1 - k) + (base + a * 0.22) * k
    return Image.fromarray(np.clip(out * 255, 0, 255).astype(np.uint8))


def grade(im, contrast=1.05, color=1.05):
    im = ImageEnhance.Contrast(im).enhance(contrast)
    return ImageEnhance.Color(im).enhance(color)


def square(im, cx, cy, side):
    side = int(round(side))
    if side <= min(im.size):
        x0 = int(min(max(cx - side / 2, 0), im.width - side))
        y0 = int(min(max(cy - side / 2, 0), im.height - side))
        return im.crop((x0, y0, x0 + side, y0 + side))
    amb = im.resize((side, side), Image.BILINEAR).filter(ImageFilter.GaussianBlur(side / 24))
    amb = ImageEnhance.Brightness(amb).enhance(0.55)
    x0 = (side - im.width) // 2 if im.width < side else int(min(max(side / 2 - cx, side - im.width), 0))
    y0 = (side - im.height) // 2 if im.height < side else int(min(max(side / 2 - cy, side - im.height), 0))
    edge = max(8, side // 30)
    m = Image.new("L", im.size, 0)
    m.paste(Image.new("L", (im.width - 2 * edge, im.height - 2 * edge), 255), (edge, edge))
    amb.paste(im, (x0, y0), m.filter(ImageFilter.GaussianBlur(edge / 2)))
    return amb


def save(im, name, q):
    path = f"{OUT}/{name}.webp"
    im.save(path, "WEBP", quality=q, method=6)
    return os.path.getsize(path)


def process(name, o):
    im = Image.open(f"{SRC}/p-{name}.jpg").convert("RGB")
    if name in BRANDING:
        im = apply_brand(im, BRANDING[name])
    if o.get("tame", 0.88):
        im = tame(im, o.get("tame", 0.88))
    if o.get("dim"):
        im = dim_bg(im, o["dim"], o.get("lum0", 0.55), o.get("sat0", 0.16))
    short = min(im.size)
    cx, cy = im.width * o["c"][0], im.height * o["c"][1]
    side = short * o["s"]
    card = square(im, cx, cy, side).resize((720, 720), Image.LANCZOS)
    card = vignette(grade(card, o.get("contrast", 1.05), o.get("color", 1.05)), o.get("vig", 0.55) + 0.12)
    n1 = save(card, f"p-{name}-card", o.get("q", 82))
    if n1 < 30 * 1024:  # гладкий тёмный кадр — запас по весу есть, берём качество выше (без ступенек в виньетке)
        n1 = save(card, f"p-{name}-card", 90)
    fside = min(short * max(1.0, o["s"]), side * o.get("full", 1.25))
    fcx = cx + (o["fc"][0] - o["c"][0]) * im.width if o.get("fc") else cx
    fcy = cy + (o["fc"][1] - o["c"][1]) * im.height if o.get("fc") else cy
    full = square(im, fcx, fcy, fside)
    target = int(min(2048, round(min(fside, short) * 1.4)))
    full = full.resize((target, target), Image.LANCZOS)
    if target > fside * 1.02:
        full = full.filter(ImageFilter.UnsharpMask(radius=1.6, percent=55, threshold=2))
    full = vignette(grade(full, o.get("contrast", 1.05), o.get("color", 1.05)), o.get("vig", 0.55), 2.6)
    # бюджет ~400 КБ: зернистые ночные кадры сначала теряют качество webp, потом размер
    for q in (80, 74, 68, 62, 74, 68, 62):
        n2 = save(full, f"p-{name}-full", q)
        if n2 <= FULL_BUDGET:
            break
        if q == 62 and full.width > 1600:
            full = full.resize((1600, 1600), Image.LANCZOS)
    print(f"  p-{name}: card {n1 // 1024} KB, full {full.width}px q{q} {n2 // 1024} KB")
    return n1 + n2


# ——— SOURCES: блок товаров в общих списках ———
BEGIN = "# --- товары: stone-photos/products (scripts/stone-product-photos.py) ---"
END = "# --- /товары ---"


def merge_sources():
    src = f"{SRC}/SOURCES.txt"
    if not os.path.exists(src):
        return
    # в блок идут только кадры, которые реально есть в public/stone/img (готовый -card.webp)
    body = [ln for ln in open(src, encoding="utf-8").read().splitlines()
            if (m := re.match(r"^(p-[\w-]+)\.jpg: ", ln)) and os.path.exists(f"{OUT}/{m.group(1)}-card.webp")]
    note = "# изменено: кроп, тон, виньетка; «дорисован знак GTR» — фирменная печать поверх фото"
    block = "\n".join([BEGIN, note] + body + [END])
    for dst in (f"{OUT}/SOURCES.txt", f"{REPO}/stone-photos/SOURCES.txt"):
        if not os.path.exists(dst):
            continue
        txt = open(dst, encoding="utf-8").read()
        if BEGIN in txt:
            txt = re.sub(re.escape(BEGIN) + r".*?" + re.escape(END), lambda _: block, txt, flags=re.S)
        else:
            txt = txt.rstrip("\n") + "\n\n" + block + "\n"
        open(dst, "w", encoding="utf-8").write(txt)
        print("SOURCES:", os.path.relpath(dst, REPO))


def main():
    only = set(sys.argv[1:])
    total = 0
    for name, o in ITEMS.items():
        if only and name not in only:
            continue
        if not os.path.exists(f"{SRC}/p-{name}.jpg"):
            print(f"  p-{name}: нет исходника — пропуск")
            continue
        total += process(name, o)
    merge_sources()
    print(f"итого {total / 1e6:.2f} MB в {os.path.relpath(OUT, REPO)}")


if __name__ == "__main__":
    main()
