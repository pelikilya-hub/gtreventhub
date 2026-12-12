#!/usr/bin/env python3
"""Альбом прототипа терминала: состав с фото, схемы подключения, компоновка, сборка.

    python3 build.py            # скачать фото, собрать out/prototype.html и PDF
    python3 build.py --no-fetch # не ходить в сеть, взять уже скачанные фото

Нужны: Python 3 с Pillow, curl, node с пакетом playwright и его Chromium
(те же, что для tests/e2e). Фотографии принадлежат производителям — в репозиторий
не попадают ни они, ни готовый PDF: скачиваются по списку photos.json при сборке.
Картинки для листов с визуализацией лежат в viz/renders; как их пересобрать — в README.
Листы о программе (схема, путь осмотра, экраны, модули, проверки) собирает soft/album.py
из тех же данных, что и страница «Как работает программа»; снимки экранов — в soft/shots.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PHOTOS = HERE / "photos"
OUT = HERE / "out"
VIZ = HERE / "viz" / "renders"  # картинки модели, их снимает viz/render.mjs
PDF_NAME = "medosmotr-prototype.pdf"
DATE = "11.12.2026"

sys.path.insert(0, str(HERE / "soft"))
import album as soft  # noqa: E402 — листы о программе, soft/album.py

# --------------------------------------------------------------------- состав

# pos — номер позиции: один и тот же во всех таблицах, карточках и на схемах.
# «§ключ§» в текстах — номер листа с таким ключом: его подставляет build_html.
ITEMS = [
    {
        "pos": 1,
        "key": "tvbox",
        "name": "Плата ТВ-приставки",
        "model": "X96 Max+: Amlogic S905X3, 4/32 ГБ",
        "link": "HDMI — экран; USB — камера и хаб",
        "price": "38–52 $",
        "soft": "Armbian есть, на плате не запускался",
        "ok": "part",
        "specs": [
            "HDMI, 2 × USB, сеть по кабелю, память 32 ГБ, блок питания 5 В 2 А",
            "Android заменяется на Armbian (Ubuntu): лист §start§",
            "Wi-Fi и Bluetooth под Linux работают не в каждой партии",
            "Выводы I2C и GPIO даёт мост, поз. 2",
        ],
    },
    {
        "pos": 2,
        "key": "bridge",
        "name": "Мост USB – I2C и GPIO",
        "model": "Adafruit MCP2221A (товар 4471)",
        "link": "USB — в хаб; выводы — по листу §bridge§",
        "price": "6,5 $",
        "soft": "Драйвер в ядре, с мостом не проверен",
        "ok": "part",
        "specs": [
            "Даёт плате шину I2C, четыре вывода GPIO и питание 3,3 и 5 В",
            "Разъёмы USB-C и STEMMA QT; перемычка Vlogic — на 3 В",
            "Драйвер hid-mcp2221 входит в ядро Linux; программа находит мост по названию",
            "Вывод G0 один раз переводят в режим GPIO — лист §assembly§",
        ],
    },
    {
        "pos": 3,
        "key": "btdongle",
        "name": "Адаптер Bluetooth, запасной",
        "model": "USB, Bluetooth 5.x; например TP-Link UB500",
        "link": "USB — в хаб; Bluetooth LE — к тонометру",
        "price": "5–13 $ (оценка)",
        "soft": "Запасной",
        "ok": "na",
        "specs": [
            "Запасной путь к тонометру: встроенный Bluetooth приставки под Linux может не заработать",
            "Брать модель, о которой известно, что она работает в Linux",
            "Проверка: bluetoothctl show",
            "Занимает пятый порт хаба",
        ],
    },
    {
        "pos": 4,
        "key": "screen5",
        "name": "Экран",
        "model": "Elecrow 5″ HDMI, 800×480",
        "link": "Видео — HDMI платы; питание — USB от хаба",
        "price": "23–35 $",
        "soft": "Да",
        "ok": "yes",
        "specs": [
            "Показывает QR-код и подсказки; сенсорный слой не нужен",
            "Изображение по HDMI, питание — по USB",
            "121×95×13 мм: по нему рассчитан корпус, лист §case§",
            "Годится любой экран с HDMI, но не с MIPI/DSI; для отладки — обычный монитор",
        ],
    },
    {
        "pos": 5,
        "key": "camera",
        "name": "Камера",
        "model": "USB-камера UVC, 720p–1080p; в корпус — плата ELP-USBFHD06H",
        "link": "Порт USB платы",
        "price": "10–20 $; плата ELP — 65–78 $",
        "soft": "Да",
        "ok": "yes",
        "specs": [
            "Стандарт UVC — драйвер не нужен",
            "Запись идёт 1280×720, 15 кадров/с, формат MJPEG",
            "Широкий угол: в кадре лицо, руки, мундштук и манжета",
            "На фото — плата ELP 38 × 38 мм: объектив выходит в лицевую панель",
        ],
    },
    {
        "pos": 6,
        "key": "tonometer",
        "name": "Тонометр",
        "model": "A&D UA-651BLE",
        "link": "Bluetooth LE — встроенный в плату или поз. 3",
        "price": "50–70 $",
        "soft": "Драйвер есть, с прибором не проверен",
        "ok": "part",
        "specs": [
            "Bluetooth LE 5.1, профиль Blood Pressure",
            "Точность ±3 мм рт. ст., манжета 22–32 см",
            "Питание: 4 × AA или сетевой адаптер",
            "Измерение запускает человек кнопкой START",
        ],
    },
    {
        "pos": 7,
        "key": "alcohol",
        "name": "Алкотестер",
        "model": "Модуль Winsen ZE29A-C2H5OH и одноразовые мундштуки",
        "link": "UART 3,3 В → переходник (поз. 8); питание 5 В — с моста (поз. 2)",
        "price": "45–90 $",
        "soft": "Драйвера нет",
        "ok": "no",
        "specs": [
            "Электрохимический, 0–1,0 мг/л, точность ±0,050 мг/л",
            "Питание 5 В ± 0,3 В, обмен UART 3,3 В TTL",
            "Следит за непрерывностью выдоха",
            "Руководство с протоколом запросить у продавца",
        ],
    },
    {
        "pos": 8,
        "key": "uart",
        "name": "Переходник USB–UART",
        "model": "CP2102 или CH340, уровни 3,3 В; например Waveshare CP2102 USB UART Board",
        "link": "Порт USB хаба ↔ линии TXD, RXD, GND алкотестера",
        "price": "3 $ (оценка)",
        "soft": "—",
        "ok": "na",
        "specs": [
            "Перемычка уровня VCCIO — в положение 3,3 В",
            "TXD переходника → RXD модуля, RXD ← TXD",
            "В системе — постоянное имя в /dev/serial/by-id/",
        ],
    },
    {
        "pos": 9,
        "key": "thermo",
        "name": "Термометр",
        "model": "DFRobot SEN0206 (MLX90614-DCC) или SEN0263 (DCI)",
        "link": "Шина I2C моста (поз. 2), адрес 0x5A",
        "price": "18,5 $; DCI — 59 $",
        "soft": "Драйвер есть, с датчиком не проверен",
        "ok": "part",
        "specs": [
            "ИК-датчик температуры кожи лба, питание 3,3 В",
            "Медицинская точность — только исполнения с буквой D",
            "Угол обзора: DCC 35°, DCI 5°",
            "Нужны тубус до лба и поправка offset_c",
        ],
    },
    {
        "pos": 10,
        "key": "sht31",
        "name": "Датчик воздуха",
        "model": "SHT31 на плате; например Adafruit 2857",
        "link": "Шина I2C моста (поз. 2), адрес 0x44",
        "price": "5–10 $ (оценка)",
        "soft": "Драйвер есть, не проверен",
        "ok": "part",
        "specs": [
            "Температура и влажность в помещении",
            "Питание 3,3 В",
            "Ставить снаружи корпуса, под нижней стенкой: внутри он покажет нагрев платы",
        ],
    },
    {
        "pos": 11,
        "key": "bh1750",
        "name": "Датчик освещённости",
        "model": "BH1750 на плате; например Adafruit 4681",
        "link": "Шина I2C моста (поз. 2), адрес 0x23",
        "price": "2–5 $ (оценка)",
        "soft": "Драйвер есть, не проверен",
        "ok": "part",
        "specs": [
            "Освещённость в люксах",
            "Питание 3,3 В",
            "Ставить за окошком на лицевой панели",
        ],
    },
    {
        "pos": 12,
        "key": "switch",
        "name": "Датчик вскрытия",
        "model": "Микропереключатель с рычагом, 3 вывода; например Adafruit 819",
        "link": "Выводы G0 и GND моста (поз. 2)",
        "price": "1 $ (оценка)",
        "soft": "Да, через команду gpioget",
        "ok": "yes",
        "specs": [
            "Выводы COM и NO; вывод NC не используется",
            "Крышка закрыта — рычаг нажат — на входе 0",
            "Между G0 и 3V моста — резистор 10 кОм",
        ],
    },
    {
        "pos": 13,
        "key": "hub",
        "name": "USB-хаб",
        "model": "С собственным блоком питания 5 В 2 А, 4–7 портов",
        "link": "Порт USB платы; в хаб — экран, мост, переходник, модем",
        "price": "10–20 $ (оценка)",
        "soft": "—",
        "ok": "na",
        "specs": [
            "Питает экран, мост с датчиками, переходник и модем",
            "Заняты 4 порта; пятый — для адаптера Bluetooth",
            "На фото — TP-Link UH700 на 7 портов",
        ],
    },
    {
        "pos": 14,
        "key": "modem",
        "name": "Мобильный интернет",
        "model": "USB-модем 4G: Huawei E3372h-320 или на Quectel EC25",
        "link": "Порт USB хаба",
        "price": "около 67 $",
        "soft": "Работает как сетевая карта",
        "ok": "yes",
        "specs": [
            "Нужны диапазоны LTE российских операторов: B3, B7, B20",
            "Входит в набор сразу; кабель сети остаётся запасным каналом",
            "На фото — модуль Quectel EC25",
        ],
    },
]

EXTRAS = [
    "карта microSD 16–32 ГБ — только для первого запуска системы, около 5 $",
    "одноразовые мундштуки под входной штуцер модуля алкотестера",
    "провода с разъёмами «мама–мама», 20 см, и клеммник или плата-разветвитель для шины I2C",
    "кабель HDMI 0,3–0,5 м; кабель USB-A – micro-USB для питания экрана; кабель USB-A – USB-C для моста",
    "4 батарейки AA для тонометра",
    "резистор 10 кОм — подтяжка входа концевика",
    "стойки M2,5, крепёж, сетевой фильтр на три розетки",
]

# Замены, которые продаются на Ozon и Wildberries: позиции те же, модели другие.
ITEMS_M = [
    {
        "pos": 2,
        "key": "cp2112",
        "name": "Мост USB – I2C и GPIO",
        "model": "модуль на CP2112 (CJMCU-2112), micro-USB",
        "link": "в хаб; выводы — на схеме ниже",
        "ok": "part",
        "specs": [
            "драйвер hid-cp2112 есть в ядре, выводы настраивает сам",
            "VCC, GND, SDA, SCL — шина I2C; WAK, INT, RST — под датчик CCS811",
        ],
    },
    {
        "pos": 6,
        "key": "tonometer911",
        "name": "Тонометр",
        "model": "A&D UA-911BT-C",
        "link": "Bluetooth LE — к плате или к поз. 3",
        "ok": "part",
        "specs": [
            "вместо UA-651BLE; манжета на плечо, Bluetooth 4.0",
            "профиль Blood Pressure в описании не найден — проверить после покупки",
        ],
    },
    {
        "pos": 9,
        "key": "gy906",
        "name": "Термометр",
        "model": "модуль GY-906 (MLX90614)",
        "link": "I2C, адрес 0x5A",
        "ok": "part",
        "specs": [
            "выводы VIN, GND, SCL, SDA; питание 3,3 или 5 В",
            "точность ±0,5 °C — для отладки; исполнений DCC и DCI не нашлось",
        ],
    },
]

# Зарегистрированные приборы для серийного терминала: позиции те же, что у стенда.
ITEMS_C = [
    {
        "pos": 7,
        "key": "alco_dingo",
        "name": "Алкотестер",
        "model": "Динго Е-200(B), ООО «СИМС-2»",
        "link": "кабель к ПК; есть Bluetooth",
        "ok": "no",
        "specs": [
            "стоит внутри утверждённого терминала «Медикон»",
            "133×64×33 мм, 198 г, две батарейки AA",
        ],
    },
    {
        "pos": 7,
        "key": "alco_jupiter",
        "name": "Алкотестер",
        "model": "Алкотектор «Юпитер-К»",
        "link": "кабель USB",
        "ok": "no",
        "specs": [
            "сенсорный экран и принтер; 190×82×36 мм",
            "программа производителя читает память прибора",
        ],
    },
    {
        "pos": 6,
        "key": "tonometer911",
        "name": "Тонометр",
        "model": "A&D UA-911BT-C",
        "link": "Bluetooth",
        "ok": "part",
        "specs": [
            "манжета на плечо; измерение запускает кнопка",
            "в реестре 62,9 тыс. поверок этого типа",
        ],
    },
    {
        "pos": 6,
        "key": "tonometer_tm",
        "name": "Тонометр",
        "model": "A&D ТМ-2655Р",
        "link": "модуль USB, RS-232 или Bluetooth",
        "ok": "no",
        "specs": [
            "туннельная манжета, управляется терминалом",
            "265×356×429 мм, 6 кг",
        ],
    },
]

OK_LABEL = {"yes": "готово", "part": "не проверено", "no": "нет драйвера", "na": "—"}

SHEETS: list[tuple[str, str, str]] = []  # (ключ, заголовок, html)


def esc(s: object) -> str:
    return html.escape(str(s), quote=True)


def item(pos: int) -> dict:
    return next(i for i in ITEMS if i["pos"] == pos)


# ----------------------------------------------------------------------- фото


def fetch_photos(manifest: dict, fetch: bool) -> dict[str, str]:
    """Скачать и подготовить фото. Возвращает {ключ: путь относительно out/}."""
    from PIL import Image, ImageChops

    raw_dir = PHOTOS / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    ready: dict[str, str] = {}
    for key, meta in manifest.items():
        raw = raw_dir / key
        if fetch and not raw.exists():
            cmd = ["curl", "-sS", "-L", "-f", "-m", "60", "-A", "doc-builder/1.0", "-o", str(raw), meta["image"]]
            if subprocess.run(cmd).returncode != 0:
                print(f"  фото {key}: не скачалось ({meta['image']})", file=sys.stderr)
                raw.unlink(missing_ok=True)
        if not raw.exists():
            continue
        try:
            im = Image.open(raw).convert("RGBA")
        except Exception as exc:  # повреждённый или не тот файл — карточка останется без фото
            print(f"  фото {key}: не открылось ({exc})", file=sys.stderr)
            continue
        if crop := meta.get("crop"):
            w, h = im.size
            im = im.crop((int(crop[0] * w), int(crop[1] * h), int(crop[2] * w), int(crop[3] * h)))
        flat = Image.new("RGBA", im.size, "white")
        flat.alpha_composite(im)
        flat = flat.convert("RGB")
        # Обрезать белые поля: предмет должен занимать всю отведённую под фото площадь.
        diff = ImageChops.difference(flat, Image.new("RGB", flat.size, "white")).convert("L")
        if box := diff.point(lambda v: 255 if v > 14 else 0).getbbox():
            pad = int(0.03 * max(flat.size))
            flat = flat.crop(
                (
                    max(box[0] - pad, 0),
                    max(box[1] - pad, 0),
                    min(box[2] + pad, flat.width),
                    min(box[3] + pad, flat.height),
                )
            )
        flat.thumbnail((1100, 1100))
        dst = PHOTOS / f"{key}.jpg"
        flat.save(dst, quality=88)
        ready[key] = f"../photos/{key}.jpg"
    return ready


# ------------------------------------------------------------------------ SVG

WIRE = {
    "hdmi": ("#7a3db8", 0.9, ""),
    "usb": ("#1d6fd1", 0.9, ""),
    "i2c": ("#16894a", 0.9, ""),
    "gpio": ("#e07a00", 0.9, ""),
    "uart": ("#b3306d", 0.9, ""),
    "ble": ("#0c8794", 0.8, "2.2 1.6"),
    "mains": ("#cf1f1f", 1.5, ""),
    "dc": ("#cf1f1f", 0.7, ""),
    "opt": ("#666", 0.5, "1.6 1.2"),
    "eth": ("#5c677d", 0.9, ""),
    "v33": ("#d62828", 0.7, ""),
    "sda": ("#1d6fd1", 0.7, ""),
    "scl": ("#d9a400", 0.7, ""),
    "gnd": ("#111", 0.7, ""),
    "v5": ("#e8590c", 0.7, ""),
    "tx": ("#b3306d", 0.7, ""),
    "rx": ("#7a3db8", 0.7, ""),
}
WIRE_NAME = {
    "hdmi": "HDMI",
    "usb": "USB",
    "i2c": "шина I2C, 3,3 В",
    "gpio": "вход GPIO",
    "uart": "UART 3,3 В",
    "ble": "Bluetooth LE",
    "mains": "сеть ~230 В",
    "dc": "питание 5 В",
    "eth": "сеть Ethernet",
}


class Svg:
    def __init__(self, w: float, h: float, photos: dict[str, str]):
        self.w, self.h, self.photos, self.p = w, h, photos, []

    def add(self, s: str) -> None:
        self.p.append(s)

    def wire(self, kind: str, pts: list[tuple[float, float]]) -> None:
        color, width, dash = WIRE[kind]
        d = " ".join(f"{x:.2f},{y:.2f}" for x, y in pts)
        dash_attr = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(
            f'<polyline points="{d}" fill="none" stroke="{color}" stroke-width="{width}" '
            f'stroke-linejoin="round" stroke-linecap="round"{dash_attr}/>'
        )

    def dot(self, kind: str, x: float, y: float, r: float = 0.9) -> None:
        self.add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{WIRE[kind][0]}"/>')

    def rect(self, x, y, w, h, fill="#fff", stroke="#111", sw=0.3, rx=1.2, dash="") -> None:
        dash_attr = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" '
            f'stroke="{stroke}" stroke-width="{sw}"{dash_attr}/>'
        )

    def line(self, x1, y1, x2, y2, stroke="#111", sw=0.25, dash="") -> None:
        dash_attr = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(
            f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" '
            f'stroke-width="{sw}" stroke-linecap="round"{dash_attr}/>'
        )

    def text(self, x, y, s, size=2.5, weight=400, anchor="start", fill="#111", mono=False) -> None:
        fam = ' font-family="DejaVu Sans Mono, monospace"' if mono else ""
        self.add(
            f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" '
            f'text-anchor="{anchor}" fill="{fill}"{fam}>{esc(s)}</text>'
        )

    def lines(self, x, y, rows: list[str], size=2.3, lead=1.32, **kw) -> None:
        for i, row in enumerate(rows):
            self.text(x, y + i * size * lead, row, size=size, **kw)

    def callout(self, x, y, n, r=2.7) -> None:
        self.add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="#fff" stroke="#111" stroke-width="0.35"/>')
        self.text(x, y + 0.95, n, size=2.7, weight=700, anchor="middle")

    def photo(self, key: str, x, y, w, h) -> None:
        self.rect(x, y, w, h, fill="#fff", stroke="#bbb", sw=0.15, rx=0.8)
        if key in self.photos:
            self.add(
                f'<image href="{esc(self.photos[key])}" x="{x + 0.5}" y="{y + 0.5}" '
                f'width="{w - 1}" height="{h - 1}" preserveAspectRatio="xMidYMid meet"/>'
            )

    def device(self, x, y, w, h, pos, title, rows, thumb=None, dash="") -> None:
        """Прямоугольник прибора: номер позиции, миниатюра, название и пояснения."""
        self.rect(x, y, w, h, dash=dash)
        tx = x + 2.2
        if thumb:
            side = h - 4
            self.photo(item(pos)["key"], x + 2, y + 2, side, side)
            tx = x + side + 3.6
        self.text(tx, y + 5.2, title, size=2.9, weight=700)
        self.lines(tx, y + 9.0, rows, size=2.25, fill="#333")
        self.callout(x, y, pos)

    def port(self, x, y, w, h, label) -> None:
        self.rect(x, y, w, h, fill="#eef1f4", sw=0.25, rx=0.6)
        self.text(x + w / 2, y + h / 2 + 0.8, label, size=2.1, weight=600, anchor="middle")

    def render(self) -> str:
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" '
            f'width="{self.w}mm" height="{self.h}mm" font-family="Inter, DejaVu Sans, sans-serif">'
            + "".join(self.p)
            + "</svg>"
        )


def legend(svg: Svg, x: float, y: float, kinds: list[str], cols: int = 2, colw: float = 36) -> None:
    for i, kind in enumerate(kinds):
        cx, cy = x + (i % cols) * colw, y + (i // cols) * 4.6
        svg.wire(kind, [(cx, cy), (cx + 9, cy)])
        svg.text(cx + 10.5, cy + 0.85, WIRE_NAME[kind], size=2.3)


# -------------------------------------------------------------------- листы


def sheet(title: str, body: str, key: str = "") -> None:
    """Добавить лист. По ключу на него ссылаются другие листы: «§ключ§» — его номер."""
    SHEETS.append((key, title, body))


def sheet_title(photos: dict[str, str]) -> None:
    hero = "".join(
        f'<figure><img src="{esc(photos[k])}" alt=""><figcaption>{esc(cap)}</figcaption></figure>'
        for k, cap in [
            ("tvbox", "плата ТВ-приставки"),
            ("screen5", "экран"),
            ("camera", "камера"),
            ("tonometer", "тонометр"),
            ("alcohol", "алкотестер"),
            ("thermo", "термометр"),
        ]
        if k in photos
    )
    sheet(
        "Титульный лист",
        f"""
