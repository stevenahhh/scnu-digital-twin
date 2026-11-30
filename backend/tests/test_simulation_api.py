import pytest
from fastapi.testclient import TestClient

from common.campus_auth import authenticate, issue_token
from simulation.main import app


@pytest.fixture
def admin_headers(monkeypatch):
    monkeypatch.setenv("SCNU_AUTH_SECRET", "simulation-api-test-secret")
    return {"Authorization": f"Bearer {issue_token(authenticate('admin', '12341234'))['token']}"}


def test_health_and_simulation_controls(admin_headers):
    with TestClient(app, headers=admin_headers) as client:
        assert client.get("/health").status_code == 200
        started = client.post(
            "/api/simulation/start",
            json={"scenario": "normal", "counts": {"car": 1, "person": 1, "scooter": 1}},
        )
        assert started.status_code == 200
        assert started.json()["status"] == "running"
        entities = client.get("/api/simulation/entities").json()["entities"]
        assert entities
        details = client.get(f"/api/simulation/agents/{entities[0]['id']}")
        assert details.status_code == 200
        assert details.json()["trajectory"]
        assert details.json()["origin_name"]
        assert client.post("/api/simulation/pause").json()["status"] == "paused"
        assert client.post("/api/simulation/resume").json()["status"] == "running"
        assert client.post("/api/simulation/reset").json()["status"] == "stopped"


def test_websocket_sends_simulation_update(admin_headers):
    with TestClient(app, headers=admin_headers) as client:
        client.post("/api/simulation/start", json={"counts": {"car": 1, "person": 1, "scooter": 1}})
        with client.websocket_connect("/ws/simulation") as websocket:
            payload = websocket.receive_json()
            assert payload["type"] == "simulation_update"
            assert {entity["type"] for entity in payload["entities"]} == {"car", "person", "scooter"}
        client.post("/api/simulation/reset")


D4_ENTRANCE = (-12.59, 1.87)
D3_ENTRANCE = (93.64, -49.81)


def route_query(start, end, **extra):
    params = {"from_x": start[0], "from_z": start[1], "to_x": end[0], "to_z": end[1], **extra}
    return "/api/simulation/route?" + "&".join(f"{key}={value}" for key, value in params.items())


def test_route_between_buildings_follows_the_walking_network():
    with TestClient(app) as client:
        response = client.get(route_query(D4_ENTRANCE, D3_ENTRANCE, from_id="BLD_D4", to_id="BLD_D3"))
        assert response.status_code == 200
        body = response.json()
        assert body["estimated"] is True
        assert body["points"][0] == list(D4_ENTRANCE) and body["points"][-1] == list(D3_ENTRANCE)
        assert len(body["points"]) > 2 and body["edge_ids"]
        straight = ((D4_ENTRANCE[0] - D3_ENTRANCE[0]) ** 2 + (D4_ENTRANCE[1] - D3_ENTRANCE[1]) ** 2) ** 0.5
        assert straight <= body["length_m"] < straight * 3
        assert body["walking_minutes"] >= 1


def test_route_rejects_requests_it_cannot_answer():
    with TestClient(app) as client:
        assert client.get(route_query(D4_ENTRANCE, D4_ENTRANCE)).status_code == 422
        assert client.get(route_query(D4_ENTRANCE, (5000.0, 5000.0))).status_code == 422
        assert client.get(route_query(D4_ENTRANCE, ("nan", 0.0))).status_code == 422
        assert client.get("/api/simulation/route?from_x=0&from_z=0").status_code == 422
