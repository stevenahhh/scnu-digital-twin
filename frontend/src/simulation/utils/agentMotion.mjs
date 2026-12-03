// 시뮬레이션 스냅숏 사이를 렌더 프레임마다 보간해 에이전트를 끊김 없이 움직인다.
// 서버 틱은 0.5~1.5초 간격으로 들쭉날쭉 오므로, 도착 시각을 평활한 재생 시각을 붙이고 한 틱 남짓 늦게 재생한다.
// 모든 에이전트가 같은 재생 시각의 같은 두 스냅숏 사이를 직선으로 가므로, 서버가 낸 두 자세를 잇는 선분만 지난다.
// 한 틱에 snapDistance(미터)보다 멀리 뛰면(순간 이동·재출현) 보간하지 않고 바로 옮긴다.

const DEFAULTS = {
  initialIntervalMs: 500,
  minDelayMs: 100,
  maxDelayMs: 2000,
  maxExtrapolateMs: 250,
  resyncMs: 1000,
  snapDistance: 25,
  bufferSize: 6,
};

const lerp = (a, b, t) => a + (b - a) * t;
// 도 단위 방향을 짧은 쪽으로 돈다.
const lerpHeading = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

export function createAgentMotion(options = {}) {
  const config = { ...DEFAULTS, ...options };
  const snapshots = [];
  let intervalMs = config.initialIntervalMs;

  return {
    // 새 스냅숏(Map id -> entity)이 nowMs에 도착했다.
    push(entities, nowMs) {
      const last = snapshots[snapshots.length - 1];
      if (last?.entities === entities) return;
      let t = nowMs;
      if (last) {
        const gap = nowMs - last.arrival;
        intervalMs = lerp(intervalMs, Math.min(Math.max(gap, 16), config.maxDelayMs), 0.2);
        // 예상 재생 시각에 도착 지터만 조금 반영한다. 크게 어긋나면(숨은 탭, 재연결) 도착 시각에 맞춘다.
        const predicted = last.t + intervalMs;
        t = Math.abs(nowMs - predicted) > config.resyncMs ? nowMs : Math.max(last.t + 1, lerp(predicted, nowMs, 0.2));
      }
      snapshots.push({ entities, arrival: nowMs, t });
      if (snapshots.length > config.bufferSize) snapshots.shift();
    },

    delayMs() {
      return Math.min(config.maxDelayMs, Math.max(config.minDelayMs, intervalMs * 1.2 + 50));
    },

    // nowMs에 그릴 에이전트 목록. 각 항목은 엔티티 필드에 보간한 x·y·z·heading을 덮은 새 객체다.
    sample(nowMs) {
      if (snapshots.length === 0) return [];
      const renderT = nowMs - this.delayMs();
      let index = snapshots.length - 1;
      while (index > 0 && snapshots[index - 1].t > renderT) index -= 1;
      // index: renderT 이후 첫 스냅숏(to). 모두 지났으면 마지막 스냅숏에서 조금만 외삽한다.
      const to = snapshots[index];
      const from = snapshots[index - 1];
      if (!from) return Array.from(to.entities.values());
      const span = to.t - from.t;
      const ahead = Math.min(renderT - to.t, config.maxExtrapolateMs);
      const alpha = renderT >= to.t ? 1 + Math.max(0, ahead) / span : Math.max(0, (renderT - from.t) / span);
      const out = [];
      for (const entity of to.entities.values()) {
        const before = from.entities.get(entity.id);
        if (!before) { out.push(entity); continue; }
        const dx = entity.x - before.x;
        const dz = entity.z - before.z;
        if (dx * dx + dz * dz > config.snapDistance * config.snapDistance) { out.push(entity); continue; }
        out.push({
          ...entity,
          x: lerp(before.x, entity.x, alpha),
          y: lerp(Number(before.y ?? 0), Number(entity.y ?? 0), alpha),
          z: lerp(before.z, entity.z, alpha),
          heading: lerpHeading(Number(before.heading ?? 0), Number(entity.heading ?? 0), Math.min(alpha, 1)),
        });
      }
      return out;
    },
  };
}