<div class="cover">
  <div class="cover-main">
    <p class="kicker">Автоматизированный предрейсовый медосмотр</p>
    <h1>Прототип терминала</h1>
    <p class="lead">Основа — готовая плата ТВ-приставки: Android убирается, ставится Ubuntu.
    Модели приборов с фотографиями, схема подключения, корпус и порядок сборки. Программа:
    путь осмотра, экраны, модули, скорость и надёжность, итоги проверок</p>
    <div class="hero">{hero}</div>
    <div class="facts">
      <div><b>14</b><span>позиций в составе</span></div>
      <div><b>290–420 $</b><span>ориентир за весь набор, с модемом 4G</span></div>
      <div><b>4 интерфейса</b><span>HDMI, USB, I2C + GPIO через мост, Bluetooth LE</span></div>
      <div><b>Ubuntu</b><span>сборка Armbian вместо Android приставки</span></div>
    </div>
  </div>
  <div class="cover-side">
    <h3>Листы</h3>
    <ol class="toc">__TOC__</ol>
    <div class="warn">
      <b>Что это за документ.</b> Проект стенда для отладки программы, сценария осмотра
      и корпуса. Проводить на стенде настоящие осмотры нельзя: терминал должен быть
      зарегистрирован и поверен целиком.<br><br>
      <b>На железе ничего не проверялось.</b> Программа работала только с эмуляторами
      приборов. Цены — ориентиры на декабрь 2026 года.
    </div>
  </div>
</div>""",
        key="cover",
    )


# Что нужно терминалу, что есть на плате приставки, что делаем.
PLATFORM_ROWS = [
    (
        "Процессор и память",
        "Amlogic S905X3: 4 ядра, 4 ГБ",
        "Программа терминала на стенде занимала около 40 МБ. Успевает ли процессор кодировать видео — "
        "проверить первым делом",
    ),
    (
        "Накопитель",
        "Свой: встроенная память 32 ГБ (eMMC на плате)",
        "Первый запуск — с карты microSD, затем система переносится во встроенную память. Отдельный "
        "модуль памяти не покупается",
    ),
    ("Видеовыход", "HDMI", "Экран 5″, поз. 4, или любой монитор"),
    (
        "Питание",
        "Блок 5 В 2 А в комплекте",
        "Хватает самой плате; экран и приборы питаются от хаба со своим блоком — лист §power§",
    ),
    ("USB", "Обычно два порта", "Камера — напрямую, всё остальное — через хаб, поз. 13"),
    (
        "Мобильная связь",
        "Нет: «модем» приставки — это Wi-Fi и Bluetooth, слота SIM нет",
        "USB-модем 4G, поз. 14. Программе всё равно, через что идёт сеть",
    ),
    (
        "Сеть по кабелю и Wi-Fi",
        "Есть; Wi-Fi под Linux зависит от чипа модуля",
        "Запасные каналы связи: где есть кабель или Wi-Fi, модем можно не нагружать",
    ),
    (
        "Bluetooth для тонометра",
        "Встроен; под Linux зависит от чипа модуля, а он от партии к партии разный",
        "Проверить первым делом: bluetoothctl show. Не заработал — USB-адаптер, поз. 3",
    ),
    (
        "Шина I2C и входы GPIO",
        "Нет",
        "Мост USB – I2C и GPIO, поз. 2: термометр, датчики воздуха и света, концевик корпуса",
    ),
    (
        "Сторож зависаний",
        "Есть в чипе; драйвер включён в ядрах сборки",
        "Плата сама перезагрузится, если зависнет вся система. Проверка: wdctl",
    ),
    (
        "Часы",
        "Батарейки часов нет",
        "Время берётся по сети. Пока часы расходятся с сервером больше чем на две минуты, сервер "
        "не даёт начинать осмотры",
    ),
    (
        "Кодирование видео",
        "Аппаратного под Linux на Amlogic нет",
        "Программное; при нехватке мощности — упрощённые настройки, лист §config§",
    ),
]


def sheet_platform(photos: dict[str, str], manifest: dict) -> None:
    rows = "".join(
        f"<tr><td><b>{esc(need)}</b></td><td>{esc(have)}</td><td>{esc(do)}</td></tr>"
        for need, have, do in PLATFORM_ROWS
    )
    photo = ""
    if "tvbox" in photos:
        photo = (
            f'<figure class="plat-ph"><img src="{esc(photos["tvbox"])}" alt="">'
            f"<figcaption>Приставка X96 Max+ (S905X3, 4/32 ГБ). "
            f"Фото: {esc(manifest['tvbox']['credit'])}</figcaption></figure>"
        )
    sheet(
        "Основа: плата ТВ-приставки",
        f"""
<h2>Основа терминала — готовая плата ТВ-приставки: Android убираем, ставим Ubuntu</h2>
<div class="plat">
  <table class="bom plat-t">
    <thead><tr><th style="width:38mm">Что нужно терминалу</th><th style="width:60mm">На плате приставки</th>
    <th>Что делаем</th></tr></thead>
    <tbody>{rows}</tbody>
  </table>
  <div class="plat-side">
    {photo}
    <h3>Почему не Android</h3>
    <ul>
      <li>программа терминала — служба Linux: автозапуск и сторож зависаний systemd, Bluetooth
      через BlueZ, запись видео через ffmpeg;</li>
      <li>драйверы моста к датчикам входят в ядро Linux;</li>
      <li>заводские прошивки приставок закрыты и не обновляются, в них находили вредоносные
      программы;</li>
      <li>в постановке задачи — программа на Ubuntu.</li>
    </ul>
    <h3>Что с программой</h3>
    <p>Программа терминала уже написана под Ubuntu и проверена тестами с эмуляторами приборов:
    переписывать её под плату не нужно. Мост и камеру она находит по названию, а не по номеру, —
    лист §config§. Как Android меняется на Ubuntu — лист §start§.</p>
  </div>
</div>
<div class="three notes">
  <div class="note"><b>Приставка — X96 Max+.</b> Чип Amlogic S905X3 (4 ядра Cortex-A55), память
  4/32 ГБ; модель есть в списке сборки Armbian проекта ophub. Под этим названием выпускалось восемь
  разных плат, каждой нужен свой файл описания платы — его подбирает сама установка с карты:
  лист §start§. Версии 2/16 ГБ не брать. Покупать с возвратом.</div>
  <div class="note"><b>Чем рискуем.</b> Купленный экземпляр может не запуститься или остаться без
  сети — тогда возврат и другой экземпляр. Встроенные Wi-Fi и Bluetooth под Linux могут не
  заработать — тогда тонометр идёт через адаптер поз. 3, сеть — кабелем или модемом. В серию
  розничная приставка не годится: там нужна плата с неизменной ревизией.</div>
  <div class="note"><b>Что проверено и что нет.</b> По файлам настроек ядер сборки (6.1–6.18)
  нужные драйверы включены: мосты MCP2221 и CP2112, переходники CP210x, камеры UVC, USB-модемы,
  Bluetooth, видеовыход и графика Amlogic, сторож чипа. На самой приставке ничего не запускалось.
  Источники — в docs/hardware.md.</div>
</div>""",
        key="platform",
    )


def sheet_bom() -> None:
    rows = "".join(
        f'<tr><td class="pos"><span>{i["pos"]}</span></td><td><b>{esc(i["name"])}</b></td>'
        f'<td>{esc(i["model"])}</td><td>{esc(i["link"])}</td><td class="nw">{esc(i["price"])}</td>'
        f'<td><span class="st st-{i["ok"]}">{esc(i["soft"])}</span></td></tr>'
        for i in ITEMS
    )
    extras = "".join(f"<li>{esc(e)}</li>" for e in EXTRAS)
    sheet(
        "Состав стенда",
        f"""
<h2>Состав стенда</h2>
<table class="bom bomlist">
  <thead><tr><th>Поз.</th><th>Что</th><th>Модель</th><th>Куда подключается</th>
  <th>Ориентир цены</th><th>Программа готова?</th></tr></thead>
  <tbody>{rows}</tbody>
</table>
<div class="bom-foot">
  <div><b>Мелочи для сборки:</b><ul class="inline">{extras}</ul></div>
  <div class="note">Номер позиции один и тот же на всех листах. «Например» — образец; подойдёт
  аналог с теми же параметрами. Итого с модемом — 290–420 $. Цены в рублях — лист §shop§.</div>
</div>""",
        key="bom",
    )


def card(i: dict, photos: dict[str, str], manifest: dict) -> str:
    key = i["key"]
    img = f'<img src="{esc(photos[key])}" alt="">' if key in photos else '<span class="nophoto">фото нет</span>'
    credit = f'<span class="credit">Фото: {esc(manifest[key]["credit"])}</span>' if key in photos else ""
    specs = "".join(f"<li>{esc(s)}</li>" for s in i["specs"])
    badge = "" if i["ok"] == "na" else f'<span class="st st-{i["ok"]} badge">{OK_LABEL[i["ok"]]}</span>'
    return f"""
<div class="card">
  <div class="ph">{img}{credit}{badge}</div>
  <div class="cb">
    <div class="ct"><span class="num">{i["pos"]}</span><b>{esc(i["name"])}</b></div>
    <div class="cm">{esc(i["model"])}</div>
    <ul>{specs}</ul>
    <div class="cl"><b>Подключение:</b> {esc(i["link"])}</div>
  </div>
</div>"""


def sheet_cards(photos: dict[str, str], manifest: dict) -> None:
    first = "".join(card(i, photos, manifest) for i in ITEMS[:8])
    sheet(
        "Приборы и модели, 1 из 2",
        f'<h2>Приборы и модели: позиции 1–8</h2><div class="cards">{first}</div>',
        key="cards",
    )
    second = "".join(card(i, photos, manifest) for i in ITEMS[8:])
    legend_html = """
<div class="card textcard">
  <div class="cb">
    <div class="ct"><b>Пометки готовности программы</b></div>
    <p><span class="st st-yes">готово</span> работает штатными средствами Ubuntu или уже есть в программе терминала</p>
    <p><span class="st st-part">не проверено</span> драйвер или сборка есть, с настоящим устройством не запускалось</p>
    <p><span class="st st-no">нет драйвера</span> канал работает от эмулятора, пока не получено руководство прибора</p>
  </div>
</div>
<div class="card textcard">
  <div class="cb">
    <div class="ct"><b>Чем стенд отличается от серийного терминала</b></div>
    <ul>
      <li>приборы серийного изделия — зарегистрированные в России медицинские изделия с поверкой</li>
      <li>тонометром управляет терминал, без кнопок на приборе</li>
      <li>плата — с неизменной ревизией, а не из розничной приставки</li>
      <li>корпус защищён от подмены приборов</li>
      <li>подробности — docs/devices.md</li>
    </ul>
  </div>
