"""Электронная подпись заключения: сервер принимает только то, что сам проверил.

Настоящая УКЭП — на ГОСТ, для неё нужны КриптоПро и токен. Здесь тот же формат
(отсоединённая подпись CMS с атрибутами CAdES) делается утилитой openssl на
обычных ключах: проверяется механизм, а не алгоритм.
"""

from __future__ import annotations

import base64
import hashlib
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest

from helpers import DeviceClient, DriverClient, StaffClient, err, ok, run_exam
from medosmotr_server.errors import DomainError
from medosmotr_server.signature import OpensslCmsVerifier, normalize_thumbprint


def _openssl(*args: str, cwd: Path) -> str:
    return subprocess.run(["openssl", *args], cwd=cwd, check=True, capture_output=True).stdout.decode()


class Pki:
    """Два удостоверяющих центра: «свой» с двумя сертификатами и чужой с одним."""

    def __init__(self, root: Path) -> None:
        self.root = root
        for ca in ("ca", "rogue"):
            _openssl(
                "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
                "-keyout", f"{ca}.key", "-out", f"{ca}.pem", "-subj", f"/CN=Test {ca}", "-days", "2",
                "-addext", "basicConstraints=critical,CA:TRUE",
                cwd=root,
            )  # fmt: skip
        for name, ca in (("medic", "ca"), ("other", "ca"), ("stranger", "rogue")):
            _openssl(
                "req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
                "-keyout", f"{name}.key", "-out", f"{name}.csr", "-subj", f"/CN={name}",
                cwd=root,
            )  # fmt: skip
            _openssl(
                "x509", "-req", "-in", f"{name}.csr", "-CA", f"{ca}.pem", "-CAkey", f"{ca}.key",
                "-CAcreateserial", "-out", f"{name}.pem", "-days", "2",
                cwd=root,
            )  # fmt: skip

    @property
    def ca_file(self) -> Path:
        return self.root / "ca.pem"

    def thumbprint(self, name: str) -> str:
        body = re.search(r"-----BEGIN CERTIFICATE-----(.+?)-----END", (self.root / f"{name}.pem").read_text(), re.S)
        return hashlib.sha1(base64.b64decode(body.group(1))).hexdigest()  # noqa: S324 — так устроен «отпечаток»

    def serial(self, name: str) -> str:
        shown = _openssl("x509", "-in", f"{name}.pem", "-noout", "-serial", cwd=self.root)
        return shown.strip().partition("=")[2].upper()

    def sign(self, payload: bytes, name: str) -> str:
        (self.root / "payload.bin").write_bytes(payload)
        _openssl(
            "cms", "-sign", "-binary", "-cades", "-in", "payload.bin", "-signer", f"{name}.pem",
            "-inkey", f"{name}.key", "-outform", "DER", "-out", "sig.der",
            cwd=self.root,
        )  # fmt: skip
        return base64.b64encode((self.root / "sig.der").read_bytes()).decode()


@pytest.fixture
def pki(tmp_path: Path) -> Pki:
    root = tmp_path / "pki"
    root.mkdir()
    return Pki(root)


def test_verifier_accepts_only_exact_text_from_trusted_ca(pki: Pki) -> None:
    verifier = OpensslCmsVerifier(pki.ca_file)
    text = '{"decision":"admitted","имя":"Иванов"}'.encode()

    signer = verifier.verify(text, pki.sign(text, "medic"))
    assert signer.thumbprint == pki.thumbprint("medic")
    # Номер и срок действия сертификата — те же, что показывает сам openssl.
    assert signer.serial == pki.serial("medic") and signer.subject == "CN=medic"
    assert signer.not_before < datetime.now(timezone.utc) < signer.not_after
    assert timedelta(days=1) < signer.not_after - signer.not_before <= timedelta(days=2)
    # Плагин в браузере отдаёт base64 с переносами строк — это не должно мешать.
    wrapped = "\r\n".join(re.findall(".{1,64}", pki.sign(text, "medic")))
    assert verifier.verify(text, wrapped).thumbprint == pki.thumbprint("medic")

    for payload, signature in (
        (text + b" ", pki.sign(text, "medic")),  # подписан другой текст
        (text, pki.sign(text, "stranger")),  # сертификат чужого удостоверяющего центра
        (text, "bm90LWEtc2lnbmF0dXJl"),  # не подпись вовсе
        (text, ""),
    ):
        with pytest.raises(DomainError) as caught:
            verifier.verify(payload, signature)
        assert caught.value.code == "bad_signature"


def test_thumbprint_is_compared_in_one_form() -> None:
    assert normalize_thumbprint("AB:CD ef 01") == "abcdef01"
    assert normalize_thumbprint(None) == ""


