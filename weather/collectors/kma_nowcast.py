"""KMA ultra-short-term forecast (getUltraSrtFcst): sky state and precipitation type for the next six hours.

The issue of HH:30 covers HH+1:00 onwards and is published about 15 minutes later, so it is the freshest KMA view
of the sky and of rain or snow "now" (the observation service carries no sky state, and the short-term forecast
issues only eight times a day). Values are forecasts; callers label them as such.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import config
from .kma_current import korean_wall_clock
from .kma_forecast import SKY_MAP, _parse_int
from .upstream import UpstreamError, request_json

BASE_URL = config.KMA_BASE_URL + "/1360000/VilageFcstInfoService_2.0/getUltraSrtFcst"
KST = timezone(timedelta(hours=9))
PUBLISH_DELAY = timedelta(minutes=15)


def get_latest_nowcast_base_datetime(now: datetime | None = None) -> tuple[str, str]:
    ready = korean_wall_clock(now) - PUBLISH_DELAY
    base = ready if ready.minute >= 30 else ready - timedelta(hours=1)
    return base.strftime("%Y%m%d"), base.strftime("%H30")


def fetch_kma_nowcast(now: datetime | None = None) -> dict:
    if not config.KMA_SERVICE_KEY:
        raise UpstreamError("KMA", "missing_key", "KMA service key is not configured")
    base_date, base_time = get_latest_nowcast_base_datetime(now)

    def fetch(date: str, time: str) -> list[dict]:
        params = {
            "serviceKey": config.KMA_SERVICE_KEY,
            "pageNo": 1,
            "numOfRows": 200,
            "dataType": "JSON",
            "base_date": date,
            "base_time": time,
            "nx": config.KMA_NX,
            "ny": config.KMA_NY,
        }
        data = request_json(
            "KMA",
            BASE_URL,
            params,
            connect_timeout=config.WEATHER_UPSTREAM_CONNECT_TIMEOUT_S,
            read_timeout=config.WEATHER_UPSTREAM_READ_TIMEOUT_S,
        )
        payload = data["response"]["body"]["items"]
        items = payload.get("item", []) if isinstance(payload, dict) else payload
        if not items:
            raise UpstreamError("KMA", "no_data", "No ultra-short-term forecast returned")
        return items

    try:
        items = fetch(base_date, base_time)
    except UpstreamError as exc:
        if exc.kind != "no_data":
            raise
        previous = datetime.strptime(f"{base_date}{base_time}", "%Y%m%d%H%M") - timedelta(hours=1)
        base_date, base_time = previous.strftime("%Y%m%d"), previous.strftime("%H%M")
        items = fetch(base_date, base_time)

    rows: dict[str, dict] = {}
    for item in items:
        if item["category"] not in ("SKY", "PTY"):
            continue
        timestamp = f"{item['fcstDate']}T{item['fcstTime']}"
        row = rows.setdefault(timestamp, {"timestamp": timestamp, "sky": None, "sky_code": None, "precipitation_type": None})
        if item["category"] == "SKY":
            row["sky_code"] = _parse_int(item["fcstValue"])
            row["sky"] = SKY_MAP.get(str(item["fcstValue"]), str(item["fcstValue"]))
        else:
            row["precipitation_type"] = _parse_int(item["fcstValue"])
    observed_at = datetime.strptime(f"{base_date}{base_time}", "%Y%m%d%H%M").replace(tzinfo=KST).isoformat()
    return {"observed_at": observed_at, "rows": [rows[key] for key in sorted(rows)]}
