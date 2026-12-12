"""Агент терминала: связь с сервером и проведение осмотра.

Фоновые циклы:
  * heartbeat — раз в 15 секунд сообщает серверу «я жив», состояние приборов,
    условия в помещении, целость корпуса и программы, собственное самочувствие
    (диск, очередь отправки) и получает свежий код для QR;
  * commands — долгим запросом ждёт команды (начать осмотр, выполнить
    измерение, завершить, отменить, обслуживание);
  * spool — досылает видео и фото, если связь пропадала;
  * alive — следит, что первые два цикла крутятся, и сообщает об этом systemd.
    Если цикл завис, программа завершается сама и её запускают заново; если
    зависла вся программа, это замечает systemd (см. sdnotify.py).

Одновременно идёт не больше одного осмотра. После перезапуска программа ничего
не помнит о прерванном осмотре: сервер отменяет его, человек сканирует QR заново.
Так терминал всегда возвращается в одно и то же исходное состояние.
"""

from __future__ import annotations

import asyncio
import logging
import shutil
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from . import __version__, maintenance, sdnotify, selfcheck
from .api import ApiError, ServerApi
from .config import Config
from .hal.base import Camera, Environment, Instrument, MeasureError
from .kiosk import Screen, qr_svg
from .maintenance import RestartRequested
from .spool import Spool

log = logging.getLogger("medosmotr.agent")

KIND_TITLES = {
    "pre_trip": "Предрейсовый осмотр",
    "post_trip": "Послерейсовый осмотр",
    "pre_shift": "Предсменный осмотр",
    "post_shift": "Послесменный осмотр",
}
STEP_TITLES = {
    "alcohol": "Алкотест",
    "blood_pressure": "Давление и пульс",
    "temperature": "Температура",
}
CANCEL_MESSAGES = {
    "by_employee": "Осмотр отменён",
    "idle_timeout": "Время осмотра истекло",
    "measurement_failed": "Измерение не удалось. Обратитесь к ответственному",
    "superseded": "Осмотр начат заново",
    "device_restarted": "Осмотр прерван",
}
SCREEN_STATUS = {
    "starting": "запускается",
    "idle": "QR на экране, ждёт человека",
    "exam": "идёт осмотр",
    "blocked": "не принимает осмотры",
    "offline": "нет связи с сервером",
}

# Проверять приборы чаще незачем: это обмен по USB/Bluetooth.
INSTRUMENT_CHECK_EVERY_S = 60.0
# Прибор, который не ответил на проверку за это время, считается неисправным:
# зависший драйвер не должен останавливать выход терминала на связь.
DEVICE_CHECK_TIMEOUT_S = 15.0


@dataclass
class ExamRun:
    exam_id: str
    kind: str
    employee_name: str
    steps: list[str]
    workdir: Path
    recording: bool = False
    photos: int = 0
    step_task: asyncio.Task[None] | None = None
    step_key: tuple[str, int | None] | None = None  # какое измерение и какая его попытка сейчас идёт
    reporting: bool = False  # прибор уже отработал, идёт только отправка итога на сервер
    statuses: dict[str, str] = field(default_factory=dict)
    last_activity: float = field(default_factory=time.monotonic)

    def touch(self) -> None:
        self.last_activity = time.monotonic()


