"""Командная строка сервера: запуск, создание базы, демо-данные, служебные операции."""

from __future__ import annotations

import argparse
import asyncio
import json
import secrets
import sys
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from .config import Settings
from .db import Ctx, Runtime, make_engine
from .hub import Hub
from .models import Base, Device, Employee, Organization, StaffUser
from .security import hash_password, hash_token, new_token
from .storage import LocalStorage


def _runtime(settings: Settings) -> Runtime:
    engine = make_engine(settings.database_url)
    return Runtime(
        settings=settings,
        engine=engine,
        sessionmaker=async_sessionmaker(engine, expire_on_commit=False),
        hub=Hub(),
        storage=LocalStorage(settings.media_dir),
    )


async def _init_db(rt: Runtime) -> None:
    async with rt.engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def _get_or_create_org(ctx: Ctx, name: str, inn: str | None) -> Organization:
    org = (await ctx.session.execute(select(Organization).where(Organization.name == name))).scalar_one_or_none()
    if org is None:
        org = Organization(name=name, inn=inn)
        ctx.session.add(org)
        await ctx.session.flush()
    return org


async def seed_demo(rt: Runtime, device_serial: str = "T-0001", device_key: str | None = None) -> dict:
    """Демо-данные: организация, три водителя, медработник, администратор, терминал.

    Повторный запуск ничего не дублирует, но перевыпускает ключ терминала.
    """
    await _init_db(rt)
    device_key = device_key or new_token()
    async with rt.uow() as ctx:
        org = await _get_or_create_org(ctx, "ООО «Автоколонна № 1»", "7700000000")
        people = [
            ("Иванов Иван Иванович", "+79990000001", date(1985, 3, 14), "м", "1001", "Водитель автобуса"),
            ("Петров Пётр Сергеевич", "+79990000002", date(1979, 11, 2), "м", "1002", "Водитель грузового автомобиля"),
            ("Смирнова Анна Олеговна", "+79990000003", date(1991, 6, 25), "ж", "1003", "Водитель такси"),
        ]
        for full_name, phone, birth, sex, number, position in people:
            exists = await ctx.session.scalar(select(Employee.id).where(Employee.phone == phone))
            if exists is None:
                ctx.session.add(
                    Employee(
                        org_id=org.id,
                        full_name=full_name,
                        phone=phone,
                        birth_date=birth,
                        sex=sex,
                        personnel_no=number,
                        position=position,
                    )
                )
        staff = [
            ("medic", "medic12345", "Кузнецова Елена Викторовна", "medic"),
            ("admin", "admin12345", "Администратор", "admin"),
        ]
        for login, password, full_name, role in staff:
            exists = await ctx.session.scalar(select(StaffUser.id).where(StaffUser.login == login))
            if exists is None:
                ctx.session.add(
                    StaffUser(login=login, password_hash=hash_password(password), full_name=full_name, role=role)
                )
        device = (await ctx.session.execute(select(Device).where(Device.serial == device_serial))).scalar_one_or_none()
        if device is None:
            device = Device(serial=device_serial, org_id=org.id, location="КПП, пост № 1", key_hash="")
            ctx.session.add(device)
        device.key_hash = hash_token(device_key)
    return {
        "device": {"serial": device_serial, "key": device_key},
        "medic": {"login": "medic", "password": "medic12345"},
        "admin": {"login": "admin", "password": "admin12345"},
        "drivers": ["+79990000001", "+79990000002", "+79990000003"],
    }


async def _create_staff(rt: Runtime, login: str, full_name: str, role: str, password: str | None) -> str:
    password = password or secrets.token_urlsafe(12)
    async with rt.uow() as ctx:
        ctx.session.add(
            StaffUser(login=login.lower(), password_hash=hash_password(password), full_name=full_name, role=role)
        )
    return password


async def _create_device(rt: Runtime, serial: str, org_id: int, location: str) -> str:
    key = new_token()
    async with rt.uow() as ctx:
        ctx.session.add(Device(serial=serial, org_id=org_id, location=location, key_hash=hash_token(key)))
    return key


async def _purge_media(rt: Runtime) -> int:
    from . import exams

    total = 0
    while True:
        async with rt.uow() as ctx:
            removed = await exams.purge_expired_media(ctx)
        total += removed
        if removed == 0:
            return total


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="medosmotr-server", description="Сервер системы медосмотров")
    sub = parser.add_subparsers(dest="command", required=True)

    serve = sub.add_parser("serve", help="запустить сервер")
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=8000)
    serve.add_argument("--workers", type=int, default=1)

    sub.add_parser("init-db", help="создать таблицы")

    seed = sub.add_parser("seed-demo", help="завести демо-данные (организация, водители, медработник, терминал)")
    seed.add_argument("--device-serial", default="T-0001")
    seed.add_argument("--device-key", default=None, help="задать ключ терминала явно (иначе случайный)")

    staff = sub.add_parser("create-staff", help="завести медработника или администратора")
    staff.add_argument("--login", required=True)
    staff.add_argument("--name", required=True)
    staff.add_argument("--role", choices=["medic", "admin"], required=True)
    staff.add_argument("--password", default=None)

    dev = sub.add_parser("create-device", help="завести терминал и получить его ключ")
    dev.add_argument("--serial", required=True)
    dev.add_argument("--org-id", type=int, required=True)
    dev.add_argument("--location", default="")

    sub.add_parser("purge-media", help="удалить файлы с истёкшим сроком хранения")

    check = sub.add_parser("verify", help="сверить данные: осмотры, измерения, заключения и файлы")
    check.add_argument("--deep", action="store_true", help="пересчитать хеш каждого файла (долго)")
    check.add_argument("--days", type=int, default=None, help="только осмотры за последние N суток")
    check.add_argument("--json", action="store_true", help="вывести отчёт в JSON")

    args = parser.parse_args(argv)
    settings = Settings()

    if args.command == "serve":
        import uvicorn

        uvicorn.run(
            "medosmotr_server.main:app_factory",
            factory=True,
            host=args.host,
            port=args.port,
            workers=args.workers,
            proxy_headers=True,
            # Простаивающее соединение сервер должен закрывать позже, чем nginx (60 с) и чем
            # пауза между выходами терминала на связь: иначе запрос изредка попадает в
            # соединение, которое сервер в этот миг закрывает, и обрывается.
            timeout_keep_alive=75,
        )
        return 0

    rt = _runtime(settings)

    async def run() -> int:
        try:
            if args.command == "init-db":
                await _init_db(rt)
                print("Таблицы созданы")
            elif args.command == "seed-demo":
                result = await seed_demo(rt, args.device_serial, args.device_key)
                print(json.dumps(result, ensure_ascii=False, indent=2))
            elif args.command == "create-staff":
                password = await _create_staff(rt, args.login, args.name, args.role, args.password)
                print(f"Создан {args.role} {args.login}, пароль: {password}")
            elif args.command == "create-device":
                key = await _create_device(rt, args.serial, args.org_id, args.location)
                print(f"Терминал {args.serial}, ключ (показывается один раз): {key}")
            elif args.command == "purge-media":
                print(f"Удалено файлов: {await _purge_media(rt)}")
            elif args.command == "verify":
                from . import integrity

                report = await integrity.verify(rt, deep=args.deep, since=integrity.since_days(args.days))
                if args.json:
                    print(json.dumps(report.as_dict(), ensure_ascii=False, indent=2))
                else:
                    print(integrity.render(report))
                return 0 if report.ok else 1
            return 0
        finally:
            await rt.engine.dispose()

    return asyncio.run(run())


if __name__ == "__main__":
    sys.exit(main())
