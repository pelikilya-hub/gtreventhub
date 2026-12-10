"""Токены, пароли и подписанные ссылки."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Токены случайные и длинные, поэтому медленный хеш не нужен — достаточно SHA-256."""
    return hashlib.sha256(token.encode()).hexdigest()


def new_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


_SCRYPT_N, _SCRYPT_R, _SCRYPT_P = 2**14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P, dklen=32)
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt_b64, digest_b64 = stored.split("$")
        if scheme != "scrypt":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
        digest = hashlib.scrypt(password.encode(), salt=salt, n=int(n), r=int(r), p=int(p), dklen=len(expected))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest, expected)


def normalize_phone(raw: str) -> str | None:
    """Привести номер к виду +79991234567. Возвращает None, если это не похоже на номер."""
    digits = "".join(ch for ch in raw if ch.isdigit())
    if len(digits) == 11 and digits[0] == "8":
        digits = "7" + digits[1:]
    elif len(digits) == 10:
        digits = "7" + digits
    if not 11 <= len(digits) <= 15:
        return None
    return "+" + digits


def normalize_snils(raw: str) -> str | None:
    """Привести СНИЛС к 11 цифрам и проверить контрольное число. None — номер неверный."""
    digits = "".join(ch for ch in raw if ch.isdigit())
    if len(digits) != 11:
        return None
    number, control = digits[:9], int(digits[9:])
    if int(number) > 1_001_998:  # у более ранних номеров контрольное число не проверяется
        total = sum(int(d) * weight for d, weight in zip(number, range(9, 0, -1), strict=True))
        expected = total if total < 100 else (0 if total in (100, 101) else total % 101 % 100)
        if expected != control:
            return None
    return digits


def sign_media_url(secret: str, media_id: str, ttl_s: int, now: float | None = None) -> str:
    """Короткоживущая ссылка на файл: тег <video> не умеет слать заголовок Authorization."""
    exp = int((now if now is not None else time.time()) + ttl_s)
    sig = _media_sig(secret, media_id, exp)
    return f"/media/{media_id}?exp={exp}&sig={sig}"


def check_media_sig(secret: str, media_id: str, exp: int, sig: str, now: float | None = None) -> bool:
    if exp < (now if now is not None else time.time()):
        return False
    return hmac.compare_digest(_media_sig(secret, media_id, exp), sig)


def _media_sig(secret: str, media_id: str, exp: int) -> str:
    mac = hmac.new(secret.encode(), f"media:{media_id}:{exp}".encode(), hashlib.sha256)
    return mac.hexdigest()[:40]
