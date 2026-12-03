# Simulation API

이 합본의 기본 `data/routes.geojson`은 임시 데모가 아니라 팀원 버전의
`road_zones_wgs84.geojson` 92개 도로 영역에서 생성한 로컬 미터 중심선입니다.
재생성은 `backend/build_routes_from_road_zones.py`로 합니다.

SUMO 없이 동작하는 순천대학교 캠퍼스 OD/Graph 시뮬레이터입니다. 자동차, 보행자, 킥보드는 Origin과 Destination을 가진 Trip으로 이동하고, 도착·체류·다음 Trip·외부 제거 lifecycle을 거칩니다. 거리/TTC/예상 진행선 교차 기반 위험 이벤트를 WebSocket으로 보냅니다.

## 실행

의존성은 저장소 루트의 `.venv` 하나에 설치합니다. 설치 방법은 루트 `README.md`의 "설치"를 따르세요. 서버는 `backend` 폴더에서 띄웁니다(아래 명령은 저장소 루트 기준).

```bash
cd backend && ../.venv/bin/python -m uvicorn simulation.main:app --host 127.0.0.1 --port 8002
```

```powershell
cd backend; ..\.venv\Scripts\python -m uvicorn simulation.main:app --host 127.0.0.1 --port 8002
```

상태 확인: `http://127.0.0.1:8002/health`

## 테스트

시뮬레이션 테스트는 `backend/tests`에 있고 저장소 루트에서 돌립니다.

```bash
.venv/bin/python -m pytest backend/tests
```

```powershell
.venv\Scripts\python.exe -m pytest backend\tests
```

기본 업데이트 주기는 100ms이며 `SIMULATION_UPDATE_INTERVAL_MS=200`처럼 변경할 수 있습니다. Weather API가 없으면 기본 맑은 날씨로 계속 실행합니다.

```env
SIMULATION_PROVIDER=internal
WEATHER_API_URL=http://127.0.0.1:8000
```

## 자동 시작과 전시 시나리오

서버는 브라우저 연결 없이 스스로 실행됩니다. 앱이 뜨면(lifespan) `data/sample_scenario.json`의 `autostart`가 가리키는
시나리오(`exhibition_calm`, 화면 이름 `전시 · 저위험`)로 시작합니다. 관리자가 일시정지하거나 초기화해도
`SIMULATION_KEEPALIVE_SECONDS`(기본 60초, 최소 5초)가 지나면 시뮬레이션 루프가 다시 재개합니다. 초기화 뒤에는 마지막으로
설정한 시나리오를 그대로 실행합니다. `SIMULATION_AUTOSTART=0`이면 자동 시작과 재개를 모두 끕니다(기존처럼
클라이언트가 `POST /api/simulation/start`를 보낼 때만 실행). `GET /api/simulation/status`의 `autostart`와
`scenario_label`에서 현재 설정을 확인합니다.

관리자가 `POST /api/simulation/scenario`나 시나리오를 지정한 `POST /api/simulation/start`로 바꾼 시나리오와 수량은
`data/runtime-scenario.json`(git 추적 제외)에 저장됩니다. 서버가 재시작되면(예: 배포 VM이 dev를 받아 다시 띄울 때)
`autostart` 대신 이 시나리오로 시작하므로 `exhibition_calm`으로 돌아가지 않습니다. `SIMULATION_STATE_FILE`로 경로를 바꾸고,
빈 값이면 저장하지 않습니다. 파일을 읽지 못하거나 없는 시나리오를 가리키면 `autostart`로 시작합니다.
웹소켓 스냅숏에도 `scenario`와 `configured_counts`가 들어 있어 관리자 패널이 실행 중인 설정을 그대로 표시합니다.

`exhibition_calm`은 위험 이벤트가 드물게 나오도록 고른 값입니다. 임계값(`risk_config.json`)은 그대로
두고 상충을 만드는 조건만 줄였습니다.

