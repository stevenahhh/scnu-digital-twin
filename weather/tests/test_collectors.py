from datetime import datetime, timezone
from pathlib import Path
import sys
import time

import pytest

sys.path.insert(0, str(Path(__file__).parents[1]))

import weather.collectors.air_quality as air_quality
import weather.collectors.kma_current as kma_current
import weather.collectors.kma_forecast as kma_forecast
import weather.collectors.kma_nowcast as kma_nowcast
from weather.collectors.upstream import UpstreamError


def response(items, *, code="00"):
    return {
        "response": {
            "header": {"resultCode": code},
            "body": {"items": {"item": items}},
        }
    }


def test_kma_current_parses_observed_at_and_retries_no_data(monkeypatch):
    calls = []

    def fake_request(source, url, params, **kwargs):
        calls.append((source, url, params, kwargs))
        if len(calls) == 1:
            raise UpstreamError(source, "no_data", "not published")
        return response([{"category": "T1H", "obsrValue": "21.5"}])

    monkeypatch.setattr(kma_current.config, "KMA_SERVICE_KEY", "test-key")
    monkeypatch.setattr(kma_current, "request_json", fake_request)

    result = kma_current.fetch_kma_current(datetime(2025, 1, 2, 4, 30))

    assert len(calls) == 2
    # 04:30 asks for the 04:00 observation first (published at 04:10) and falls back an hour on no_data
    assert calls[0][2]["base_time"] == "0400"
    assert calls[1][2]["base_time"] == "0300"
    assert calls[0][3]["connect_timeout"] == kma_current.config.WEATHER_UPSTREAM_CONNECT_TIMEOUT_S
    assert result["observed_at"] == "2025-01-02T03:00:00+09:00"
    assert result["temperature"] == 21.5


@pytest.mark.parametrize("items_payload", ["", None, {"item": []}])
def test_kma_current_treats_an_empty_items_payload_as_no_data(monkeypatch, items_payload):
    calls = []

    def fake_request(source, url, params, **kwargs):
        calls.append(params["base_time"])
        return {"response": {"header": {"resultCode": "00"}, "body": {"items": items_payload}}}

    monkeypatch.setattr(kma_current.config, "KMA_SERVICE_KEY", "test-key")
    monkeypatch.setattr(kma_current, "request_json", fake_request)

    with pytest.raises(UpstreamError) as error:
        kma_current.fetch_kma_current(datetime(2025, 1, 2, 4, 30))

    assert error.value.kind == "no_data"
    # base times follow the 10-minute publication rule (see the base-time test): 04:30 -> 0400, then 0300
    assert calls == ["0400", "0300"]


def test_kma_current_accepts_a_single_item_object(monkeypatch):
    monkeypatch.setattr(kma_current.config, "KMA_SERVICE_KEY", "test-key")
    monkeypatch.setattr(kma_current, "request_json", lambda *args, **kwargs: response({"category": "T1H", "obsrValue": "18.0"}))

    result = kma_current.fetch_kma_current(datetime(2025, 1, 2, 4, 30))

    assert result["temperature"] == 18.0


@pytest.mark.parametrize("error_kind", ["timeout", "connection"])
def test_kma_current_does_not_retry_transport_errors(monkeypatch, error_kind):
    calls = []

    def fake_request(source, url, params, **kwargs):
        calls.append(params)
        raise UpstreamError(source, error_kind, "failed")

    monkeypatch.setattr(kma_current.config, "KMA_SERVICE_KEY", "test-key")
    monkeypatch.setattr(kma_current, "request_json", fake_request)
    with pytest.raises(UpstreamError) as caught:
        kma_current.fetch_kma_current(datetime(2025, 1, 2, 4, 30))
    assert caught.value.kind == error_kind
    assert len(calls) == 1


