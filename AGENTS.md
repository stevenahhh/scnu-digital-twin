# PROJECT KNOWLEDGE BASE

**Generated:** 2026-07-29
**Commit:** 883bad1
**Branch:** dev

## OVERVIEW

SCNU campus digital-twin prototype: a React/Three.js dashboard (Main) with a
student screen and an admin screen behind one login, a frozen VWorld entry, a
FastAPI weather/microclimate service, a traffic simulation service, and local computer-vision and safety
proofs of concept. JavaScript UI and Python services are separate runtimes
joined by HTTP and shared `BLD_*` element identifiers.

## STRUCTURE

```text
./
├── frontend/                  # Main dashboard (login, student and admin screens); frozen VWorld entry
├── weather/                   # KMA/AirKorea collection and microclimate API
├── car_vision_model/          # YOLO gate counter plus its own React client
├── TrafficSafety/             # Separate OCR/NLP/Streamlit safety PoC
├── common/data/               # Cross-domain campus and element contracts
├── common/campus_auth.py      # Accounts, tokens and the admin-only write rule for both APIs
├── backend/simulation/        # Traffic simulation API on port 8002
├── backend/harness/           # Per-user LLM assistant harness on port 8004 (Claude via Timely)
├── backend/twin_mcp/          # Twin MCP server: labelled digests of weather, vision, simulation
├── docs/                      # Static demonstration artifacts
├── vision_api.py              # Dashboard traffic endpoint on port 8001
├── pytest.ini                 # Root pytest config (weather/tests, backend/tests)
└── README.md                  # Local runbook and Git workflow
```

Ignore `.omo/`, `.playwright-mcp/`, virtual environments, `__pycache__/`, and
build outputs when mapping product code.

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Entry and role routing | `frontend/src/App.jsx` | `index.html`: login, then the screen for the account role |
| Admin (Main) dashboard | `frontend/src/AppMain.jsx` | Every feature; opens for role `admin` |
| Student screen | `frontend/src/student/AppStudent.jsx` | Read-only: map, search, building, status, D4 rooms |
| Login and session | `frontend/src/auth/` | `session.mjs` stores the token and adds it to writes |
| Account auth (server) | `common/campus_auth.py`, `weather/api/auth.py` | `/auth/login`, `/auth/guest`, `/auth/me` |
| VWorld dashboard (frozen) | `frontend/src/AppVWorld.jsx` | `index-vworld.html` route; build only |
| VWorld SDK and selection | `frontend/src/vworld/` | Mapping, camera, marker, loader tests |
| Building/room details | `frontend/src/components/` | D4 section and room status UI |
| Weather HTTP API | `weather/api/app.py` | FastAPI routes and response assembly |
| Microclimate calculations | `weather/processors/` | Radiation, wind, thermal, timeline |
| External weather inputs | `weather/collectors/` | KMA and AirKorea requests |
| Campus data contracts | `common/data/` | IDs and geometry consumed across domains |
| Dashboard traffic feed | `vision_api.py` | `GET /api/traffic`, default port 8001 |
| WebSocket vision demo | `car_vision_model/` | Separate server and React 19 client |
| Traffic simulation | `backend/simulation/main.py` | FastAPI + WebSocket, port 8002 |
| Assistant harness | `backend/harness/main.py`, `backend/harness/loop.py` | `/chat/*` API, turn loop, eval sandbox; see `backend/harness/AGENTS.md` |
| Twin MCP server | `backend/twin_mcp/server.py` | Tools, `twin://` resources, prompts; `python -m twin_mcp` for stdio |
| Building-to-building route | `backend/simulation/guide_network.py`, `frontend/src/navigation/` | `GET /api/simulation/route`; HUD `길찾기` card, route drawn in the scene; estimated |
| Lane and sidewalk keeping | `backend/simulation/surface_keeper.py` | Clamps agents to road/walkable polygons per travel direction |
| Road and building restrictions | `backend/simulation/restriction_manager.py`, `frontend/src/restrictions/` | `RD_*` closures reroute agents, `BLD_*` alerts; kept in memory |
| Guestbook and operator console | `weather/api/guestbook.py`, `frontend/src/operator/` (dashboard: `operator.html` -> `src/operator/app/`), `frontend/src/guestbook/`, `frontend/src/live/` | Operator Mac drives every open screen over SSE; `student_id` UNIQUE in SQLite; entrance scene uses Kenney CC0 characters in `frontend/public/characters/` |
| Idle airshot | `frontend/src/idle/` | 5 min without input (or operator `screen.idle`): 1 s crossfade to a looping drone orbit; one click on the map ends it |
| Safety-report PoC | `TrafficSafety/` | Separate OCR/NLP/Streamlit PoC |

