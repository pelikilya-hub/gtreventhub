"""Проверка электронной подписи заключения.

Правило одно: сервер не записывает подпись, которую не проверил сам. Если
проверка не настроена, заключение с подписью не принимается вовсе — лучше
остановить работу, чем копить в журнале «подписанные» документы без подписи.

Медработник подписывает текст заключения в браузере своей УКЭП; на сервер
приходит отсоединённая подпись CMS (CAdES-BES) в base64. Здесь она сверяется
с текстом, цепочка сертификата — с доверенными корневыми, а сам сертификат —
с тем, что закреплён за учётной записью медработника.

Чего здесь НЕТ и что нужно добавить до промышленной эксплуатации: проверки
отзыва сертификата (CRL/OCSP), проверки, что удостоверяющий центр аккредитован,
и штампов времени. Для алгоритмов ГОСТ утилите openssl нужен gost-engine.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import os
import re
import subprocess
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from .errors import DomainError

_PEM_CERT = re.compile(r"-----BEGIN CERTIFICATE-----(.+?)-----END CERTIFICATE-----", re.S)


def normalize_thumbprint(value: str | None) -> str:
    """Отпечаток сертификата в одном виде: 40 шестнадцатеричных знаков без пробелов и двоеточий."""
    return re.sub(r"[^0-9a-f]", "", (value or "").lower())


def _bad(message: str) -> DomainError:
    return DomainError("bad_signature", message, 422)


@dataclass(frozen=True)
class Signer:
    """Чьим сертификатом подписано. Номер и срок действия нужны работодателю для путевого листа."""

    thumbprint: str  # SHA-1 сертификата, 40 шестнадцатеричных знаков
    serial: str = ""
    not_before: datetime | None = None
    not_after: datetime | None = None
    subject: str = ""
    issuer: str = ""

    def as_dict(self) -> dict[str, str | None]:
        return {
            "thumbprint": self.thumbprint,
            "serial": self.serial,
            "not_before": self.not_before.isoformat() if self.not_before else None,
            "not_after": self.not_after.isoformat() if self.not_after else None,
            "subject": self.subject,
            "issuer": self.issuer,
        }


def _parse_date(value: str) -> datetime | None:
    for fmt in ("%Y-%m-%d %H:%M:%SZ", "%b %d %H:%M:%S %Y GMT"):
        try:
            return datetime.strptime(" ".join(value.split()), fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


class SignatureVerifier(Protocol):
    format: str

    def verify(self, payload: bytes, signature_b64: str) -> Signer:
        """Проверить подпись под payload. Возвращает сведения о сертификате подписанта."""
        ...


class OpensslCmsVerifier:
    """Отсоединённая подпись CMS/CAdES-BES, проверка утилитой openssl."""

    format = "cades-bes"

    def __init__(
        self,
        ca_file: Path,
        openssl_bin: str = "openssl",
        openssl_conf: Path | None = None,
        timeout_s: float = 15.0,
    ) -> None:
        if not Path(ca_file).is_file():
            raise FileNotFoundError(f"нет файла доверенных сертификатов: {ca_file}")
        self.ca_file = Path(ca_file)
        self.openssl_bin = openssl_bin
        self.openssl_conf = openssl_conf
        self.timeout_s = timeout_s

    def verify(self, payload: bytes, signature_b64: str) -> Signer:
        try:
            der = base64.b64decode(signature_b64, validate=False)
        except (binascii.Error, ValueError):
            raise _bad("Подпись не читается") from None
        if not der:
            raise _bad("Подпись не читается")

        env = dict(os.environ)
        if self.openssl_conf is not None:
            env["OPENSSL_CONF"] = str(self.openssl_conf)
        with tempfile.TemporaryDirectory(prefix="medosmotr-sig-") as tmp:
            sig_path, content_path, signer_path = (
                Path(tmp, "sig.der"),
                Path(tmp, "payload.bin"),
                Path(tmp, "signer.pem"),
            )
            sig_path.write_bytes(der)
            content_path.write_bytes(payload)
            command = [
                self.openssl_bin, "cms", "-verify",
                "-binary",  # текст сверяется байт в байт, без переводов строк «по-почтовому»
                "-inform", "DER", "-in", str(sig_path),
                "-content", str(content_path),
                "-CAfile", str(self.ca_file),
                # У квалифицированных сертификатов нет назначения «защита почты», которого openssl ждёт по умолчанию.
                "-purpose", "any",
                "-signer", str(signer_path),
                "-out", os.devnull,
            ]  # fmt: skip
            try:
                done = subprocess.run(command, capture_output=True, timeout=self.timeout_s, env=env, check=False)
            except (OSError, subprocess.TimeoutExpired) as exc:
                raise DomainError("signature_unavailable", "Не удалось проверить электронную подпись", 503) from exc
            if done.returncode != 0 or not signer_path.is_file():
                raise _bad("Электронная подпись не прошла проверку")
            certs = _PEM_CERT.findall(signer_path.read_text())
            if len(certs) != 1:
                raise _bad("У заключения должен быть ровно один подписант")
            details = self._describe(signer_path, env)
        thumbprint = hashlib.sha1(base64.b64decode(certs[0]), usedforsecurity=False).hexdigest()
        return Signer(
            thumbprint=thumbprint,
            serial=details.get("serial", "").upper(),
            not_before=_parse_date(details.get("notBefore", "")),
            not_after=_parse_date(details.get("notAfter", "")),
            subject=details.get("subject", ""),
            issuer=details.get("issuer", ""),
        )

    def _describe(self, cert_path: Path, env: dict[str, str]) -> dict[str, str]:
        """Номер, срок действия, владелец и издатель сертификата. Сбой здесь подпись недействительной не делает."""
        command = [
            self.openssl_bin, "x509", "-in", str(cert_path), "-noout",
            "-serial", "-startdate", "-enddate", "-subject", "-issuer",
            "-nameopt", "RFC2253,utf8,-esc_msb", "-dateopt", "iso_8601",
        ]  # fmt: skip
        try:
            done = subprocess.run(command, capture_output=True, timeout=self.timeout_s, env=env, check=False)
        except (OSError, subprocess.TimeoutExpired):
            return {}
        if done.returncode != 0:
            return {}
        found: dict[str, str] = {}
        for line in done.stdout.decode("utf-8", "replace").splitlines():
            key, sep, value = line.partition("=")
            if sep:
                found[key.strip()] = value.strip()
        return found
