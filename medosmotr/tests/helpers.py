"""Маленькие клиенты трёх ролей — чтобы тесты читались как сценарий осмотра."""

from __future__ import annotations

import hashlib
from typing import Any

import httpx

from conftest import DEVICE_KEY, DEVICE_SERIAL

NORMAL = {
    "alcohol": {"mg_per_l": 0.0},
    "blood_pressure": {"systolic": 122, "diastolic": 78, "pulse": 68},
    "temperature": {"celsius": 36.6},
}


def ok(response: httpx.Response) -> Any:
    assert response.status_code < 300, (
        f"{response.request.method} {response.request.url} → {response.status_code} {response.text}"
    )
    return response.json() if response.content else None


def err(response: httpx.Response, status: int, code: str) -> dict[str, Any]:
    assert response.status_code == status, f"ждали {status}, получили {response.status_code}: {response.text}"
    body = response.json()
    assert body["error"]["code"] == code, body
    return body["error"]


class DeviceClient:
    def __init__(self, http: httpx.Client, serial: str = DEVICE_SERIAL, key: str = DEVICE_KEY) -> None:
        self.http = http
        self.headers = {"Authorization": f"Device {serial}:{key}"}
        self.cursor: int | None = None
        self.exam_id: str | None = None
        # Что терминал сообщает о себе при каждом выходе на связь (условия, версия программы…).
        self.state: dict[str, Any] = {}

    def heartbeat(self, **extra: Any) -> dict[str, Any]:
        body = {
            "sw_version": "test",
            "model": "sim",
            "instruments": [],
            "current_exam_id": self.exam_id,
            **self.state,
            **extra,
        }
        return ok(self.http.post("/api/device/heartbeat", json=body, headers=self.headers))

    def pairing_token(self) -> str:
        pairing = self.heartbeat(need_pairing=True)["pairing"]
        assert pairing and pairing.get("token"), pairing
        return pairing["token"]

    def commands(self, wait: float = 0) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"wait": wait}
        if self.cursor is not None:
            params["after"] = self.cursor
        found = ok(self.http.get("/api/device/commands", params=params, headers=self.headers))["commands"]
        if found:
            self.cursor = found[-1]["id"]
        return found

    def expect(self, type_: str, wait: float = 5) -> dict[str, Any]:
        found = self.commands(wait=wait)
        assert [c["type"] for c in found] == [type_], found
        return found[0]

    def post(self, path: str, body: dict[str, Any] | None = None) -> httpx.Response:
        return self.http.post(f"/api/device{path}", json=body or {}, headers=self.headers)

    def started(self, exam_id: str) -> None:
        self.exam_id = exam_id
        ok(self.post(f"/exams/{exam_id}/started"))

    def measure(self, exam_id: str, kind: str, data: dict[str, Any]) -> httpx.Response:
        return self.post(f"/exams/{exam_id}/steps/{kind}/measurement", {"data": data})

    def upload(self, exam_id: str, kind: str, content_type: str, content: bytes) -> str:
        init = ok(self.post(f"/exams/{exam_id}/media", {"kind": kind, "content_type": content_type}))
        ok(self.http.put(init["upload"]["url"], content=content, headers=self.headers))
        ok(
            self.http.post(
                init["complete_url"], json={"sha256": hashlib.sha256(content).hexdigest()}, headers=self.headers
            )
        )
        return init["media_id"]


class DriverClient:
    def __init__(self, http: httpx.Client, phone: str = "+79990000001") -> None:
        self.http = http
        self.phone = phone
        self.headers: dict[str, str] = {}

    def login(self) -> DriverClient:
        code = ok(self.http.post("/api/driver/auth/code", json={"phone": self.phone}))["dev_code"]
        token = ok(self.http.post("/api/driver/auth/verify", json={"phone": self.phone, "code": code}))["token"]
        self.headers = {"Authorization": f"Bearer {token}"}
        ok(self.http.post("/api/driver/consent", headers=self.headers))
        return self

    def post(self, path: str, body: dict[str, Any] | None = None) -> httpx.Response:
        return self.http.post(f"/api/driver{path}", json=body or {}, headers=self.headers)

    def create_exam(self, token: str, kind: str = "pre_trip") -> dict[str, Any]:
        return ok(self.post("/exams", {"token": token, "kind": kind}))

    def exam(self, exam_id: str, **params: Any) -> dict[str, Any]:
        return ok(self.http.get(f"/api/driver/exams/{exam_id}", params=params, headers=self.headers))


class StaffClient:
    def __init__(self, http: httpx.Client, login: str = "medic", password: str = "medic12345") -> None:
        self.http = http
        token = ok(http.post("/api/staff/login", json={"login": login, "password": password}))["token"]
        self.headers = {"Authorization": f"Bearer {token}"}

    def get(self, path: str, **params: Any) -> httpx.Response:
        return self.http.get(path, params=params, headers=self.headers)

    def post(self, path: str, body: dict[str, Any] | None = None) -> httpx.Response:
        return self.http.post(path, json=body or {}, headers=self.headers)

    def put(self, path: str, body: dict[str, Any] | None = None) -> httpx.Response:
        return self.http.put(path, json=body or {}, headers=self.headers)

    def claim(self) -> dict[str, Any] | None:
        return ok(self.post("/api/medic/queue/claim"))["exam"]

    def decide(self, exam_id: str, decision: str, reasons: list[str] | None = None) -> dict[str, Any]:
        draft = ok(
            self.post(f"/api/medic/exams/{exam_id}/decision/prepare", {"decision": decision, "reasons": reasons or []})
        )
        return ok(self.post(f"/api/medic/exams/{exam_id}/decision/commit", {"payload_sha256": draft["sha256"]}))


def run_exam(
    http: httpx.Client,
    device: DeviceClient,
    driver: DriverClient,
    values: dict[str, dict[str, Any]] | None = None,
    *,
    video: bytes | None = b"fake-mp4-bytes",
    complaints: bool = False,
) -> str:
    """Пройти осмотр до очереди медработника. Возвращает id осмотра."""
    values = {**NORMAL, **(values or {})}
    exam = driver.create_exam(device.pairing_token())
    exam_id = exam["id"]
    assert device.expect("start_exam")["exam_id"] == exam_id
    device.started(exam_id)
    ok(
        driver.post(
            f"/exams/{exam_id}/complaints", {"has_complaints": complaints, "text": "болит голова" if complaints else ""}
        )
    )
    for step in exam["steps"]:
        kind = step["kind"]
        ok(driver.post(f"/exams/{exam_id}/steps/{kind}/start"))
        assert device.expect("run_step")["payload"]["kind"] == kind
        ok(device.measure(exam_id, kind, values[kind]))
    # Давление вне нормы — сервер назначает повторное измерение. В общих сценариях
    # водитель от него отказывается; само правило проверяется в test_bp_repeat.py.
    for step in driver.exam(exam_id)["steps"]:
        if step["status"] == "repeat":
            ok(driver.post(f"/exams/{exam_id}/steps/{step['kind']}/skip-repeat"))
    assert device.expect("finish_exam")["exam_id"] == exam_id
    device.exam_id = None
    if video is None:
        ok(device.post(f"/exams/{exam_id}/finished", {"video_ok": False}))
    else:
        device.upload(exam_id, "video", "video/mp4", video)
        ok(device.post(f"/exams/{exam_id}/finished", {"video_ok": True}))
    return exam_id
