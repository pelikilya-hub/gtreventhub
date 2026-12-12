"""Нагрузочная проверка сервера: много терминалов, водителей и медработников сразу.

Каждая «полоса» — это один терминал и один водитель, которые проходят осмотр за
осмотром теми же запросами, что и настоящие: сопряжение по QR, жалобы, три
измерения, фото, видео, ожидание решения. Отдельные исполнители играют
медработников: берут осмотры из очереди и выносят решения.

Сервер должен быть запущен в режиме разработки (MEDOSMOTR_DEV_MODE=1): код входа
берётся из ответа API, заключения подписываются заглушкой. На боевом сервере
этот инструмент работать не будет — и не должен.

    python tools/loadtest.py --url http://127.0.0.1:8000 --exams 2000 --lanes 100 --medics 10

Сколько это в пересчёте на сутки, инструмент считает сам. Паузы «человека»
(--think) по умолчанию убраны: меряется предел сервера, а не скорость людей.

Как в жизни — с настоящими паузами и парком простаивающих терминалов, которые
просто висят на связи и показывают QR-код:

    python tools/loadtest.py --exams 300 --lanes 60 --idle 240 --medics 14 --think 1
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import os
import random
import statistics
import sys
import time
from collections import Counter, defaultdict
from typing import Any

import httpx

STEPS = ("alcohol", "blood_pressure", "temperature")
# Сколько длится измерение на настоящем приборе, секунд (умножается на --think).
STEP_SECONDS = {"alcohol": 8.0, "blood_pressure": 40.0, "temperature": 3.0}
REASONS = {
    "alcohol_positive": "alcohol",
    "bp_high": "bp",
    "bp_low": "bp",
    "pulse_high": "pulse",
    "temp_high": "temperature",
    # Осмотр пришёл без видеозаписи: допустить по нему нельзя, сервер это проверяет.
    "video_missing": "no_video",
}


class Stats:
    def __init__(self) -> None:
        self.latency: dict[str, list[float]] = defaultdict(list)
        self.errors: Counter[str] = Counter()
        self.exam_seconds: list[float] = []
        self.decision_wait: list[float] = []
        self.delivery: list[float] = []
        self.lag: list[float] = []
        self.decisions: Counter[str] = Counter()

    def report(self, wall: float, exams: int) -> None:
        print(f"\nОсмотров завершено: {exams} за {wall:.1f} с")
        if exams:
            per_day = exams / wall * 86400
            print(f"Темп: {exams / wall:.2f} осмотра в секунду — это {per_day:,.0f} в сутки".replace(",", " "))
            print(f"Запас к 10 000 в сутки при равномерном потоке: ×{per_day / 10000:.0f}")
        print(f"Решения: {dict(self.decisions)}")
        if self.decision_wait:
            print(
                "От конца измерений до решения: "
                f"медиана {statistics.median(self.decision_wait):.2f} с, "
                f"95% — до {_pct(self.decision_wait, 95):.2f} с, максимум {max(self.decision_wait):.2f} с"
            )
        if self.delivery:
            print(
                "От нажатия в телефоне до команды на терминале: "
                f"медиана {statistics.median(self.delivery) * 1000:.0f} мс, "
                f"95% — до {_pct(self.delivery, 95) * 1000:.0f} мс, максимум {max(self.delivery) * 1000:.0f} мс"
            )
        if self.exam_seconds:
            print(f"Осмотр целиком: медиана {statistics.median(self.exam_seconds):.1f} с")
        print(f"\n{'Запрос':<34}{'кол-во':>8}{'медиана':>10}{'95%':>9}{'99%':>9}{'макс':>9}   (мс)")
        for name in sorted(self.latency):
            values = self.latency[name]
            print(
                f"{name:<34}{len(values):>8}{statistics.median(values) * 1000:>10.0f}"
                f"{_pct(values, 95) * 1000:>9.0f}{_pct(values, 99) * 1000:>9.0f}{max(values) * 1000:>9.0f}"
            )
        total = sum(len(v) for v in self.latency.values())
        print(f"\nВсего запросов: {total}, в секунду: {total / wall:.0f}")
        if self.lag and _pct(self.lag, 95) > 0.05:
            print(
                f"ВНИМАНИЕ: сам генератор нагрузки не успевал (его задержка у 95% — {_pct(self.lag, 95) * 1000:.0f} мс). "
                "Время ответов выше завышено на эту величину: это предел инструмента, а не сервера. "
                "Уменьшите --lanes или включите паузы (--think 1)."
            )
        if self.errors:
            print("ОШИБКИ:")
            for name, count in self.errors.most_common():
                print(f"  {count:>6}  {name}")
        else:
            print("Ошибок нет")


def _pct(values: list[float], percent: int) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(len(ordered) * percent / 100))]


class Client:
    """Запросы с замером времени. Ожидающие запросы (long-poll) считаются отдельно и в таблицу не идут."""

    def __init__(self, http: httpx.AsyncClient, stats: Stats, headers: dict[str, str]) -> None:
        self.http = http
        self.stats = stats
        self.headers = headers

    async def call(self, name: str, method: str, url: str, *, timed: bool = True, **kwargs: Any) -> Any:
        started = time.perf_counter()
        try:
            response = await self.http.request(method, url, headers=self.headers, **kwargs)
        except httpx.HTTPError as exc:
            self.stats.errors[f"{name}: {type(exc).__name__}"] += 1
            raise
        if timed:
            self.stats.latency[name].append(time.perf_counter() - started)
        if response.status_code >= 400:
            code = ""
            try:
                code = response.json()["error"]["code"]
            except Exception:  # noqa: BLE001 — тело ошибки может быть любым
                code = response.text[:80]
            self.stats.errors[f"{name}: {response.status_code} {code}"] += 1
            raise RuntimeError(f"{name}: {response.status_code} {code}")
        return response.json() if response.content else None


def new_http(cfg: argparse.Namespace, connections: int = 6) -> httpx.AsyncClient:
    """Отдельный клиент на каждого участника: у настоящих терминалов и телефонов соединения тоже свои.

    Один общий пул на сотни одновременных запросов сам становится узким местом —
    и тогда меряется не сервер, а клиентская библиотека.
    """
    limits = httpx.Limits(max_connections=connections, max_keepalive_connections=connections)
    return httpx.AsyncClient(base_url=cfg.url, timeout=httpx.Timeout(60), limits=limits)


class Lane:
    """Один терминал и один водитель."""

    def __init__(
        self, cfg: argparse.Namespace, stats: Stats, media: tuple[bytes, bytes], serial: str, key: str, phone: str
    ) -> None:
        self.cfg = cfg
        self.stats = stats
        self.device_http = new_http(cfg)
        self.driver_http = new_http(cfg)
        self.device = Client(self.device_http, stats, {"Authorization": f"Device {serial}:{key}"})
        self.driver = Client(self.driver_http, stats, {})
        self.phone = phone
        self.cursor: int | None = None
        self.exam_id: str | None = None
        self.inbox: asyncio.Queue[tuple[dict[str, Any], float]] = asyncio.Queue()
        self.photo, self.video = media
        self.rng = random.Random(serial)  # noqa: S311 — это не криптография, а разброс показателей

    async def close(self) -> None:
        await self.device_http.aclose()
        await self.driver_http.aclose()

    async def think(self, seconds: float) -> None:
        if self.cfg.think > 0:
            await asyncio.sleep(seconds * self.cfg.think)

    async def login(self) -> None:
        code = (
            await self.driver.call("водитель: запрос кода", "POST", "/api/driver/auth/code", json={"phone": self.phone})
        )["dev_code"]
        if not code:
            raise RuntimeError("сервер не в режиме разработки: код входа не пришёл в ответе")
        token = (
            await self.driver.call(
                "водитель: вход", "POST", "/api/driver/auth/verify", json={"phone": self.phone, "code": code}
            )
        )["token"]
        self.driver.headers = {"Authorization": f"Bearer {token}"}
        await self.driver.call("водитель: согласие", "POST", "/api/driver/consent")

    async def heartbeat(self, need_pairing: bool = False) -> dict[str, Any]:
        body = {
            "sw_version": "loadtest",
            "model": "loadtest",
            "instruments": [],
            "current_exam_id": self.exam_id,
            "need_pairing": need_pairing,
        }
        return await self.device.call("терминал: связь", "POST", "/api/device/heartbeat", json=body)

    async def heartbeats(self) -> None:
        """Терминал выходит на связь всё время, в том числе посреди осмотра — как настоящий."""
        while True:
            await asyncio.sleep(self.cfg.heartbeat_s * (0.5 + self.rng.random()))
            try:
                await self.heartbeat()
            except (RuntimeError, httpx.HTTPError):
                pass

    async def commands(self) -> None:
        """Терминал держит запрос за командами открытым всё время — как настоящий агент."""
        while True:
            params: dict[str, Any] = {"wait": 20}
            if self.cursor is not None:
                params["after"] = self.cursor
            try:
                found = (
                    await self.device.call(
                        "терминал: команды", "GET", "/api/device/commands", timed=False, params=params
                    )
                )["commands"]
            except (RuntimeError, httpx.HTTPError):
                await asyncio.sleep(1)
                continue
            now = time.perf_counter()
            for command in found:
                self.cursor = command["id"]
                self.inbox.put_nowait((command, now))

    async def expect(self, type_: str, asked_at: float | None = None) -> dict[str, Any]:
        """Дождаться команды. asked_at — когда водитель нажал кнопку: по нему считается задержка доставки."""
        deadline = time.monotonic() + 60
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise RuntimeError(f"терминал не дождался команды {type_}")
            try:
                command, received = await asyncio.wait_for(self.inbox.get(), timeout=remaining)
            except asyncio.TimeoutError:
                continue
            if command["type"] == type_ and command.get("exam_id") in (None, self.exam_id):
                if asked_at is not None:
                    self.stats.delivery.append(max(0.0, received - asked_at))
                return command

    async def watch(self, base: str, decided: asyncio.Future[dict[str, Any]]) -> None:
        """Телефон водителя всё время ждёт изменений осмотра — и получает их на каждом шаге."""
        version = -1
        while True:
            try:
                view = await self.driver.call(
                    "водитель: ожидание", "GET", base, timed=False, params={"v": version, "wait": 20}
                )
            except (RuntimeError, httpx.HTTPError) as exc:
                if not decided.done():
                    decided.set_exception(RuntimeError(str(exc)))
                return
            version = view["version"]
            if view["state"] in ("completed", "cancelled", "expired"):
                if not decided.done():
                    decided.set_result(view)
                return

    async def upload(self, kind: str, content_type: str, content: bytes) -> None:
        exam = self.exam_id
        init = await self.device.call(
            "терминал: файл, начало",
            "POST",
            f"/api/device/exams/{exam}/media",
            json={"kind": kind, "content_type": content_type},
        )
        await self.device.call(f"терминал: файл, {kind}", "PUT", init["upload"]["url"], content=content)
        digest = hashlib.sha256(content).hexdigest()
        await self.device.call("терминал: файл, конец", "POST", init["complete_url"], json={"sha256": digest})

    def values(self, kind: str) -> dict[str, Any]:
        roll = self.rng.random()
        if kind == "alcohol":
            return {"mg_per_l": round(self.rng.uniform(0.2, 0.6), 2) if roll < 0.02 else 0.0}
        if kind == "blood_pressure":
            high = roll < 0.07
            systolic = self.rng.randint(150, 175) if high else self.rng.randint(108, 136)
            return {"systolic": systolic, "diastolic": self.rng.randint(66, 86), "pulse": self.rng.randint(62, 88)}
        return {"celsius": round(self.rng.uniform(36.2, 36.9), 1)}

    async def exam(self) -> None:
        began = time.perf_counter()
        token = (await self.heartbeat(need_pairing=True))["pairing"]["token"]
        await self.driver.call("водитель: чей терминал", "POST", "/api/driver/pair", json={"token": token})
        asked = time.perf_counter()
        exam = await self.driver.call(
            "водитель: начать осмотр", "POST", "/api/driver/exams", json={"token": token, "kind": "pre_trip"}
        )
        self.exam_id = exam["id"]
        base = f"/api/driver/exams/{self.exam_id}"
        device_base = f"/api/device/exams/{self.exam_id}"
        decided: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        watcher = asyncio.create_task(self.watch(base, decided))
        try:
            await self.expect("start_exam", asked)
            await self.device.call("терминал: осмотр начат", "POST", f"{device_base}/started")
            await self.upload("photo", "image/jpeg", self.photo)
            await self.think(5)
            await self.driver.call("водитель: жалобы", "POST", f"{base}/complaints", json={"has_complaints": False})
            for kind in STEPS:
                await self.think(3)
                asked = time.perf_counter()
                await self.driver.call("водитель: начать измерение", "POST", f"{base}/steps/{kind}/start")
                await self.expect("run_step", asked)
                await self.device.call(
                    "терминал: ход измерения",
                    "POST",
                    f"{device_base}/steps/{kind}/progress",
                    json={"stage": "measure", "message": "Идёт измерение", "percent": 50},
                )
                await self.think(STEP_SECONDS[kind])
                data = self.values(kind)
                await self.device.call(
                    "терминал: результат", "POST", f"{device_base}/steps/{kind}/measurement", json={"data": data}
                )
                if kind == "blood_pressure" and data["systolic"] > 140:
                    # Давление вне нормы: сервер назначает повторное измерение через 5 минут.
                    # Здесь водитель от него отказывается — иначе прогон мерил бы не сервер, а паузы.
                    await self.driver.call("водитель: отказ от повтора", "POST", f"{base}/steps/{kind}/skip-repeat")
            await self.expect("finish_exam")
            await self.upload("video", "video/mp4", self.video)
            await self.device.call("терминал: осмотр сдан", "POST", f"{device_base}/finished", json={"video_ok": True})
            submitted = time.perf_counter()

            view = await asyncio.wait_for(decided, timeout=120 + self.cfg.review_s * self.cfg.think * 20)
            if view["state"] != "completed":
                raise RuntimeError(f"осмотр оборвался: {view['cancel_reason']}")
            self.stats.decision_wait.append(time.perf_counter() - submitted)
            self.stats.decisions[view["decision"]["result"]] += 1
            await self.expect("show_result")
            self.stats.exam_seconds.append(time.perf_counter() - began)
        except asyncio.TimeoutError:
            raise RuntimeError("решение медработника не пришло вовремя") from None
        finally:
            watcher.cancel()
            self.exam_id = None

    async def idle(self) -> None:
        """Терминал без посетителей: на связи, ждёт команд, обновляет QR-код."""
        while True:
            await asyncio.sleep(self.cfg.heartbeat_s * (0.5 + self.rng.random()))
            try:
                await self.heartbeat(need_pairing=True)
            except (RuntimeError, httpx.HTTPError):
                pass


async def medic(cfg: argparse.Namespace, stats: Stats, login: str, password: str, stop: asyncio.Event) -> None:
    async with new_http(cfg) as http:
        await _medic(cfg, http, stats, login, password, stop)


async def _medic(
    cfg: argparse.Namespace, http: httpx.AsyncClient, stats: Stats, login: str, password: str, stop: asyncio.Event
) -> None:
    anon = Client(http, stats, {})
    token = (
        await anon.call("медработник: вход", "POST", "/api/staff/login", json={"login": login, "password": password})
    )["token"]
    client = Client(http, stats, {"Authorization": f"Bearer {token}"})
    sig = ""
    while not stop.is_set():
        try:
            queue = await client.call(
                "медработник: очередь", "GET", "/api/medic/queue", timed=False, params={"sig": sig, "wait": 5}
            )
            sig = queue["sig"]
            while not stop.is_set():
                card = (await client.call("медработник: взять осмотр", "POST", "/api/medic/queue/claim"))["exam"]
                if card is None:
                    break
                if cfg.think > 0:
                    await asyncio.sleep(cfg.review_s * cfg.think)
                reasons = sorted({REASONS[f["code"]] for f in card["flags"] if f["code"] in REASONS})
                body = {"decision": "not_admitted" if reasons else "admitted", "reasons": reasons}
                base = f"/api/medic/exams/{card['id']}/decision"
                draft = await client.call("медработник: сформировать", "POST", f"{base}/prepare", json=body)
                await client.call(
                    "медработник: подписать", "POST", f"{base}/commit", json={"payload_sha256": draft["sha256"]}
                )
        except (RuntimeError, httpx.HTTPError):
            await asyncio.sleep(0.5)


async def prepare(
    cfg: argparse.Namespace, http: httpx.AsyncClient, stats: Stats
) -> tuple[list[tuple[str, str, str]], list[tuple[str, str]]]:
    """Завести через кабинет администратора терминалы, водителей и медработников для прогона."""
    anon = Client(http, stats, {})
    token = (
        await anon.call(
            "подготовка", "POST", "/api/staff/login", json={"login": cfg.admin_login, "password": cfg.admin_password}
        )
    )["token"]
    admin = Client(http, stats, {"Authorization": f"Bearer {token}"})
    org = await admin.call(
        "подготовка", "POST", "/api/admin/organizations", json={"name": f"Нагрузочный прогон {cfg.run}"}
    )
    lanes = []
    for i in range(cfg.lanes + cfg.idle):
        serial = f"LT-{cfg.run}-{i:04d}"
        device = await admin.call(
            "подготовка",
            "POST",
            "/api/admin/devices",
            json={"serial": serial, "org_id": org["id"], "location": "стенд"},
        )
        phone = f"+7901{int(cfg.run) % 1000:03d}{i:04d}"
        if i < cfg.lanes:
            await admin.call(
                "подготовка",
                "POST",
                "/api/admin/employees",
                json={"org_id": org["id"], "full_name": f"Водитель Нагрузочный {i}", "phone": phone},
            )
        lanes.append((serial, device["key"], phone))
    medics = []
    for j in range(cfg.medics):
        login, password = f"lt{cfg.run}m{j}", f"load-{cfg.run}-{j}-pass"
        await admin.call(
            "подготовка",
            "POST",
            "/api/admin/staff",
            json={"login": login, "password": password, "full_name": f"Медработник Нагрузочный {j}", "role": "medic"},
        )
        medics.append((login, password))
    stats.latency.clear()
    return lanes, medics


async def main_async(cfg: argparse.Namespace) -> int:
    stats = Stats()
    total = cfg.lanes + cfg.idle
    async with new_http(cfg, connections=20) as http:
        lanes_cfg, medics_cfg = await prepare(cfg, http, stats)
    # Содержимое файлов серверу безразлично, поэтому один и тот же буфер годится всем.
    media = (os.urandom(40 * 1024), os.urandom(cfg.video_kb * 1024))
    everyone = [Lane(cfg, stats, media, *item) for item in lanes_cfg]
    lanes, parked = everyone[: cfg.lanes], everyone[cfg.lanes :]
    try:
        await asyncio.gather(*(lane.login() for lane in lanes))
        await asyncio.gather(*(lane.heartbeat() for lane in everyone))
        stats.latency.clear()

        remaining = cfg.exams
        done = 0
        failed = 0

        async def run_lane(lane: Lane) -> None:
            nonlocal remaining, done, failed
            # Водители подходят не строем: первый осмотр на каждой полосе начинается в свой момент.
            await asyncio.sleep(lane.rng.random() * 60 * cfg.think)
            beats = asyncio.create_task(lane.heartbeats())
            try:
                while remaining > 0:
                    remaining -= 1
                    try:
                        await lane.exam()
                        done += 1
                    except (RuntimeError, httpx.HTTPError) as exc:
                        failed += 1
                        stats.errors[f"осмотр не завершён: {str(exc)[:70]}"] += 1
                        await asyncio.sleep(1)
            finally:
                beats.cancel()

        async def progress() -> None:
            while True:
                await asyncio.sleep(10 if cfg.think == 0 else 30)
                print(f"  …завершено {done}, не удалось {failed}", flush=True)

        async def self_check() -> None:
            """Насколько опаздывает собственный цикл генератора: если сильно — цифрам задержек верить нельзя."""
            while True:
                before = time.perf_counter()
                await asyncio.sleep(0.05)
                stats.lag.append(time.perf_counter() - before - 0.05)

        stop = asyncio.Event()
        background = [asyncio.create_task(lane.commands()) for lane in everyone]
        background += [asyncio.create_task(lane.idle()) for lane in parked]
        background += [asyncio.create_task(medic(cfg, stats, login, password, stop)) for login, password in medics_cfg]
        background.append(asyncio.create_task(progress()))
        background.append(asyncio.create_task(self_check()))
        began = time.perf_counter()
        await asyncio.gather(*(run_lane(lane) for lane in lanes))
        wall = time.perf_counter() - began
        stop.set()
        for task in background:
            task.cancel()
        await asyncio.gather(*background, return_exceptions=True)
    finally:
        await asyncio.gather(*(lane.close() for lane in everyone), return_exceptions=True)

    print(f"\nТерминалов на связи: {total} (из них заняты осмотрами {cfg.lanes}), медработников: {cfg.medics}")
    stats.report(wall, done)
    return 0 if failed == 0 and not stats.errors else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--exams", type=int, default=500, help="сколько осмотров провести")
    parser.add_argument("--lanes", type=int, default=50, help="сколько терминалов работает одновременно")
    parser.add_argument(
        "--idle", type=int, default=0, help="сколько ещё терминалов просто на связи (ждут команд, показывают QR)"
    )
    parser.add_argument("--medics", type=int, default=5, help="сколько медработников разбирает очередь")
    parser.add_argument("--video-kb", type=int, default=1024, help="размер «видео» одного осмотра, КБ")
    parser.add_argument(
        "--think", type=float, default=0.0, help="доля настоящих пауз человека и приборов (1.0 — как в жизни)"
    )
    parser.add_argument(
        "--review-s",
        type=float,
        default=15.0,
        help="сколько медработник смотрит один осмотр, с (умножается на --think)",
    )
    parser.add_argument(
        "--heartbeat-s", type=float, default=3.0, help="как часто терминал выходит на связь (у настоящего — 15 с)"
    )
    parser.add_argument("--admin-login", default="admin")
    parser.add_argument("--admin-password", default="admin12345")
    parser.add_argument(
        "--run", default=str(int(time.time()) % 100000), help="метка прогона (входит в номера терминалов)"
    )
    cfg = parser.parse_args()
    return asyncio.run(main_async(cfg))


if __name__ == "__main__":
    sys.exit(main())
