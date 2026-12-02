"""Guestbook and the operator channel: the operator's Mac drives every open dashboard.

The operator console (a Mac-only menu, see frontend/src/operator/) signs its requests with
``X-Operator-Key`` (``SCNU_OPERATOR_KEY`` on the server; unset turns these routes off). An
admin account is not enough: the public build hands out guest admin tokens.

- ``/guestbook``: visitors in SQLite. ``student_id`` is UNIQUE in the table, after NFKC and
  dropping spaces and hyphens, so one student is one row however the id was typed.
- ``/guestbook/form``: the operator opens the write form on the public screens (one at a time,
  ``FORM_TTL_S`` long). Each screen shows it; a visitor there submits to the public
  ``/guestbook/visitors`` with the form's ``request_id``, which is the only write path and is used
  up by the first accepted visitor. The operator key never leaves the operator's Mac.
- ``/live/events``: Server-Sent Events to every open dashboard (public). A new visitor is
  broadcast as ``guestbook.enter`` without the student id; a removal broadcasts nothing.
- ``/live/command``: a remote UI command (``REMOTE_COMMANDS``) for every open dashboard, sent as
  ``ui.command``; each screen runs the handler it registered for that kind (frontend/src/live/remoteCommands.mjs).
- ``/live/ping`` -> ``ping`` event -> each dashboard answers ``POST /live/ack``;
  ``/live/status`` shows the connected viewers and the acks with their round-trip time.

The broker lives in this process (the weather API runs one worker).
"""
from __future__ import annotations

import asyncio
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
import unicodedata
from collections import OrderedDict
from collections.abc import AsyncIterator
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

router = APIRouter(tags=["guestbook"])

KST = timezone(timedelta(hours=9))
_REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
_DB_LOCK = threading.Lock()
HEARTBEAT_S = 15.0
KEPT_PINGS = 8
_CLIENT_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_STUDENT_ID = re.compile(r"^\d{8,10}$")
FORM_TTL_S = 300
# Remote UI commands the operator may send to the public screens. Each kind has a handler on the screen side.
REMOTE_COMMANDS = frozenset({
    "assistant.open", "assistant.close", "assistant.ask",
    "camera.preset", "panel.tab", "building.select", "energy.rooftop", "screen.reset", "screen.idle",
})
COMMAND_ARGS_MAX_BYTES = 2000

_SCHEMA = """
CREATE TABLE IF NOT EXISTS guestbook (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id TEXT NOT NULL UNIQUE,
    grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 6),
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 20),
    gender TEXT NOT NULL CHECK (gender IN ('male', 'female')),
    created_at TEXT NOT NULL
);
"""


def database_path() -> Path:
    path = Path(os.environ.get("GUESTBOOK_DB", "weather/data/guestbook.sqlite3"))
    return path if path.is_absolute() else _REPOSITORY_ROOT / path


def _connect() -> sqlite3.Connection:
    path = database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=5)
    connection.row_factory = sqlite3.Row
    connection.execute(_SCHEMA)
    return connection


def normalize_student_id(value: str) -> str:
    return re.sub(r"[\s\-]", "", unicodedata.normalize("NFKC", value))


class VisitorIn(BaseModel):
    student_id: str
    grade: int = Field(ge=1, le=6)
    name: str
    gender: Literal["male", "female"]

    @field_validator("student_id")
    @classmethod
    def _student_id(cls, value: str) -> str:
        value = normalize_student_id(value)
        if not _STUDENT_ID.fullmatch(value):
            raise ValueError("학번은 숫자 8-10자리입니다")
        return value

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        value = re.sub(r"\s+", " ", unicodedata.normalize("NFC", value)).strip()
        if not 1 <= len(value) <= 20 or any(unicodedata.category(c).startswith("C") for c in value):
            raise ValueError("이름은 1-20자입니다")
        return value


def _entry(row: sqlite3.Row) -> dict:
    return {key: row[key] for key in ("id", "student_id", "grade", "name", "gender", "created_at")}


def require_operator(x_operator_key: str | None = Header(default=None)) -> None:
    expected = os.environ.get("SCNU_OPERATOR_KEY", "")
    if not expected:
        raise HTTPException(503, {"code": "operator_disabled", "message_ko": "이 서버에는 조작 키가 설정되지 않았습니다"})
    if not x_operator_key or not hmac.compare_digest(x_operator_key.encode(), expected.encode()):
        raise HTTPException(401, {"code": "operator_key_invalid", "message_ko": "조작 키가 맞지 않습니다"})