def test_collectors_reject_missing_keys_before_request(monkeypatch):
    def unexpected(*args, **kwargs):
        pytest.fail("request must not be made without a key")

    for module, key in (
        (kma_current, "KMA_SERVICE_KEY"),
        (kma_forecast, "KMA_SERVICE_KEY"),
        (air_quality, "AIRKOREA_SERVICE_KEY"),
    ):
        monkeypatch.setattr(module.config, key, "")
        monkeypatch.setattr(module, "request_json", unexpected)
    with pytest.raises(UpstreamError, match="missing_key"):
        kma_current.fetch_kma_current(datetime(2025, 1, 2, 4, 30))
    with pytest.raises(UpstreamError, match="missing_key"):
        kma_forecast.fetch_kma_forecast(now=datetime(2025, 1, 2, 4, 30))
    with pytest.raises(UpstreamError, match="missing_key"):
        air_quality.fetch_air_quality()


def test_air_quality_parses_data_time_and_empty_items(monkeypatch):
    monkeypatch.setattr(air_quality.config, "AIRKOREA_SERVICE_KEY", "test-key")
    monkeypatch.setattr(
        air_quality,
        "request_json",
        lambda *args, **kwargs: response(
            [{"dataTime": "2025-01-02 03:00", "pm10Value": "12", "pm25Value": "4"}]
        ),
    )
    result = air_quality.fetch_air_quality()
    assert result["observed_at"] == "2025-01-02T03:00:00+09:00"
    assert result["pm10"] == 12
    assert result["pm25"] == 4

    monkeypatch.setattr(
        air_quality, "request_json", lambda *args, **kwargs: response([])
    )
    with pytest.raises(UpstreamError) as caught:
        air_quality.fetch_air_quality()
    assert caught.value.kind == "no_data"


def test_air_quality_maps_midnight_24_00_and_rejects_bad_times(monkeypatch):
    monkeypatch.setattr(air_quality.config, "AIRKOREA_SERVICE_KEY", "test-key")
    monkeypatch.setattr(
        air_quality,
        "request_json",
        lambda *args, **kwargs: response([{"dataTime": "2025-01-01 24:00", "pm10Value": "9"}]),
    )
    assert air_quality.fetch_air_quality()["observed_at"] == "2025-01-02T00:00:00+09:00"

    monkeypatch.setattr(
        air_quality,
        "request_json",
        lambda *args, **kwargs: response([{"dataTime": "not-a-time", "pm10Value": "9"}]),
    )
    with pytest.raises(UpstreamError) as caught:
        air_quality.fetch_air_quality()
    assert caught.value.kind == "malformed"


def test_kma_forecast_adds_observed_at(monkeypatch):
    monkeypatch.setattr(kma_forecast.config, "KMA_SERVICE_KEY", "test-key")
    monkeypatch.setattr(
        kma_forecast,
        "request_json",
        lambda *args, **kwargs: response(
            [{"fcstDate": "20250102", "fcstTime": "0600", "category": "TMP", "fcstValue": "5"}]
        ),
    )
    result = kma_forecast.fetch_kma_forecast(
        now=datetime(2025, 1, 2, 4, 30), limit=None
    )
    assert result[0]["observed_at"] == "2025-01-02T02:00:00+09:00"
    assert result[0]["temperature"] == 5


def test_upstream_classifies_xml_auth(monkeypatch):
    monkeypatch.setattr(kma_current.config, "KMA_SERVICE_KEY", "test-key")

    def fake_request(source, url, params, **kwargs):
        raise UpstreamError(source, "auth", "XML returnReasonCode 30")

    monkeypatch.setattr(kma_current, "request_json", fake_request)
    with pytest.raises(UpstreamError) as caught:
        kma_current.fetch_kma_current(datetime(2025, 1, 2, 4, 30))
    assert caught.value.kind == "auth"


def _process_in_utc(monkeypatch):
    import time
    monkeypatch.setenv("TZ", "UTC")
    time.tzset()