</div>"""
    sheet(
        "Приборы и модели, 2 из 2",
        f'<h2>Приборы и модели: позиции 9–14</h2><div class="cards">{second}{legend_html}</div>',
    )


def sheet_wiring(photos: dict[str, str]) -> None:
    s = Svg(269, 162, photos)

    def box(x, y, w, h, pos, title, rows, fill="#fff", stroke="#111") -> None:
        """Блок без фотографии: блок питания из комплекта, сеть по кабелю."""
        s.rect(x, y, w, h, fill=fill, stroke=stroke)
        s.text(x + 5.5, y + 5.6, title, size=2.9, weight=700)
        s.lines(x + 5.5, y + 9.6, rows, size=2.25, fill="#333")
        if pos:
            s.callout(x, y, pos)

    # --- плата приставки
    bx, by, bw, bh = 99.5, 42, 70, 50
    s.rect(bx, by, bw, bh, fill="#f7f9fb", sw=0.45)
    s.text(bx + 5.5, by + 8.5, "Плата ТВ-приставки", size=3.2, weight=700)
    s.lines(
        bx + 5.5,
        by + 12.8,
        ["Amlogic S905X3, 4 ГБ, своя память,", "Armbian (Ubuntu) вместо Android"],
        size=2.25,
        fill="#333",
    )
    s.rect(bx + 3, by + 21, 64, 11.5, fill="#fffaf0", stroke="#c9a227", sw=0.25)
    s.lines(
        bx + 5,
        by + 25.4,
        ["Встроенные Wi-Fi и Bluetooth проверить первыми:", "заработали под Linux — адаптер поз. 3 не нужен"],
        size=2.1,
    )
    s.text(bx + bw / 2, by + 39.6, "выводов I2C и GPIO у платы нет —", size=2.2, anchor="middle", fill="#333")
    s.text(bx + bw / 2, by + 43.0, "их даёт мост, поз. 2", size=2.2, anchor="middle", fill="#333")
    s.photo("tvbox_front", bx + 51, by + 3, 16, 15)
    s.callout(bx, by, 1)
    s.port(bx - 12, 51.5, 12, 5, "HDMI")
    s.port(bx - 12, 83.5, 12, 5, "USB")
    s.port(bx + bw, 51.5, 12, 5, "USB")
    s.port(bx + bw, 83.5, 12, 5, "BT")
    s.port(bx + 26, by - 5.5, 18, 5.5, "DC 5 В")
    s.port(bx + 3, by - 5.5, 13, 5.5, "LAN")
    # --- питание платы и сеть по кабелю
    box(106.5, 4, 56, 24, 1, "Блок питания", ["из комплекта приставки,", "5 В, 2 А"])
    s.wire("dc", [(134.5, 28), (134.5, by - 5.5)])
    s.text(136, 33.6, "5 В", size=2.3, fill=WIRE["dc"][0], weight=600)
    s.wire("mains", [(106.5, 16), (97, 16)])
    s.text(95.5, 16.9, "~230 В", size=2.4, anchor="end", fill=WIRE["mains"][0], weight=600)
    box(4, 4, 56, 24, 0, "Сеть по кабелю", ["запасной канал;", "основной — модем 4G"], fill="#f3f5f7", stroke="#666")
    s.wire("eth", [(bx + 9.5, by - 5.5), (bx + 9.5, 32.5), (72, 32.5), (72, 16), (60, 16)])
    s.text(74, 30.9, "кабель сети", size=2.3, fill=WIRE["eth"][0], weight=600)
    # --- левая колонка: экран и хаб
    s.device(4, 38, 56, 24, 4, "Экран", ["Elecrow 5″ HDMI,", "800×480"], thumb=True)
    s.wire("hdmi", [(60, 54), (bx - 12, 54)])
    s.text(73.8, 52.4, "кабель HDMI", size=2.3, anchor="middle", fill=WIRE["hdmi"][0], weight=600)
    s.device(4, 74, 56, 24, 13, "USB-хаб", ["со своим блоком", "питания 5 В 2 А"], thumb=True)
    s.wire("usb", [(60, 86), (bx - 12, 86)])
    s.text(73.8, 84.4, "USB", size=2.3, anchor="middle", fill=WIRE["usb"][0], weight=600)
    s.wire("usb", [(42, 74), (42, 62)])
    s.text(40.5, 69.2, "USB: питание экрана", size=2.2, anchor="end", fill=WIRE["usb"][0], weight=600)
    s.wire("mains", [(6.5, 98), (6.5, 103), (9, 103)])
    s.text(10.5, 103.9, "~230 В, свой БП", size=2.2, fill=WIRE["mains"][0], weight=600)
    # --- правая колонка: камера и тонометр
    s.device(209, 38, 56, 24, 5, "Камера", ["USB (UVC),", "MJPEG 1280×720"], thumb=True)
    s.wire("usb", [(bx + bw + 12, 54), (209, 54)])
    s.text(195.2, 52.4, "USB", size=2.3, anchor="middle", fill=WIRE["usb"][0], weight=600)
    s.device(209, 74, 56, 24, 6, "Тонометр", ["A&D UA-651BLE,", "батарейки 4 × AA"], thumb=True)
    s.wire("ble", [(bx + bw + 12, 86), (209, 86)])
    s.text(195.2, 84.4, "Bluetooth LE", size=2.3, anchor="middle", fill=WIRE["ble"][0], weight=600)
    s.text(195.2, 90.4, "встроенный", size=2.2, anchor="middle", fill=WIRE["ble"][0], weight=600)
    # --- всё остальное — через хаб
    s.wire("usb", [(36, 98), (36, 108)])
    s.wire("usb", [(50, 98), (50, 104), (186, 104), (186, 108)])
    for cx in (86, 140):
        s.wire("usb", [(cx, 104), (cx, 108)])
        s.dot("usb", cx, 104)
    s.text(
        118,
        102.3,
        "USB от хаба: переходник, мост, модем; адаптер Bluetooth — если понадобится",
        size=2.2,
        anchor="middle",
        fill=WIRE["usb"][0],
        weight=600,
    )
    s.device(4, 108, 48, 20, 8, "USB–UART", ["CP2102,", "уровни 3,3 В"], thumb=True)
    s.device(58, 108, 56, 20, 2, "Мост USB–I2C", ["Adafruit MCP2221A:", "I2C, GPIO, 5 В"], thumb=True)
    s.device(120, 108, 40, 20, 14, "Модем 4G", ["Huawei", "E3372h-320"], thumb=True)
    s.device(164, 108, 44, 20, 3, "Bluetooth", ["USB-адаптер,", "запасной"], thumb=True, dash="1.6 1.2")
    s.wire("ble", [(208, 118), (237, 118), (237, 98)])
    s.lines(
        239.5,
        106.4,
        ["запасной путь:", "если встроенный", "Bluetooth не заработал"],
        size=2.1,
        lead=1.45,
        fill=WIRE["ble"][0],
        weight=600,
    )
    # --- алкотестер: данные — от переходника, питание 5 В — от моста
    s.device(4, 140, 48, 21, 7, "Алкотестер", ["Winsen", "ZE29A-C2H5OH"], thumb=True)
    s.wire("uart", [(28, 128), (28, 140)])
    s.text(30, 133.4, "UART 3,3 В", size=2.2, fill=WIRE["uart"][0], weight=600)
    s.wire("dc", [(66, 128), (66, 131), (56, 131), (56, 150), (52, 150)])
    s.text(53.6, 138.2, "+5 В и GND", size=2.2, anchor="end", fill=WIRE["dc"][0], weight=600)
    # --- датчики I2C и концевик — от моста
    sensors = [
        (60, 9, "Термометр", ["MLX90614", "адрес 0x5A"]),
        (99, 10, "Воздух", ["SHT31", "адрес 0x44"]),
        (138, 11, "Свет", ["BH1750", "адрес 0x23"]),
        (177, 12, "Концевик", ["крышка", "корпуса"]),
    ]
    for x, pos, title, rows in sensors:
        s.rect(x, 140, 36, 21)
        s.photo(item(pos)["key"], x + 2.5, 143, 13, 13)
        s.text(x + 17.5, 147, title, size=2.6, weight=700)
        s.lines(x + 17.5, 150.8, rows, size=2.2, fill="#333")
        s.callout(x, 140, pos)
    s.wire("i2c", [(78, 128), (78, 140)])
    s.wire("i2c", [(78, 136), (156, 136), (156, 140)])
    s.wire("i2c", [(117, 136), (117, 140)])
    for cx in (78, 117):
        s.dot("i2c", cx, 136)
    s.text(158.5, 136.8, "I2C: 3V, GND, SDA, SCL", size=2.2, fill=WIRE["i2c"][0], weight=600)
    s.wire("gpio", [(108, 128), (108, 132), (195, 132), (195, 140)])
    s.text(193.5, 130.9, "вход G0 и GND", size=2.2, anchor="end", fill=WIRE["gpio"][0], weight=600)
    s.rect(216, 140, 49, 21, fill="#fffaf0", stroke="#c9a227", sw=0.25)
    s.lines(
        218.5,
        145,
        [
            "Концевик: между G0 и 3V —",
            "резистор 10 кОм. Вывод G0",
            "один раз переводят в режим",
            "GPIO — см. лист §assembly§.",
        ],
        size=2.2,
        lead=1.5,
    )
    # --- обозначения
    s.rect(175, 3, 92, 21, fill="#fff", stroke="#999", sw=0.2)
    s.text(178, 7.6, "Обозначения линий", size=2.4, weight=700)
    legend(s, 178, 11.5, ["i2c", "mains", "hdmi", "eth", "dc", "usb", "ble", "uart", "gpio"], cols=3, colw=32)
    sheet("Схема подключения", f"<h2>Схема подключения: что к чему</h2>{s.render()}", key="wiring")


# Выводы моста Adafruit MCP2221A: подпись на плате, вид линии, для чего служит.
BRIDGE_PADS = [
    ("5V", "v5", "+5 В алкотестеру"),
    ("3V", "v33", "+3,3 В датчикам"),
    ("GND", "gnd", "земля"),
    ("SDA", "sda", "данные I2C"),
    ("SCL", "scl", "такт I2C"),
    ("G0", "gpio", "вход концевика"),
    ("G1", "", "свободен"),
    ("G2", "", "свободен"),
    ("G3", "", "свободен"),
]


def sheet_bridge(photos: dict[str, str]) -> None:
    s = Svg(269, 162, photos)
    # --- какие выводы моста заняты
    cw, ch, x0, y0 = 21, 7, 46, 12
    s.text(x0, 6.6, "Мост Adafruit MCP2221A: какие выводы заняты", size=2.9, weight=700)
    s.text(
        x0 + 9 * cw,
        6.6,
        "уровни сигналов 3,3 В: перемычка Vlogic на обороте — в положении 3 В",
        size=2.2,
        anchor="end",
        fill="#333",
    )
    s.rect(14, y0, 26, ch, fill="#eef1f4", sw=0.25, rx=0.6)
    s.text(27, y0 + 4.6, "USB-C → хаб", size=2.3, weight=600, anchor="middle")
    s.line(40, y0 + ch / 2, x0, y0 + ch / 2, sw=0.3)
    for k, (name, kind, role) in enumerate(BRIDGE_PADS):
        x = x0 + k * cw
        dark = bool(kind) and kind != "scl"
        s.rect(x, y0, cw, ch, fill=WIRE[kind][0] if kind else "#fff", sw=0.25, rx=0)
        s.text(
            x + cw / 2,
            y0 + 4.6,
            name,
            size=2.6,
            weight=700 if kind else 400,
            anchor="middle",
            fill="#fff" if dark else "#111",
        )
        s.text(
            x + cw / 2,
            y0 + ch + 3.2,
            role,
            size=2.05,
            anchor="middle",
            weight=600 if kind else 400,
            fill="#111" if kind else "#555",
        )
    s.text(
        x0,
        y0 + ch + 8.2,
        "Выводы показаны по назначению, а не по месту на плате: подключать по подписям на самой плате. "
        "Разъём STEMMA QT — та же шина I2C.",
        size=2.2,
        fill="#333",
    )

    # --- разъём X1: выводы моста
    def pad_row(y: float, name: str, role: str, kind: str) -> None:
        s.rect(29, y - 2.6, 10, 5.2, fill=WIRE[kind][0], sw=0.2, rx=0.5)
        s.text(34, y + 0.9, name, size=2.4, weight=700, anchor="middle", fill="#111" if kind == "scl" else "#fff")
        s.text(27.5, y + 0.9, role, size=2.3, anchor="end")

    s.rect(4, 38, 35, 121, fill="#f7f9fb", sw=0.4)
    s.text(8.5, 42.8, "Мост", size=2.8, weight=700)
    s.text(19, 42.8, "MCP2221A", size=2.2, fill="#333")
    s.callout(4, 38, 2)
    bus = [
        (49, "3V", "+3,3 В", "v33"),
        (55, "SDA", "данные", "sda"),
        (61, "SCL", "такт", "scl"),
        (67, "GND", "земля", "gnd"),
    ]
    for y, name, role, kind in bus:
        pad_row(y, name, role, kind)
        s.wire(kind, [(39, y), (262, y)])
    # --- три датчика на шине
    sensors = [
        (52, 9, "Термометр MLX90614", "адрес 0x5A", ["VCC", "SDA", "SCL", "GND"]),
        (122, 10, "Датчик воздуха SHT31", "адрес 0x44", ["VIN", "SDA", "SCL", "GND"]),
        (192, 11, "Датчик света BH1750", "адрес 0x23", ["VIN", "SDA", "SCL", "GND"]),
    ]
    for x, pos, title, addr, names in sensors:
        s.rect(x, 77, 56, 15)
        for k, (name, (y, _, _, kind)) in enumerate(zip(names, bus, strict=True)):
            tx = x + 7 + k * 14
            s.wire(kind, [(tx, y), (tx, 77)])
            s.dot(kind, tx, y)
            s.text(tx, 80.6, name, size=2.1, weight=600, anchor="middle")
        s.text(x + 28, 85.6, title, size=2.5, weight=700, anchor="middle")
        s.text(x + 28, 89.4, addr, size=2.2, anchor="middle", fill="#333")
        s.callout(x, 77, pos)
    s.text(
        262,
        45.6,
        "шина I2C моста, 3,3 В; в системе её название — «MCP2221 usb-i2c bridge»",
        size=2.2,
        anchor="end",
        fill="#333",
    )
    # --- концевик
    pad_row(100, "3V", "+3,3 В", "v33")
    pad_row(108, "G0", "вход", "gpio")
    pad_row(116, "GND", "земля", "gnd")
    s.wire("gpio", [(39, 108), (84, 108)])
    s.wire("gnd", [(39, 116), (84, 116)])
    s.wire("v33", [(39, 100), (50, 100)])
    s.rect(50, 98.3, 10, 3.4, fill="#fff", sw=0.3, rx=0.4)
    s.text(55, 100.85, "10 кОм", size=1.9, anchor="middle")
    s.wire("v33", [(60, 100), (68, 100), (68, 108)])
    s.dot("gpio", 68, 108, r=0.8)
    s.text(50, 96.4, "резистор обязателен: подтяжки входа у моста нет", size=2.05, fill="#555")
    s.rect(84, 102, 56, 18)
    s.text(87, 108.9, "NO", size=2.1, weight=600)
    s.text(87, 116.9, "COM", size=2.1, weight=600)
    s.text(117, 108, "Концевик крышки", size=2.5, weight=700, anchor="middle")
    s.lines(
        117,
        111.8,
        ["крышка закрыта — рычаг нажат —", "контакт замкнут — на входе 0"],
        size=2.05,
        anchor="middle",
        fill="#333",
    )
    s.callout(84, 102, 12)
    # --- алкотестер и переходник
    pad_row(138, "5V", "+5 В", "v5")
    pad_row(146, "GND", "земля", "gnd")
    s.wire("v5", [(39, 138), (84, 138)])
    s.wire("gnd", [(39, 146), (84, 146)])
    s.rect(84, 131, 50, 26)
    s.text(87, 138.9, "VCC", size=2.1, weight=600)
    s.text(87, 146.9, "GND", size=2.1, weight=600)
    s.text(131, 138.9, "TXD", size=2.1, weight=600, anchor="end")
    s.text(131, 146.9, "RXD", size=2.1, weight=600, anchor="end")
    s.text(109, 136.4, "Алкотестер", size=2.5, weight=700, anchor="middle")
    s.text(109, 153.6, "ZE29A-C2H5OH", size=2.2, anchor="middle", fill="#333")
    s.callout(84, 131, 7)
    s.rect(176, 131, 50, 26)
    s.text(179, 138.9, "RXD", size=2.1, weight=600)
    s.text(179, 146.9, "TXD", size=2.1, weight=600)
    s.text(179, 153.9, "GND", size=2.1, weight=600)
    s.text(204, 136.4, "USB–UART", size=2.5, weight=700, anchor="middle")
    s.lines(207, 142.4, ["перемычка VCCIO:", "3,3 В"], size=2.1, anchor="middle", fill="#333")
    s.callout(176, 131, 8)
    s.wire("tx", [(134, 138), (176, 138)])
    s.wire("rx", [(134, 146), (176, 146)])
    s.text(155, 136.4, "данные модуля →", size=2.05, anchor="middle", fill=WIRE["tx"][0], weight=600)
    s.text(155, 144.4, "← команды модулю", size=2.05, anchor="middle", fill=WIRE["rx"][0], weight=600)
    s.wire("gnd", [(62, 146), (62, 160), (166, 160), (166, 153), (176, 153)])
    s.dot("gnd", 62, 146)
    s.text(150, 158.7, "общая земля", size=2.05, anchor="middle", fill="#333")
    s.wire("usb", [(226, 144), (240, 144)])
    s.text(242, 143.4, "в порт USB-хаба", size=2.2, fill=WIRE["usb"][0], weight=600)
    s.text(242, 146.8, "(поз. 13)", size=2.2, fill=WIRE["usb"][0], weight=600)
    # --- примечания
    s.rect(150, 97, 115, 27, fill="#fffaf0", stroke="#c9a227", sw=0.25)
    s.lines(
        153,
        101.8,
        [
            "• Подключать при выключенном питании. На сигнальные выводы — не больше 3,3 В.",
            "• Провода I2C — короткие, до 20–30 см на датчик.",
            "• Вывод G0 с завода занят светодиодом: один раз перевести в режим входа — лист §assembly§.",
            "• Номера контактов разъёма модуля ZE29A — по руководству производителя; здесь — сигналы.",
            "• Цвета проводов готового кабеля датчика сверять с подписями на его плате.",
            "• Мост на CP2112 (замена с Ozon и Wildberries) подключается иначе — лист §swap§.",
        ],
        size=2.15,
        lead=1.62,
    )
    sheet(
        "Мост: датчики, концевик, алкотестер",
        f"<h2>Мост USB – I2C и GPIO: датчики, концевик, алкотестер</h2>{s.render()}",
        key="bridge",
    )


def sheet_power(photos: dict[str, str]) -> None:
    s = Svg(126, 150, photos)
    s.rect(33, 2, 60, 12, fill="#fdecec", stroke=WIRE["mains"][0], sw=0.4)
    s.text(63, 7.2, "Сеть ~230 В", size=2.8, weight=700, anchor="middle")
    s.text(63, 11.1, "сетевой фильтр на три розетки", size=2.2, anchor="middle", fill="#333")
    s.wire("mains", [(45, 14), (45, 20), (30, 20), (30, 26)])
    s.wire("mains", [(81, 14), (81, 20), (96, 20), (96, 26)])
    cols = [
        (
            2,
            1,
            "Блок питания приставки",
            "из комплекта, 5 В 2 А",
            1,
            "Плата ТВ-приставки",
            [
                "от платы питаются:",
                "• встроенные память, Wi-Fi и Bluetooth",
                "• камера, порт USB (поз. 5)",
                "",
                "блок рассчитан только на плату:",
                "всё остальное питает хаб",
            ],
        ),
        (
            68,
            None,
            "Блок питания хаба",
            "из комплекта хаба, 5 В 2 А",
            13,
            "USB-хаб",
            [
                "от хаба питаются:",
                "• экран, порт USB (поз. 4)",
                "• мост (поз. 2), а через него — датчики,",
                "  концевик и алкотестер (поз. 7, 9–12)",
                "• переходник USB–UART (поз. 8)",
                "• модем 4G (поз. 14)",
                "• адаптер Bluetooth (поз. 3), если нужен",
            ],
        ),
    ]
    for x, pos_a, t_a, sub_a, pos_b, t_b, rows in cols:
        s.rect(x, 26, 56, 14)
        s.text(x + 28, 32, t_a, size=2.6, weight=700, anchor="middle")
        s.text(x + 28, 36.2, sub_a, size=2.2, anchor="middle", fill="#333")
        if pos_a:
            s.callout(x, 26, pos_a)
        s.wire("dc", [(x + 28, 40), (x + 28, 50)])
        s.text(x + 30, 46.2, "постоянный ток", size=2.1, fill=WIRE["dc"][0], weight=600)
        s.rect(x, 50, 56, 12, fill="#f7f9fb", sw=0.4)
        s.text(x + 28, 57.4, t_b, size=2.8, weight=700, anchor="middle")
        s.callout(x, 50, pos_b)
        s.wire("dc", [(x + 28, 62), (x + 28, 70)])
        s.rect(x, 70, 56, 36, fill="#fff", stroke="#999", sw=0.25)
        s.lines(x + 3, 75.4, rows, size=2.25, lead=1.75)
    s.wire("usb", [(58, 56), (68, 56)])
    s.text(63, 54.4, "USB", size=2.1, anchor="middle", fill=WIRE["usb"][0], weight=600)
    s.rect(2, 114, 122, 14, dash="1.6 1.2")
    s.callout(2, 114, 6)
    s.text(7, 119.6, "Тонометр питается отдельно", size=2.6, weight=700)
    s.text(
        7,
        123.8,
        "4 батарейки AA; для постоянной работы — сетевой адаптер производителя в третью розетку",
        size=2.2,
        fill="#333",
    )
    s.rect(2, 132, 122, 16, fill="#fffaf0", stroke="#c9a227", sw=0.25)
    s.lines(
        5,
        137,
        [
            "Проверить до первого включения: при выключенном блоке питания приставки и включённом",
            "хабе плата не должна включаться (её индикатор не горит) — иначе хаб питает плату",
            "через кабель USB, и такой хаб нужно заменить.",
        ],
        size=2.2,
        lead=1.6,
    )
    cables = [
        ("К1", "Блок питания приставки → плата (1)", "из комплекта приставки", "только 5 В"),
        ("К2", "Плата, HDMI → экран (4)", "HDMI – HDMI, 0,3–0,5 м", "изображение"),
        ("К3", "Плата, USB → хаб (13)", "из комплекта хаба", "данные"),
        ("К4", "Плата, USB → камера (5)", "кабель камеры", "данные и питание"),
        ("К5", "Хаб → экран (4), порт USB", "USB-A – micro-USB", "только питание"),
        ("К6", "Хаб → мост (2)", "USB-A – USB-C", "данные и питание"),
        ("К7", "Хаб → переходник (8)", "вилка переходника или удлинитель", "данные"),
        ("К8", "Хаб → модем (14)", "вилка модема или удлинитель", "данные и питание"),
        ("П1–П4", "Мост: 3V, GND, SDA, SCL → датчики (9, 10, 11)", "4 провода + разветвитель", "шина I2C, 3,3 В"),
        ("П5–П6", "Мост: G0, GND → концевик (12)", "2 провода и резистор 10 кОм", "вход и земля"),
        ("П7–П8", "Мост: 5V, GND → алкотестер (7)", "2 провода", "питание 5 В"),
        ("П9–П11", "Алкотестер (7) ↔ переходник (8)", "3 провода", "TXD, RXD, GND"),
    ]
    rows = "".join(
        f"<tr><td class='nw'><b>{esc(a)}</b></td><td>{esc(b)}</td><td>{esc(c)}</td><td>{esc(d)}</td></tr>"
        for a, b, c, d in cables
    )
    sheet(
        "Питание и кабели",
        f"""
