"""Настройки сервера. Всё задаётся переменными окружения с префиксом MEDOSMOTR_."""

from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="MEDOSMOTR_", env_file=".env", extra="ignore")

    # --- инфраструктура ---
    # Прод: postgresql+asyncpg://user:pass@host/medosmotr. SQLite — только для разработки.
    database_url: str = "sqlite+aiosqlite:///./var/medosmotr.db"
    media_dir: Path = Path("./var/media")
    # Адрес, который терминал зашивает в QR-код. Должен открываться с телефона водителя.
    public_base_url: str = "http://localhost:8000"
    # Подписывает ссылки на медиафайлы и dev-подпись заключений. В проде — длинная случайная строка.
    secret_key: str = "dev-secret-change-me"
    auto_create_tables: bool = True

    # Режим разработки: код из SMS возвращается в ответе API, заключение можно
    # «подписать» без УКЭП. В проде обязан быть выключен.
    dev_mode: bool = False

    # --- электронная подпись заключения ---
    # Файл с доверенными корневыми сертификатами (PEM). Пока он не задан, сервер
    # не принимает подписанные заключения вообще (кроме заглушки в режиме разработки).
    signature_ca_file: Path | None = None
    openssl_bin: str = "openssl"
    # Свой openssl.cnf — нужен, чтобы подключить алгоритмы ГОСТ (gost-engine).
    openssl_conf: Path | None = None

    # --- вход и сессии ---
    pairing_ttl_s: int = 120
    otp_ttl_s: int = 300
    otp_max_attempts: int = 5
    otp_resend_after_s: int = 30
    driver_session_days: int = 90
    staff_session_hours: int = 12

    # --- сценарий осмотра ---
    step_order: list[str] = ["alcohol", "blood_pressure", "temperature"]
    # Сколько раз измерение может не получиться (сбой прибора, слабый выдох), прежде чем осмотр прервётся.
    step_max_attempts: int = 3
    # Давление или пульс вне нормы — повторные измерения. Пункт 12 Порядка (приказ Минздрава
    # № 266н): «не более двух повторных исследований с интервалом не менее 5 минут и не более
    # 10 минут»; при неявке на повторное учитываются первично полученные результаты.
    bp_repeat_max: int = 2
    bp_repeat_min_s: int = 300
    bp_repeat_max_s: int = 600
    # Осмотр без движения дольше этого срока закрывается как брошенный.
    exam_idle_timeout_s: int = 600
    # Сколько ждём видео после последнего измерения, прежде чем отдать осмотр медику без него.
    finish_grace_s: int = 120
    # Взятый медиком, но не решённый осмотр возвращается в очередь.
    review_claim_timeout_s: int = 600
    device_offline_after_s: int = 60
    # Терминал сообщает, что не ведёт осмотр, который сервер считает начатым. Верим этому
    # не сразу: сообщение могло быть отправлено ещё до начала осмотра и задержаться в пути.
    device_lost_exam_grace_s: float = 10.0
    # Без действующей поверки приборов терминал не выдаёт QR-код. В проде — True.
    require_verification: bool = False
    # Допуск без видеозаписи осмотра запрещён (отказ в допуске возможен).
    require_video: bool = True

    # --- долгие запросы (long-poll) ---
    longpoll_max_wait_s: float = 25.0
    # Между процессами сервера события разносит PostgreSQL (LISTEN/NOTIFY). Если эта
    # связь оборвалась (или база — SQLite), событие из соседнего процесса будет
    # замечено перепроверкой базы не позже чем через столько секунд.
    longpoll_db_recheck_s: float = 2.0
    # Пока связь есть, перепроверка — только страховка и идёт редко.
    longpoll_idle_recheck_s: float = 15.0

    # --- хранение ---
    video_retention_days: int = 30
    max_media_bytes: int = 300 * 1024 * 1024
    media_url_ttl_s: int = 900

    # --- пороги подсказок медработнику (решение принимает человек) ---
    # 0,16 мг/л — суммарная погрешность измерений, выше неё результат считается положительным.
    alcohol_positive_mg_l: float = 0.16
    temp_max_c: float = 37.0
    sys_min: int = 100
    sys_max: int = 140
    dia_min: int = 60
    dia_max: int = 90
    pulse_min: int = 55
    pulse_max: int = 95
