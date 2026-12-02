import json

from fastapi.testclient import TestClient

from simulation import main
from simulation.simulation_engine import DATA_DIR, SimulationEngine


SCENARIOS = json.loads((DATA_DIR / "sample_scenario.json").read_text(encoding="utf-8"))
CALM = SCENARIOS["scenarios"]["exhibition_calm"]
NORMAL = SCENARIOS["scenarios"]["normal"]


def _event_count(engine: SimulationEngine, scenario: str, seconds: float) -> int:
    engine.configure(scenario)
    engine.start()
    count = 0
    for _ in range(int(seconds / 0.1)):
        engine.step(0.1)
        count += len(engine.last_step_events)
    return count


def test_server_autostarts_the_calm_scenario():
    assert SCENARIOS["autostart"] == "exhibition_calm"
    assert CALM["risk_events_enabled"] is True


def test_calm_scenario_lowers_every_risk_knob_against_normal():
    for agent_type in ("car", "person", "scooter"):
        assert CALM["counts"][agent_type] < NORMAL["counts"][agent_type]
    assert CALM["speed_multiplier"] < NORMAL["speed_multiplier"]
    assert CALM["probability_caps"]["jaywalking_probability"] < NORMAL["jaywalking_probability"]
    assert CALM["car"]["aggressive_ratio"] == 0
    assert CALM["scooter"]["aggressive_ratio"] == 0


def test_calm_agents_follow_the_caps_and_never_draw_aggressive_profiles():
    engine = SimulationEngine(seed=7)
    engine.configure("exhibition_calm")
    engine.start()
    for _ in range(50):
        engine.step(0.1)
    entities = list(engine.entities.values())
    assert entities
    assert not any(entity["jaywalking"] or entity["wrong_way"] for entity in entities)
    assert all(entity["behavior_profile"]["name"] != "aggressive" for entity in entities)


def test_calm_scenario_raises_far_fewer_risk_events_than_normal():
    normal = _event_count(SimulationEngine(seed=42), "normal", 20)
    calm = _event_count(SimulationEngine(seed=42), "exhibition_calm", 20)
    assert normal > 0
    assert calm * 10 <= normal


def test_api_runs_the_calm_scenario_with_no_client_starting_it():
    with TestClient(main.app) as client:
        status = client.get("/api/simulation/status").json()
    assert status["status"] == "running"
    assert status["scenario"] == "exhibition_calm"
    assert status["autostart"] == {"enabled": True, "scenario": "exhibition_calm", "keepalive_seconds": 60.0}


def test_keep_alive_resumes_a_paused_server_after_the_idle_window(monkeypatch):
    monkeypatch.setenv("SIMULATION_KEEPALIVE_SECONDS", "30")
    engine = main._engine()
    engine.start(scenario_name="exhibition_calm")
    engine.pause()
    idle_since = main._keep_alive(100.0, None)
    assert idle_since == 100.0
    assert main._keep_alive(129.0, idle_since) == 100.0
    assert engine.status == "paused"
    assert main._keep_alive(130.0, idle_since) is None
    assert engine.status == "running"


def test_keep_alive_restarts_a_stopped_server_and_respects_the_off_switch(monkeypatch):
    engine = main._engine()
    engine.reset()
    assert main._keep_alive(0.0, main._keep_alive(-100.0, None)) is None
    assert engine.status == "running"

    monkeypatch.setenv("SIMULATION_AUTOSTART", "0")
    engine.reset()
    assert main._keep_alive(10_000.0, 0.0) is None
    assert engine.status == "stopped"