class Agent:
    def __init__(
        self,
        cfg: Config,
        api: ServerApi,
        instruments: dict[str, Instrument],
        camera: Camera,
        screen: Screen,
        spool: Spool,
        environment: Environment | None = None,
    ) -> None:
        self.cfg = cfg
        self.api = api
        self.instruments = instruments
        self.camera = camera
        self.environment = environment
        self.sw_checksum = selfcheck.software_checksum()
        self._clock_synced: bool | None = None
        self._clock_checked_at = 0.0
        self.screen = screen
        self.spool = spool
        self.exam: ExamRun | None = None
        self._cursor: int | None = None
        self._beat_now = asyncio.Event()
        self._have_qr = False
        self._status_cache: list[dict[str, Any]] = []
        self._status_at = 0.0
        self._background: set[asyncio.Task[Any]] = set()
        maintenance.install_log_tail()
        self.helper = maintenance.Helper(cfg.maint_dir)
        self.done_tasks = maintenance.DoneTasks(cfg.spool_dir / "maintenance-done.json")
        # Когда каждый рабочий цикл последний раз сделал шаг (см. _alive_loop).
        self._alive: dict[str, float] = {}
        self._link_ok_at: float | None = None
        self._link_failures = 0
        # Сервер считает, что на терминале идёт осмотр, а терминал о нём не знает (см. _apply).
        self._lost_exam = False

    # ------------------------------------------------------------------ запуск

    async def run(self) -> None:
        """Работать, пока не остановят. RestartRequested — программу нужно запустить заново."""
        # Рабочие файлы осмотра, прерванного прошлым запуском (недописанное видео, кадры), больше
        # никому не нужны: тот осмотр сервер отменит. Готовые к отправке файлы лежат не здесь.
        shutil.rmtree(self.cfg.spool_dir / "work", ignore_errors=True)
        sdnotify.notify("READY=1", wait=2.0)
        self._tick("heartbeat")
        self._tick("commands")
        # Первый heartbeat — до команд: если терминал перезагрузился посреди осмотра,
        # сервер сначала закроет тот осмотр, и старая команда «начать» уже не сработает.
        await self._beat()
        tasks = [
            asyncio.create_task(self._heartbeat_loop(), name="heartbeat"),
            asyncio.create_task(self._command_loop(), name="commands"),
            asyncio.create_task(self.spool.run(), name="spool"),
            asyncio.create_task(self._watchdog_loop(), name="watchdog"),
            asyncio.create_task(self._alive_loop(), name="alive"),
        ]
        try:
            await asyncio.gather(*tasks)
        finally:
            sdnotify.notify("STOPPING=1", wait=1.0)
            if self.exam is not None and self.exam.step_task is not None:
                self.exam.step_task.cancel()
            for task in [*tasks, *self._background]:
                task.cancel()
            try:
                # Зависшая задача не должна помешать программе выйти и быть запущенной заново.
                await asyncio.wait_for(asyncio.gather(*tasks, *self._background, return_exceptions=True), timeout=10.0)
            except asyncio.TimeoutError:
                log.error("фоновые задачи не остановились за 10 с — выхожу без них")
            await self.camera.stop()

    # -------------------------------------------------------- самоконтроль работы

    def _tick(self, loop: str) -> None:
        self._alive[loop] = time.monotonic()

    def stalled(self) -> tuple[str, float] | None:
        """Какой рабочий цикл не делал шага дольше допустимого (и сколько секунд)."""
        now = time.monotonic()
        for name, at in self._alive.items():
            if now - at > self.cfg.stall_after_s:
                return name, now - at
        return None

    async def _alive_loop(self) -> None:
        """Сообщать systemd «я жива» — только пока оба рабочих цикла действительно крутятся.

        Каждый шаг цикла ограничен по времени (сетевой запрос — минутой, проверка прибора —
        15 секундами), поэтому тишина дольше stall_after_s означает зависание. Лечится оно
        одинаково: программа завершается, systemd через секунду запускает её заново.
        """
        interval = min(sdnotify.watchdog_interval(), max(0.1, self.cfg.stall_after_s / 4))
        while True:
            found = self.stalled()
            if found is not None:
                log.error("цикл «%s» не отвечает %d с — программа перезапускается", found[0], found[1])
                raise RestartRequested(f"цикл {found[0]} завис")
            sdnotify.notify("WATCHDOG=1\nSTATUS=" + SCREEN_STATUS.get(str(self.screen.get("mode")), ""))
            await asyncio.sleep(interval)

    def _spawn(self, coro: Any) -> None:
        task = asyncio.create_task(coro)
        self._background.add(task)
        task.add_done_callback(self._background.discard)

    # --------------------------------------------------------------- heartbeat

    async def _instrument_status(self) -> list[dict[str, Any]]:
        fresh = time.monotonic() - self._status_at < INSTRUMENT_CHECK_EVERY_S
        # Во время осмотра приборы не трогаем: проверка может помешать измерению.
        if self._status_cache and (fresh or self.exam is not None):
            return self._status_cache
        status = []
        sensors = [self.environment] if self.environment is not None and self.environment.driver != "none" else []
        for device in [*self.instruments.values(), self.camera, *sensors]:
            try:
                ok, detail = await asyncio.wait_for(device.check(), timeout=DEVICE_CHECK_TIMEOUT_S)
            except asyncio.TimeoutError:
                log.error("прибор %s не ответил на проверку", device.describe().get("kind"))
                ok, detail = False, "прибор не отвечает"
            except Exception as exc:  # noqa: BLE001 — драйвер не должен ронять агент
                log.exception("проверка прибора %s", device.describe().get("kind"))
                ok, detail = False, str(exc)
            status.append({**device.describe(), "ok": ok, "detail": detail[:300]})
            self._tick("heartbeat")
        self._status_cache, self._status_at = status, time.monotonic()
        return status

    async def _conditions(self) -> dict[str, Any]:
        """Условия, в которых работает терминал: воздух, свет, корпус, часы."""
        found: dict[str, Any] = {}
        if self.environment is not None:
            try:
                found.update(await asyncio.wait_for(self.environment.read(), timeout=DEVICE_CHECK_TIMEOUT_S))
            except asyncio.TimeoutError:
                log.error("датчики помещения не ответили")
            except Exception:  # noqa: BLE001 — датчик помещения не должен ронять агент
                log.exception("датчики помещения")
        if time.monotonic() - self._clock_checked_at > INSTRUMENT_CHECK_EVERY_S or self._clock_checked_at == 0.0:
            self._clock_synced = await selfcheck.clock_synced()
            self._clock_checked_at = time.monotonic()
        if self._clock_synced is not None:
            found["clock_synced"] = self._clock_synced
        return found

    async def _beat(self) -> bool:
        body = {
            "sw_version": __version__,
            "sw_checksum": self.sw_checksum,
            "model": self.cfg.model,
            "instruments": await self._instrument_status(),
            "conditions": await self._conditions(),
            "health": maintenance.health(self.cfg.spool_dir, self.helper.remote_active()),
            "device_time": datetime.now(timezone.utc).isoformat(),
            "current_exam_id": self.exam.exam_id if self.exam else None,
            "need_pairing": self.exam is None and not self._have_qr,
        }
        self._tick("heartbeat")
        try:
            reply = await self.api.heartbeat(body)
        except ApiError as exc:
            self._link_failures += 1
            log.error("сервер отклонил heartbeat: %s", exc)
            if exc.status == 401:
                self._hide_qr("blocked", "Терминал не зарегистрирован на сервере: проверьте номер и ключ")
            else:
                self._hide_qr("offline", "Сервер временно недоступен")
            return False
        except httpx.HTTPError as exc:
            self._link_failures += 1
            log.warning("нет связи с сервером: %s", exc)
            self._hide_qr("offline", "Нет связи с сервером")
            return False
        self._link_ok_at, self._link_failures = time.monotonic(), 0
        self._apply(reply)
        return True

    def _hide_qr(self, mode: str, message: str) -> None:
        self._have_qr = False
        if self.exam is None:
            self.screen.update(mode=mode, message=message, pairing_url=None, qr_svg=None)

    def _apply(self, reply: dict[str, Any]) -> None:
        # Программа перезапустилась посреди осмотра: сервер закроет его через несколько секунд
        # (не сразу — вдруг сообщение просто запоздало). Чтобы человек не ждал QR лишнего,
        # до тех пор выходим на связь чаще обычного.
        self._lost_exam = bool(reply.get("busy")) and self.exam is None
        if self.exam is not None:
            return
        blocked = reply.get("blocked")
        if blocked:
            self._hide_qr("blocked", blocked.get("message", "Терминал не готов"))
            return
        pairing = reply.get("pairing") or {}
        if pairing.get("token"):
            self._have_qr = True
            self.screen.update(
                mode="idle", message="", pairing_url=pairing["url"], qr_svg=qr_svg(pairing["url"]), exam=None
            )
        elif pairing.get("keep") and self._have_qr:
            if self.screen.get("mode") != "idle":
                self.screen.update(mode="idle", message="")
        elif not reply.get("busy"):
            # Сервер считает, что код у нас есть, а его нет — попросим новый сразу.
            self._have_qr = False
            self._beat_now.set()

    async def _heartbeat_loop(self) -> None:
        failures = 0
        while True:
            self._tick("heartbeat")
            delay = self.cfg.heartbeat_s if failures == 0 else min(3.0 * failures, 30.0)
            if self._lost_exam:
                delay = min(delay, 2.0)
            try:
                await asyncio.wait_for(self._beat_now.wait(), timeout=delay)
            except asyncio.TimeoutError:
                pass
            self._beat_now.clear()
            failures = 0 if await self._beat() else failures + 1

    # ----------------------------------------------------------------- команды

    async def _command_loop(self) -> None:
        while True:
            self._tick("commands")
            try:
                commands = await self.api.commands(self._cursor, wait=25.0)
            except (httpx.HTTPError, ApiError) as exc:
                log.warning("не удалось получить команды: %s", exc)
                await asyncio.sleep(3.0)
                continue
            for command in commands:
                self._cursor = command["id"]
                self._tick("commands")
                try:
                    await self._dispatch(command)
                except RestartRequested:
                    raise
                except Exception:  # noqa: BLE001 — одна плохая команда не должна остановить терминал
                    log.exception("сбой при выполнении команды %s", command.get("type"))

    async def _dispatch(self, command: dict[str, Any]) -> None:
        kind = command["type"]
        exam_id = command.get("exam_id") or ""
        payload = command.get("payload") or {}
        log.info("команда %s (осмотр %s)", kind, exam_id[:8])
        if kind == "start_exam":
            await self._start_exam(exam_id, payload)
        elif kind == "run_step":
            self._run_step(exam_id, payload)
        elif kind == "finish_exam":
            await self._finish_exam(exam_id)
        elif kind == "pause_exam":
            await self._pause_exam(exam_id)
        elif kind == "cancel_exam":
            if self.exam is not None and self.exam.exam_id == exam_id:
                await self._abort(CANCEL_MESSAGES.get(payload.get("reason", ""), "Осмотр отменён"))
        elif kind == "show_result":
            admitted = payload.get("result") == "admitted"
            self.screen.toast("Решение медработника: допущен" if admitted else "Решение медработника: не допущен",
                              "ok" if admitted else "bad")  # fmt: skip
        elif kind == "maintenance":
            await self._maintenance(payload)
        else:
            log.warning("неизвестная команда %s", kind)

    # ------------------------------------------------------------------ осмотр

    def _show_exam(self, run: ExamRun, **current: Any) -> None:
        self.screen.update(
            mode="exam",
            message="",
            pairing_url=None,
            qr_svg=None,
            exam={
                "employee_name": run.employee_name,
                "kind_title": KIND_TITLES.get(run.kind, "Медицинский осмотр"),
                "steps": [
                    {"kind": s, "title": STEP_TITLES.get(s, s), "status": run.statuses.get(s, "pending")}
                    for s in run.steps
                ],
                "step": current.get("step"),
                "step_title": STEP_TITLES.get(current.get("step") or "", ""),
                "text": current.get("text", "Следуйте подсказкам на экране телефона"),
                "percent": current.get("percent"),
            },
        )

    async def _start_exam(self, exam_id: str, payload: dict[str, Any]) -> None:
        if self.exam is not None:
            if self.exam.exam_id != exam_id:
                log.warning("получена команда начать осмотр %s, но идёт %s", exam_id, self.exam.exam_id)
            return
        run = ExamRun(
            exam_id=exam_id,
            kind=str(payload.get("kind", "")),
            employee_name=str(payload.get("employee_name", "")),
            steps=[str(s) for s in payload.get("steps", [])],
            workdir=self.cfg.spool_dir / "work" / exam_id,
        )
        self.exam = run
        self._have_qr = False
        self._show_exam(run)
        try:
            await self.camera.start(run.workdir)
            run.recording = True
        except Exception:  # noqa: BLE001 — без камеры осмотр дойдёт до медика с пометкой «нет видео»
            log.exception("камера не запустилась")
        try:
            await self._post(run, "started", retries=3)
        except (ApiError, httpx.HTTPError) as exc:
            log.warning("осмотр %s начать не удалось: %s", exam_id, exc)
            await self._abort("Осмотр отменён")
            return
        self._spawn(self._send_snapshot(run, delay=1.5))
        self._beat_now.set()

    async def _send_snapshot(self, run: ExamRun, delay: float = 0.0) -> None:
        """Кадр для сверки личности. Снимается несколько раз за осмотр — на случай, если человек отвернулся."""
        await asyncio.sleep(delay)
        if self.exam is not run or not run.recording:
            return
        try:
            jpeg = await self.camera.snapshot()
        except Exception:  # noqa: BLE001
            log.exception("не удалось снять кадр")
            return
        if not jpeg or self.exam is not run:
            return
        path = run.workdir / f"photo-{time.time_ns()}.jpg"
        path.write_bytes(jpeg)
        self.spool.add(run.exam_id, "photo", "image/jpeg", path)
        run.photos += 1

    async def _post(self, run: ExamRun, suffix: str, body: dict[str, Any] | None = None, retries: int = 1) -> None:
        """Отправить событие осмотра. Сетевые сбои повторяем, отказ сервера по существу — нет."""
        for attempt in range(retries):
            self._tick("commands")  # вызывается из цикла команд: каждая попытка — его шаг
            try:
                await self.api.exam_post(run.exam_id, suffix, body)
                return
            except ApiError as exc:
                if exc.final or attempt == retries - 1:
                    raise
            except httpx.HTTPError:
                if attempt == retries - 1:
                    raise
            await asyncio.sleep(min(2.0 * (attempt + 1), 10.0))

    def _run_step(self, exam_id: str, payload: dict[str, Any]) -> None:
        run = self.exam
        if run is None or run.exam_id != exam_id:
            return
        kind = str(payload.get("kind", ""))
        attempt = payload.get("attempt") if isinstance(payload.get("attempt"), int) else None
        if run.step_task is not None and not run.step_task.done():
            if run.step_key == (kind, attempt):
                log.warning("измерение уже идёт, повторная команда пропущена")
                return
            # Сервер запускает новое измерение, только когда прежнее для него закончено. Значит,
            # итог прежнего он уже получил (ответ мог потеряться по дороге) либо счёл его
            # несостоявшимся: досылать больше нечего, держаться за старую попытку нельзя.
            log.info("сервер перешёл к %s, прежнее измерение %s закрыто", kind, run.step_key)
            run.step_task.cancel()
        run.touch()
        run.step_key = (kind, attempt)
        run.reporting = False
        run.step_task = asyncio.create_task(self._step(run, kind, attempt))

    async def _step(self, run: ExamRun, kind: str, attempt: int | None = None) -> None:
        """Одно измерение. attempt — номер попытки от сервера: с ним повторная отправка результата безопасна."""
        mark = {} if attempt is None else {"attempt": attempt}
        instrument = self.instruments.get(kind)
        run.statuses[kind] = "running"
        self._show_exam(run, step=kind, text="Приготовьтесь", percent=0)

        async def progress(stage: str, message: str, percent: int | None) -> None:
            run.touch()
            self._show_exam(run, step=kind, text=message, percent=percent)
            try:
                await self.api.exam_post(
                    run.exam_id, f"steps/{kind}/progress", {"stage": stage, "message": message, "percent": percent}
                )
            except (ApiError, httpx.HTTPError):
                pass  # подсказка на телефоне не обновится — измерению это не мешает

        self._spawn(self._send_snapshot(run, delay=1.0))
        try:
            if instrument is None:
                raise MeasureError("no_instrument", "Прибор не подключён. Сообщите ответственному")
            # Драйвер обязан уложиться сам, но зависший прибор не должен держать человека
            # у терминала вечно: по истечении срока измерение считается неудачным.
            data = await asyncio.wait_for(instrument.measure(progress), timeout=self.cfg.measure_timeout_s)
        except MeasureError as exc:
            run.statuses[kind] = "failed"
            self._show_exam(run, step=kind, text=exc.message)
            await self._report(run, f"steps/{kind}/failed", {"code": exc.code, "message": exc.message, **mark})
            return
        except asyncio.TimeoutError:
            log.error("прибор %s не уложился в %d с", kind, self.cfg.measure_timeout_s)
            run.statuses[kind] = "failed"
            message = "Прибор не ответил вовремя. Повторите измерение"
            self._show_exam(run, step=kind, text=message)
            await self._report(run, f"steps/{kind}/failed", {"code": "timeout", "message": message, **mark})
            return
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 — сбой драйвера превращаем в понятный человеку отказ
            log.exception("сбой прибора %s", kind)
            run.statuses[kind] = "failed"
            self._show_exam(run, step=kind, text="Сбой прибора. Повторите измерение")
            await self._report(
                run,
                f"steps/{kind}/failed",
                {"code": "internal", "message": "Сбой прибора. Повторите измерение", **mark},
            )
            return
        run.statuses[kind] = "done"
        run.touch()
        self._show_exam(run, text="Готово. Продолжайте на телефоне")
        await self._report(
            run,
            f"steps/{kind}/measurement",
            {
                "data": data,
                "instrument": {**instrument.describe(), "ok": True},
                "taken_at": datetime.now(timezone.utc).isoformat(),
                **mark,
            },
        )

    async def _report(self, run: ExamRun, suffix: str, body: dict[str, Any]) -> None:
        """Отправить итог измерения и не отступать, пока сервер его не примет или осмотр не закроется.

        Результат уже получен от прибора, и потерять его из-за обрыва связи нельзя: отправка
        повторяется, пока этот осмотр остаётся на терминале. Повтор безопасен — сервер узнаёт
        его по номеру попытки. Отказ сервера по существу (осмотр отменён) повторять незачем.
        """
        failures = 0
        run.reporting = True
        while self.exam is run:
            try:
                await self.api.exam_post(run.exam_id, suffix, body)
            except ApiError as exc:
                if exc.final:
                    log.warning("сервер не принял результат (%s): %s", suffix, exc)
                    return
                problem: Exception = exc
            except httpx.HTTPError as exc:
                problem = exc
            else:
                if failures:
                    log.info("результат (%s) отправлен после %d неудачных попыток", suffix, failures)
                    self._show_exam(run, text="Связь восстановлена. Продолжайте на телефоне")
                return
            failures += 1
            if failures == 1 or failures % 10 == 0:
                log.warning("результат (%s) не отправлен, повторяю (попытка %d): %s", suffix, failures, problem)
            self._show_exam(run, text="Нет связи с сервером. Результат сохранён и будет отправлен — подождите")
            await asyncio.sleep(min(2.0 * failures, 10.0))

    async def _finish_exam(self, exam_id: str) -> None:
        run = self.exam
        if run is None or run.exam_id != exam_id:
            return
        if run.step_task is not None:
            if run.reporting:
                # Сервер завершает осмотр, только получив все измерения: досылать уже нечего.
                run.step_task.cancel()
            await asyncio.gather(run.step_task, return_exceptions=True)
        if run.photos == 0:
            await self._send_snapshot(run)  # без фото осмотр не уходит: медработнику нужно сверить личность
        video: Path | None = None
        try:
            video = await self.camera.stop()
        except Exception:  # noqa: BLE001
            log.exception("не удалось остановить запись")
        if video is not None:
            self.spool.add(exam_id, "video", "video/mp4", video)
        try:
            await self._post(run, "finished", {"video_ok": video is not None}, retries=3)
        except (ApiError, httpx.HTTPError) as exc:
            log.warning("не удалось сообщить о завершении: %s", exc)
        self._release(run)
        self.screen.toast("Осмотр передан медработнику. Решение придёт на ваш телефон", "info", 12)

    async def _pause_exam(self, exam_id: str) -> None:
        """Перерыв перед повторным измерением давления: дослать снятый отрезок и освободить терминал.

        Сервер уже перевёл осмотр в паузу; о завершении не сообщаем — человек вернётся по QR, и
        запись продолжится новым отрезком. Эти отрезки медработник видит как одно видео осмотра."""
        run = self.exam
        if run is None or run.exam_id != exam_id:
            return
        if run.step_task is not None:
            if run.reporting:
                run.step_task.cancel()  # пауза объявлена по уже принятому измерению
            await asyncio.gather(run.step_task, return_exceptions=True)
        video: Path | None = None
        try:
            video = await self.camera.stop()
        except Exception:  # noqa: BLE001
            log.exception("не удалось остановить запись")
        if video is not None:
            self.spool.add(exam_id, "video", "video/mp4", video)
        self._release(run)
        self.screen.toast(
            "Перерыв перед повторным измерением давления. Отдохните и вернитесь по QR на этом терминале", "info", 15
        )

    async def _abort(self, message: str) -> None:
        run = self.exam
        if run is None:
            return
        if run.step_task is not None and not run.step_task.done():
            run.step_task.cancel()
            await asyncio.gather(run.step_task, return_exceptions=True)
        try:
            await self.camera.stop()
        except Exception:  # noqa: BLE001
            log.exception("не удалось остановить запись")
        self._release(run)
        self.screen.toast(message, "bad", 8)

    def _release(self, run: ExamRun) -> None:
        """Терминал свободен: убрать рабочие файлы осмотра и попросить новый QR."""
        shutil.rmtree(run.workdir, ignore_errors=True)
        self.exam = None
        self._have_qr = False
        self.screen.update(mode="starting", exam=None, message="")
        self._beat_now.set()

    # ------------------------------------------------------------ обслуживание

    async def _task_result(self, task_id: int, ok: bool, detail: str, report: dict[str, Any] | None = None) -> None:
        body = {"ok": ok, "detail": detail, "report": report}
        for attempt in range(3):
            self._tick("commands")
            try:
                await self.api.maintenance_result(task_id, body)
                return
            except ApiError as exc:
                if exc.final or attempt == 2:
                    log.warning("сервер не принял отчёт о задании %s: %s", task_id, exc)
                    return
            except httpx.HTTPError as exc:
                if attempt == 2:
                    log.warning("отчёт о задании %s не отправлен: %s", task_id, exc)
                    return
            await asyncio.sleep(2.0 * (attempt + 1))

    async def _maintenance(self, payload: dict[str, Any]) -> None:
        """Задание на обслуживание от администратора. Что именно делать — решает терминал, не сервер."""
        task_id, action = payload.get("task_id"), str(payload.get("action", ""))
        if not isinstance(task_id, int):
            return
        log.info("задание на обслуживание %s: %s", task_id, action)
        if task_id in self.done_tasks:
            # Команда пришла повторно: в прошлый раз программа перезапустилась раньше, чем подтвердила её.
            await self._task_result(task_id, True, "Выполнено")
            return
        if action == "diagnostics":
            report = maintenance.diagnostics(
                version=__version__,
                checksum=self.sw_checksum,
                serial=self.cfg.serial,
                server_url=self.cfg.server_url,
                spool_dir=self.cfg.spool_dir,
                instruments=self._status_cache,
                exam_id=self.exam.exam_id if self.exam else None,
                screen_mode=str(self.screen.get("mode")),
                link={
                    "heartbeat_failures": self._link_failures,
                    "last_ok_s": None if self._link_ok_at is None else int(time.monotonic() - self._link_ok_at),
                },
                remote_access=self.helper.remote_active(),
            )
            await self._task_result(task_id, True, "", report)
        elif action == "restart_agent":
            self.done_tasks.add(task_id)
            await self._abort("Программа терминала перезапускается. Осмотр прерван")
            await self._task_result(task_id, True, "Программа перезапускается")
            raise RestartRequested("по заданию администратора")
        elif action in maintenance.PRIVILEGED:
            if not self.helper.installed:
                await self._task_result(
                    task_id, False, "На терминале не установлена служба обслуживания medosmotr-maint"
                )
                return
            name = maintenance.PRIVILEGED[action]
            if action == "reboot":
                self.done_tasks.add(task_id)
                await self._abort("Терминал перезагружается. Осмотр прерван")
                await self._task_result(task_id, True, "Терминал перезагружается")
                self.helper.ask(name)
                return
            self.helper.ask(name)
            ok, detail = await self.helper.answer(name)
            await self._task_result(task_id, ok, detail)
        else:
            await self._task_result(task_id, False, "Программа терминала не знает такого действия")

    async def _watchdog_loop(self) -> None:
        while True:
            await asyncio.sleep(10.0)
            run = self.exam
            if run is not None and time.monotonic() - run.last_activity > self.cfg.exam_idle_timeout_s:
                log.warning("осмотр %s завис без команд — прерываю", run.exam_id)
                await self._abort("Время осмотра истекло")
