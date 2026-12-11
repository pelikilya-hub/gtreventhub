"""Стендовая проверка надёжности: скорость, целая смена, восстановление после сбоев.

Поднимает настоящий сервер и настоящую программу терминала (приборы — эмуляторы,
камера — тестовая картинка ffmpeg) и проверяет то, что важно при очереди в 200 человек:

  A. скорость   — сколько времени на один осмотр забирает сама система, без приборов;
  B. смена      — 200 осмотров подряд на одном терминале: темп не падает, память не
                  растёт, ничего не теряется, все записи сходятся (verify --deep);
  C. сбои       — программа терминала убита (в простое и посреди измерения), зависла,
                  перезапущена администратором удалённо; сервер упал посреди осмотра;
  D. сверка     — итоговая проверка базы и файлов.

    python tools/reliability.py --out docs/prototype/soft/reliability.json

Программа терминала работает здесь под «сторожем», который делает то же, что systemd
по файлу deploy/device/medosmotr-device.service: запускает её заново после любого
выхода (RestartSec) и убивает, если она перестала сообщать «я жива» (WatchdogSec).
Числа берутся из самого файла службы. Это эмуляция: настоящий systemd, настоящая
плата, приборы и сеть здесь не проверяются.

Сервер запускается в режиме разработки (код входа берётся из ответа API, подпись —
заглушка). Базу для прогона лучше дать отдельную: --database-url, иначе SQLite.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import platform
import re
import select
import shutil
import signal
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parents[1]
UNIT = ROOT / "deploy" / "device" / "medosmotr-device.service"
STEPS = ("alcohol", "blood_pressure", "temperature")
# Сколько длится измерение на эмуляторе при speed = 1 (device/medosmotr_device/hal/sim.py).
SIM_SECONDS = {"alcohol": 5.5, "blood_pressure": 6.1, "temperature": 2.5}
SERIAL, KEY = "T-0001", "stand-key-1"
ERROR_LINE = re.compile(r"\b(ERROR|CRITICAL)\b|Traceback")


# Настоящая страница экрана терминала в Chromium: печатает строку при каждой смене того, что видно.
KIOSK_WATCH_JS = """
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(process.argv[2]);
  let last = "";
  for (;;) {
    const state = await page.evaluate(() => ({
      mode: document.body.dataset.mode || "",
      url: document.body.dataset.pairingUrl || "",
      qr: !!document.querySelector("#qr svg"),
    }));
    const key = JSON.stringify(state);
    if (key !== last) {
      last = key;
      console.log(JSON.stringify({ t: Date.now(), ...state }));
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
})();
"""


class StandError(RuntimeError):
    pass


def now() -> float:
    return time.perf_counter()


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def unit_settings() -> dict[str, Any]:
    """Настройки перезапуска из файла службы — те же, что будут на терминале."""
    text = UNIT.read_text(encoding="utf-8")

    def value(key: str, default: str) -> str:
        found = re.search(rf"^{key}=(.+)$", text, re.MULTILINE)
        return found.group(1).strip() if found else default

    return {
        "Restart": value("Restart", "no"),
        "RestartSec": float(value("RestartSec", "0.1")),
        "WatchdogSec": float(value("WatchdogSec", "0")),
        "WatchdogSignal": value("WatchdogSignal", "SIGABRT"),
        "RestartPreventExitStatus": [int(v) for v in value("RestartPreventExitStatus", "").split()],
    }


# --------------------------------------------------------------------------
# Сведения о процессе: память, открытые файлы, дочерние процессы
# --------------------------------------------------------------------------


def rss_mb(pid: int) -> float | None:
    try:
        for line in Path(f"/proc/{pid}/status").read_text().splitlines():
            if line.startswith("VmRSS:"):
                return round(int(line.split()[1]) / 1024, 1)
    except OSError:
        pass
    return None


def fd_count(pid: int) -> int | None:
    try:
        return len(os.listdir(f"/proc/{pid}/fd"))
    except OSError:
        return None


def thread_count(pid: int) -> int | None:
    try:
        return len(os.listdir(f"/proc/{pid}/task"))
    except OSError:
        return None


def children(pid: int) -> list[str]:
    """Имена дочерних процессов (у программы терминала это ffmpeg на время записи)."""
    names = []
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            stat = (entry / "stat").read_text()
        except OSError:
            continue
        name, rest = stat[stat.index("(") + 1 : stat.rindex(")")], stat[stat.rindex(")") + 2 :].split()
        if int(rest[1]) == pid and rest[0] != "Z":
            names.append(name)
    return names


def stray_recorders(folder: Path) -> int:
    """Сколько процессов записи видео (ffmpeg) пишет в эту папку. После сбоя программы — должно быть ноль."""
    count = 0
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            stat = (entry / "stat").read_text()
            cmdline = (entry / "cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace")
        except OSError:
            continue
        state = stat[stat.rindex(")") + 2 :].split()[0]
        if state != "Z" and "ffmpeg" in cmdline and str(folder) in cmdline:
            count += 1
    return count


def probe(pid: int | None) -> dict[str, Any]:
    if pid is None:
        return {}
    return {"rss_mb": rss_mb(pid), "fds": fd_count(pid), "threads": thread_count(pid)}


# --------------------------------------------------------------------------
# «Сторож»: то, что на терминале делает systemd
# --------------------------------------------------------------------------


class Supervisor:
    """Запускает программу и держит её запущенной по правилам из файла службы."""

    def __init__(self, cmd: list[str], env: dict[str, str], log_path: Path, work: Path, unit: dict[str, Any]) -> None:
        self.cmd, self.env, self.log_path, self.unit = cmd, env, log_path, unit
        self.sock_path = str(work / "notify.sock")
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        self.sock.bind(self.sock_path)
        self.proc: subprocess.Popen[bytes] | None = None
        self.starts = 0
        self.events: list[dict[str, Any]] = []
        self.status = ""
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="supervisor", daemon=True)

    def start(self) -> None:
        self._thread.start()

    @property
    def pid(self) -> int | None:
        proc = self.proc
        return proc.pid if proc is not None and proc.poll() is None else None

    def _event(self, what: str, **more: Any) -> None:
        self.events.append({"t": now(), "what": what, **more})

    def last(self, what: str) -> dict[str, Any] | None:
        return next((e for e in reversed(self.events) if e["what"] == what), None)

    def _run(self) -> None:
        watchdog = self.unit["WatchdogSec"]
        env = {**self.env, "NOTIFY_SOCKET": self.sock_path}
        if watchdog:
            env["WATCHDOG_USEC"] = str(int(watchdog * 1_000_000))
        with open(self.log_path, "ab") as log:
            while not self._stop.is_set():
                self.proc = subprocess.Popen(self.cmd, env=env, stdout=log, stderr=subprocess.STDOUT)  # noqa: S603
                self.starts += 1
                self._event("start", pid=self.proc.pid)
                alive_at = now()
                while self.proc.poll() is None:
                    ready, _, _ = select.select([self.sock], [], [], 0.02)
                    if ready:
                        for line in self.sock.recv(4096).decode(errors="replace").split("\n"):
                            if line == "READY=1":
                                self._event("ready")
                            elif line == "WATCHDOG=1":
                                alive_at = now()
                            elif line.startswith("STATUS="):
                                self.status = line[7:]
                    if watchdog and now() - alive_at > watchdog and not self._stop.is_set():
                        self._event("watchdog", silent_s=round(now() - alive_at, 1))
                        self.proc.send_signal(getattr(signal, self.unit["WatchdogSignal"], signal.SIGKILL))
                        try:
                            self.proc.wait(timeout=20)
                        except subprocess.TimeoutExpired:
                            self.proc.kill()
                        break
                code = self.proc.wait()
                self._event("exit", code=code)
                if code in self.unit["RestartPreventExitStatus"] or self.unit["Restart"] != "always":
                    break
                self._stop.wait(self.unit["RestartSec"])

    def stop(self) -> None:
        self._stop.set()
        proc = self.proc
        if proc is not None and proc.poll() is None:
            proc.send_signal(signal.SIGCONT)
            proc.terminate()
            try:
                proc.wait(timeout=20)
            except subprocess.TimeoutExpired:
                proc.kill()
        self._thread.join(timeout=25)
        self.sock.close()


# --------------------------------------------------------------------------
# Стенд: сервер, терминал, рабочая папка
# --------------------------------------------------------------------------


class Stand:
    def __init__(self, work: Path, database_url: str | None) -> None:
        self.work = work
        self.port, self.kiosk_port = free_port(), free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        self.kiosk = f"http://127.0.0.1:{self.kiosk_port}"
        self.database_url = database_url or f"sqlite+aiosqlite:///{work / 'stand.db'}"
        self.env = {
            **os.environ,
            "MEDOSMOTR_DATABASE_URL": self.database_url,
            "MEDOSMOTR_MEDIA_DIR": str(work / "media"),
            "MEDOSMOTR_PUBLIC_BASE_URL": self.url,
            "MEDOSMOTR_SECRET_KEY": "stand-secret",
            "MEDOSMOTR_DEV_MODE": "1",
        }
        self.unit = unit_settings()
        self.server: subprocess.Popen[bytes] | None = None
        self.server_log = work / "server.log"
        self.agent_log = work / "device.log"
        self.config = work / "device.toml"
        self.spool = work / "spool"
        self.agent: Supervisor | None = None
        self.sim_speed = 1.0

    def cli(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(  # noqa: S603
            [sys.executable, "-m", "medosmotr_server.cli", *args], env=self.env, capture_output=True, text=True
        )

    def start_server(self) -> float:
        """Запустить сервер; возвращает, сколько секунд он поднимался."""
        began = now()
        log = open(self.server_log, "ab")  # noqa: SIM115 — живёт вместе с процессом
        self.server = subprocess.Popen(  # noqa: S603
            [sys.executable, "-m", "medosmotr_server.cli", "serve", "--host", "127.0.0.1", "--port", str(self.port)],
            env=self.env,
            stdout=log,
            stderr=subprocess.STDOUT,
        )
        log.close()
        deadline = now() + 60
        while True:
            try:
                if httpx.get(f"{self.url}/api/health", timeout=1).status_code == 200:
                    return now() - began
            except httpx.HTTPError:
                pass
            if now() > deadline or self.server.poll() is not None:
                raise StandError("сервер не поднялся, см. " + str(self.server_log))
            time.sleep(0.05)

    def kill_server(self) -> None:
        assert self.server is not None
        self.server.kill()
        self.server.wait()

    def write_config(self, sim_speed: float) -> None:
        self.sim_speed = sim_speed
        self.config.write_text(
            f"""
