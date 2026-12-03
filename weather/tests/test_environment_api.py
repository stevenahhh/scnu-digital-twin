from __future__ import annotations

from weather.api import app as weather_app
from weather.collectors.upstream import UpstreamError
from weather.collectors import cache as cache_module
from weather.collectors.cache import TTLCache


def test_zone_environment_keeps_the_kma_observation_time_next_to_the_airkorea_time() -> None:
    weather = {"timestamp": "20261202T1500", "observed_at": "2026-12-02T15:00:00+09:00", "temperature": 18.0,
               "humidity": 70.0, "wind_speed": 1.5}
    air_quality = {"pm10": 33.0, "observed_at": "2026-12-02T16:00:00+09:00", "air_quality_source": "airkorea"}

    base = weather_app._build_zone_environment(weather, air_quality)["base_weather"]

    assert base["observed_at"] == "2026-12-02T15:00:00+09:00"
    assert base["air_quality_observed_at"] == "2026-12-02T16:00:00+09:00"
    assert base["pm10"] == 33.0


def test_zone_environment_keeps_weather_when_air_quality_is_unavailable(monkeypatch) -> None:
    weather = {
        "timestamp": "20260820T1200",
        "temperature": 31.2,
        "humidity": 64.0,
        "wind_speed": 1.8,
    }

    def fail_air_quality() -> dict:
        raise UpstreamError("airkorea", "http_error", "429 Too Many Requests")

    monkeypatch.setattr(weather_app, "fetch_air_quality", fail_air_quality)
    monkeypatch.setattr(weather_app, "WEATHER_CACHE", TTLCache())

    air_quality, freshness = weather_app._get_air_quality()
    result = weather_app._build_zone_environment(weather, air_quality)

    assert freshness == {"stale": True, "error": "http_error"}
    assert result["base_weather"]["temperature"] == 31.2
    assert result["base_weather"]["air_quality_source"] == "unavailable"
    assert result["base_weather"]["pm10"] is None
    assert result["summary"]["air_quality_status"] == "정보 없음"


def test_current_sky_comes_from_the_forecast_row_of_the_current_hour() -> None:
    from datetime import datetime
    from weather.processors.weather_timeline import KST, current_sky_from_forecast

    rows = [
        {"timestamp": "20261202T1500", "sky": "구름많음", "precipitation_type": 0},
        {"timestamp": "20261202T1600", "sky": "흐림", "precipitation_type": 0},
    ]
    now = datetime(2026, 12, 2, 15, 54, tzinfo=KST)

    sky = current_sky_from_forecast(rows, {"cloud_cover": 0.1, "precipitation_type": 0}, now)
    assert sky == {"sky": "구름많음", "sky_cloud_cover": 0.55, "sky_forecast_at": "20261202T1500", "sky_source": "kma_forecast"}

    # current rain outweighs a clearer forecast sky
    rainy = current_sky_from_forecast(rows, {"cloud_cover": 0.9, "precipitation_type": 1}, now)
    assert rainy["sky_cloud_cover"] == 0.9

    # no row for this hour: nothing is added
    assert current_sky_from_forecast(rows, {"cloud_cover": 0.1}, datetime(2026, 12, 2, 18, 5, tzinfo=KST)) == {}


def test_nowcast_sky_and_precipitation_of_the_current_hour_override_the_forecast_sky() -> None:
    from datetime import datetime

    from weather.processors.weather_timeline import KST, current_sky_from_nowcast

    nowcast = {"observed_at": "2026-12-02T19:30:00+09:00", "rows": [
        {"timestamp": "20261202T2000", "sky": "구름많음", "sky_code": 3, "precipitation_type": 0},
        {"timestamp": "20261202T2100", "sky": "흐림", "sky_code": 4, "precipitation_type": 3},
    ]}
    current = {"cloud_cover": 0.1, "precipitation_type": 0}

    now = current_sky_from_nowcast(nowcast, current, datetime(2026, 12, 2, 20, 18, tzinfo=KST))
    assert now == {"sky": "구름많음", "sky_cloud_cover": 0.55, "sky_forecast_at": "20261202T2000",
                   "sky_source": "kma_nowcast", "nowcast_precipitation_type": 0}

    # past the issue's first hour the nearest hour is used, here 21:00 with snow
    later = current_sky_from_nowcast(nowcast, current, datetime(2026, 12, 2, 20, 50, tzinfo=KST))
    assert later["sky_forecast_at"] == "20261202T2100"
    assert later["nowcast_precipitation_type"] == 3
    assert later["sky_cloud_cover"] == 0.85

    # nothing within an hour, or no nowcast at all: nothing is added
    assert current_sky_from_nowcast(nowcast, current, datetime(2026, 12, 2, 23, 0, tzinfo=KST)) == {}
    assert current_sky_from_nowcast(None, current) == {}


def test_a_new_nowcast_precipitation_type_is_served_after_one_minute(monkeypatch) -> None:
    from types import SimpleNamespace

    clock = {"now": 1_800_000_000.0}
    issued = {"pty": 1}
    monkeypatch.setattr(cache_module, "time", SimpleNamespace(time=lambda: clock["now"]))
    monkeypatch.setattr(weather_app.config, "WEATHER_CACHE_TTL_KMA_NOWCAST_S", 60)
    monkeypatch.setattr(weather_app, "WEATHER_CACHE", TTLCache())
    monkeypatch.setattr(weather_app, "fetch_kma_nowcast", lambda: {
        "observed_at": "2026-12-03T10:30:00+09:00",
        "rows": [{"timestamp": "20261203T1100", "sky_code": 4, "precipitation_type": issued["pty"]}],
    })

    def served_pty() -> int:
        nowcast, _ = weather_app._get_nowcast()
        return nowcast["rows"][0]["precipitation_type"]

    assert served_pty() == 1
    issued["pty"] = 3
    clock["now"] += 59
    assert served_pty() == 1
    clock["now"] += 1
    assert served_pty() == 3