@pytest.mark.skipif(not hasattr(time, "tzset"), reason="time.tzset is POSIX-only: Windows cannot switch the process zone")
def test_base_times_follow_korean_time_on_a_utc_server(monkeypatch):
    import time
    _process_in_utc(monkeypatch)
    try:
        kst_now = datetime.now(kma_current.KST)
        assert kma_current.get_latest_base_datetime() == kma_current.get_latest_base_datetime(kst_now.replace(tzinfo=None))
        assert kma_forecast.get_latest_forecast_base_datetime() == kma_forecast.get_latest_forecast_base_datetime(kst_now.replace(tzinfo=None))
        # an aware time in another zone is read on the Korean clock
        utc_noon = datetime(2025, 1, 2, 3, 30, tzinfo=timezone.utc)
        # The observation of the hour is published 10 minutes after it (checked against the live API on 2026-12-02:
        # at 20:18 KST base_time 2000 returned resultCode 00), so 12:30 KST asks for 1200, not 1100.
        assert kma_current.get_latest_base_datetime(utc_noon) == ("20250102", "1200")
        assert kma_forecast.get_latest_forecast_base_datetime(utc_noon) == ("20250102", "1100")
    finally:
        monkeypatch.delenv("TZ")
        time.tzset()


@pytest.mark.parametrize("now, expected", [
    (datetime(2026, 12, 2, 20, 5), ("20261202", "1900")),
    (datetime(2026, 12, 2, 20, 10), ("20261202", "2000")),
    (datetime(2026, 12, 2, 0, 9), ("20261201", "2300")),
])
def test_current_observation_is_asked_for_ten_minutes_after_the_hour(now, expected):
    assert kma_current.get_latest_base_datetime(now) == expected


@pytest.mark.parametrize("now, expected", [
    (datetime(2026, 12, 2, 20, 18), ("20261202", "1930")),
    (datetime(2026, 12, 2, 20, 44), ("20261202", "1930")),
    (datetime(2026, 12, 2, 20, 45), ("20261202", "2030")),
    (datetime(2026, 12, 2, 0, 10), ("20261201", "2330")),
])
def test_nowcast_base_is_the_latest_half_hour_issue_fifteen_minutes_after_it(now, expected):
    assert kma_nowcast.get_latest_nowcast_base_datetime(now) == expected


def test_nowcast_parses_sky_and_precipitation_per_hour_and_retries_no_data(monkeypatch):
    calls = []

    def fake_request(source, url, params, **kwargs):
        calls.append(params["base_time"])
        if len(calls) == 1:
            raise UpstreamError(source, "no_data", "not published")
        return response([
            {"category": "SKY", "fcstDate": "20261202", "fcstTime": "2000", "fcstValue": "3"},
            {"category": "PTY", "fcstDate": "20261202", "fcstTime": "2000", "fcstValue": "0"},
            {"category": "SKY", "fcstDate": "20261202", "fcstTime": "2100", "fcstValue": "4"},
            {"category": "PTY", "fcstDate": "20261202", "fcstTime": "2100", "fcstValue": "1"},
            {"category": "T1H", "fcstDate": "20261202", "fcstTime": "2100", "fcstValue": "15"},
        ])

    monkeypatch.setattr(kma_nowcast.config, "KMA_SERVICE_KEY", "test-key")
    monkeypatch.setattr(kma_nowcast, "request_json", fake_request)

    result = kma_nowcast.fetch_kma_nowcast(datetime(2026, 12, 2, 20, 50))

    assert calls == ["2030", "1930"]
    assert result["observed_at"] == "2026-12-02T19:30:00+09:00"
    assert result["rows"] == [
        {"timestamp": "20261202T2000", "sky": "구름많음", "sky_code": 3, "precipitation_type": 0},
        {"timestamp": "20261202T2100", "sky": "흐림", "sky_code": 4, "precipitation_type": 1},
    ]