## CODE MAP

| Symbol | Type | Location | Refs | Role |
|---|---|---|---:|---|
| `AppMain` | React component | `frontend/src/AppMain.jsx` | entry | Main Three.js dashboard (admin) |
| `AppStudent` | React component | `frontend/src/student/AppStudent.jsx` | entry | Student screen on the same scene |
| `require_admin_for_writes` | FastAPI dependency | `common/campus_auth.py` | 2 | Public reads, admin-only writes |
| `AppVWorld` | React component | `frontend/src/AppVWorld.jsx` | entry | VWorld-backed dashboard |
| `VWorldRenderer` | React component | `frontend/src/vworld/VWorldRenderer.jsx` | 1 | SDK lifecycle and map selection |
| `BuildingSectionView` | React component | `frontend/src/components/BuildingSectionView.jsx` | 2 | D4 floor/room drill-down |
| `app` | FastAPI app | `weather/api/app.py` | entry | Weather and microclimate routes |
| `run_pipeline_for_element` | function | `weather/processors/pipeline.py` | 4 | Per-element thermal pipeline |
| `run_pipeline_all` | function | `weather/processors/pipeline.py` | 6 | Bulk/heatmap calculations |
| `build_weather_timeline` | function | `weather/processors/weather_timeline.py` | 3 | Current-plus-forecast frames |
| `run_vision_model` | function | `vision_api.py` | 1 | Background YOLO traffic counter |

## CONVENTIONS

- Branch from `dev` as `feature/<name>`; merge through a PR back into `dev`.
  `main` is reserved for deployment-ready source.
- Run services from their documented working directories. Weather starts from
  the repository root with `--app-dir weather`, because its modules use imports
  such as `from config import ...`. Simulation imports resolve from `backend/`:
  use `--app-dir backend` from the root (or run inside `backend/`).
- Main is the product (the former Legacy dashboard). VWorld is frozen: no
  feature work and no QA passes, but `build:vworld` must keep passing when
  shared code changes.
- Reads are public. Every other HTTP method on the weather and simulation APIs
  needs an admin token; the app-wide dependency in `common/campus_auth.py`
  applies it, so a new mutating route needs no per-route check. The frontend
  role only picks the screen; the server decides what an account may write.
- `common/data/common_elemetns.json` is misspelled but is a live contract.
  Rename only with every consumer in the same change.
- Element prefixes are semantic: `BLD_` building, `RD_` road, `ND_` node,
  `CW_` crosswalk. Building popup data currently targets `BLD_*`.
- Material, radiation, MRT, and local-temperature values are estimated
  simulation outputs. User-facing text must not describe them as measurements.
- Existing popup and pipeline fields are compatibility contracts. Add new
  fields; do not remove or rename existing fields without coordinated clients.

## ANTI-PATTERNS (THIS PROJECT)

- Do not copy or add API keys in source, tests, HTML, examples, or generated
  documentation. Existing committed credentials require migration, not reuse.
- Do not bypass VWorld `MODEL_NAME` resolution or the D4 coordinate-marker
  fallback when changing building selection.
- Do not add extra building-popup requests; the popup endpoint is intended to
  provide the complete payload.
- Do not treat development fallback features from `weather/api/app.py` as
  production observations.
- Do not assume YOLO assets are present: model files are gitignored and must be
  provisioned locally.
- Do not expose the seed accounts or guest login on a public deployment. Set
  `SCNU_AUTH_GUEST_ENABLED=0` and replace the seed table in
  `common/campus_auth.py` first.
- Do not describe a degraded weather response as live data. When the upstream
  fails, routes return 503 (see Weather contracts below) or cached data marked
  by `freshness`.