| 값 | `normal` | `exhibition_calm` | 근거 |
| --- | --- | --- | --- |
| `counts` 자동차·보행자·킥보드 | 30·100·30 | 2·24·2 | 상충은 짝 수에 비례합니다. 남는 danger는 대부분 자동차가 끼는 짝이라 자동차를 가장 많이 줄였습니다. |
| `speed_multiplier` | 1.0 | 0.6 | 목표 속도를 낮춰 접근 속도와 급제동을 줄입니다. |
| `jaywalking_probability`, `probability_caps` | 0.01, 없음 | 0, 무단횡단·역주행 0 | 행동 프로파일의 확률(예: 학생 0.02)까지 0으로 누릅니다. |
| `car.aggressive_ratio`, `scooter.aggressive_ratio` | 프로파일 가중치(0.15) | 0 | 공격적 프로파일(짧은 차간 거리, 낮은 양보)을 뽑지 않습니다. |

대시보드 토스트(`frontend/src/simulation/utils/riskToastCore.mjs`)는 실제 사고(`safety_event: COLLISION`, 모양 겹침)만
알립니다. 같은 장소(`location_id`)의 사고는 5분 동안 다시 알리지 않고, 4초 안에 다른 곳에서 연달아 나면
토스트 하나로 합칩니다. 아차사고와 상충은 위험 단계여도 관리자 패널의 이벤트 목록에만 나옵니다.

측정(내부 엔진을 dt 0.1초로 실시간보다 빠르게 돌려 시뮬레이션 30분씩, seed 42·7):

| 조건 | 시간당 토스트 |
| --- | --- |
| `normal`, danger 또는 COLLISION 알림 | 약 5,400건(2분에 danger 181건) |
| `exhibition_calm`, danger 또는 COLLISION, 장소별 5분 | 14~20건 |
| `exhibition_calm`, COLLISION만, 장소별 5분(적용값) | 4~12건 |

사고가 0이 되지는 않으므로 알림 기능은 계속 실제로 동작합니다. 남는 위험 이벤트는 대부분 차량과
보행자가 나란히 지나는 공유 도로(`shared_path`, 예: RD_028)에서 나옵니다. 보행자가 멈춘 차량 앞에서
양보하도록 하는 방식은 시험해 보니 보행자와 차량이 서로 기다리며 이벤트가 오히려 수백 배로 늘어 쓰지 않았습니다.
모든 값은 시뮬레이션 결과이며 실제 사고가 아닙니다.

## API

- `GET /health`
- `GET /api/simulation/status`
- `POST /api/simulation/start`, `/pause`, `/resume`, `/reset`
- `POST /api/simulation/speed`
- `POST /api/simulation/scenario`
- `GET /api/simulation/entities`, `/events`, `/statistics`
- `GET /api/simulation/agents/{agent_id}` (개별 metrics와 최근 trajectory)
- `WS /ws/simulation`

## ID 체계

도로망의 모든 요소는 `common/data/common_elemetns.json`의 ID 하나로 식별합니다(이름 철자 그대로가 계약입니다).

- `RD_###`: 도로 구간. 교내는 ND_ 교차로 사이 구간, 외곽은 OSM way 하나. 형상은 `data/road_segments.geojson`(시뮬레이션 좌표, `properties.epsg5186`에 EPSG:5186 사본).
- `ND_###`: 교차로 노드. `CW_###`: 횡단보도 폴리곤(CW_001-CW_031, 025-031은 위성영상 디지타이즈로 이름 미상).
- `SW_###`: NGII A003 인도 구간(분할 시 `_L`/`_R`). 현재는 `sidewalk_placeholders` 목록(형상 null, `ufid`)만 있고 todo 15에서 채웁니다.
- `external_ids.osm_way`: 외곽(perimeter) 구간에만 붙습니다(ODbL 1.0, © OpenStreetMap contributors). 교내 구간은 항상 null입니다.
- `external_ids.juso_rn_cd`: 도로명주소 도로구간 코드 자리(로그인 필요한 출처라 아직 비어 있음).
- 새 RD_ 번호는 기존 최댓값 다음부터 붙이고 기존 ID는 지우거나 바꾸지 않습니다(추가만).
- 생성: `cd frontend && bun scripts/campus-model/network/roadIds.mjs` (`--dry-run`은 쓰지 않고 통계만 출력). 같은 입력이면 결과가 바이트 단위로 같습니다.
- `width_m`(도로 영역 폴리곤 실측 중앙값), `lanes`(사진 황색 중앙선 기준, 없으면 1로 가정)는 모두 추정값입니다.
- `common/data/common_elemetns.json`을 바꾸면 `data/source/common_elemetns.json` 사본도 같이 갱신합니다(roadIds.mjs가 둘 다 씀).