def test_conclusion_is_signed_with_medics_own_certificate(server_factory, pki: Pki) -> None:  # noqa: ANN001
    server = server_factory(signature_ca_file=pki.ca_file)
    with httpx.Client(base_url=server.url, timeout=30) as http:
        admin = StaffClient(http, "admin", "admin12345")
        # Отпечаток вводят так, как его показывает КриптоПро: заглавными и с пробелами.
        shown = " ".join(re.findall("..", pki.thumbprint("medic").upper()))
        ok(
            admin.post(
                "/api/admin/staff",
                {"login": "doctor", "password": "doctor12345", "full_name": "Орлова Мария Павловна",
                 "role": "medic", "cert_thumbprint": shown},
            )
        )  # fmt: skip
        exam_id = run_exam(http, DeviceClient(http), DriverClient(http).login())
        medic = StaffClient(http, "doctor", "doctor12345")
        assert medic.claim()["id"] == exam_id

        draft = ok(medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "admitted"}))
        text = draft["payload"].encode()
        commit = f"/api/medic/exams/{exam_id}/decision/commit"

        def send(signature: str):  # noqa: ANN202
            return medic.post(commit, {"payload_sha256": draft["sha256"], "signature": signature})

        err(send("bm90LWEtc2lnbmF0dXJl"), 422, "bad_signature")
        err(send(pki.sign(b"another text", "medic")), 422, "bad_signature")
        err(send(pki.sign(text, "stranger")), 422, "bad_signature")
        # Подпись настоящая и цепочка верная, но это сертификат другого человека.
        err(send(pki.sign(text, "other")), 422, "wrong_certificate")
        assert ok(medic.get(f"/api/medic/exams/{exam_id}"))["state"] == "in_review"

        done = ok(send(pki.sign(text, "medic")))
        assert done["state"] == "completed"
        assert done["decision"]["signature_format"] == "cades-bes"

        # Работодателю для путевого листа нужны номер сертификата медработника и срок его действия.
        row = ok(admin.get("/api/admin/exams"))["items"][0]
        assert row["signer"]["serial"] == pki.serial("medic")
        assert row["signer"]["not_before"] < row["signer"]["not_after"]
        line = admin.get("/api/admin/exams.csv").content.decode("utf-8-sig").strip().split("\r\n")[1]
        assert f";cades-bes;{row['record']};{pki.serial('medic')};" in line


def test_signature_is_refused_when_server_cannot_check_it(http) -> None:  # noqa: ANN001
    exam_id = run_exam(http, DeviceClient(http), DriverClient(http).login())
    medic = StaffClient(http)
    medic.claim()
    draft = ok(medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "admitted"}))
    reply = medic.post(
        f"/api/medic/exams/{exam_id}/decision/commit", {"payload_sha256": draft["sha256"], "signature": "AAAA"}
    )
    err(reply, 503, "signature_unavailable")
    assert ok(medic.get(f"/api/medic/exams/{exam_id}"))["state"] == "in_review"


class _CapturingSms:
    def __init__(self) -> None:
        self.code = ""

    async def send(self, phone: str, text: str) -> None:
        self.code = re.search(r"\d{6}", text).group(0)


def test_outside_dev_mode_nothing_is_signed_by_a_stub(server_factory) -> None:  # noqa: ANN001
    server = server_factory(dev_mode=False)
    sms = _CapturingSms()
    server.app.state.sms = sms
    with httpx.Client(base_url=server.url, timeout=30) as http:
        # Вне режима разработки код входа в ответе не приходит — только по SMS.
        assert ok(http.post("/api/driver/auth/code", json={"phone": "+79990000001"})).get("dev_code") is None
        driver = DriverClient(http)
        token = ok(http.post("/api/driver/auth/verify", json={"phone": driver.phone, "code": sms.code}))["token"]
        driver.headers = {"Authorization": f"Bearer {token}"}
        ok(driver.post("/consent"))

        exam_id = run_exam(http, DeviceClient(http), driver)
        medic = StaffClient(http)
        assert ok(medic.get("/api/staff/me"))["signing"] == "unavailable"
        medic.claim()
        draft = ok(medic.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": "admitted"}))
        err(
            medic.post(f"/api/medic/exams/{exam_id}/decision/commit", {"payload_sha256": draft["sha256"]}),
            422,
            "signature_required",
        )
        assert http.get("/api/docs").status_code == 404


def test_server_starts_without_the_trusted_certificates_file(server_factory, tmp_path: Path) -> None:  # noqa: ANN001
    """Первый запуск: в настройках файл сертификатов указан, но его ещё не положили на сервер."""
    server = server_factory(dev_mode=False, signature_ca_file=tmp_path / "trust" / "ca.pem")
    with httpx.Client(base_url=server.url, timeout=30) as http:
        assert ok(http.get("/api/health"))["ok"] is True
        assert ok(StaffClient(http).get("/api/staff/me"))["signing"] == "unavailable"