## COMMANDS

Every command runs from the repository root. Python commands call the shared
`.venv` interpreter by path. Frontend commands use Bun's `--cwd`.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r weather/requirements.txt
.venv/bin/python -m pip install -r backend/simulation/requirements.txt
.venv/bin/python -m pip install -r backend/harness/requirements.txt
.venv/bin/python -m pip install -r car_vision_model/requirements_server.txt
bun install --cwd frontend
```
```powershell
py -m venv .venv
.venv\Scripts\python.exe -m pip install -r weather\requirements.txt
.venv\Scripts\python.exe -m pip install -r backend\simulation\requirements.txt
.venv\Scripts\python.exe -m pip install -r backend\harness\requirements.txt
.venv\Scripts\python.exe -m pip install -r car_vision_model\requirements_server.txt
bun install --cwd frontend
```

Services, one terminal each:

```bash
.venv/bin/python -m uvicorn api.app:app --app-dir weather --host 127.0.0.1 --port 8000
.venv/bin/python vision_api.py --source 0 --port 8001
.venv/bin/python -m uvicorn simulation.main:app --app-dir backend --host 127.0.0.1 --port 8002
TIMELY_API_KEY=... .venv/bin/python -m uvicorn harness.main:app --app-dir backend --host 127.0.0.1 --port 8004
bun run --cwd frontend dev:main
bun run --cwd frontend dev:vworld
bun run --cwd frontend dev:operator   # operator dashboard, Mac with the operator key only
```
```powershell
.venv\Scripts\python.exe -m uvicorn api.app:app --app-dir weather --host 127.0.0.1 --port 8000
.venv\Scripts\python.exe vision_api.py --source 0 --port 8001
.venv\Scripts\python.exe -m uvicorn simulation.main:app --app-dir backend --host 127.0.0.1 --port 8002
$env:TIMELY_API_KEY = "..."; .venv\Scripts\python.exe -m uvicorn harness.main:app --app-dir backend --host 127.0.0.1 --port 8004
bun run --cwd frontend dev:main
bun run --cwd frontend dev:vworld
```

Tests and builds:

```bash
bun run --cwd frontend test
bun run --cwd frontend build
bun run --cwd frontend build:vworld
.venv/bin/python -m pytest
```
```powershell
bun run --cwd frontend test
bun run --cwd frontend build
bun run --cwd frontend build:vworld
.venv\Scripts\python.exe -m pytest
```

`bun run test` covers both frontend test layers. Root `pytest` reads
`pytest.ini` and runs `weather/tests` and `backend/tests`.

## CONFIGURATION

Backend (`weather/config.py`). A variable already in the environment wins, even
when empty; `weather/.env` only fills gaps. Copy `weather/.env.example` to start.

- `KMA_SERVICE_KEY`: data.go.kr Decoding key. `AIRKOREA_SERVICE_KEY` falls back to it.
- `KMA_BASE_URL`, `AIRKOREA_BASE_URL`: origins only, default `apis.data.go.kr`.
- `WEATHER_UPSTREAM_CONNECT_TIMEOUT_S` (3), `WEATHER_UPSTREAM_READ_TIMEOUT_S` (7),
  `WEATHER_UPSTREAM_RETRY_AFTER_S` (60).
- `WEATHER_CACHE_TTL_KMA_CURRENT_S` (300), `WEATHER_CACHE_TTL_KMA_NOWCAST_S` (300), `WEATHER_CACHE_TTL_KMA_FORECAST_S` (3600),
  `WEATHER_CACHE_TTL_AIRKOREA_S` (1800), `WEATHER_CACHE_MAX_STALE_S` (10800).
- `WEATHER_CACHE_FILE`: default `weather/data/weather-cache.json`; a relative path resolves
  against the repository root; empty disables it. A failed write is logged, never an error.
- `WEATHER_ENERGY_DB`: energy SQLite path.
- `CORS_ORIGINS`: comma-separated extra browser origins for the weather and
  simulation APIs (a deployed dashboard's public origin). Localhost and private
  LAN origins are always allowed; the harness uses `HARNESS_CORS_ORIGIN_REGEX`.

Auth (`common/campus_auth.py`, read by the weather and simulation processes):

- `SCNU_AUTH_SECRET`: token signing secret. Unset: both processes share a
  generated key file, `.scnu-auth-secret` at the repository root (git-ignored);
  `SCNU_AUTH_SECRET_FILE` moves it.
- `SCNU_AUTH_TOKEN_TTL_S` (43200), `SCNU_AUTH_GUEST_ENABLED` (on; `0` or `false`
  turns the guest buttons' endpoint off).
- Seed accounts for the prototype: student `20239901`, admin `admin`. Passwords
  are exactly 8 characters.

Guestbook and operator channel (`weather/api/guestbook.py`, weather process):

- `SCNU_OPERATOR_KEY`: operator key the console sends as `X-Operator-Key`.
  Unset turns `/guestbook`, `/guestbook/form`, `/live/ping` and `/live/status`
  off (503). An admin account token is not accepted there, because the public
  build hands out guest admin tokens. `/live/events` (SSE) and `/live/ack` are public.
- The console never writes a visitor. `방명록 작성` opens the write form on every
  public screen (`POST /guestbook/form`, one at a time, 5 minutes); a visitor
  there submits to the public `POST /guestbook/visitors` with the form's
  `request_id`, which the first accepted visitor uses up.
- `GUESTBOOK_DB` (default `weather/data/guestbook.sqlite3`, git-ignored).
- The console is its own page, the operator dashboard (`frontend/operator.html`,
  `frontend/src/operator/app/`; no three.js, no campus model): start it with
  `bun run --cwd frontend dev:operator` (port 5174, opens `/operator.html`). It
  replaces the old in-scene console and sends guestbook, ping and
  `POST /live/command` requests (assistant, camera preset, panel tab, building,
  D4 rooftop, screen reset, idle airshot) to every open public screen.
- It works only in a dev server started with `frontend/.env.development.local`
  (git-ignored) holding `VITE_OPERATOR_KEY` and `VITE_OPERATOR_API_URL`; without
  them the page says so and sends nothing. Tests and `vite build` never read that
  file, and no build input lists `operator.html`.

Harness (`backend/harness/config.py`, environment only; full list there):

- `TIMELY_API_KEY`: the timely-scnu key. Set it in the process environment only;
  never in a file, `.env`, command history or log. Without it `/health` reports
  `llm: key_missing` and chat returns 503 `llm_key_missing`.
- `TIMELY_BASE_URL` (`https://hello.timelygpt.co.kr`), `HARNESS_MODEL`
  (`claude-sonnet-5-5`), `HARNESS_REASONING_EFFORT_STUDENT`/`_ADMIN`.