## 보행/차량 분리 교통망

`bun run --cwd frontend network:build`(`frontend/scripts/campus-model/network/buildNetwork.mjs`)가 사람은 인도·횡단보도로,
차량은 차도로 다니는 분리 교통망을 만든다. 쓰는 파일(`backend/simulation/data/`):

- `campus_transport_network.geojson`: 노드·엣지·POI(기존 필드 유지, 추가 전용). 첫 실행 때 이전 망을
  `campus_transport_network.derived-v1.geojson`(기준선)으로 복사한다.
- `walkable_polygons.geojson`: 보행 판정 폴리곤. `sidewalk`(NGII A003 인도), `crossing`(CW 폴리곤·정사영상의 칠해진 얼룩말,
  연석 접근부는 추정), `crossing_estimated`(횡단보도가 없는 곳의 추정 횡단, 지면에는 그리지 않음), `walkway_estimated`(추정 보행로 띠),
  `plaza`(광장·건물 앞 포장, 건물 앞은 추정).
- `road_polygons.geojson`: `road`(도로 구역·간선 띠, 틈 메움은 추정), `lot`(주차장).
- `sidewalk_gaps.geojson`: A003 인도가 없는 도로 구간 목록(추가 조사 대상).
- `osm/perimeter_roads.geojson`: 캠퍼스 외곽 도로(OpenStreetMap, ODbL 1.0, 다른 데이터와 분리).
- `separation_report.json`: 60초 분리 검증 결과(seed 42 기본 시나리오).

엣지·폴리곤의 출처 필드는 `source`(`NGII-A003`, `ortho-traced`, `road-zone-measured`, `OSM-derived`,
`derived_from_vehicle_network` 등), `source_ref`, `authoritative`, `estimated`, `confidence`다. `estimated: true`인 값은 모두
추정이며 측량값이 아니다: A003이 없는 구간의 추정 보행로, 연결선, 추정 횡단, OSM 외곽 도로가 여기에 든다.

분리 검증(`backend`에서):

```bash
../.venv/bin/python -m simulation.tools.trace_separation --seconds 60 --seed 42 --dt 0.1 --out <dir> [--report simulation/data/separation_report.json]
```

매 틱(0.1초) 모든 에이전트 위치를 폴리곤과 대조한다. 보행자는 횡단보도·추정 횡단·인도 안이거나, 광장·추정 보행로 안이면서
차도·주차장 밖일 때만 보행 공간이다. 차량은 차도·주차장 안이면서 인도 밖일 때만 차도다. 두 지표가 모두 99 % 이상이고
매 틱 보행자와 차량이 1명 이상 있으면 종료 코드 0, 미달이면 1, 입력 파일이 없으면 2다. 같은 지표를 실측 폴리곤만
(`estimated: false`) 기준으로도 함께 보고한다(`measured_only`). 99 % 기준은 실측+추정 정의에 적용된다. 실측만 기준의
보행자 값은 보행망 대부분이 추정이라 낮다. 임계값을 99 미만으로 낮추면 `gate: false`로 기록되어 검증으로 치지 않는다.
대시보드 교통 패널은 이 결과와 보행망의 실측·추정 비율을 `statistics.network_provenance`로 받아 표시한다(추정 표기).

## 좌표 데이터 주의

기본 `data/routes.geojson`은 팀의 WGS84 도로 폴리곤에서 D4 기준 로컬 미터로 변환한 파생 중심선입니다. 원본 데이터에는 작성된 중심선과 보행로 geometry가 없으므로, 실제 측량 중심선이 제공되면 같은 LineString 계약으로 교체하는 것이 더 정확합니다. 신호 위치는 선택형 `data/traffic_lights.json`에서 관리합니다.

## SUMO

TraCI를 설치한 뒤 다음 변수를 지정하면 `SumoSimulationProvider`를 선택합니다. TraCI가 없으면 import 오류 없이 내부 provider로 fallback합니다.

```env
SIMULATION_PROVIDER=sumo
SUMO_BINARY=sumo
SUMO_CONFIG_PATH=simulation/sumo/campus.sumocfg
```
