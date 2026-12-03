import pytest


@pytest.fixture(autouse=True)
def _isolated_simulation_state(tmp_path, monkeypatch):
    monkeypatch.setenv("SIMULATION_STATE_FILE", str(tmp_path / "simulation-scenario.json"))