<h2>Питание и кабели</h2>
<div class="two">
  <div>{s.render()}</div>
  <div>
    <table class="bom cables">
      <thead><tr><th>Обозн.</th><th>Откуда → куда</th><th>Кабель</th><th>Что по нему идёт</th></tr></thead>
      <tbody>{rows}</tbody>
    </table>
    <p class="note">К — готовые кабели, П — отдельные провода. Номера в скобках — позиции из
    состава стенда. Блоки питания остаются снаружи корпуса: меньше тепла внутри. В корпусе кабели
    короткие, с угловыми штекерами — лист §case§. Адаптер Bluetooth (поз. 3), если он понадобится,
    вставляется в пятый порт хаба.</p>
  </div>
</div>""",
        key="power",
    )


# ------------------------------------------------------------------ корпус

# Деталь, размеры в миллиметрах, откуда они известны.
COMPACT_DIMS = [
    ("Экран Elecrow 5″", "121×95×13", "производитель"),
    ("Приставка X96 Max+ в своём корпусе", "около 105×105×28", "продавцы; встречается и 100×100×20"),
    ("Модем Huawei E3372h-320", "88×28×11,5", "Huawei и продавцы"),
    ("Тонометр UA-911BT-C — стоит отдельно", "не более 147×64×110", "описание типа в Госреестре СИ"),
]


def sheet_case(photos: dict[str, str]) -> None:
    s = Svg(269, 89.5, photos)
    k = 0.5  # масштаб 1:2
    top = 10
    wk, hk, dk = 180 * k, 135 * k, 60 * k
    y_cam, y_thermo, y_light, y_alco = (top + v * k for v in (26, 54, 80, 112))

    def dim_h(x1: float, x2: float, label: str) -> None:
        y = top + hk + 7.4
        s.line(x1, y, x2, y, sw=0.2)
        for xx in (x1, x2):
            s.line(xx, y - 1.2, xx, y + 1.2, sw=0.2)
        s.text((x1 + x2) / 2, y + 3.3, label, size=2.2, anchor="middle")

    def ring(cx: float, cy: float, r: float, inner: float) -> None:
        s.add(
            f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#fff" stroke="#111" stroke-width="0.35"/>'
            f'<circle cx="{cx}" cy="{cy}" r="{inner}" fill="#333"/>'
        )

    # ---------------- вид спереди
    fx = 11
    s.text(fx, 4.6, "Вид спереди", size=2.8, weight=700)
    s.text(fx + wk, 4.6, "масштаб 1:2", size=2.1, anchor="end", fill="#555")
    s.rect(fx, top, wk, hk, fill="#f7f9fb", sw=0.45, rx=1.5)
    sx, sy = fx + 8 * k, top + 20 * k
    s.rect(sx, sy, 121 * k, 95 * k, fill="#fff", sw=0.35, rx=0.8)  # экран
    s.rect(sx + 3.25, sy + 7.25, 54, 33, fill="#1c2733", sw=0, rx=0.4)
    qx, qy = sx + 121 * k / 2 - 7, sy + 14.25
    s.rect(qx, qy, 14, 14, fill="#fff", sw=0, rx=0.3)
    for i, j in [(0, 0), (0, 3), (3, 0), (1, 1), (2, 2), (3, 3), (2, 0), (0, 2), (3, 1), (1, 3)]:
        s.rect(qx + 1.1 + i * 3.05, qy + 1.1 + j * 3.05, 2.7, 2.7, fill="#1c2733", sw=0, rx=0)
    s.text(sx + 121 * k / 2, qy + 18, "QR-код и подсказки", size=2.0, anchor="middle", fill="#fff")
    cxr = fx + 154.5 * k  # колонка справа от экрана
    s.add(f'<circle cx="{cxr}" cy="{y_cam}" r="3" fill="#333"/><circle cx="{cxr}" cy="{y_cam}" r="1.2" fill="#9ab"/>')
    ring(cxr, y_thermo, 3.5, 1.4)
    s.rect(cxr - 1.6, y_light - 1.6, 3.2, 3.2, fill="#cfe3f5", sw=0.3, rx=0.4)
    ring(cxr, y_alco, 3.6, 1.6)
    for yy in (122, 127):  # прорези
        s.line(fx + 14 * k, top + yy * k, fx + 70 * k, top + yy * k, sw=0.45)
    s.rect(fx + 20 * k, top + hk, 8, 3, fill="#16894a", sw=0, rx=0.3)  # датчик воздуха под корпусом
    s.line(sx + 8, top + 7.5, sx + 8, sy, sw=0.2)
    s.callout(sx + 8, top + 5, 4, r=2.5)
    s.line(fx + 20 * k + 8, top + hk + 1.5, fx + 22.5, top + hk + 3.2, sw=0.2)
    s.callout(fx + 25, top + hk + 3.2, 10, r=2.5)
    s.line(fx - 5, top, fx - 5, top + hk, sw=0.2)
    for yy in (top, top + hk):
        s.line(fx - 6.2, yy, fx - 3.8, yy, sw=0.2)
    s.add(
        f'<text x="{fx - 6.4}" y="{top + hk / 2}" font-size="2.2" text-anchor="middle" '
        f'transform="rotate(-90 {fx - 6.4} {top + hk / 2})">≈ 135</text>'
    )
    dim_h(fx, fx + wk, "≈ 180")

    # ---------------- вид сбоку (разрез): лицевая панель слева
    gx = 131
    s.text(gx - 15, 4.6, "Вид сбоку, разрез", size=2.8, weight=700)
    s.rect(gx, top, dk, hk, fill="#f7f9fb", sw=0.45, rx=0.6)
    s.line(gx + dk, top + 1, gx + dk, top + hk - 1, sw=1.1, stroke="#555")  # съёмная крышка
    s.rect(gx + 1.5, top + 20 * k, 13 * k, 95 * k, fill="#1c2733", sw=0, rx=0.3)  # экран
    s.rect(gx + 10, top + 24 * k, 28 * k, 105 * k, fill="#2b6cb0", sw=0, rx=0.4)  # приставка
    s.rect(gx + 1.5, y_cam - 2, 4, 4, fill="#fff", sw=0.3, rx=0.4)  # камера
    s.rect(gx - 0.9, y_cam - 1, 0.9, 2, fill="#333", sw=0, rx=0)
    s.rect(gx - 15, y_thermo - 2.2, 15, 4.4, fill="#fff", sw=0.3, rx=0.5)  # тубус термометра
    s.rect(gx + 0.5, y_thermo - 1.2, 2.4, 2.4, fill="#333", sw=0, rx=0.3)
    s.rect(gx + 0.6, y_light - 1.2, 2, 2.4, fill="#16894a", sw=0, rx=0.2)  # датчик света
    s.rect(gx - 9, y_alco - 1.2, 9, 2.4, fill="#fff", sw=0.3, rx=0.6)  # мундштук
    s.rect(gx + 1.5, y_alco - 4, 8, 8, fill="#fff", sw=0.3, rx=0.6)  # модуль алкотестера
    s.rect(gx + dk - 5, top + 2.5, 3.6, 4.5, fill="#e07a00", sw=0, rx=0.3)  # концевик
    s.line(gx + dk - 1.4, top + 3.2, gx + dk - 0.3, top + 5.6, sw=0.4, stroke="#e07a00")
    s.rect(gx + 6, top + hk, 5, 2.5, fill="#16894a", sw=0, rx=0.3)  # датчик воздуха
    cx_mid = 107  # выноски между видами: один номер — на оба вида
    for y, n, x_front, x_side in [
        (y_cam, 5, cxr + 3, gx - 0.9),
        (y_thermo, 9, cxr + 3.5, gx - 15),
        (y_light, 11, cxr + 1.6, gx),
        (y_alco, 7, cxr + 3.6, gx - 9),
    ]:
        s.line(x_front, y, cx_mid - 2.5, y, sw=0.2)
        s.line(cx_mid + 2.5, y, x_side, y, sw=0.2)
        s.callout(cx_mid, y, n, r=2.5)
    for (x, y), (nx, ny), n in [
        ((gx + 2, top + 33.5), (gx - 8, top + 33.5), 4),
        ((gx + 22, top + 30), (gx + dk + 8, top + 30), 1),
        ((gx + dk - 1.4, top + 4.8), (gx + dk + 8, top + 4.8), 12),
        ((gx + 11, top + hk + 1.3), (gx + dk + 8, top + hk + 1.3), 10),
    ]:
        s.line(x, y, nx, ny, sw=0.2)
        s.callout(nx, ny, n, r=2.5)
    s.text(gx + dk + 3, top + 17, "съёмная", size=2.05, fill="#555")
    s.text(gx + dk + 3, top + 20, "крышка", size=2.05, fill="#555")
    dim_h(gx, gx + dk, "≈ 60")

    # ---------------- вид спереди без лицевой панели
    ix = 177

    def g(x: float, y: float) -> tuple[float, float]:
        return ix + x * k, top + y * k

    s.text(ix, 4.6, "Вид спереди, лицевая панель снята", size=2.8, weight=700)
    s.rect(ix, top, wk, hk, fill="#f7f9fb", sw=0.45, rx=1.5)
    bx, by = g(6, 24)
    s.rect(bx, by, 105 * k, 105 * k, fill="#e3edfb", stroke="#2b6cb0", sw=0.45, rx=1.5)  # приставка
    s.text(bx + 26.25, by + 23, "Приставка", size=2.8, weight=700, anchor="middle")
    s.lines(bx + 26.25, by + 27.2, ["стоит за экраном, плашмя", "≈ 105×105×28"], size=2.1, anchor="middle", fill="#333")
    for px, label in ((20, "5 В"), (48, "HDMI"), (76, "сеть")):  # угловые штекеры над приставкой
        s.port(*g(px, 14), 9, 4.5, label)
    for py in (52, 72):  # и в отсеке справа
        s.port(*g(112, py), 6, 4, "USB")
    s.rect(*g(142, 5), 32 * k, 92 * k, fill="#fff", stroke="#666", sw=0.3, dash="1.4 1", rx=0.8)  # хаб
    mx, my = g(144, 8)
    s.rect(mx, my, 28 * k, 88 * k, fill="#fff", sw=0.35, rx=1)  # модем
    s.add(
        f'<text x="{mx + 8}" y="{my + 24}" font-size="2.5" font-weight="700" text-anchor="middle" '
        f'transform="rotate(-90 {mx + 8} {my + 24})">Модем 4G, 88×28×11,5</text>'
    )
    s.callout(mx + 7, my + 4, 14, r=2.3)
    s.callout(mx + 7, top + 49.6, 13, r=2.3)
    s.rect(*g(118, 8), 9, 5, fill="#fff", sw=0.3, rx=0.5)  # адаптер Bluetooth в порту хаба
    s.callout(ix + 59, top + 6.5, 3, r=2.3)
    for x0, w0, label, n in ((116, 28, "мост", 2), (147, 26, "UART", 8)):
        x, y = g(x0, 110)
        s.rect(x, y, w0 * k, 9, fill="#fff", sw=0.3, rx=0.5)
        s.text(x + w0 * k / 2 + 1, y + 5.4, label, size=2.1, anchor="middle")
        s.callout(x, y, n, r=2.3)
    s.rect(*g(8, 4), 6, 3.5, fill="#e07a00", sw=0, rx=0.3)  # концевик
    s.callout(ix + 13.4, top + 3.8, 12, r=2.3)
    s.callout(bx, by, 1)
    s.rect(*g(20, 135), 8, 3, fill="#16894a", sw=0, rx=0.3)  # датчик воздуха
    s.callout(ix + 22, top + hk + 3.2, 10, r=2.5)
    s.text(ix + 27, top + hk + 4.2, "пунктир — хаб: он лежит под модемом", size=2.1, fill="#555")
    s.text(ix + 27, top + hk + 7.4, "штекеры приставки — угловые", size=2.1, fill="#555")

    # ---------------- сравнение размеров в одном масштабе
    c = Svg(98, 33, photos)
    base = 25.5
    c.text(26, 3.4, "Вид спереди в одном масштабе, 1:20", size=2.2, weight=700)
    c.line(1, base, 97, base, sw=0.4)
    for x, (w, h), fill, rows in [
        (1.5, (444, 501), "#eceff2", ["«Медикон» М5 — зарегистрированный", "терминал: 444×501×239, 13 кг"]),
        (56, (180, 135), "#cfe3f5", ["этот корпус", "180×135×60"]),
    ]:
        c.rect(x, base - h / 20, w / 20, h / 20, fill=fill, sw=0.3, rx=0.6)
        c.lines(x, base + 3, rows, size=2.0, fill="#333")
    dims = "".join(
        f"<tr><td><b>{esc(a)}</b></td><td class='nw'>{esc(b)}</td><td>{esc(d)}</td></tr>" for a, b, d in COMPACT_DIMS
    )
    sheet(
        "Корпус 180×135×60 мм",
        f"""