class VisitorSubmission(VisitorIn):
    request_id: str = Field(max_length=64)


class Broker:
    """Open event streams by client id, the recent pings with the acks they got, and the open write form."""

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self._viewers: dict[str, dict] = {}
        self._pings: OrderedDict[str, dict] = OrderedDict()
        self._form: dict | None = None

    def subscribe(self, client_id: str) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue()
        self._viewers[client_id] = {"queue": queue, "connected_at": datetime.now(KST).isoformat()}
        return queue

    def unsubscribe(self, client_id: str, queue: asyncio.Queue | None = None) -> None:
        # A reconnect under the same id replaced the entry; the old stream must not remove the new one.
        viewer = self._viewers.get(client_id)
        if viewer and (queue is None or viewer["queue"] is queue):
            del self._viewers[client_id]

    def viewer_count(self) -> int:
        return len(self._viewers)

    def publish(self, event_type: str, data: dict) -> int:
        for viewer in self._viewers.values():
            viewer["queue"].put_nowait({"type": event_type, "data": data})
        return len(self._viewers)

    def ping(self) -> dict:
        ping_id = secrets.token_urlsafe(9)
        self._pings[ping_id] = {"ping_id": ping_id, "sent": time.monotonic(),
                                "sent_at": datetime.now(KST).isoformat(), "acks": []}
        while len(self._pings) > KEPT_PINGS:
            self._pings.popitem(last=False)
        viewers = self.publish("ping", {"ping_id": ping_id})
        return {"ping_id": ping_id, "viewers": viewers}

    def ack(self, ping_id: str, client_id: str) -> bool:
        ping = self._pings.get(ping_id)
        if ping is None or client_id not in self._viewers:
            return False
        if all(ack["client_id"] != client_id for ack in ping["acks"]):
            ping["acks"].append({"client_id": client_id, "rtt_ms": round((time.monotonic() - ping["sent"]) * 1000, 1)})
        return True

    def current_form(self) -> dict | None:
        if self._form is not None and time.monotonic() >= self._form["deadline"]:
            self._form = None
        return self._form

    def form_ttl(self) -> int:
        form = self.current_form()
        return 0 if form is None else max(0, int(form["deadline"] - time.monotonic()))

    def open_form(self) -> dict:
        self.close_form("replaced")
        self._form = {"request_id": secrets.token_urlsafe(12), "deadline": time.monotonic() + FORM_TTL_S,
                      "opened_at": datetime.now(KST).isoformat()}
        viewers = self.publish("guestbook.form.open", {"request_id": self._form["request_id"], "ttl_s": FORM_TTL_S})
        return {"request_id": self._form["request_id"], "ttl_s": FORM_TTL_S, "viewers": viewers}

    def close_form(self, reason: str) -> bool:
        form = self.current_form()
        if form is None:
            return False
        self._form = None
        self.publish("guestbook.form.close", {"request_id": form["request_id"], "reason": reason})
        return True

    def form_matches(self, request_id: str) -> bool:
        form = self.current_form()
        return form is not None and hmac.compare_digest(form["request_id"].encode(), request_id.encode())

    def status(self) -> dict:
        last = next(reversed(self._pings.values()), None)
        return {
            "viewers": len(self._viewers),
            "connected": [{"client_id": cid, "connected_at": v["connected_at"]} for cid, v in self._viewers.items()],
            "last_ping": None if last is None else {key: last[key] for key in ("ping_id", "sent_at", "acks")},
            "form": None if self.current_form() is None else {
                "request_id": self._form["request_id"], "opened_at": self._form["opened_at"], "ttl_s": self.form_ttl()},
        }


BROKER = Broker()


def _frame(event_type: str, data: dict) -> str:
    return f"event: {event_type}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def event_stream(client_id: str) -> AsyncIterator[str]:
    queue = BROKER.subscribe(client_id)
    try:
        yield _frame("hello", {"client_id": client_id, "viewers": BROKER.viewer_count()})
        # a screen opened while the form is up shows it too, for the time that is left
        form = BROKER.current_form()
        if form is not None:
            yield _frame("guestbook.form.open", {"request_id": form["request_id"], "ttl_s": BROKER.form_ttl()})
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), HEARTBEAT_S)
            except asyncio.TimeoutError:
                yield ": keepalive\n\n"
                continue
            yield _frame(event["type"], event["data"])
    finally:
        BROKER.unsubscribe(client_id, queue)


