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


def test_operator_routes_need_the_operator_key(api) -> None:
    assert api.get("/guestbook").status_code == 401
    assert api.post("/guestbook", json=visitor(), headers={"X-Operator-Key": "wrong"}).status_code == 401
    assert api.post("/live/ping", headers={"X-Operator-Key": "wrong"}).status_code == 401
    # an admin account token is not an operator key
    admin = api.post("/auth/login", json={"id": "admin", "password": "12341234"}).json()["token"]
    assert api.post("/guestbook", json=visitor(), headers={"Authorization": f"Bearer {admin}"}).status_code == 401


def test_operator_routes_are_off_without_a_configured_key(api, monkeypatch) -> None:
    monkeypatch.delenv("SCNU_OPERATOR_KEY")
    response = api.get("/guestbook", headers=OPERATOR)
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "operator_disabled"


def test_a_visitor_is_written_once_and_listed(api) -> None:
    created = api.post("/guestbook", json=visitor(), headers=OPERATOR)
    assert created.status_code == 201
    entry = created.json()
    assert entry["student_id"] == "20239901"
    assert entry["name"] == "김순천"
    assert entry["grade"] == 3
    assert entry["gender"] == "female"
    listed = api.get("/guestbook", headers=OPERATOR).json()["entries"]
    assert [item["id"] for item in listed] == [entry["id"]]


@pytest.mark.parametrize("variant", ["20239901", " 20239901 ", "2023-9901", "２０２３９９０１"])
def test_the_same_student_id_in_any_spelling_is_a_duplicate(api, variant) -> None:
    assert api.post("/guestbook", json=visitor(), headers=OPERATOR).status_code == 201
    duplicate = api.post("/guestbook", json=visitor(student_id=variant, name="다른이름"), headers=OPERATOR)
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["code"] == "duplicate_student"
    assert len(api.get("/guestbook", headers=OPERATOR).json()["entries"]) == 1


def test_the_database_itself_refuses_a_second_row_for_a_student(api, tmp_path) -> None:
    api.post("/guestbook", json=visitor(), headers=OPERATOR)
    with sqlite3.connect(tmp_path / "guestbook.sqlite3") as connection:
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "INSERT INTO guestbook (student_id, grade, name, gender, created_at) VALUES ('20239901', 1, 'x', 'male', 'now')")


@pytest.mark.parametrize("field, value", [
    ("student_id", "12ab"), ("student_id", "1234567"), ("grade", 0), ("grade", 7),
    ("name", ""), ("name", "   "), ("name", "가" * 21), ("gender", "other"),
])
def test_invalid_visitors_are_rejected(api, field, value) -> None:
    assert api.post("/guestbook", json=visitor(**{field: value}), headers=OPERATOR).status_code == 422


def test_removing_a_visitor_frees_the_student_id_and_plays_nothing(api) -> None:
    entry = api.post("/guestbook", json=visitor(), headers=OPERATOR).json()
    queue = guestbook.BROKER.subscribe("viewer-a")
    assert api.delete(f"/guestbook/{entry['id']}", headers=OPERATOR).status_code == 204
    assert queue.empty()
    assert api.delete(f"/guestbook/{entry['id']}", headers=OPERATOR).status_code == 404
    assert api.post("/guestbook", json=visitor(), headers=OPERATOR).status_code == 201


def test_a_new_visitor_is_broadcast_to_every_viewer_without_the_student_id(api) -> None:
    first, second = guestbook.BROKER.subscribe("viewer-a"), guestbook.BROKER.subscribe("viewer-b")
    entry = api.post("/guestbook", json=visitor(), headers=OPERATOR).json()
    for queue in (first, second):
        event = queue.get_nowait()
        assert event["type"] == "guestbook.enter"
        assert event["data"]["entry_id"] == entry["id"]
        assert event["data"]["name"] == "김순천"
        assert event["data"]["gender"] == "female"
        assert "student_id" not in event["data"]
    # a duplicate does not play the entrance again
    api.post("/guestbook", json=visitor(), headers=OPERATOR)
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