- `TWIN_WEATHER_URL`, `TWIN_VISION_URL`, `TWIN_SIMULATION_URL` (the local defaults).
- `HARNESS_DATA_DIR` (default `backend/harness/data`, git-ignored): journals,
  session jails, usage. `SCNU_AUTH_SECRET` must match the weather process.

Frontend (`frontend/.env`, copied from `frontend/.env.example`): `VITE_API_URL` (weather; `VITE_WEATHER_API_URL`
is a deprecated alias), `VITE_VISION_API_URL` (default `http://127.0.0.1:8001`),
`VITE_SIMULATION_API_URL`, `VITE_SIMULATION_WS_URL`, `VITE_ASSISTANT_API_URL`
(default `http://127.0.0.1:8004`), `VITE_VWORLD_API_KEY`.

Vision: `--model`, `--host` (default `0.0.0.0`), `--port`; Ultralytics
auto-install is off (`YOLO_AUTOINSTALL=False`). Car demo: `--port` or
`CAR_DEMO_PORT`, default 8003.

Weather contracts: see `weather/AGENTS.md` for the 503 upstream error body and
the `freshness` field that every `/microclimate/*` and `/environment/*` route
returns.

## NOTES

- Local runtime is five processes: weather `8000`, vision `8001`, simulation
  `8002`, assistant harness `8004`, frontend `5173`. The harness runs one worker
  (in-memory session registry).
- KMA/AirKorea calls may delay or time out while map and popup UI remain usable.
- Vision startup loads a YOLO model and camera/stream; first launch can be slow.
- No repository CI workflow was found. Validation is local and domain-specific.
