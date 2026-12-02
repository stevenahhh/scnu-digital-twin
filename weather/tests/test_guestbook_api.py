from __future__ import annotations

import asyncio
import sqlite3

import pytest
from fastapi.testclient import TestClient

from weather.api import guestbook
from weather.api.app import create_app

OPERATOR_KEY = "operator-test-key-0123456789"
OPERATOR = {"X-Operator-Key": OPERATOR_KEY}


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("SCNU_AUTH_SECRET", "guestbook-test-secret")
    monkeypatch.setenv("WEATHER_ENERGY_DB", str(tmp_path / "energy.sqlite3"))
    monkeypatch.setenv("GUESTBOOK_DB", str(tmp_path / "guestbook.sqlite3"))
    monkeypatch.setenv("SCNU_OPERATOR_KEY", OPERATOR_KEY)
    guestbook.BROKER.reset()
    with TestClient(create_app()) as client:
        yield client


def visitor(**overrides) -> dict:
    body = {"student_id": "20239901", "grade": 3, "name": "김순천", "gender": "female"}
    body.update(overrides)
    return body


def open_form(api) -> dict:
    response = api.post("/guestbook/form", headers=OPERATOR)
    assert response.status_code == 201
    return response.json()


def submit(api, request_id: str, **overrides):
    # the public screen submits with no operator key and no account token
    return api.post("/guestbook/visitors", json={**visitor(**overrides), "request_id": request_id})


def write(api, **overrides):
    return submit(api, open_form(api)["request_id"], **overrides)


def test_operator_routes_need_the_operator_key(api) -> None:
    assert api.get("/guestbook").status_code == 401
    assert api.post("/guestbook/form", headers={"X-Operator-Key": "wrong"}).status_code == 401
    assert api.delete("/guestbook/form", headers={"X-Operator-Key": "wrong"}).status_code == 401
    assert api.post("/live/ping", headers={"X-Operator-Key": "wrong"}).status_code == 401
    # an admin account token is not an operator key
    admin = api.post("/auth/login", json={"id": "admin", "password": "12341234"}).json()["token"]
    assert api.post("/guestbook/form", headers={"Authorization": f"Bearer {admin}"}).status_code == 401


def test_operator_routes_are_off_without_a_configured_key(api, monkeypatch) -> None:
    monkeypatch.delenv("SCNU_OPERATOR_KEY")
    response = api.get("/guestbook", headers=OPERATOR)
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "operator_disabled"


def test_a_public_screen_cannot_write_without_an_open_form(api) -> None:
    for request_id in ("", "made-up"):
        response = submit(api, request_id)
        assert response.status_code == 410
        assert response.json()["detail"]["code"] == "form_closed"
    form = open_form(api)
    assert submit(api, form["request_id"] + "x").status_code == 410
    assert api.get("/guestbook", headers=OPERATOR).json()["entries"] == []


def test_opening_the_form_asks_every_screen_to_show_it(api) -> None:
    first, second = guestbook.BROKER.subscribe("viewer-a"), guestbook.BROKER.subscribe("viewer-b")
    form = open_form(api)
    assert form["viewers"] == 2 and form["ttl_s"] == guestbook.FORM_TTL_S
    for queue in (first, second):
        event = queue.get_nowait()
        assert event["type"] == "guestbook.form.open"
        assert event["data"] == {"request_id": form["request_id"], "ttl_s": guestbook.FORM_TTL_S}
    assert api.get("/live/status", headers=OPERATOR).json()["form"]["request_id"] == form["request_id"]


def test_a_screen_that_connects_while_the_form_is_open_shows_it_too() -> None:
    async def scenario() -> list[str]:
        guestbook.BROKER.reset()
        form = guestbook.BROKER.open_form()
        frames = guestbook.event_stream("late-viewer")
        hello, opened = await anext(frames), await anext(frames)
        await frames.aclose()
        return [hello, opened, form["request_id"]]

    hello, opened, request_id = asyncio.run(scenario())
    assert hello.startswith("event: hello\n")
    assert opened.startswith("event: guestbook.form.open\n") and request_id in opened