<h2>Корпус терминала: 180×135×60 мм</h2>
{s.render()}
<div class="compact">
  <table class="bom dims">
    <thead><tr><th>Деталь</th><th>Размеры, мм</th><th>Откуда размеры</th></tr></thead>
    <tbody>{dims}</tbody>
  </table>
  {c.render()}
</div>
<div class="three tight">
  <ul>
    <li><b>Как уложено.</b> Экран 5″ в лицевой панели; приставка — сразу за экраном, плашмя.</li>
    <li><b>14, 13, 2, 8, 3</b> — модем, хаб, мост, переходник и адаптер Bluetooth в отсеке
    справа от приставки.</li>
    <li><b>5, 9, 7</b> — камера, термометр и гнездо мундштука в лицевой панели. Тонометр стоит
    отдельно: связь по Bluetooth.</li>
  </ul>
  <ul>
    <li><b>Что учесть.</b> Корпус пластиковый: в металлическом модему нужна выносная антенна.
    Прорези снизу и сверху: приставка и модем греются.</li>
    <li><b>10</b> — датчик воздуха снаружи: внутри он покажет нагрев приставки.</li>
    <li><b>9</b> — тубус 30 мм задаёт расстояние до лба. Кабели: HDMI 15–20 см, USB 10–15 см;
    блоки питания снаружи.</li>
  </ul>
  <ul>
    <li><b>Что дальше.</b> Плата без корпуса приставки — ещё минус 10–15 мм глубины; вынимать
    после проверки приставки.</li>
    <li>В серии модем — на плате: X96 делает под заказ S905X3 со слотом SIM и модулем Quectel
    EC20. Armbian на ней не проверялся.</li>
    <li class="muted">Размеры ориентировочные, уточняются по купленным деталям; хаб, мост и
    переходник не измерялись. Объём — около 1,5 л. Объёмная модель — листы §viz1§ и §viz2§.</li>
  </ul>
</div>""",
        key="case",
    )


# Что карта-установщик делает сама: шаг и что происходит.
CARD_ROWS = [
    (
        "Файл описания платы",
        "нет сети по кабелю или не видна встроенная память — вписывает следующий файл из списка X96 Max+ "
        "и перезагружается",
    ),
    ("Часы", "служба времени не ответила — берёт время из ответа своего сервера"),
    (
        "Программа",
        "deploy/device/install.sh: системные пакеты — из хранилища Ubuntu, пакеты Python — с карты; "
        "службы, сторож, экран",
    ),
    ("Настройки", "адрес сервера, номер и ключ терминала; ключ стирается с карты"),
    ("Доступ", "пароль root образа отключён, вход по сети — только по ключу специалиста"),
    ("Проверка", "medosmotr-device check — до того, как Android стёрт"),
    ("Перенос", "armbian-install: Android стирается, система копируется во встроенную память"),
    ("Сверка", "контрольные суммы программы на карте и во встроенной памяти совпадают"),
    ("Выключение", "«ГОТОВО» на экране, приставка выключается — можно вынимать карту"),
]


def sheet_start() -> None:
    checks = [
        ("Система", "cat /etc/os-release", "Armbian; основа — Ubuntu (jammy или noble)"),
        ("Память", "lsblk", "система — на встроенной памяти платы, карта вынута"),
        ("Сеть по кабелю", "ip -br addr", "у сетевой карты есть адрес"),
        ("Bluetooth", "bluetoothctl show", "контроллер виден, Powered: yes; нет — адаптер поз. 3"),
        ("Часы", "timedatectl", "System clock synchronized: yes"),
        ("Сторож зависаний", "wdctl", "устройство сторожа найдено"),
        ("Мост", "i2cdetect -l", "есть строка «MCP2221 usb-i2c bridge»"),
    ]
    rows = "".join(
        f"<tr><td><b>{esc(a)}</b></td><td><code>{esc(c)}</code></td><td>{esc(r)}</td></tr>" for a, c, r in checks
    )
    card = "".join(f"<tr><td><b>{esc(a)}</b></td><td>{esc(b)}</td></tr>" for a, b in CARD_ROWS)
    sheet(
        "Запуск: одна карта вместо Android",
        f"""
<h2>Запуск: Android на приставке X96 Max+ заменяется одной картой памяти</h2>
<div class="two steps">
<ol>
  <li><b>Карта — один раз, на компьютере.</b> Скачать из выпусков проекта ophub образ Armbian для
  чипа S905X3 на основе Ubuntu. В <code>card.conf</code> вписать адрес сервера, номер и ключ
  терминала. Выполнить <code>deploy/device/card/make-card.sh</code> и записать получившийся файл
  на карту microSD.</li>
  <li><b>Подключить</b> к приставке экран и кабель сети с выходом в интернет, вставить карту.</li>
  <li><b>Первый раз разрешить загрузку с карты.</b> Из Android: <code>adb shell reboot update</code>
  (способ из документации проекта) — или кнопка в гнезде AV, нажатая при подаче питания.</li>
</ol>
<ol start="4">
  <li><b>Ждать, пока приставка выключится.</b> Клавиатура не нужна, ход установки печатается на
  экране. Android цел до шага «Перенос»: не получилось раньше — карту вынули, приставка работает
  как с завода.</li>
  <li><b>Вынуть карту, включить питание.</b> Терминал загружается из встроенной памяти, на экране —
  QR-код.</li>
  <li><b>Следующая приставка</b> — той же картой: вписать в <code>card.conf</code> на карте её номер
  и ключ, повторить шаги 2–5.</li>
</ol>
</div>
<div class="start2">
  <div>
    <h3>Что карта делает сама</h3>
    <table class="bom checks">
      <thead><tr><th style="width:34mm">Шаг</th><th>Что происходит</th></tr></thead>
      <tbody>{card}</tbody>
    </table>
  </div>
  <div>
    <h3>Проверка системы после установки</h3>
    <table class="bom checks">
      <thead><tr><th>Что проверяем</th><th>Команда</th><th>Что должно получиться</th></tr></thead>
      <tbody>{rows}</tbody>
    </table>
  </div>
</div>
<div class="two foot">
  <div class="note"><b>Восемь плат под одним названием.</b> X96 Max+ выпускалась с разными сетевыми
  микросхемами и модулями Wi-Fi/Bluetooth; каждой плате нужен свой файл описания (<code>dtb</code>).
  Какая лежит в коробке, заранее не узнать — поэтому карта перебирает файлы сама, пока не
  заработает сеть. Список плат — в docs/hardware.md. Дальше — сборка и приборы: лист §assembly§.</div>
  <div class="note"><b>Что проверено и что нет.</b> Вся цепочка пройдена на симуляторе платы с
  показателями приставки — лист §boxsim§. На настоящей приставке не запускалось: загрузчик
  приставки, ядро Armbian и программа переноса в симуляторе заменены. Драйверы сторожа, Wi-Fi,
  Bluetooth, моста, камеры и модема в ядрах сборки включены — проверено по файлам их настроек.</div>
</div>""",
        key="start",
    )


def sheet_assembly() -> None:
    checks = [
        ("Камера", "ls /dev/v4l/by-id/", "строка с названием камеры и «video-index0» — она идёт в настройку source"),
        (
            "Мост и датчики",
            "i2cdetect -l; i2cdetect -y N",
            "шина «MCP2221 usb-i2c bridge»; на ней, под номером N, — адреса 23, 44, 5a",
        ),
        ("Концевик", "gpiodetect; gpioget gpiochipN 0", "микросхема mcp2221_gpio; 0 — рычаг нажат, 1 — отпущен"),
        ("Переходник алкотестера", "ls /dev/serial/by-id/", "строка с названием переходника"),
        ("Модем 4G", "ip -br addr", "появился ещё один сетевой интерфейс с адресом"),
        (
            "Термометр",
            "sudo -u medosmotr medosmotr-device measure temperature",
            "температура; поправку подбирают по медицинскому термометру",
        ),
        (
            "Тонометр",
            "sudo -u medosmotr medosmotr-device measure blood_pressure",
            "после START на приборе — давление и пульс",
        ),
        (
            "Всё вместе",
            "sudo -u medosmotr medosmotr-device check",
            "у каждого прибора «исправен»; условия: воздух, влажность, свет, «корпус закрыт»; часы сверены",
        ),
    ]
    rows = "".join(
        f"<tr><td><b>{esc(a)}</b></td><td><code>{esc(c)}</code></td><td>{esc(r)}</td></tr>" for a, c, r in checks
    )
    sheet(
        "Сборка и проверка",
        f"""
<h2>Порядок сборки и проверки</h2>
<div class="two steps">
<ol>
  <li><b>Сначала — на столе, без корпуса.</b> Собрать всё «на проводах» по листам
  §wiring§–§power§. В корпус (лист §case§) переносить, когда стенд заработал.</li>
  <li><b>Система и программа</b> — по листу §start§: карта-установщик ставит Armbian во встроенную
  память платы и программу терминала.</li>
  <li><b>USB.</b> Камера — в порт платы, хаб — во второй. В хаб: мост, модем 4G, переходник
  алкотестера и питание экрана.</li>
  <li><b>Датчики.</b> Три датчика — на шину I2C моста по листу §bridge§.</li>
  <li><b>Концевик</b> — на выводы G0 и GND моста; между G0 и 3V — резистор 10 кОм. Вывод G0 с
  завода занят светодиодом: один раз перевести его в режим «вход GPIO» и сохранить в памяти моста —
  программой MCP2221 Utility или библиотекой EasyMCP2221, с любого компьютера.</li>
  <li><b>Тонометр.</b> Вставить батарейки. Удерживать START, пока на экране прибора не появится
  «Pr»: около минуты он виден для сопряжения. На плате: <code>bluetoothctl</code>, затем
  <code>scan on</code>, <code>pair &lt;адрес&gt;</code>, <code>trust &lt;адрес&gt;</code>.</li>
</ol>
<ol start="7">
  <li><b>Алкотестер.</b> Подключить модуль по листу §bridge§, переходник — в хаб. Драйвера модуля
  пока нет: в настройках канал алкоголя остаётся эмулятором.</li>
  <li><b>Настройки.</b> В <code>/etc/medosmotr/device.toml</code> (лист §config§) вписать адрес
  тонометра и имя камеры. Адрес сервера, номер и ключ терминала туда уже вписала карта. Мост
  программа находит сама — по названию.</li>
  <li><b>Проверка</b> по таблице ниже — без сервера, от имени пользователя службы.</li>
  <li><b>Запуск.</b> <code>sudo systemctl restart medosmotr-device medosmotr-kiosk</code> — на экране
  появляется QR-код. Журнал: <code>journalctl -u medosmotr-device -f</code>.</li>
  <li><b>Корпус.</b> Перенести стенд в корпус и подобрать поправку термометра
  <code>offset_c</code> сравнением с медицинским термометром на нескольких людях.</li>
</ol>
</div>
<table class="bom checks">
  <thead><tr><th>Что проверяем</th><th>Команда</th><th>Что должно получиться</th></tr></thead>
  <tbody>{rows}</tbody>
</table>
<div class="two foot">
  <div class="note"><b>В первую очередь:</b> успевает ли процессор кодировать видео (нет — упростить,
  лист §config§); не подхватывает ли тонометр старое измерение из памяти; разброс термометра от
  расстояния; алкотестер при прерванном выдохе.</div>
  <div class="note"><b>Эмуляторы.</b> Пока в настройках хотя бы один прибор — эмулятор, сервер
  допускает терминал к осмотрам только в режиме разработки или с настройкой
  <code>MEDOSMOTR_ALLOW_SIMULATORS=1</code>.</div>
</div>""",
        key="assembly",
    )


CONFIG = """[instruments.alcohol]
driver = "sim"                  # драйвера ZE29A пока нет
model = "Эмулятор"

[instruments.blood_pressure]
driver = "ble_bp"               # профиль Blood Pressure
address = "AA:BB:CC:DD:EE:FF"   # из bluetoothctl
model = "A&D UA-651BLE"
serial = "номер с прибора"

[instruments.temperature]
driver = "mlx90614"
bus = "MCP2221"                 # мост — по названию шины
address = 0x5A
offset_c = 0.0                  # подбирается на стенде
model = "MLX90614ESF-DCC"

[camera]
driver = "ffmpeg"
source = "/dev/v4l/by-id/usb-КАМЕРА-video-index0"
size = "1280x720"
fps = 15
input_format = "mjpeg"
encoder = "libx264"
# если процессор не успевает кодировать:
# encoder_args = ["-preset", "ultrafast", "-crf", "28"]

[environment]
driver = "i2c"
bus = "MCP2221"
sht31 = 0x44
bh1750 = 0x23
case_switch_cmd = ["gpioget",
    "{gpiochip:mcp2221_gpio}", "0"]   # линия 0 — вывод G0
case_closed_value = "0\""""


