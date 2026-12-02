# HARNESS

Per-user LLM assistant for the Main dashboard. Design and rationale:
`docs/HARNESS-DESIGN.md` (epic #172, tickets HRN-1 to HRN-8).

## RUN

```bash
.venv/bin/python -m pip install -r backend/harness/requirements.txt
TIMELY_API_KEY=... .venv/bin/python -m uvicorn harness.main:app --app-dir backend --host 127.0.0.1 --port 8004
```

The key comes from the timely-scnu credential. Pass it through the process
environment only. `GET /health` shows `llm` (`ready`/`key_missing`) and `eval`
(`on` where macOS `sandbox-exec` or a working Linux `bwrap` exists, else `off`;
there is no unsandboxed fallback).

Linux (x86_64) needs bubblewrap. Ubuntu 24.04 restricts unprivileged user
namespaces, so bwrap also needs an AppArmor profile that grants `userns`:

```bash
sudo apt-get install -y bubblewrap
printf 'abi <abi/4.0>,\ninclude <tunables/global>\nprofile bwrap /usr/bin/bwrap flags=(unconfined) {\n  userns,\n  include if exists <local/bwrap>\n}\n' | sudo tee /etc/apparmor.d/bwrap
sudo apparmor_parser -r /etc/apparmor.d/bwrap
```

The Linux jail sees `/usr` read-only, the session dir at `/work` and the
reference corpus at `/ref`; `/home` and `/root` are mode-0 and `/tmp` is
read-only, every namespace is unshared, and a seccomp filter denies fork and
socket creation. `backend/tests/test_harness_sandbox.py` runs on both systems.

## LAYOUT

| File | Role |
|---|---|
| `main.py` | FastAPI app, `/chat/*` routes, SSE with heartbeats, startup prefix check |
| `loop.py` | Turn loop: delta-only Timely calls, parallel tools, confirm gate, epoch roll |
| `timely.py` | Timely `llm-completion` client (SDK auth JWT, SSE, checkpoint resume) |
| `prefix.py`, `prefix/` | Frozen role prefixes (instructions + tool schemas); golden test pins them |
| `sessions.py` | Owner keys, journals, budgets, retention; `store.get(owner, id)` is the only accessor |
| `sandbox.py` | Persistent per-session Python kernel: macOS `sandbox-exec` profile or Linux bubblewrap + seccomp |
| `mcp_client.py` | In-memory `mcp.Client` to `backend/twin_mcp`, role allowlists, bearer in `meta` |
| `truncate.py`, `tools/` | Output caps with spill files, `read`/`search`, `todo` |
| `guard.py` | Appends missing 추정/저장된 기상 데이터/샘플 데이터/시뮬레이션 시나리오 labels |
| `tokens.py`, `config.py` | Local usage estimate (Timely returns none), every setting |

## RULES

- The prefix sent to Timely must stay byte-identical within an epoch. Change
  `prefix/*` only with the golden test, and expect open conversations to roll
  to a new epoch.
- Timely holds the history per session id. Send only the new user message or
  the tool results; never resend history.
- Tool results enter the model capped (`truncate.py`); raw twin payloads never do.
- A new MCP tool needs the same name and argument schema in `prefix/tools.*.json`,
  or the service refuses to start.
- Admin write tools run only after `POST /chat/sessions/{sid}/confirm` and carry
  the admin's own bearer, so the simulation API checks it again.
- Students never see admin tools; `/chat/tools` lists what a role gets.

## TEST

```bash
.venv/bin/python -m pytest -q backend/tests -k "harness or twin_mcp"
```