def test_a_visitor_is_written_once_and_the_form_is_used_up(api) -> None:
    form = open_form(api)
    created = submit(api, form["request_id"])
    assert created.status_code == 201
    entry = created.json()
    assert (entry["student_id"], entry["name"], entry["grade"], entry["gender"]) == ("20239901", "김순천", 3, "female")
    listed = api.get("/guestbook", headers=OPERATOR).json()["entries"]
    assert [item["id"] for item in listed] == [entry["id"]]
    # the same request cannot write a second visitor
    assert submit(api, form["request_id"], student_id="20239902").status_code == 410
    assert api.get("/live/status", headers=OPERATOR).json()["form"] is None


@pytest.mark.parametrize("variant", ["20239901", " 20239901 ", "2023-9901", "２０２３９９０１"])
def test_the_same_student_id_in_any_spelling_is_a_duplicate(api, variant) -> None:
    assert write(api).status_code == 201
    form = open_form(api)
    duplicate = submit(api, form["request_id"], student_id=variant, name="다른이름")
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["code"] == "duplicate_student"
    assert len(api.get("/guestbook", headers=OPERATOR).json()["entries"]) == 1
    # a refused duplicate leaves the form open so the visitor can correct the id
    assert submit(api, form["request_id"], student_id="20239902").status_code == 201


def test_the_database_itself_refuses_a_second_row_for_a_student(api, tmp_path) -> None:
    write(api)
    with sqlite3.connect(tmp_path / "guestbook.sqlite3") as connection:
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "INSERT INTO guestbook (student_id, grade, name, gender, created_at) VALUES ('20239901', 1, 'x', 'male', 'now')")


@pytest.mark.parametrize("field, value", [
    ("student_id", "12ab"), ("student_id", "1234567"), ("grade", 0), ("grade", 7),
    ("name", ""), ("name", "   "), ("name", "가" * 21), ("gender", "other"),
])
def test_invalid_visitors_are_rejected(api, field, value) -> None:
    assert write(api, **{field: value}).status_code == 422


def test_an_expired_form_takes_no_visitor(api, monkeypatch) -> None:
    form = open_form(api)
    clock = guestbook.time.monotonic() + guestbook.FORM_TTL_S + 1
    monkeypatch.setattr(guestbook.time, "monotonic", lambda: clock)
    assert submit(api, form["request_id"]).status_code == 410
    assert api.get("/live/status", headers=OPERATOR).json()["form"] is None


def test_cancelling_or_reopening_the_form_closes_it_on_every_screen(api) -> None:
    queue = guestbook.BROKER.subscribe("viewer-a")
    first = open_form(api)
    second = open_form(api)
    events = [queue.get_nowait() for _ in range(3)]
    assert [event["type"] for event in events] == ["guestbook.form.open", "guestbook.form.close", "guestbook.form.open"]
    assert events[1]["data"] == {"request_id": first["request_id"], "reason": "replaced"}
    assert submit(api, first["request_id"]).status_code == 410
    assert api.delete("/guestbook/form", headers=OPERATOR).status_code == 204
    assert queue.get_nowait()["data"] == {"request_id": second["request_id"], "reason": "cancelled"}
    assert submit(api, second["request_id"]).status_code == 410
    assert api.delete("/guestbook/form", headers=OPERATOR).status_code == 404


def test_removing_a_visitor_frees_the_student_id_and_plays_nothing(api) -> None:
    entry = write(api).json()
    queue = guestbook.BROKER.subscribe("viewer-a")
    assert api.delete(f"/guestbook/{entry['id']}", headers=OPERATOR).status_code == 204
    assert queue.empty()
    assert api.delete(f"/guestbook/{entry['id']}", headers=OPERATOR).status_code == 404
    assert write(api).status_code == 201


def test_a_written_visitor_closes_the_form_and_enters_on_every_screen_without_the_student_id(api) -> None:
    form = open_form(api)
    first, second = guestbook.BROKER.subscribe("viewer-a"), guestbook.BROKER.subscribe("viewer-b")
    entry = submit(api, form["request_id"]).json()
    for queue in (first, second):
        closed, entered = queue.get_nowait(), queue.get_nowait()
        assert closed == {"type": "guestbook.form.close", "data": {"request_id": form["request_id"], "reason": "submitted"}}
        assert entered["type"] == "guestbook.enter"
        assert entered["data"]["entry_id"] == entry["id"]
        assert entered["data"]["name"] == "김순천"
        assert entered["data"]["gender"] == "female"
        assert "student_id" not in entered["data"]
    # a refused duplicate plays nothing
    duplicate_form = open_form(api)
    first.get_nowait(), second.get_nowait()
    submit(api, duplicate_form["request_id"])
    assert first.empty() and second.empty()