def sheet_config(manifest: dict, photos: dict[str, str]) -> None:
    sources: dict[tuple[str, str], list[int]] = {}
    for i in ITEMS + ITEMS_M + ITEMS_C:
        if i["key"] in photos:
            meta = manifest[i["key"]]
            site = meta["page"].split("/")[2].removeprefix("www.")
            sources.setdefault((meta["credit"], site), []).append(i["pos"])
    credits = "; ".join(
        f"{esc(credit)} ({esc(site)}) — поз. {', '.join(str(n) for n in sorted(set(pos)))}"
        for (credit, site), pos in sources.items()
    )
    sheet(
        "Настройки, ограничения, источники",
        f"""
<h2>Настройки стенда, ограничения, источники</h2>
<div class="cfg">
  <div>
    <h3>Раздел приборов в /etc/medosmotr/device.toml</h3>
    <pre class="toml">{esc(CONFIG)}</pre>
  </div>
  <div>
    <h3>Названия вместо номеров</h3>
    <ul>
      <li>Всё, кроме экрана, подключено к плате по USB. Номера шины I2C, микросхемы GPIO и
      <code>/dev/video</code> ядро назначает при подключении: после перезагрузки они могут
      стать другими.</li>
      <li><code>bus = "MCP2221"</code> — программа сама находит шину моста по части её названия
      из <code>i2cdetect -l</code>.</li>
      <li><code>{{gpiochip:mcp2221_gpio}}</code> — программа подставляет устройство с такой меткой
      из <code>gpiodetect</code>.</li>
      <li>Камера — по постоянному имени из <code>/dev/v4l/by-id/</code>: на приставке
      <code>/dev/video0</code> может оказаться декодером видео самого чипа.</li>
      <li>Команда концевика — для утилит gpiod версии 1. Для версии 2:
      <code>gpioget --numeric -c {{gpiochip:mcp2221_gpio}} 0</code>.</li>
    </ul>
    <h3>Ограничения</h3>
    <ul>
      <li>Стенд — не медицинское изделие: настоящие осмотры на нём проводить нельзя.</li>
      <li>На железе ничего не проверялось; схемы составлены по документации производителей.
      Поиск моста по названию проверен тестами без настоящего моста.</li>
      <li>Показания алкотестера без калибровки эталонной газовой смесью — не измерения.</li>
      <li>Корпус — эскиз; цены — ориентиры на декабрь 2026 года.</li>
    </ul>
  </div>
  <div>
    <h3>Источники данных</h3>
    <ul class="src">
      <li>Armbian для приставок: github.com/ophub/amlogic-s9xxx-armbian; настройки ядер —
      github.com/ophub/kernel</li>
      <li>Мост: adafruit.com/product/4471, описание Microchip MCP2221A</li>
      <li>Тонометр: руководство A&amp;D UA-651BLE</li>
      <li>Алкотестер: описание Winsen ZE29A-C2H5OH</li>
      <li>Датчик температуры: описание Melexis MLX90614</li>
      <li>Все ссылки, выбор моделей и цены: docs/hardware.md; серийные приборы: docs/devices.md</li>
    </ul>
    <h3>Фотографии</h3>
    <p class="src muted">Принадлежат производителям и магазинам, взяты с их сайтов:
    {credits}.</p>
  </div>
</div>""",
        key="config",
    )


# ----------------------------------------- закупка на Ozon и Wildberries

# Позиция, что, что брать, цена на Ozon, цена на Wildberries, где брать.
# Цены — из поисковой выдачи; ссылки на карточки — в docs/hardware.md.
SHOP_ROWS = [
    (
        "1",
        "Плата ТВ-приставки",
        "X96 Max Plus, S905X3, 4/32 ГБ",
        "5 990 ₽",
        "3 600–4 100 ₽",
        "Wildberries",
    ),
    ("2", "Мост USB – I2C и GPIO", "модуль на CP2112; MCP2221A не найден", "от 300 ₽", "470–2 200 ₽", "Ozon"),
    ("3", "Адаптер Bluetooth, запасной", "TP-Link UB500", "1 100–1 600 ₽", "900–1 300 ₽", "Wildberries"),
    ("4", "Экран", "Elecrow 5″ HDMI, 800×480", "около 4 200 ₽", "есть, цена не видна", "сравнить"),
    (
        "5",
        "Камера",
        "веб-камера USB 1080p, например Defender",
        "есть, цена не проверялась",
        "около 750 ₽",
        "Wildberries",
    ),
    ("6", "Тонометр", "A&D UA-911BT-C; UA-651BLE не найден", "4 200–6 900 ₽", "не найден", "Ozon"),
    ("7", "Алкотестер", "модуль Winsen ZE29A", "не найден", "не найден", "у производителя, AliExpress"),
    ("8", "Переходник USB–UART", "модуль на CP2102", "230–500 ₽", "200–800 ₽", "любой"),
    ("9", "Термометр", "модуль GY-906 (MLX90614); исполнения DCC и DCI не найдены", "700–1 150 ₽", "не найден", "Ozon"),
    ("10", "Датчик воздуха", "модуль GY-SHT31-D", "около 410 ₽", "есть, цена не видна", "сравнить"),
    ("11", "Датчик освещённости", "модуль GY-302 (BH1750)", "235–410 ₽", "195–230 ₽", "любой"),
    ("12", "Концевик", "KW11-3Z с рычагом", "есть; Omron D2HW — 450–680 ₽", "130–190 ₽", "Wildberries"),
    (
        "13",
        "USB-хаб с питанием",
        "на 4 порта, с блоком питания в комплекте",
        "около 1 100 ₽",
        "есть, цена не видна",
        "сравнить",
    ),
    ("14", "Модем 4G", "Huawei E3372h-320", "около 2 600 ₽", "около 10 100 ₽", "Ozon"),
    ("—", "Карта памяти", "microSD 32 ГБ, класс A1", "не искали", "около 600 ₽", "Wildberries"),
]


def sheet_shop() -> None:
    def price(v: str) -> str:
        return f'<td class="miss">{esc(v)}</td>' if v.startswith("не найден") else f"<td>{esc(v)}</td>"

    rows = "".join(
        ('<tr><td class="pos"><span>' + esc(pos) + "</span></td>" if pos.isdigit() else f"<tr><td>{esc(pos)}</td>")
        + f"<td><b>{esc(what)}</b></td><td>{esc(model)}</td>{price(ozon)}{price(wb)}<td>{esc(where)}</td></tr>"
        for pos, what, model, ozon, wb, where in SHOP_ROWS
    )
    sheet(
        "Закупка на Ozon и Wildberries",
        f"""
<h2>Что покупать на Ozon и Wildberries</h2>
<table class="bom shop">
  <thead><tr><th style="width:13mm">Поз.</th><th style="width:44mm">Что</th><th>Что брать</th>
  <th style="width:46mm">Ozon</th><th style="width:38mm">Wildberries</th>
  <th style="width:44mm">Где брать</th></tr></thead>
  <tbody>{rows}
  <tr class="sum"><td></td><td colspan="2">Итого с модемом, без алкотестера, если брать где дешевле</td>
  <td colspan="3">примерно 20–25 тыс. ₽</td></tr>
  </tbody>
</table>
<div class="two foot">
  <div class="note"><b>Откуда данные.</b> Поисковая выдача на {DATE}; сайты магазинов при подготовке
  не открывались. Цены и наличие — из снимков карточек и могли измениться. «Не найден» значит
  «не попался в выдаче»: такую позицию стоит ещё раз поискать на сайте по названию модуля.
  Ссылки на карточки — в docs/hardware.md.</div>
  <div class="note"><b>Что меняется при такой закупке.</b> Мост — на CP2112 вместо MCP2221A, тонометр —
  UA-911BT-C вместо UA-651BLE, термометр — обычный GY-906. Их фотографии, подключение и проверка —
  на листе §swap§. Модуль алкотестера можно докупить позже: драйвера для него пока нет, канал алкоголя
  на стенде работает от эмулятора. Зарегистрированные приборы для серии — лист §cert§.</div>
</div>""",
        key="shop",
    )


CONFIG_M = """[instruments.temperature]
bus = "CP2112"   # шина «CP2112 SMBus Bridge»
[environment]
bus = "CP2112"
case_switch_cmd = ["gpioget",
    "{gpiochip:cp2112_gpio}", "4"]
# 4 — линия концевика, найденная проверкой"""

SWAP_CARD = """
<div class="card textcard">
  <div class="cb">
    <div class="ct"><b>Когда замены уместны</b></div>
    <ul>
      <li>для отладки программы, сценария осмотра и корпуса — да</li>
      <li>CP2112: драйвер сам настраивает выводы, шаг с выводом G0 не нужен; питания 5 В у модуля нет</li>
      <li>UA-911BT-C — зарегистрированный тонометр (лист §cert§), но работа с нашим драйвером не
      подтверждена</li>
      <li>GY-906 — обычная точность: показания температуры годятся только для отладки</li>
    </ul>
  </div>
</div>"""


def sheet_swap(photos: dict[str, str], manifest: dict) -> None:
    cards = "".join(card(i, photos, manifest) for i in ITEMS_M)
    s = Svg(158, 70, photos)
    # --- модуль моста и его выводы
    s.rect(2, 4, 36, 64, fill="#f7f9fb", sw=0.45)
    s.text(6.5, 10, "Мост CP2112", size=2.9, weight=700)
    s.photo("cp2112", 4.5, 13, 31, 22)
    s.lines(
        4.5,
        40.5,
        [
            "USB — в хаб, поз. 13.",
            "Вывода 5 В у модуля нет:",
            "питание алкотестера —",
            "с вывода 5V переходника",
            "USB–UART, поз. 8.",
        ],
        size=2.1,
        fill="#333",
    )
    s.callout(2, 4, 2)
    for name, y in {"VCC": 9, "GND": 16, "SDA": 23, "SCL": 30, "WAK": 40, "INT": 48, "RST": 56}.items():
        s.port(38, y, 9, 4.4, name)
    s.text(48.5, 51.0, "запасной", size=2.0, fill="#555")
    s.text(48.5, 59.0, "не занимать", size=2.0, fill="#555")
    s.text(50, 6.2, "Шина I2C — три датчика параллельно: питание, GND, SDA, SCL", size=2.3, weight=600, fill="#333")
    # --- шина I2C: четыре провода от моста ко всем датчикам
    bus = {"v33": 11.2, "gnd": 18.2, "sda": 25.2, "scl": 32.2}
    taps = [(5, "v33"), (9.7, "gnd"), (14.4, "scl"), (19.1, "sda")]
    sensors = [
        (88, 9, "Термометр", ["GY-906", "адрес 0x5A"], "VIN"),
        (112, 10, "Воздух", ["GY-SHT31-D", "адрес 0x44"], "VIN"),
        (136, 11, "Свет", ["GY-302", "адрес 0x23"], "VCC"),
    ]
    for dx, kind in taps:
        s.wire(kind, [(47, bus[kind]), (sensors[-1][0] + dx, bus[kind])])
    for x, pos, title, rows, power in sensors:
        s.rect(x, 46, 22, 22)
        for (dx, kind), label in zip(taps, [power, "GND", "SCL", "SDA"], strict=True):
            s.wire(kind, [(x + dx, 46), (x + dx, bus[kind])])
            s.dot(kind, x + dx, bus[kind], r=0.7)
            s.text(x + dx, 49.4, label, size=1.6, weight=600, anchor="middle")
        s.text(x + 11, 56.5, title, size=2.5, weight=700, anchor="middle")
        s.lines(x + 11, 60.4, rows, size=2.0, fill="#333", anchor="middle")
        s.callout(x, 46, pos)
    # --- концевик: между WAK и GND, подтяжка 10 кОм к VCC
    s.rect(62, 46, 22, 22)
    s.text(68, 49.4, "NO", size=1.6, weight=600, anchor="middle")
    s.text(78, 49.4, "COM", size=1.6, weight=600, anchor="middle")
    s.text(73, 56.5, "Концевик", size=2.5, weight=700, anchor="middle")
    s.lines(73, 60.4, ["KW11-3Z,", "крышка корпуса"], size=2.0, fill="#333", anchor="middle")
    s.callout(62, 46, 12)
    s.wire("gpio", [(47, 42.2), (68, 42.2), (68, 46)])
    s.wire("gnd", [(78, 46), (78, bus["gnd"])])
    s.dot("gnd", 78, bus["gnd"], r=0.7)
    s.wire("v33", [(53, bus["v33"]), (53, 35)])
    s.wire("gpio", [(53, 40), (53, 42.2)])
    s.rect(51.8, 35, 2.4, 5, sw=0.3, rx=0.3)
    s.dot("v33", 53, bus["v33"], r=0.7)
    s.dot("gpio", 53, 42.2, r=0.7)
    s.text(55.2, 38.4, "10 кОм", size=2.0, weight=600)

    checks = [
        ("Шина моста", "<code>i2cdetect -l</code>", "есть строка «CP2112 SMBus Bridge…» — программа найдёт её сама"),
        (
            "Входы моста",
            "<code>gpiodetect</code>",
            "строка cp2112_gpio, 8 линий; её имя (gpiochipN) — для проверки ниже",
        ),
        (
            "Линия концевика",
            "<code>gpioget gpiochipN 0 1 2 3 4 5 6 7</code>",
            "нажать и отпустить рычаг: меняется одна цифра; её место по счёту от нуля — номер линии",
        ),
        (
            "Тонометр",
            "программа nRF Connect на телефоне",
            "у прибора видна служба Blood Pressure (0x1810); нет — нужен отдельный драйвер",
        ),
    ]
    rows = "".join(f"<tr><td><b>{esc(a)}</b><br>{c}</td><td>{esc(r)}</td></tr>" for a, c, r in checks)
    sheet(
        "Замены и их подключение",
        f"""
<h2>Замены с Ozon и Wildberries и их подключение</h2>
<div class="cards row1 low">{cards}{SWAP_CARD}</div>
<div class="swap">
  <div>{s.render()}
    <div class="note"><b>Что известно о модуле CP2112.</b> Схемы модуля найти не удалось. Выводы WAK, INT и RST
    сделаны под датчик CCS811 и, судя по разводке платы, идут на выводы микросхемы; номер линии GPIO для WAK
    находят проверкой справа. Ни одна цифра не меняется — пересадить концевик на INT. RST не занимать: это
    может быть сброс моста. Напряжение на VCC (ожидается около 3,3 В) измерить до подключения датчиков.
    Команды gpioget — для gpiod версии 1; запись для версии 2 — на листе §config§.</div>
  </div>
  <div>
    <h3>Отличия в /etc/medosmotr/device.toml</h3>
    <pre class="toml">{esc(CONFIG_M)}</pre>
    <table class="bom checks">
      <thead><tr><th style="width:55mm">Что проверяем и чем</th><th>Что должно получиться</th></tr></thead>
      <tbody>{rows}</tbody>
    </table>
  </div>
</div>""",
        key="swap",
    )


# ------------------------------------ зарегистрированные приборы для серии

# Позиция, прибор, запись в Госреестре СИ, регистрационное удостоверение, связь, цена, где брать.
# Подробности и ссылки — в docs/devices.md.
CERT_ROWS = [
    (
        "7",
        "Алкотестер Динго Е-200 и Е-200(B)",
        "№ 77520-20, до 19.02.2030",
        "РЗН 2014/1689",
        "кабель к ПК; у (B) ещё Bluetooth",
        "36 900 и 42 000 ₽",
        "производитель — СИМС-2, Москва",
    ),
    (
        "7",
        "Алкотектор «Юпитер-К»",
        "№ 50041-17, до 19.06.2027",
        "ФСР 2012/13090",
        "кабель USB, выгрузка памяти",
        "99 900 ₽",
        "производитель — «Алкотектор», Санкт-Петербург",
    ),
    (
        "6",
        "Тонометр A&D ТМ-2655Р",
        "№ 83028-21, до 15.09.2031",
        "РЗН 2013/283",
        "модуль USB, RS-232 или Bluetooth",
        "по запросу",
        "A&D Россия и её партнёры",
    ),
    (
        "6",
        "Тонометр A&D UA-911BT-C",
        "№ 69151-17, до 01.11.2027",
        "номер не найден",
        "Bluetooth; запуск кнопкой",
        "4 200–6 900 ₽",
        "Ozon, аптечные сети",
    ),
    (
        "9",
        "Термометр CS Medica CS-77",
        "№ 91057-24, до 19.01.2029",
        "не проверялось",
        "нет: экран и память",
        "не искали",
        "аптеки, магазины медтехники",
    ),
    (
        "9",
        "Термометр Berrcom JXB-183",
        "№ 81567-21, истекла 15.04.2026",
        "не проверялось",
        "нет: экран и память",
        "—",
        "только выпущенные до этой даты",
    ),
]


