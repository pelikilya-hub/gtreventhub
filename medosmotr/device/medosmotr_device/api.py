"""Клиент API сервера."""

from __future__ import annotations

import hashlib
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx

CHUNK = 256 * 1024


class ApiError(Exception):
    """Сервер ответил отказом (4xx/5xx)."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(f"{status} {code}: {message}")
        self.status = status
        self.code = code
        self.message = message

    @property
    def final(self) -> bool:
        """Повторять бессмысленно: сервер понял запрос и отказал по существу."""
        return 400 <= self.status < 500 and self.status not in (408, 429)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


async def _file_chunks(path: Path) -> AsyncIterator[bytes]:
    with open(path, "rb") as fh:
        while chunk := fh.read(CHUNK):
            yield chunk


class ServerApi:
    def __init__(self, base_url: str, serial: str, key: str) -> None:
        # Чтение ждём дольше: /commands — долгий запрос, сервер держит его до 25 секунд.
        self._client = httpx.AsyncClient(
            base_url=base_url,
            headers={"Authorization": f"Device {serial}:{key}"},
            timeout=httpx.Timeout(15.0, read=45.0, write=120.0),
        )
        # Для подписанных ссылок объектного хранилища: туда наш заголовок авторизации слать нельзя.
        self._bare = httpx.AsyncClient(timeout=httpx.Timeout(15.0, read=120.0, write=120.0))

    async def close(self) -> None:
        await self._client.aclose()
        await self._bare.aclose()

    @staticmethod
    def _raise_for(response: httpx.Response) -> None:
        if response.status_code < 400:
            return
        code, message = "http_error", response.text[:200]
        try:
            error = response.json()["error"]
            code, message = error["code"], error["message"]
        except (ValueError, KeyError, TypeError):
            pass
        raise ApiError(response.status_code, code, message)

    async def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        response = await self._client.request(method, path, **kwargs)
        self._raise_for(response)
        return response.json() if response.content else None

    async def heartbeat(self, body: dict[str, Any]) -> dict[str, Any]:
        return await self._request("POST", "/api/device/heartbeat", json=body)

    async def commands(self, after: int | None, wait: float) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"wait": wait}
        if after is not None:
            params["after"] = after
        return (await self._request("GET", "/api/device/commands", params=params))["commands"]

    async def exam_post(self, exam_id: str, suffix: str, body: dict[str, Any] | None = None) -> None:
        await self._request("POST", f"/api/device/exams/{exam_id}/{suffix}", json=body or {})

    async def maintenance_result(self, task_id: int, body: dict[str, Any]) -> None:
        await self._request("POST", f"/api/device/maintenance/{task_id}/result", json=body)

    async def upload(self, exam_id: str, kind: str, content_type: str, path: Path) -> None:
        """Три шага: спросить адрес, отправить файл, подтвердить хешем."""
        init = await self._request(
            "POST", f"/api/device/exams/{exam_id}/media", json={"kind": kind, "content_type": content_type}
        )
        upload = init["upload"]
        url = upload["url"]
        headers = {**(upload.get("headers") or {}), "Content-Length": str(path.stat().st_size)}
        headers.setdefault("Content-Type", content_type)
        client = self._bare if url.startswith(("http://", "https://")) else self._client
        response = await client.request(upload.get("method", "PUT"), url, content=_file_chunks(path), headers=headers)
        self._raise_for(response)
        await self._request("POST", init["complete_url"], json={"sha256": sha256_file(path)})