def test_ping_reaches_viewers_and_their_acks_show_in_the_status(api) -> None:
    queue = guestbook.BROKER.subscribe("viewer-a")
    guestbook.BROKER.subscribe("viewer-b")
    ping = api.post("/live/ping", headers=OPERATOR).json()
    assert ping["viewers"] == 2
    event = queue.get_nowait()
    assert event["type"] == "ping" and event["data"]["ping_id"] == ping["ping_id"]
    assert api.post("/live/ack", json={"ping_id": ping["ping_id"], "client_id": "viewer-a"}).status_code == 204
    # an ack for an unknown ping or from a client that is not connected is refused
    assert api.post("/live/ack", json={"ping_id": "nope", "client_id": "viewer-a"}).status_code == 404
    assert api.post("/live/ack", json={"ping_id": ping["ping_id"], "client_id": "ghost"}).status_code == 404
    status = api.get("/live/status", headers=OPERATOR).json()
    assert status["viewers"] == 2
    assert status["last_ping"]["ping_id"] == ping["ping_id"]
    assert [ack["client_id"] for ack in status["last_ping"]["acks"]] == ["viewer-a"]
    assert status["last_ping"]["acks"][0]["rtt_ms"] >= 0


def test_unsubscribing_drops_the_viewer(api) -> None:
    guestbook.BROKER.subscribe("viewer-a")
    guestbook.BROKER.unsubscribe("viewer-a")
    assert api.get("/live/status", headers=OPERATOR).json()["viewers"] == 0


def test_the_event_stream_registers_a_viewer_and_sends_hello() -> None:
    async def scenario() -> list[str]:
        guestbook.BROKER.reset()
        frames = guestbook.event_stream("viewer-sse")
        first = await anext(frames)
        assert guestbook.BROKER.viewer_count() == 1
        guestbook.BROKER.publish("ping", {"ping_id": "p1"})
        second = await anext(frames)
        await frames.aclose()
        assert guestbook.BROKER.viewer_count() == 0
        return [first, second]

    first, second = asyncio.run(scenario())
    assert first.startswith("event: hello\n")
    assert second.startswith("event: ping\n") and '"ping_id": "p1"' in second


def test_remote_commands_need_the_operator_key_and_a_known_kind(api) -> None:
    assert api.post("/live/command", json={"kind": "assistant.open"}).status_code == 401
    assert api.post("/live/command", json={"kind": "assistant.open"}, headers={"X-Operator-Key": "wrong"}).status_code == 401
    assert api.post("/live/command", json={"kind": "shell.exec", "args": {}}, headers=OPERATOR).status_code == 422
    big = {"text": "가" * 3000}
    assert api.post("/live/command", json={"kind": "assistant.ask", "args": big}, headers=OPERATOR).status_code == 422


def test_the_operator_can_send_every_screen_into_the_idle_airshot(api) -> None:
    queue = guestbook.BROKER.subscribe("viewer-idle")
    sent = api.post("/live/command", json={"kind": "screen.idle"}, headers=OPERATOR)
    assert sent.status_code == 200
    event = queue.get_nowait()
    assert event["type"] == "ui.command"
    assert event["data"]["kind"] == "screen.idle" and event["data"]["args"] == {}


def test_a_remote_command_reaches_every_screen_once(api) -> None:
    first, second = guestbook.BROKER.subscribe("viewer-a"), guestbook.BROKER.subscribe("viewer-b")
    sent = api.post("/live/command", json={"kind": "assistant.ask", "args": {"text": "지금 캠퍼스 날씨"}}, headers=OPERATOR)
    assert sent.status_code == 200
    body = sent.json()
    assert body["viewers"] == 2 and body["command_id"]
    for queue in (first, second):
        event = queue.get_nowait()
        assert event == {"type": "ui.command", "data": {"command_id": body["command_id"], "kind": "assistant.ask", "args": {"text": "지금 캠퍼스 날씨"}}}
        assert queue.empty()