def sheet_certified(photos: dict[str, str], manifest: dict) -> None:
    def cell(v: str) -> str:
        bad = "истекла" in v or v == "номер не найден"
        return f'<td class="miss">{esc(v)}</td>' if bad else f"<td>{esc(v)}</td>"

    cards = "".join(card(i, photos, manifest) for i in ITEMS_C)
    rows = "".join(
        f'<tr><td class="pos"><span>{esc(pos)}</span></td><td><b>{esc(name)}</b></td>'
        + "".join(cell(v) for v in rest)
        + "</tr>"
        for pos, name, *rest in CERT_ROWS
    )
    sheet(
        "Зарегистрированные приборы для серии",
        f"""
<h2>Зарегистрированные приборы для серийного терминала: модели, реестры, цены</h2>
<div class="cards row1 low">{cards}</div>
<table class="bom shop cert">
  <thead><tr><th style="width:13mm">Поз.</th><th style="width:52mm">Прибор</th>
  <th style="width:46mm">Госреестр СИ</th><th style="width:30mm">Медизделие, РУ</th>
  <th>Связь с компьютером</th><th style="width:30mm">Цена</th>
  <th style="width:50mm">Где брать</th></tr></thead>
  <tbody>{rows}</tbody>
</table>
<div class="two foot">
  <div class="note"><b>Термометр.</b> Зарегистрированного отдельного термометра, который сам
  передаёт результат в компьютер, не нашлось. Утверждённые терминалы — «Медикон» (№ 93289-24)
  и Medpoint24 (№ 91366-24) — ставят встроенный бесконтактный датчик и утверждают средством
  измерения терминал целиком, с пределом ±0,2…0,3 °C. Алкотестер в обоих — «Динго Е-200» или
  совместимый с его мундштуками.</div>
  <div class="note"><b>Откуда данные и что не закрыто.</b> Цены — сайты производителей и
  поисковая выдача на {DATE}; сроки — зеркало Госреестра СИ all-pribors.ru, перед закупкой
  сверить по ФГИС «Аршин». Протоколов обмена «Динго» и «Юпитера» в открытом доступе нет: драйвер не написан,
  протокол запрашивать у производителя. UA-911BT-C: совместимость с нашим драйвером не подтверждена.
  Ссылки и подробности — docs/devices.md.</div>
</div>""",
        key="cert",
    )


VIZ_PARTS = [
    ("1", "Приставка", "около 105×105×28 мм"),
    ("2", "Мост USB – I2C", "термометр и датчики"),
    ("3", "Адаптер Bluetooth", "запасной, в порту хаба"),
    ("4", "Экран", "Elecrow 5″, 121×95×13 мм"),
    ("5", "Камера", "объектив в лицевой панели"),
    ("6", "Тонометр", "стоит отдельно, связь по Bluetooth"),
    ("7", "Алкотестер", "модуль и гнездо мундштука"),
    ("8", "Переходник USB–UART", "линия к модулю алкотестера"),
    ("9", "Термометр", "датчик за тубусом 30 мм"),
    ("10", "Датчик воздуха", "снаружи, под нижней стенкой"),
    ("11", "Датчик освещённости", "за окном в панели"),
    ("12", "Датчик вскрытия", "концевик у задней крышки"),
    ("13", "USB-хаб", "лежит под модемом"),
    ("14", "Модем 4G", "88×28×11,5 мм"),
]


def viz_ready() -> bool:
    return all((VIZ / f"{name}.jpg").exists() for name in ("hero", "set", "size", "parts", "inside"))


def fig(name: str, caption: str) -> str:
    return (
        f'<figure class="viz"><img src="../viz/renders/{name}.jpg" alt=""><figcaption>{caption}</figcaption></figure>'
    )


def sheet_viz_look() -> None:
    sheet(
        "Визуализация: общий вид",
        f"""
<h2>Визуализация корпуса: общий вид, рабочее место, размеры</h2>
<div class="viz2">
  <div>
    {fig("hero", "<b>Общий вид.</b> Корпус 180×135×60 мм на стойке. Слева экран 5″, справа сверху вниз: камера, тубус термометра, окно датчика света, гнездо мундштука. Под корпусом слева — датчик воздуха.")}
    <div class="two vizt">
      <div><h3>По чему построено</h3><ul>
        <li>корпус и раскладка — по листу §case§;</li>
        <li>экран 121×95×13, приставка около 105×105×28, модем 88×28×11,5 мм — размеры производителей и продавцов;</li>
        <li>тонометр — по габаритам из описания типа, не более 147×64×110 мм;</li>
        <li>стойка, телефон и форма тонометра — условные, для масштаба.</li>
      </ul></div>
      <div><h3>Чего на модели нет</h3><ul>
        <li>проводов, крепежа и блоков питания — блоки стоят снаружи;</li>
        <li>точных размеров хаба, плат и датчиков: они не измерялись;</li>
        <li>проверки на железе: раскладка расчётная.</li>
      </ul>
      <p class="vizp">Надписи на экране и панели — пример; код на экране не настоящий.</p></div>
    </div>
  </div>
  <div>
    {fig("set", "<b>Рабочее место.</b> Терминал на стойке, тонометр стоит отдельно и связан по Bluetooth, осмотр водитель ведёт со своего телефона.")}
    {fig("size", "<b>Размеры в одном масштабе.</b> Серым — габариты зарегистрированного терминала «Медикон» М5.")}
    <div class="note"><b>Модель можно вращать.</b> Исходник — <code>docs/prototype/viz</code>. Команда
    <code>npm install &amp;&amp; npm run render</code> собирает страницу <code>out/viz/index.html</code>
    и картинки для листов §viz1§ и §viz2§.</div>
  </div>
</div>""",
        key="viz1",
    )


def sheet_viz_parts() -> None:
    rows = "".join(
        f'<tr><td class="pos"><span>{pos}</span></td><td><b>{esc(name)}</b></td><td>{esc(spec)}</td></tr>'
        for pos, name, spec in VIZ_PARTS
    )
    sheet(
        "Визуализация: по деталям",
        f"""
<h2>Визуализация корпуса: по деталям и вид внутрь</h2>
<div class="viz2">
  <div>
    {fig("parts", "<b>По деталям.</b> Слева направо: корпус с лицевой панелью и тубусом; экран и модули панели; приставка со штекерами, хаб и платы; модем; задняя крышка. Мундштук вынут вперёд.")}
    <div class="two vizt">
      <div><h3>Как уложено</h3><ul>
        <li>экран и модули панели крепятся к лицевой стенке изнутри;</li>
        <li>приставка стоит плашмя сразу за экраном, угловые штекеры — над ней;</li>
        <li>в отсеке справа: хаб, на нём модем, под ними мост и переходник;</li>
        <li>задняя крышка снимается, её положение сторожит концевик.</li>
      </ul></div>
      <div><h3>Глубина 60 мм</h3><ul>
        <li>стенка 3 + экран 13 + зазор 4;</li>
        <li>приставка 28;</li>
        <li>провода и крепёж 9 + крышка 3.</li>
      </ul>
      <p class="vizp">Номера — позиции альбома, лист §bom§. Корпус и крышка номера не имеют.</p></div>
    </div>
  </div>
  <div>
    {fig("inside", "<b>Вид сзади, крышка снята, корпус прозрачный.</b> Позиции 9 и 11 отсюда закрыты хабом, 10 — под нижней стенкой.")}
    <table class="bom shop vizl">
      <thead><tr><th style="width:9mm">Поз.</th><th style="width:37mm">Деталь</th><th>На модели</th></tr></thead>
      <tbody>{rows}</tbody>
    </table>
  </div>
</div>""",
        key="viz2",
    )


# ---------------------------------------------------------------------- сборка

CSS = """
@page { size: 297mm 210mm; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: Inter, "DejaVu Sans", sans-serif; font-size: 8.6pt; line-height: 1.38; color: #111;
       -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { position: relative; width: 297mm; height: 210mm; overflow: hidden; break-after: page; }
.frame { position: absolute; inset: 8mm; border: 0.35mm solid #111; }
.content { position: absolute; left: 0; right: 0; top: 0; bottom: 10mm; padding: 4.5mm 6mm 3mm; overflow: hidden; }
.stamp { position: absolute; left: 0; right: 0; bottom: 0; height: 10mm; border-top: 0.35mm solid #111;
         display: grid; grid-template-columns: 78mm 1fr 62mm 24mm; font-size: 7.4pt; line-height: 1.25; }
.stamp > div { padding: 1.2mm 2.5mm; border-left: 0.2mm solid #111; display: flex; flex-direction: column; justify-content: center; }
.stamp > div:first-child { border-left: 0; }
.stamp b { font-size: 8.4pt; }
.stamp .n { text-align: center; }
.stamp .n b { font-size: 11pt; }
h1 { font-size: 34pt; line-height: 1.05; margin: 0 0 3mm; letter-spacing: -0.02em; }
h2 { font-size: 13pt; margin: 0 0 3mm; letter-spacing: -0.01em; }
h3 { font-size: 9.6pt; margin: 0 0 1.6mm; }
p { margin: 0 0 1.6mm; }
ul, ol { margin: 0; padding-left: 4.2mm; }
code, pre { font-family: "DejaVu Sans Mono", monospace; font-size: 7.3pt; }
code { background: #eef1f4; padding: 0 0.8mm; border-radius: 0.6mm; white-space: nowrap; }
pre { background: #f3f5f7; border: 0.2mm solid #cfd5db; border-radius: 1mm; padding: 1.6mm 2mm; margin: 1.2mm 0 0; line-height: 1.4; white-space: pre-wrap; }
.muted { color: #555; }
.nw { white-space: nowrap; }
.note { background: #fffaf0; border: 0.25mm solid #c9a227; border-radius: 1mm; padding: 1.8mm 2.4mm; font-size: 8pt; }
.st { display: inline-block; padding: 0 1.6mm; border-radius: 3mm; font-size: 7.2pt; font-weight: 600; white-space: nowrap; border: 0.2mm solid; }
.st-yes { background: #e7f6ec; color: #116932; border-color: #9bd3ae; }
.st-part { background: #fff4d6; color: #7a5600; border-color: #e3c56b; }
.st-no { background: #fde8e8; color: #a11919; border-color: #eba3a3; }
.st-na { background: #f0f2f4; color: #555; border-color: #cfd5db; }
td .st { white-space: normal; border-radius: 1.4mm; }

/* титульный лист */
.cover { display: grid; grid-template-columns: 1fr 82mm; gap: 8mm; height: 100%; }
.cover-main { display: flex; flex-direction: column; padding: 6mm 0 2mm 4mm; }
.kicker { font-size: 10pt; font-weight: 600; color: #1d6fd1; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 4mm; }
.lead { font-size: 13pt; line-height: 1.35; color: #333; max-width: 150mm; }
.hero { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; margin: auto 0 6mm; }
.hero figure { margin: 0; border: 0.2mm solid #cfd5db; border-radius: 1.2mm; overflow: hidden; background: #fff; }
.hero img { display: block; width: 100%; height: 37mm; object-fit: contain; padding: 2mm; }
.hero figcaption { font-size: 7.6pt; text-align: center; padding: 1mm; border-top: 0.2mm solid #cfd5db; background: #f3f5f7; }
.facts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
.facts div { border-top: 0.6mm solid #111; padding-top: 1.6mm; }
.facts b { display: block; font-size: 14pt; letter-spacing: -0.01em; }
.facts span { font-size: 7.8pt; color: #444; }
.cover-side { border-left: 0.2mm solid #111; padding: 5mm 0 0 6mm; display: flex; flex-direction: column; }
.toc { padding-left: 5.5mm; font-size: 7.9pt; line-height: 1.37; }
.warn { margin-top: auto; background: #fde8e8; border: 0.3mm solid #cf1f1f; border-radius: 1mm; padding: 2.6mm 3mm; font-size: 8.2pt; }

/* таблицы */
table.bom { width: 100%; border-collapse: collapse; font-size: 8pt; }
.bom th { text-align: left; font-size: 7.4pt; text-transform: uppercase; letter-spacing: 0.04em; color: #444; border-bottom: 0.35mm solid #111; padding: 1mm 1.6mm; }
.bom td { border-bottom: 0.15mm solid #cfd5db; padding: 1.25mm 1.6mm; vertical-align: top; }
.bom td.pos span, .num { display: inline-flex; align-items: center; justify-content: center; width: 5.4mm; height: 5.4mm; border: 0.3mm solid #111; border-radius: 50%; font-weight: 700; font-size: 8pt; background: #fff; }
.bom-foot { display: grid; grid-template-columns: 1fr 78mm; gap: 6mm; margin-top: 3mm; font-size: 8pt; }
ul.inline { display: inline; padding: 0; }
ul.inline li { display: inline; }
ul.inline li::after { content: "; "; }
ul.inline li:last-child::after { content: "."; }
.cables td { padding: 1.5mm 1.6mm; }
.bomlist td { padding: 0.7mm 1.6mm; }

/* карточки */
.cards { display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(2, 1fr); gap: 3mm; height: 163mm; }
.card { border: 0.25mm solid #111; border-radius: 1.4mm; overflow: hidden; display: flex; flex-direction: column; background: #fff; }
.ph { position: relative; height: 30mm; padding-top: 4.4mm; flex: none; display: flex; align-items: center; justify-content: center; border-bottom: 0.2mm solid #cfd5db; background: #fff; }
.ph img { max-width: 100%; max-height: 100%; object-fit: contain; padding: 0 1.2mm 1.2mm; }
.badge { position: absolute; left: 1.4mm; top: 1.4mm; }
.credit { position: absolute; right: 1mm; bottom: 0.6mm; font-size: 5.6pt; color: #777; background: rgba(255,255,255,.8); padding: 0 0.6mm; }
.nophoto { color: #999; font-size: 8pt; }
.cb { padding: 2mm 2.4mm; font-size: 7.5pt; line-height: 1.33; display: flex; flex-direction: column; flex: 1; }
.ct { display: flex; align-items: center; gap: 1.6mm; font-size: 9pt; margin-bottom: 1mm; }
.cm { font-weight: 600; margin-bottom: 1.2mm; }
.cb ul { padding-left: 3.4mm; }
.cl { margin-top: auto; padding-top: 1.2mm; border-top: 0.15mm solid #cfd5db; color: #333; }
.textcard .cb { font-size: 8pt; }
.textcard p { margin-bottom: 2.2mm; }
.textcard .st { margin-right: 1mm; }

/* прочее */
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 7mm; }
.three { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; font-size: 8pt; margin-top: 1.5mm; }
.three li { margin-bottom: 0.8mm; }
.steps { font-size: 9pt; line-height: 1.4; }
.steps li { margin-bottom: 2.2mm; padding-left: 1mm; }
.checks { margin-top: 2mm; font-size: 8.6pt; }
.checks td { padding: 1.5mm 1.6mm; }
.checks code { font-size: 7.8pt; }
.foot { margin-top: 3.5mm; }
.foot .note { font-size: 8.4pt; }

/* основа, запуск, закупка, корпус */
.bom .sum td { font-weight: 700; border-top: 0.35mm solid #111; border-bottom: 0; }
.cards.row1 { grid-template-rows: 1fr; height: 78mm; margin-top: 3mm; }
.row1 .ph { height: 23mm; }
.plat { display: grid; grid-template-columns: 1fr 72mm; gap: 6mm; align-items: start; }
.plat-t td { padding: 1.15mm 1.6mm; }
.plat-side { font-size: 8pt; }
.plat-side ul { margin-bottom: 2.6mm; }
.plat-side li { margin-bottom: 0.7mm; }
.plat-ph { margin: 0 0 2.6mm; border: 0.2mm solid #cfd5db; border-radius: 1.2mm; overflow: hidden; background: #fff; }
.plat-ph img { display: block; width: 100%; height: 29mm; object-fit: contain; padding: 1.5mm; }
.plat-ph figcaption { font-size: 6.8pt; color: #555; text-align: center; padding: 0.8mm; border-top: 0.2mm solid #cfd5db; background: #f3f5f7; }
.three.notes { margin-top: 3mm; gap: 4mm; }
.three.notes .note { font-size: 7.9pt; }
.start2 { display: grid; grid-template-columns: 1fr 1fr; gap: 7mm; margin-top: 1mm; }
.start2 .checks { margin-top: 0; font-size: 8pt; }
.start2 .checks td { padding: 1.05mm 1.4mm; }
.start2 .checks code { font-size: 7.4pt; }
.cfg { display: grid; grid-template-columns: 104mm 1fr 68mm; gap: 6mm; font-size: 9pt; line-height: 1.42; }
.cfg li { margin-bottom: 1.6mm; }
.cfg code { font-size: 7.8pt; }
.cfg h3 { font-size: 10.4pt; margin-bottom: 2.2mm; }
.cfg h3:not(:first-child) { margin-top: 5mm; }
pre.toml { font-size: 7.7pt; line-height: 1.44; margin-top: 0; white-space: pre; padding: 2.6mm 3mm; }
.shop td { padding: 1.15mm 1.6mm; }
.shop td.pos span { width: 4.8mm; height: 4.8mm; font-size: 7.4pt; }
.miss { color: #a11919; }
.cards.low { height: 62mm; }
.swap { display: grid; grid-template-columns: 158mm 1fr; gap: 6mm; margin-top: 3mm; }
.swap h3 { margin-bottom: 1.2mm; }
.swap .note { margin-top: 2mm; }
.swap .checks { margin-top: 1.6mm; font-size: 8pt; }
.swap .checks td { padding: 1mm 1.4mm; }
.swap .checks code { font-size: 7.2pt; }
.src { font-size: 7.9pt; word-break: break-word; }
.src li { margin-bottom: 1mm; }
.compact { display: grid; grid-template-columns: 1fr 98mm; gap: 6mm; margin-top: 1.5mm; align-items: start; }
.dims td { padding: 0.8mm 1.6mm; }
.tight { font-size: 7.8pt; margin-top: 1mm; }
.cert { margin-top: 3mm; }
.cert td { padding: 1.3mm 1.6mm; }
.viz2 { display: grid; grid-template-columns: 166mm 1fr; gap: 0 5mm; align-items: start; }
figure.viz { margin: 0 0 2.4mm; }
figure.viz img { display: block; width: 100%; border: 0.2mm solid #9aa3aa; }
figure.viz figcaption { font-size: 7.5pt; line-height: 1.3; color: #222; margin-top: 1mm; }
.vizt { font-size: 8pt; margin-top: 1mm; gap: 6mm; }
.vizt li { margin-bottom: 0.6mm; }
.vizp { margin-top: 1.4mm; color: #444; }
.viz2 .note { font-size: 7.8pt; margin-top: 1mm; }
.vizl { font-size: 7.4pt; }
.vizl td { padding: 0.55mm 1.2mm; }
.vizl td.pos span { width: 4.3mm; height: 4.3mm; font-size: 6.8pt; }
.bx-lead { font-size: 8.6pt; color: #333; margin: -1.4mm 0 2.6mm; max-width: 250mm; }
.bx3 { display: grid; grid-template-columns: 92mm 78mm 1fr; gap: 0 5mm; align-items: start; }
.bx-t { font-size: 7.7pt; }
.bx-t td { padding: 0.95mm 1.3mm; }
.bx-h { margin-top: 3mm; }
.bx-p { font-size: 7.7pt; line-height: 1.34; margin-top: 1.6mm; color: #222; }
.bx-n { font-weight: 700; white-space: nowrap; }
.bx-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 2.4mm; }
.bx-f { margin: 0 0 2.4mm; }
.bx-f img { display: block; width: 100%; border: 0.8mm solid #101b20; border-radius: 1.2mm; background: #000; }
.bx-f figcaption { font-size: 7.3pt; line-height: 1.28; margin-top: 0.9mm; color: #222; }
.bx-note { font-size: 7.7pt; margin-top: 2.6mm; }
svg { display: block; }
"""


