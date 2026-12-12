"""Сборка приложения."""

from __future__ import annotations

import asyncio
import logging
import random
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import __version__, exams
from .api import admin, device, driver, medic
from .auth import LoginThrottle, SmsSender
from .config import Settings
from .db import Runtime, make_engine
from .errors import DomainError, not_found
from .fanout import PgFanout, is_postgres
from .hub import Hub
from .models import Base, Employee, Media
from .security import check_media_sig
from .signature import OpensslCmsVerifier
from .storage import LocalStorage

log = logging.getLogger("medosmotr")

WEB_DIR = Path(__file__).parent / "web"

_SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    # Код из QR приходит в адресе страницы — он не должен утекать в заголовке Referer.
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; "
        "style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
    ),
}


class _HeadersMiddleware:
    """Добавляет заголовки безопасности к каждому ответу.

    Сделано чистым ASGI-слоем: он не оборачивает запрос в отдельную задачу, и
    долгие запросы корректно замечают, что клиент отключился.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path: str = scope["path"]

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                if not path.startswith("/api/docs"):
                    for name, value in _SECURITY_HEADERS.items():
                        headers.setdefault(name, value)
                if path.startswith("/api/"):
                    headers["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, receive, send_with_headers)


async def _watchdog(rt: Runtime) -> None:
    """Раз в несколько секунд закрывает брошенные осмотры и возвращает в очередь зависшие."""
    while True:
        await asyncio.sleep(5)
        try:
            async with rt.uow() as ctx:
                await exams.watchdog_tick(ctx)
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 — надзор не должен умирать из-за одной ошибки
            log.exception("сбой фонового надзора")


async def _purger(rt: Runtime) -> None:
    """Время от времени удаляет видео и фото, у которых вышел срок хранения."""
    # Процессов сервера несколько — пусть начинают не одновременно.
    await asyncio.sleep(random.uniform(30, 300))
    while True:
        try:
            removed = 1
            while removed:
                async with rt.uow() as ctx:
                    removed = await exams.purge_expired_media(ctx)
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 — уборка не должна умирать из-за одной ошибки
            log.exception("сбой уборки файлов")
        await asyncio.sleep(rt.settings.media_purge_every_s)


def _verifier(settings: Settings) -> OpensslCmsVerifier | None:
    """Проверка подписи заключений. Без файла доверенных сертификатов подписи не принимаются вовсе.

    Сервер при этом запускается: кабинет администратора должен работать и до того,
    как на сервер положили сертификаты удостоверяющих центров.
    """
    if not settings.signature_ca_file:
        return None
    try:
        return OpensslCmsVerifier(settings.signature_ca_file, settings.openssl_bin, settings.openssl_conf)
    except FileNotFoundError:
        log.error("Файл доверенных сертификатов %s не найден: заключения оформить нельзя", settings.signature_ca_file)
        return None


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    engine = make_engine(settings.database_url)
    hub = Hub()
    rt = Runtime(
        settings=settings,
        engine=engine,
        sessionmaker=async_sessionmaker(engine, expire_on_commit=False),
        hub=hub,
        storage=LocalStorage(settings.media_dir),
        fanout=PgFanout(settings.database_url, hub) if is_postgres(settings.database_url) else None,
        verifier=_verifier(settings),
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if settings.auto_create_tables:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
        if settings.dev_mode:
            log.warning("РЕЖИМ РАЗРАБОТКИ: коды входа видны в ответах API, подпись заключений — заглушка")
        elif not settings.signature_ca_file:
            log.warning(
                "Проверка электронной подписи не настроена (MEDOSMOTR_SIGNATURE_CA_FILE): заключения оформить нельзя"
            )
        tasks = [asyncio.create_task(_watchdog(rt))]
        if settings.media_purge_every_s > 0:
            tasks.append(asyncio.create_task(_purger(rt)))
        if rt.fanout is not None:
            tasks.append(asyncio.create_task(rt.fanout.run()))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await engine.dispose()

    app = FastAPI(
        title="Медосмотр — сервер",
        version=__version__,
        lifespan=lifespan,
        docs_url="/api/docs" if settings.dev_mode else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if settings.dev_mode else None,
    )
    app.state.rt = rt
    app.state.sms = SmsSender()
    app.state.login_throttle = LoginThrottle()

    @app.exception_handler(DomainError)
    async def _domain_error(_: Request, exc: DomainError) -> JSONResponse:
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = ", ".join(str(err["loc"][-1]) for err in exc.errors()[:5])
        return JSONResponse(
            {"error": {"code": "bad_request", "message": f"Проверьте данные запроса: {fields}"}}, status_code=422
        )

    app.add_middleware(_HeadersMiddleware)

    app.include_router(device.router)
    app.include_router(driver.router)
    app.include_router(medic.staff_router)
    app.include_router(medic.router)
    app.include_router(admin.router)

    @app.get("/api/health", tags=["Служебное"])
    async def health() -> dict:
        async with rt.read() as session:
            await session.execute(select(1))
        return {"ok": True, "version": __version__}

    @app.get("/media/{media_id}", include_in_schema=False)
    async def media_file(media_id: str, exp: int, sig: str) -> FileResponse:
        """Файл по подписанной ссылке с коротким сроком жизни."""
        if not check_media_sig(settings.secret_key, media_id, exp, sig):
            raise DomainError("forbidden", "Ссылка недействительна или устарела", 403)
        async with rt.read() as session:
            if media_id.startswith("emp-") and media_id[4:].isdigit():
                key = await session.scalar(select(Employee.photo_key).where(Employee.id == int(media_id[4:])))
                content_type = "image/jpeg"
            else:
                media = (
                    await session.execute(
                        select(Media).where(
                            Media.id == media_id, Media.uploaded_at.is_not(None), Media.deleted_at.is_(None)
                        )
                    )
                ).scalar_one_or_none()
                key = media.storage_key if media else None
                content_type = media.content_type if media else ""
        path = rt.storage.local_path(key) if key else None
        if path is None:
            raise not_found("Файл не найден")
        return FileResponse(path, media_type=content_type, headers={"Cache-Control": "private, max-age=600"})

    @app.get("/", include_in_schema=False)
    async def index() -> RedirectResponse:
        return RedirectResponse("/medic/")

    app.mount("/m", StaticFiles(directory=WEB_DIR / "m", html=True), name="driver-app")
    app.mount("/medic", StaticFiles(directory=WEB_DIR / "medic", html=True), name="medic-app")
    app.mount("/admin", StaticFiles(directory=WEB_DIR / "admin", html=True), name="admin-app")
    app.mount("/static", StaticFiles(directory=WEB_DIR / "static"), name="static")
    return app


def app_factory() -> FastAPI:
    """Точка входа для uvicorn: `uvicorn medosmotr_server.main:app_factory --factory`."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    return create_app()