@router.get("/live/events")
async def live_events(client_id: str = Query(pattern=_CLIENT_ID.pattern)) -> StreamingResponse:
    return StreamingResponse(event_stream(client_id), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


class AckIn(BaseModel):
    ping_id: str = Field(max_length=64)
    client_id: str = Field(pattern=_CLIENT_ID.pattern)


@router.post("/live/ack", status_code=204)
async def live_ack(body: AckIn) -> Response:
    if not BROKER.ack(body.ping_id, body.client_id):
        raise HTTPException(404, {"code": "unknown_ping", "message_ko": "알 수 없는 연결 확인 요청입니다"})
    return Response(status_code=204)


class CommandIn(BaseModel):
    kind: str
    args: dict = Field(default_factory=dict)

    @field_validator("kind")
    @classmethod
    def _known(cls, value: str) -> str:
        if value not in REMOTE_COMMANDS:
            raise ValueError("unknown command")
        return value

    @field_validator("args")
    @classmethod
    def _small(cls, value: dict) -> dict:
        if len(json.dumps(value, ensure_ascii=False).encode()) > COMMAND_ARGS_MAX_BYTES:
            raise ValueError("command arguments are too large")
        return value


@router.post("/live/command", dependencies=[Depends(require_operator)])
async def live_command(body: CommandIn) -> dict:
    command_id = secrets.token_urlsafe(9)
    viewers = BROKER.publish("ui.command", {"command_id": command_id, "kind": body.kind, "args": body.args})
    return {"command_id": command_id, "viewers": viewers}


@router.post("/live/ping", dependencies=[Depends(require_operator)])
async def live_ping() -> dict:
    return BROKER.ping()


@router.get("/live/status", dependencies=[Depends(require_operator)])
async def live_status() -> dict:
    return BROKER.status()


@router.get("/guestbook", dependencies=[Depends(require_operator)])
async def list_visitors() -> dict:
    with _DB_LOCK, _connect() as connection:
        rows = connection.execute("SELECT * FROM guestbook ORDER BY id DESC").fetchall()
    return {"entries": [_entry(row) for row in rows]}


@router.post("/guestbook/form", status_code=201, dependencies=[Depends(require_operator)])
async def open_form() -> dict:
    return BROKER.open_form()


@router.delete("/guestbook/form", status_code=204, dependencies=[Depends(require_operator)])
async def cancel_form() -> Response:
    if not BROKER.close_form("cancelled"):
        raise HTTPException(404, {"code": "form_closed", "message_ko": "열려 있는 작성 창이 없습니다"})
    return Response(status_code=204)


@router.post("/guestbook/visitors", status_code=201)
async def submit_visitor(body: VisitorSubmission) -> dict:
    # Public: the open form's request_id is the permission. It is checked again under the DB lock so two
    # screens submitting at once cannot both use it.
    created_at = datetime.now(KST).isoformat(timespec="seconds")
    with _DB_LOCK:
        if not BROKER.form_matches(body.request_id):
            raise HTTPException(410, {"code": "form_closed", "message_ko": "작성 창이 닫혔습니다. 운영자에게 다시 열어 달라고 해 주세요"})
        try:
            with _connect() as connection:
                cursor = connection.execute(
                    "INSERT INTO guestbook (student_id, grade, name, gender, created_at) VALUES (?, ?, ?, ?, ?)",
                    (body.student_id, body.grade, body.name, body.gender, created_at))
                row = connection.execute("SELECT * FROM guestbook WHERE id = ?", (cursor.lastrowid,)).fetchone()
        except sqlite3.IntegrityError:
            raise HTTPException(409, {"code": "duplicate_student", "message_ko": "이미 방명록에 있는 학번입니다"}) from None
        BROKER.close_form("submitted")
    entry = _entry(row)
    BROKER.publish("guestbook.enter", {"event_id": secrets.token_urlsafe(9), "entry_id": entry["id"],
                                       "name": entry["name"], "gender": entry["gender"], "seed": secrets.randbits(31)})
    return entry


@router.delete("/guestbook/{entry_id}", status_code=204, dependencies=[Depends(require_operator)])
async def remove_visitor(entry_id: int) -> Response:
    with _DB_LOCK, _connect() as connection:
        removed = connection.execute("DELETE FROM guestbook WHERE id = ?", (entry_id,)).rowcount
    if not removed:
        raise HTTPException(404, {"code": "not_found", "message_ko": "방명록에 없는 항목입니다"})
    return Response(status_code=204)