BOXSIM = HERE / "soft" / "boxsim.json"  # отчёт tools/boxsim/boxsim.py
BOXSIM_SHOTS = HERE / "soft" / "boxsim"  # снимки экрана симулятора


def ru(value: float, digits: int = 1) -> str:
    """Число с запятой: 12,3."""
    text = f"{value:.{digits}f}"
    if digits and text.endswith("0" * digits):
        text = text[: -digits - 1]
    return text.replace(".", ",")


def minutes(seconds: float) -> str:
    return f"{ru(seconds / 60, 0)} мин" if seconds >= 120 else f"{ru(seconds, 0)} с"


def sheet_boxsim() -> None:
    """Лист с замерами симулятора платы. Все числа — из отчёта прогона, руками не вписываются."""
    if not BOXSIM.exists():
        print("лист симулятора пропущен: нет soft/boxsim.json (см. tools/boxsim/README.md)", file=sys.stderr)
        return
    r = json.loads(BOXSIM.read_text(encoding="utf-8"))
    box, ins, boot, facts = r["meta"]["box"], r["install"], r["cold_boot"], r["facts"]
    exams, kill, reboot, bench = r["exams"], r["kill"], r["reboot"], r.get("benchmark") or {}
    readd, waiting = r["card_readd"], r["waiting_text"]
    day = ".".join(reversed(r["meta"]["date"][:10].split("-")))

    def short(dtb: str) -> str:
        return dtb.removeprefix("meson-sm1-x96-max-plus").removesuffix(".dtb").lstrip("-") or "основной"

    given = [
        (
            "Процессор",
            "Amlogic S905X3: 4 ядра Cortex-A55",
            f"{box['cores']} ядра, модель Cortex-A55 (эмуляция команд ARM)",
        ),
        ("Оперативная память", "4 ГБ", f"{box['ram_mb']} МБ; системе видно {facts['mem_total_mb']} МБ"),
        (
            "Встроенная память",
            "32 ГБ",
            f"{ru(box['emmc_bytes'] / 1e9)} ГБ; чтение до {box['emmc']['read_mb_s']}, запись до "
            f"{box['emmc']['write_mb_s']} МБ/с",
        ),
        (
            "Карта памяти",
            "microSD",
            f"чтение до {box['card']['read_mb_s']}, запись до {box['card']['write_mb_s']} МБ/с",
        ),
        ("Часы", "батарейки нет", "батарейки нет; служба времени молчит — время берётся у сервера"),
    ]
    given_rows = "".join(f"<tr><td><b>{esc(a)}</b></td><td>{esc(b)}</td><td>{esc(c)}</td></tr>" for a, b, c in given)

    def ending(b: dict) -> str:
        if b["ended"] == "guest-reset":
            return "перезагрузка: следующий файл"
        if str(b["ended"]).startswith("setup-error"):
            return "программа поставлена; перенос оборвался"
        if ins.get("resumed_after") and b is ins["boots"][-1]:
            return "повторное включение: перенос, сверка, выключение"
        return "установка, перенос, выключение"

    boots = "".join(
        f"<tr><td>{b['boot']}</td><td>{esc(short(b['dtb']))}</td><td>{'есть' if b['network'] else 'нет'}</td>"
        f"<td>{minutes(b['seconds'])}</td><td>{ending(b)}</td></tr>"
        for b in ins["boots"]
    )
    resumed = (
        "Перенос в третьей загрузке оборвался из-за ошибки в заглушке программы переноса (в самом симуляторе); "
        "приставку включили с той же картой ещё раз — сделанные шаги пропущены, перенос закончен. "
        if ins.get("resumed_after")
        else ""
    )
    software = exams["software_s"]["median"]
    results = [
        (
            "От включения до QR-кода на экране",
            f"{ru(boot['screen_s'])} с",
            "карта вынута; экран снимался раз в 3 с",
        ),
        (
            "Сервер выдал ссылку QR-кода",
            f"{ru(boot['qr_s'])} с",
            f"служба терминала — на {ru(boot['guest'].get('medosmotr-device.service', 0))} с от старта ядра",
        ),
        (
            f"После {reboot.get('off_hours', 0)} часов простоя",
            f"{ru(reboot['screen_s'])} с",
            "до QR-кода; часы выставлены по серверу",
        ),
        (
            "Осмотры на эмуляторах",
            f"{exams['completed']} из {exams['exams']}",
            f"сама программа забирает {ru(software)} с на осмотр",
        ),
        (
            "Гибель программы",
            f"{ru(max(kill['to_qr_s']))} с",
            f"до QR-кода, худший из {len(kill['to_qr_s'])} раз",
        ),
        (
            "Видеокарта «появилась» заново",
            f"{ru(readd['to_qr_s'])} с",
            "экран перезапустился сам, QR-код снова виден",
        ),
        (
            "Экран без программы",
            f"{ru(waiting['text_s'])} с",
            f"до надписи «Терминал запускается»; с программой QR-код — через {ru(waiting['to_qr_s'])} с",
        ),
        (
            "Память",
            f"{ru(facts['agent_rss_mb'], 0)} + {ru(facts['kiosk_rss_mb'], 0)} МБ",
            f"программа и экран; свободно {facts['mem_available_mb']} из {facts['mem_total_mb']} МБ",
        ),
        (
            "Занято места",
            f"{ru(facts['root_used_mb'] / 1024)} ГБ",
            f"из {ru(facts['root_size_mb'] / 1024)} ГБ встроенной памяти",
        ),
        (
            "Вход с паролем по умолчанию",
            "закрыт" if r.get("password_login_refused") and facts.get("root_password_locked") else "ОТКРЫТ",
            "пароль root отключён, по сети — только ключ",
        ),
    ]
    if bench.get("7zip_mips_4_threads"):
        video = bench.get("x264_720p15_default", {}).get("fps")
        results.append(
            (
                "Процессор симулятора",
                f"{bench['7zip_mips_4_threads']} 7-Zip",
                (f"видео 1280×720 — {ru(video)} кадров/с при нужных 15" if video else "4 потока"),
            )
        )
    result_rows = "".join(
        f'<tr><td>{esc(a)}</td><td class="bx-n">{esc(b)}</td><td>{esc(c)}</td></tr>' for a, b, c in results
    )
    before = ", ".join(r.get("emmc_labels_before", []))
    after = ", ".join(ins["emmc_labels_after"])
    browser = {"cog": "cog", "webkitgtk": "наше окно на WebKitGTK"}.get(ins.get("kiosk_browser") or "", "не поставлен")
    packages = (
        f"Из интернета приставка взяла только системные пакеты Ubuntu — {ru(ins['system_packages_downloaded_mb'], 0)} МБ; "
        if ins.get("system_packages_downloaded_mb")
        else ""
    ) + (
        "пакеты Python лежали на карте. "
        if ins.get("python_packages_from_card")
        else "пакеты Python скачаны с pypi.org. "
    )
    sheet(
        "Проверка на симуляторе платы",
        f"""
<h2>Проверка на симуляторе платы: установка с одной карты и запуск без неё</h2>
<p class="bx-lead">Виртуальная машина с показателями X96 Max+ прошла путь настоящей приставки: загрузка с карты,
подбор файла описания платы, установка программы, перенос во встроенную память на место «Android», запуск без
карты, осмотры. Сценарии — те же, что лежат на карте. Прогон {day}, все числа — из его отчёта.</p>
<div class="bx3">
  <div>
    <h3>Что задано как у приставки</h3>
    <table class="bom bx-t">
      <thead><tr><th style="width:27mm"></th><th style="width:25mm">X96 Max+</th><th>Симулятор</th></tr></thead>
      <tbody>{given_rows}</tbody>
    </table>
    <h3 class="bx-h">Установка с карты: {len(ins["boots"])} загрузки, {minutes(ins["wall_s"])}</h3>
    <table class="bom bx-t">
      <thead><tr><th>№</th><th>Файл платы</th><th>Сеть</th><th>Длилась</th><th>Чем кончилась</th></tr></thead>
      <tbody>{boots}</tbody>
    </table>
    <p class="bx-p">«Родной» файл платы симулятора — {esc(short(r["meta"]["board_dtb"]))}: с остальными у него нет
    сети, как у настоящей платы с чужим файлом. {esc(resumed)}Программа ставилась {minutes(ins["program_install_s"] or 0)},
    перенос во встроенную память — {minutes(ins["transfer_s"] or 0)}; под эмуляцией это дольше, чем на приставке.
    Во встроенной памяти было: {esc(before)}; стало: {esc(after)}. {esc(packages)}Браузер экрана — {esc(browser)}.</p>
  </div>
  <div>
    <div class="bx-2">
      <figure class="bx-f"><img src="../soft/boxsim/install.png" alt="">
      <figcaption><b>Установка.</b> Строки «МЕДОСМОТР» — то, что видит человек без клавиатуры.</figcaption></figure>
      <figure class="bx-f"><img src="../soft/boxsim/waiting.png" alt="">
      <figcaption><b>Запуск.</b> Надпись на экране, пока программа терминала не ответила.</figcaption></figure>
    </div>
    <figure class="bx-f"><img src="../soft/boxsim/qr.png" alt="">
    <figcaption><b>Экран после включения без карты.</b> QR-код ведёт на стенд, не на настоящий сервер.</figcaption></figure>
    <div class="note bx-note"><b>Чего симулятор не доказывает.</b> Это не чип Amlogic. Загрузчик приставки, ядро
    Armbian и программа переноса <code>armbian-install</code> заменены: их роль играют стенд, ядро Ubuntu и
    заглушка. Файлы описания платы — пустышки. Поэтому на приставке первым делом проверяются: старт с карты,
    какой файл платы подойдёт, перенос, Bluetooth и скорость чипа — теми же командами, что на этом листе.
    Как повторить прогон — <code>tools/boxsim/README.md</code>.</div>
  </div>
  <div>
    <h3>Запуск и работа без карты</h3>
    <table class="bom bx-t">
      <tbody>{result_rows}</tbody>
    </table>
  </div>
</div>""",
        key="boxsim",
    )


def build_html() -> str:
    total = len(SHEETS)
    toc = "".join(f"<li>{esc(t)}</li>" for _, t, _ in SHEETS)
    number = {key: str(n) for n, (key, _, _) in enumerate(SHEETS, 1) if key}

    def ref(m: re.Match) -> str:
        if m.group(1) not in number:  # листа нет в этой сборке, например без картинок модели
            print(f"ссылка на лист, которого нет в альбоме: {m.group(0)}", file=sys.stderr)
        return number.get(m.group(1), "—")

    pages = []
    for n, (_, title, body) in enumerate(SHEETS, 1):
        body = re.sub(r"§(\w+)§", ref, body.replace("__TOC__", toc))
        pages.append(f"""
<section class="sheet"><div class="frame">
  <div class="content">{body}</div>
  <div class="stamp">
    <div><b>Прототип терминала медосмотра</b><span>стенд для отладки, не медицинское изделие</span></div>
    <div><b>{esc(title)}</b><span>эскизный проект · на железе не проверено</span></div>
    <div><span>редакция 9 от {DATE}</span><span>источник: medosmotr/docs/prototype</span></div>
    <div class="n"><span>лист</span><b>{n} / {total}</b></div>
  </div>
</div></section>""")
    return (
        "<!doctype html><html lang='ru'><head><meta charset='utf-8'>"
        "<title>Прототип терминала предрейсового медосмотра</title>"
        f"<style>{CSS}{soft.CSS}</style></head><body>{''.join(pages)}</body></html>"
    )


RENDER_JS = """
const { chromium } = require('playwright');
(async () => {
  const [src, dst] = process.argv.slice(1);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + src, { waitUntil: 'load' });
  await page.pdf({ path: dst, preferCSSPageSize: true, printBackground: true });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
"""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--no-fetch", action="store_true", help="не скачивать фото, взять уже скачанные")
    args = ap.parse_args()

    manifest = json.loads((HERE / "photos.json").read_text(encoding="utf-8"))
    photos = fetch_photos(manifest, fetch=not args.no_fetch)
    missing = [i["key"] for i in ITEMS + ITEMS_M + ITEMS_C if i["key"] in manifest and i["key"] not in photos]
    if missing:
        print("без фото остались: " + ", ".join(missing), file=sys.stderr)

    sheet_title(photos)
    sheet_platform(photos, manifest)
    sheet_bom()
    sheet_cards(photos, manifest)
    sheet_wiring(photos)
    sheet_bridge(photos)
    sheet_power(photos)
    sheet_case(photos)
    sheet_start()
    sheet_assembly()
    sheet_config(manifest, photos)
    sheet_shop()
    sheet_swap(photos, manifest)
    sheet_certified(photos, manifest)
    if viz_ready():
        sheet_viz_look()
        sheet_viz_parts()
    else:
        print("листы с визуализацией пропущены: нет картинок в viz/renders (см. README)", file=sys.stderr)
    OUT.mkdir(exist_ok=True)
    for title, body in soft.sheets(OUT):
        sheet(title, body)
    sheet_boxsim()

    src = OUT / "prototype.html"
    src.write_text(build_html(), encoding="utf-8")
    dst = OUT / PDF_NAME
    subprocess.run(["node", "-e", RENDER_JS, str(src), str(dst)], check=True)
    print(f"готово: {dst} ({len(SHEETS)} листов)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