[server]
url = "{self.url}"
serial = "{SERIAL}"
key = "{KEY}"

[kiosk]
listen = "127.0.0.1:{self.kiosk_port}"

[agent]
spool_dir = "{self.spool}"
model = "стенд"

[camera]
driver = "ffmpeg"
source = "test"
size = "640x480"
fps = 15

[environment]
driver = "sim"

[sim]
scenario = "normal"
speed = {sim_speed}
""",
            encoding="utf-8",
        )

    def start_agent(self) -> None:
        self.agent = Supervisor(
            [sys.executable, "-m", "medosmotr_device", "-c", str(self.config), "run"],
            self.env,
            self.agent_log,
            self.work,
            self.unit,
        )
        self.agent.start()

    def spool_files(self) -> list[str]:
        """Что лежит в очереди отправки терминала (пусто — всё ушло на сервер)."""
        if not self.spool.exists():
            return []
        return sorted(
            str(p.relative_to(self.spool))
            for p in self.spool.rglob("*")
            if p.is_file() and p.name != "maintenance-done.json"
        )

    def stop(self) -> None:
        if self.agent is not None:
            self.agent.stop()
        if self.server is not None and self.server.poll() is None:
            self.server.terminate()
            try:
                self.server.wait(timeout=15)
            except subprocess.TimeoutExpired:
                self.server.kill()


def log_errors(path: Path, offset: int) -> list[str]:
    """Строки с ошибками, появившиеся в журнале после отметки offset."""
    if not path.exists():
        return []
    with open(path, "rb") as log:
        log.seek(offset)
        text = log.read().decode(errors="replace")
    return [line[:300] for line in text.splitlines() if ERROR_LINE.search(line)]


def size(path: Path) -> int:
    return path.stat().st_size if path.exists() else 0


# --------------------------------------------------------------------------
# Люди: телефон работника, медработник, администратор
# --------------------------------------------------------------------------


class Api:
    def __init__(self, base: str) -> None:
        self.http = httpx.AsyncClient(base_url=base, timeout=30)

    async def call(self, method: str, path: str, headers: dict[str, str] | None = None, **kw: Any) -> Any:
        reply = await self.http.request(method, path, headers=headers, **kw)
        if reply.status_code >= 400:
            raise StandError(f"{method} {path}: {reply.status_code} {reply.text[:200]}")
        return reply.json() if reply.content else None

    async def staff(self, login: str, password: str) -> dict[str, str]:
        token = (await self.call("POST", "/api/staff/login", json={"login": login, "password": password}))["token"]
        return {"Authorization": f"Bearer {token}"}

    async def driver(self, phone: str) -> dict[str, str]:
        code = (await self.call("POST", "/api/driver/auth/code", json={"phone": phone}))["dev_code"]
        token = (await self.call("POST", "/api/driver/auth/verify", json={"phone": phone, "code": code}))["token"]
        headers = {"Authorization": f"Bearer {token}"}
        await self.call("POST", "/api/driver/consent", headers)
        return headers


async def screen(stand: Stand) -> dict[str, Any] | None:
    """Что сейчас на экране терминала — тем же запросом, каким его читает страница экрана."""
    try:
        async with httpx.AsyncClient(timeout=1.0) as http:
            return (await http.get(f"{stand.kiosk}/state")).json()
    except (httpx.HTTPError, ValueError):
        return None


async def wait_qr(stand: Stand, other_than: str | None = None, timeout: float = 120.0) -> tuple[str, float]:
    """Дождаться QR на экране терминала. Возвращает ссылку из QR и момент, когда он появился."""
    deadline = now() + timeout
    async with httpx.AsyncClient(timeout=1.0) as http:
        while True:
            try:
                state = (await http.get(f"{stand.kiosk}/state")).json()
            except (httpx.HTTPError, ValueError):
                state = None
            if state and state.get("mode") == "idle" and state.get("pairing_url") not in (None, "", other_than):
                return state["pairing_url"], now()
            if now() > deadline:
                raise StandError(f"QR на экране терминала не появился за {timeout:.0f} с (экран: {state})")
            await asyncio.sleep(0.02)


async def wait_view(
    api: Api,
    headers: dict[str, str],
    exam_id: str,
    done: Callable[[dict[str, Any]], bool],
    what: str,
    timeout: float = 120,
) -> dict[str, Any]:
    """Телефон ждёт изменений осмотра — так же, как страница /m (долгий запрос), и переживает обрывы связи."""
    deadline = now() + timeout
    version = -1
    while True:
        try:
            view = await api.call("GET", f"/api/driver/exams/{exam_id}", headers, params={"v": version, "wait": 5})
            if done(view):
                return view
            version = view["version"]
        except (httpx.HTTPError, StandError):
            await asyncio.sleep(0.2)
        if now() > deadline:
            raise StandError(f"не дождались: {what}")


class Medic:
    """Медработник: берёт осмотры из очереди и выносит решения. Помнит, когда какое подписал."""

    def __init__(self, api: Api) -> None:
        self.api = api
        self.signed: dict[str, float] = {}
        self.decisions: dict[str, str] = {}
        self._task: asyncio.Task[None] | None = None

    def start(self) -> None:
        self._task = asyncio.create_task(self._work())

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)

    async def _work(self) -> None:
        headers: dict[str, str] | None = None
        sig = ""
        while True:
            try:
                if headers is None:
                    headers = await self.api.staff("medic", "medic12345")
                queue = await self.api.call("GET", "/api/medic/queue", headers, params={"sig": sig, "wait": 5})
                sig = queue["sig"]
                while True:
                    card = (await self.api.call("POST", "/api/medic/queue/claim", headers))["exam"]
                    if card is None:
                        break
                    flags = [flag["code"] for flag in card["flags"]]
                    body = {"decision": "not_admitted" if flags else "admitted", "reasons": ["other"] if flags else []}
                    if flags:
                        body["comment"] = "стенд: " + ", ".join(flags)
                    base = f"/api/medic/exams/{card['id']}/decision"
                    draft = await self.api.call("POST", f"{base}/prepare", headers, json=body)
                    await self.api.call("POST", f"{base}/commit", headers, json={"payload_sha256": draft["sha256"]})
                    self.signed[card["id"]] = now()
                    self.decisions[card["id"]] = body["decision"]
            except (httpx.HTTPError, StandError):
                await asyncio.sleep(0.3)  # сервер недоступен (в том числе по сценарию) — пробуем снова


# --------------------------------------------------------------------------
# Один осмотр глазами работника
# --------------------------------------------------------------------------


class Exam:
    """Осмотр и отметки времени по ходу."""

    def __init__(self) -> None:
        self.id = ""
        self.url = ""  # ссылка из QR, по которой начат осмотр
        self.marks: dict[str, float] = {}
        self.step_s: dict[str, float] = {}
        self.final: dict[str, Any] | None = None

    def span(self, start: str, end: str) -> float | None:
        if start in self.marks and end in self.marks:
            return self.marks[end] - self.marks[start]
        return None


async def begin_exam(stand: Stand, api: Api, person: dict[str, str], exam: Exam) -> dict[str, Any]:
    """Сканировать QR, открыть осмотр, ответить про жалобы, дождаться готовности терминала."""
    url, _ = await wait_qr(stand)
    exam.marks["scan"] = now()
    token = url.split("t=")[1]
    await api.call("POST", "/api/driver/pair", person, json={"token": token})
    view = await api.call("POST", "/api/driver/exams", person, json={"token": token, "kind": "pre_trip"})
    exam.id = view["id"]
    exam.marks["created"] = now()
    # Пока терминал запускает камеру, человек отвечает про жалобы — как на странице телефона.
    await api.call("POST", f"/api/driver/exams/{exam.id}/complaints", person, json={"has_complaints": False})
    await wait_view(api, person, exam.id, lambda v: v["device_ready"], "терминал начал осмотр")
    exam.marks["ready"] = now()
    exam.url = url
    return view


async def do_step(api: Api, person: dict[str, str], exam: Exam, index: int, kind: str) -> dict[str, Any]:
    began = now()
    await api.call("POST", f"/api/driver/exams/{exam.id}/steps/{kind}/start", person)
    view = await wait_view(
        api, person, exam.id, lambda v: v["steps"][index]["status"] in ("done", "failed", "repeat"), f"измерение {kind}"
    )
    if view["steps"][index]["status"] != "done":
        raise StandError(f"измерение {kind}: {view['steps'][index]}")
    exam.step_s[kind] = now() - began
    return view


async def after_care(api: Api, person: dict[str, str], exam: Exam, medic: Medic) -> None:
    """После измерений: осмотр уходит медработнику, решение приходит на телефон, человек его подтверждает."""
    # «finishing» — измерения собраны, видео ещё едет на сервер; дальше осмотр виден медработнику.
    queued = lambda v: v["state"] not in ("in_progress", "finishing")  # noqa: E731
    await wait_view(api, person, exam.id, queued, "осмотр передан медработнику")
    exam.marks["submitted"] = now()
    view = await wait_view(api, person, exam.id, lambda v: v["state"] in ("completed", "cancelled"), "решение")
    exam.marks["decided_seen"] = now()
    if view["state"] == "completed":
        await api.call("POST", f"/api/driver/exams/{exam.id}/acknowledge", person)
        if exam.id in medic.signed:
            exam.marks["signed"] = medic.signed[exam.id]
    exam.final = {
        "state": view["state"],
        "decision": (view.get("decision") or {}).get("result"),
        "cancel_reason": view.get("cancel_reason"),
    }


async def full_exam(
    stand: Stand, api: Api, person: dict[str, str], medic: Medic, tails: list[asyncio.Task[None]] | None = None
) -> Exam:
    """Весь осмотр. Возвращается, когда терминал свободен для следующего человека.

    Ожидание решения медработника идёт своим чередом (tails) — как в жизни: человек
    отошёл от терминала с телефоном, а к терминалу уже подошёл следующий.
    """
    exam = Exam()
    await begin_exam(stand, api, person, exam)
    for index, kind in enumerate(STEPS):
        await do_step(api, person, exam, index, kind)
    exam.marks["measured"] = now()
    tail = asyncio.create_task(after_care(api, person, exam, medic))
    _, exam.marks["free"] = await wait_qr(stand, other_than=exam.url)
    if tails is None:
        await tail
    else:
        tails.append(tail)
    return exam


# --------------------------------------------------------------------------
# Подсчёты
# --------------------------------------------------------------------------


def summary(values: list[float], digits: int = 2) -> dict[str, Any]:
    values = [v for v in values if v is not None]
    if not values:
        return {}
    ordered = sorted(values)
    return {
        "median": round(statistics.median(ordered), digits),
        "p95": round(ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))], digits),
        "max": round(ordered[-1], digits),
        "min": round(ordered[0], digits),
    }


def exam_timings(exams: list[Exam], sim_speed: float) -> dict[str, Any]:
    """Сколько времени уходит на осмотр и из чего оно складывается."""
    instrument = sum(SIM_SECONDS.values()) * sim_speed
    cycle = [e.span("scan", "free") for e in exams]
    return {
        "exams": len(exams),
        "sim_speed": sim_speed,
        "instrument_s": round(instrument, 2),
        "cycle_s": summary(cycle),
        "software_s": summary([c - instrument for c in cycle if c is not None]),
        "parts_s": {
            "scan_to_exam": summary([e.span("scan", "created") for e in exams], 3),
            "exam_to_terminal_ready": summary([e.span("created", "ready") for e in exams], 3),
            "step_overhead": summary(
                [e.step_s[k] - SIM_SECONDS[k] * sim_speed for e in exams for k in STEPS if k in e.step_s], 3
            ),
            "measured_to_terminal_free": summary([e.span("measured", "free") for e in exams], 3),
            "measured_to_medic_queue": summary([e.span("measured", "submitted") for e in exams], 3),
            "decision_to_phone": summary([e.span("signed", "decided_seen") for e in exams], 3),
        },
    }


# --------------------------------------------------------------------------
# Фазы
# --------------------------------------------------------------------------


async def phase_speed(stand: Stand, api: Api, people: list[dict[str, str]], medic: Medic, count: int) -> dict[str, Any]:
    exams = [await full_exam(stand, api, people[i % len(people)], medic) for i in range(count)]
    return exam_timings(exams, stand.sim_speed)


async def phase_shift(
    stand: Stand, api: Api, people: list[dict[str, str]], medic: Medic, count: int, failures: list[str]
) -> dict[str, Any]:
    assert stand.agent is not None and stand.server is not None
    agent_pid, starts = stand.agent.pid, stand.agent.starts
    marks = {"agent": size(stand.agent_log), "server": size(stand.server_log)}
    samples = [{"exam": 0, "agent": probe(agent_pid), "server": probe(stand.server.pid)}]
    tails: list[asyncio.Task[None]] = []
    exams: list[Exam] = []
    began = now()
    for i in range(count):
        exams.append(await full_exam(stand, api, people[i % len(people)], medic, tails))
        if (i + 1) % 20 == 0:
            samples.append({"exam": i + 1, "agent": probe(stand.agent.pid), "server": probe(stand.server.pid)})
            print(f"    {i + 1} осмотров, {now() - began:.0f} с", flush=True)
    wall = now() - began
    done = await asyncio.gather(*tails, return_exceptions=True)
    for problem in [d for d in done if isinstance(d, Exception)]:
        failures.append(f"смена: {problem}")
    # Очередь отправки терминала должна опустеть: всё видео и фото — на сервере.
    deadline = now() + 60
    while stand.spool_files() and now() < deadline:
        await asyncio.sleep(0.2)

    cycles = [e.span("scan", "free") or 0.0 for e in exams]
    states = [e.final["state"] if e.final else "нет итога" for e in exams]
    left = children(stand.agent.pid) if stand.agent.pid else []
    errors = {
        "agent": log_errors(stand.agent_log, marks["agent"]),
        "server": log_errors(stand.server_log, marks["server"]),
    }
    result = {
        **exam_timings(exams, stand.sim_speed),
        "wall_s": round(wall, 1),
        "completed": states.count("completed"),
        "people": len({id(p) for p in people[:count]}),
        "cycle_first_20_s": summary(cycles[:20]),
        "cycle_last_20_s": summary(cycles[-20:]),
        "agent_restarts": stand.agent.starts - starts,
        "agent_same_process": stand.agent.pid == agent_pid,
        "samples": samples,
        "spool_files_left": len(stand.spool_files()),
        "child_processes_left": left,
        "log_errors": {key: len(lines) for key, lines in errors.items()},
        "log_error_examples": {key: lines[:5] for key, lines in errors.items() if lines},
    }
    if result["completed"] != count:
        failures.append(f"смена: завершено {result['completed']} осмотров из {count}")
    if result["agent_restarts"]:
        failures.append(f"смена: программа терминала перезапускалась {result['agent_restarts']} раз")
    if result["spool_files_left"] or left:
        failures.append(f"смена: остались файлы в очереди ({result['spool_files_left']}) или процессы {left}")
    if any(errors.values()):
        failures.append("смена: ошибки в журналах")
    return result


async def restart_and_wait(stand: Stand, action: Callable[[], Any], old_url: str | None) -> dict[str, float]:
    """Сделать что-то с программой терминала и измерить, через сколько на экране снова QR."""
    assert stand.agent is not None
    starts = stand.agent.starts
    began = now()
    result = action()
    if asyncio.iscoroutine(result):
        await result
    deadline = now() + 180
    while stand.agent.starts == starts:
        if now() > deadline:
            raise StandError("программа терминала не была запущена заново")
        await asyncio.sleep(0.01)
    started = stand.agent.last("start")["t"]  # type: ignore[index]
    _, shown = await wait_qr(stand, other_than=old_url)
    ready = stand.agent.last("ready")
    return {
        "down_to_start_s": round(started - began, 2),
        "start_to_ready_s": round(ready["t"] - started, 2) if ready and ready["t"] >= started else -1.0,
        "to_qr_s": round(shown - began, 2),
    }


class KioskPage:
    """Страница экрана терминала, открытая в настоящем браузере (как на самом терминале)."""

    def __init__(self, stand: Stand) -> None:
        script = stand.work / "kiosk_watch.cjs"
        script.write_text(KIOSK_WATCH_JS, encoding="utf-8")
        self.seen: list[dict[str, Any]] = []
        self.proc = subprocess.Popen(  # noqa: S603
            ["node", str(script), stand.kiosk + "/"],  # noqa: S607
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        )
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            try:
                self.seen.append(json.loads(line))
            except ValueError:
                pass

    async def wait_qr(self, after_ms: float = 0.0, other_than: str = "", timeout: float = 60.0) -> dict[str, Any]:
        """Дождаться, когда на странице виден QR (после момента after_ms и не прежний)."""
        deadline = now() + timeout
        while True:
            for state in self.seen:
                if state["t"] >= after_ms and state["mode"] == "idle" and state["qr"] and state["url"] != other_than:
                    return state
            if now() > deadline or self.proc.poll() is not None:
                raise StandError("страница экрана в браузере не показала QR")
            await asyncio.sleep(0.02)

    def stop(self) -> None:
        self.proc.terminate()
        try:
            self.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.proc.kill()


async def phase_kiosk_page(stand: Stand) -> dict[str, Any]:
    """Экран терминала глазами браузера: после гибели программы страница сама возвращается к QR."""
    page = KioskPage(stand)
    try:
        shown = await page.wait_qr()
        runs = []
        for _ in range(3):
            killed_ms = time.time() * 1000
            await restart_and_wait(stand, kill_agent(stand), shown["url"])
            back = await page.wait_qr(after_ms=killed_ms, other_than=shown["url"])
            between = [s["mode"] for s in page.seen if killed_ms <= s["t"] < back["t"]]
            runs.append({"to_qr_s": round((back["t"] - killed_ms) / 1000, 2), "page_showed": between})
            shown = back
        return {"runs": runs, "to_qr_s": summary([r["to_qr_s"] for r in runs])}
    finally:
        page.stop()


def kill_agent(stand: Stand, sig: int = signal.SIGKILL) -> Callable[[], None]:
    def action() -> None:
        assert stand.agent is not None and stand.agent.pid is not None
        os.kill(stand.agent.pid, sig)

    return action


async def phase_recovery(
    stand: Stand, api: Api, people: list[dict[str, str]], medic: Medic, failures: list[str]
) -> dict[str, Any]:
    assert stand.agent is not None
    admin = await api.staff("admin", "admin12345")
    device = next(d for d in (await api.call("GET", "/api/admin/devices", admin))["items"] if d["serial"] == SERIAL)
    maintenance = f"/api/admin/devices/{device['id']}/maintenance"
    result: dict[str, Any] = {}

    async def task_done(task_id: int, timeout: float = 60) -> dict[str, Any]:
        deadline = now() + timeout
        while True:
            try:
                items = (await api.call("GET", maintenance, admin))["items"]
                found = next(item for item in items if item["id"] == task_id)
                if found["state"] != "queued":
                    return found
            except (httpx.HTTPError, StandError):
                pass
            if now() > deadline:
                raise StandError("терминал не ответил на просьбу администратора")
            await asyncio.sleep(0.05)

    # 1. Программа терминала убита в простое (kill -9): сбой питания процесса, ошибка, нехватка памяти.
    print("  программа терминала убита в простое", flush=True)
    runs = []
    for _ in range(5):
        url, _ = await wait_qr(stand)
        runs.append(await restart_and_wait(stand, kill_agent(stand), url))
    result["kill_idle"] = {"runs": runs, "to_qr_s": summary([r["to_qr_s"] for r in runs])}
    if shutil.which("node"):
        print("  то же — на настоящей странице экрана в браузере", flush=True)
        try:
            result["kiosk_page"] = await phase_kiosk_page(stand)
        except StandError as exc:
            failures.append(f"страница экрана: {exc}")

    # 2. Убита посреди измерения давления: осмотр закрывается, человек проходит его заново.
    print("  программа терминала убита посреди измерения", flush=True)
    runs = []
    for i in range(3):
        person = people[i]
        exam = Exam()
        await begin_exam(stand, api, person, exam)
        await do_step(api, person, exam, 0, "alcohol")
        await api.call("POST", f"/api/driver/exams/{exam.id}/steps/blood_pressure/start", person)
        await asyncio.sleep(2.0)  # манжета накачивается
        timing = await restart_and_wait(stand, kill_agent(stand), exam.url)
        # Запись с камеры не должна пережить программу, а недописанное видео — остаться на диске.
        left = {"recorders_left": stray_recorders(stand.spool), "work_files_left": len(stand.spool_files())}
        view = await wait_view(api, person, exam.id, lambda v: v["state"] != "in_progress", "осмотр закрыт")
        again = await full_exam(stand, api, person, medic)
        ok = view["state"] == "cancelled" and view["cancel_reason"] == "device_restarted"
        ok = ok and again.final is not None and again.final["state"] == "completed"
        ok = ok and not left["recorders_left"] and not left["work_files_left"]
        runs.append(
            {
                **timing,
                **left,
                "old_exam": f"{view['state']} / {view['cancel_reason']}",
                "new_exam": again.final,
                "ok": ok,
            }
        )
        if not ok:
            failures.append(f"сбой посреди измерения: {runs[-1]}")
    result["kill_mid_exam"] = {"runs": runs, "to_qr_s": summary([r["to_qr_s"] for r in runs])}

    # 3. Удалённо: отчёт о состоянии и перезапуск программы по просьбе администратора.
    print("  удалённое обслуживание", flush=True)
    began = now()
    task = await api.call("POST", maintenance, admin, json={"action": "diagnostics"})
    report = await task_done(task["id"])
    result["remote_diagnostics"] = {
        "state": report["state"],
        "seconds": round(now() - began, 2),
        "sections": sorted((report.get("report") or {}).keys()),
    }
    if report["state"] != "done":
        failures.append(f"отчёт о состоянии: {report['state']} {report['detail']}")
    runs = []
    for _ in range(3):
        url, _ = await wait_qr(stand)
        starts = stand.agent.starts
        holder: dict[str, Any] = {}

        async def ask(holder: dict[str, Any] = holder) -> None:
            holder["task"] = await api.call("POST", maintenance, admin, json={"action": "restart_agent"})

        timing = await restart_and_wait(stand, ask, url)
        done = await task_done(holder["task"]["id"])
        await asyncio.sleep(6.0)  # запущенная заново программа не должна выполнить ту же просьбу ещё раз
        extra = stand.agent.starts - starts - 1
        runs.append({**timing, "state": done["state"], "detail": done["detail"], "extra_restarts": extra})
        if done["state"] != "done" or extra:
            failures.append(f"удалённый перезапуск: {runs[-1]}")
    result["remote_restart"] = {"runs": runs, "to_qr_s": summary([r["to_qr_s"] for r in runs])}

    # 4. Программа зависла (остановлена сигналом SIGSTOP): не падает, но и не работает.
    print(f"  программа терминала зависла (ждём сторожа, до {stand.unit['WatchdogSec']:.0f} с)", flush=True)
    url, _ = await wait_qr(stand)
    timing = await restart_and_wait(stand, kill_agent(stand, signal.SIGSTOP), url)
    watchdog = stand.agent.last("watchdog")
    result["freeze"] = {**timing, "watchdog_fired": watchdog is not None, "silent_s": (watchdog or {}).get("silent_s")}
    if watchdog is None:
        failures.append("зависание: сторож не сработал")

    # 5. Сервер упал посреди измерения. Терминал держит результат и досылает, когда сервер вернулся.
    print("  сервер упал посреди измерения", flush=True)
    person = people[3]
    exam = Exam()
    await begin_exam(stand, api, person, exam)
    await do_step(api, person, exam, 0, "alcohol")
    await api.call("POST", f"/api/driver/exams/{exam.id}/steps/blood_pressure/start", person)
    await asyncio.sleep(1.0)
    stand.kill_server()
    down_at = now()
    await asyncio.sleep(SIM_SECONDS["blood_pressure"] * stand.sim_speed + 4.0)  # прибор домерил, связи нет
    shown = await screen(stand)
    text = ((shown or {}).get("exam") or {}).get("text", "")
    boot = stand.start_server()
    up_at = now()
    view = await wait_view(api, person, exam.id, lambda v: v["steps"][1]["status"] == "done", "результат дошёл")
    arrived = now()
    await do_step(api, person, exam, 2, "temperature")
    exam.marks["measured"] = now()
    await after_care(api, person, exam, medic)
    ok = exam.final is not None and exam.final["state"] == "completed" and "Нет связи" in text
    result["server_crash"] = {
        "server_down_s": round(up_at - down_at, 1),
        "server_boot_s": round(boot, 2),
        "screen_text_while_down": text,
        "result_delivered_after_s": round(arrived - up_at, 2),
        "pressure": view["steps"][1].get("result"),
        "exam": exam.final,
        "ok": ok,
    }
    if not ok:
        failures.append(f"падение сервера: {result['server_crash']}")
    await wait_qr(stand)
    return result


def verify(stand: Stand) -> dict[str, Any]:
    done = stand.cli("verify", "--deep", "--json")
    try:
        report = json.loads(done.stdout)
    except ValueError:
        report = {"ok": False, "error": (done.stdout + done.stderr)[-500:]}
    report["exit_code"] = done.returncode
    return report


def reset_database(url: str) -> None:
    """Очистить базу стенда. Только для баз, в имени которых есть test или stand."""
    name = url.rsplit("/", 1)[-1].split("?")[0]
    if "test" not in name and "stand" not in name:
        raise StandError(f"базу «{name}» очищать не буду: в имени нет test или stand")
    code = (
        "import asyncio, sys\n"
        "from sqlalchemy.ext.asyncio import create_async_engine\n"
        "from medosmotr_server.models import Base\n"
        "async def main():\n"
        "    engine = create_async_engine(sys.argv[1])\n"
        "    async with engine.begin() as conn:\n"
        "        await conn.run_sync(Base.metadata.drop_all)\n"
        "    await engine.dispose()\n"
        "asyncio.run(main())\n"
    )
    subprocess.run([sys.executable, "-c", code, url], check=True)  # noqa: S603


async def make_people(api: Api, count: int) -> list[dict[str, str]]:
    """Завести работников стенда (вымышленных) и войти за каждого, как с телефона."""
    admin = await api.staff("admin", "admin12345")
    org = (await api.call("GET", "/api/admin/organizations", admin))["items"][0]["id"]
    people = []
    for i in range(count):
        phone = f"+7902555{i:04d}"
        await api.call(
            "POST",
            "/api/admin/employees",
            admin,
            json={"org_id": org, "full_name": f"Стендовый Работник {i + 1:03d}", "phone": phone},
        )
        people.append(await api.driver(phone))
    return people


async def run(args: argparse.Namespace, stand: Stand, report: dict[str, Any], failures: list[str]) -> None:
    api = Api(stand.url)
    medic = Medic(api)
    try:
        people = await make_people(api, max(args.shift, 8))
        medic.start()
        await wait_qr(stand)

        print(f"A. Скорость: {args.speed_exams} осмотров с мгновенными приборами", flush=True)
        report["speed"] = await phase_speed(stand, api, people, medic, args.speed_exams)
        print(f"   на осмотр уходит {report['speed']['software_s']['median']} с работы самой системы", flush=True)

        print(f"B. Смена: {args.shift} осмотров подряд на одном терминале", flush=True)
        report["shift"] = await phase_shift(stand, api, people, medic, args.shift, failures)
        report["shift"]["verify"] = verify(stand)
        if not report["shift"]["verify"].get("ok"):
            failures.append("смена: сверка базы нашла расхождения")

        print("C. Сбои", flush=True)
        # Дальше приборы работают с обычной скоростью эмулятора. Смена настройки — это
        # перезапуск программы: заодно ещё один замер восстановления.
        url, _ = await wait_qr(stand)
        stand.write_config(1.0)
        await restart_and_wait(stand, kill_agent(stand), url)
        real = await full_exam(stand, api, people[4], medic)
        report["speed"]["real_time"] = exam_timings([real], 1.0)
        report["recovery"] = await phase_recovery(stand, api, people, medic, failures)

        print("D. Итоговая сверка", flush=True)
        report["verify"] = verify(stand)
        if not report["verify"].get("ok"):
            failures.append("итоговая сверка базы нашла расхождения")
    finally:
        await medic.stop()
        await api.http.aclose()


def describe(report: dict[str, Any]) -> str:
    """Короткий итог для человека."""
    lines = []
    speed, shift, rec = report.get("speed"), report.get("shift"), report.get("recovery")
    if speed:
        lines.append(
            f"Скорость: сама система забирает {speed['software_s']['median']} с на осмотр "
            f"(95% — до {speed['software_s']['p95']} с); "
            f"терминал свободен через {speed['parts_s']['measured_to_terminal_free']['median']} с после последнего измерения"
        )
    if shift:
        first, last = shift["cycle_first_20_s"]["median"], shift["cycle_last_20_s"]["median"]
        agent = [s["agent"].get("rss_mb") for s in shift["samples"]]
        lines.append(
            f"Смена: {shift['completed']} из {shift['exams']} осмотров завершено за {shift['wall_s']} с; "
            f"цикл в начале {first} с, в конце {last} с; память программы терминала {agent[0]} → {agent[-1]} МБ; "
            f"перезапусков {shift['agent_restarts']}, ошибок в журналах "
            f"{sum(shift['log_errors'].values())}, сверка: {'сходится' if shift['verify'].get('ok') else 'РАСХОЖДЕНИЯ'}"
        )
    if rec:
        lines.append(
            f"Сбои: QR снова на экране через {rec['kill_idle']['to_qr_s']['median']} с после гибели программы, "
            f"через {rec['kill_mid_exam']['to_qr_s']['median']} с — если она погибла посреди измерения, "
            f"через {rec['freeze']['to_qr_s']} с — если зависла; "
            f"удалённый перезапуск — {rec['remote_restart']['to_qr_s']['median']} с; "
            f"после падения сервера результат дошёл через {rec['server_crash']['result_delivered_after_s']} с"
        )
    if report.get("verify"):
        checked = report["verify"].get("checked", {})
        lines.append(
            f"Сверка: осмотров {checked.get('exams')}, измерений {checked.get('measurements')}, "
            f"файлов {checked.get('files')} — расхождений {len(report['verify'].get('problems', []))}"
        )
    return "\n".join(lines)


def cpu_name() -> str:
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or platform.machine()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=None, help="куда записать отчёт (JSON)")
    parser.add_argument("--shift", type=int, default=200, help="сколько осмотров в «смене»")
    parser.add_argument("--speed-exams", type=int, default=20, help="сколько осмотров в замере скорости")
    parser.add_argument("--database-url", default=os.environ.get("MEDOSMOTR_TEST_DATABASE_URL"))
    parser.add_argument("--reset", action="store_true", help="очистить базу перед прогоном (только test/stand)")
    parser.add_argument("--keep", action="store_true", help="не удалять рабочую папку")
    args = parser.parse_args()
    if shutil.which("ffmpeg") is None:
        print("Нужен ffmpeg: терминал записывает видео осмотра", file=sys.stderr)
        return 2

    work = Path(tempfile.mkdtemp(prefix="medosmotr-stand-"))
    stand = Stand(work, args.database_url)
    if args.database_url and args.reset:
        reset_database(args.database_url)
    failures: list[str] = []
    report: dict[str, Any] = {
        "meta": {
            "date": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "database": stand.database_url.split(":", 1)[0].split("+")[0],
            "cpu": cpu_name(),
            "cores": os.cpu_count(),
            "python": platform.python_version(),
            "unit": stand.unit,
            "note": "Программа терминала работает под эмуляцией systemd по файлу службы; приборы — эмуляторы.",
        }
    }
    began = now()
    try:
        seeded = stand.cli("seed-demo", "--device-serial", SERIAL, "--device-key", KEY)
        if seeded.returncode:
            raise StandError("не удалось подготовить базу: " + seeded.stderr[-400:])
        stand.start_server()
        stand.write_config(0.02)
        stand.start_agent()
        asyncio.run(run(args, stand, report, failures))
    except (StandError, httpx.HTTPError, KeyError) as exc:
        failures.append(f"прогон прерван: {exc!r}")
    finally:
        stand.stop()
    report["meta"]["wall_s"] = round(now() - began, 1)
    report["failures"] = failures
    report["ok"] = not failures
    if args.out:
        args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print()
    print(describe(report))
    if failures:
        print("\nНЕ ПРОШЛО:")
        for failure in failures:
            print("  -", failure)
        print(f"журналы: {work}")
    elif not args.keep:
        shutil.rmtree(work, ignore_errors=True)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
