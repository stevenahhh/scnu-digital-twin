import { CatmullRomCurve3, Vector3 } from "three";
import { orbitLerpView } from "./cameraPresets.mjs";

// World-space landmarks on the recentered campus model. Each shot pairs its
// subject with a camera offset. The second circuit returns via the library.
const shots = [
  // 운동장, 정문, 기숙사, E2, D4, 생명대
  [[112, 18, 60], [42, 84, 65]],
  [[211, 16, 40], [50, 72, 38]],
  [[53, 29, 119], [29, 88, 72]],
  [[-59, 28, 42], [12, 76, 67]],
  [[-214, 47, -93], [45, 69, 60]],
  [[110, 22, -93], [34, 63, 65]],
  // 정문에서 도서관 쪽으로 올라갔다가 공대와 기숙사를 지나 운동장으로
  [[211, 16, 40], [57, 75, 27]],
  [[-55, 30, -91], [34, 82, 68]],
  [[-156, 39, -108], [6, 90, 79]],
  [[-107, 35, 36], [-19, 81, 75]],
  [[46, 28, 125], [16, 74, 76]],
];

const curve = (points) => new CatmullRomCurve3(points.map(point => new Vector3(...point)), true);
const subjects = curve(shots.map(([target]) => target));
const offsets = curve(shots.map(([, offset]) => offset));
const speed = 7;
export const DRONE_PERIOD_SECONDS = subjects.getLength() / speed;
export const DRONE_IDLE_MS = 60_000;

function routeView(phase) {
  const t = subjects.getUtoTmapping(phase % 1);
  const target = subjects.getPoint(t);
  const position = offsets.getPoint(t).add(target);
  return { target: target.toArray(), position: position.toArray() };
}

const smooth = t => t * t * (3 - 2 * t);

export function createDroneRoute(from) {
  const aim = new Vector3(...from.target);
  let start = 0;
  let nearest = Infinity;
  for (let i = 0; i < 160; i++) {
    const distance = subjects.getPointAt(i / 160).distanceToSquared(aim);
    if (distance < nearest) { nearest = distance; start = i / 160; }
  }
  // Ascend in place before travelling sideways from a close-up of a cat or a building.
  const lifted = { target: from.target, position: [...from.position] };
  lifted.position[1] = Math.max(from.position[1], from.target[1] + 68);
  const climb = (lifted.position[1] - from.position[1]) / 10;
  const rendezvous = routeView(start);
  const join = Math.max(9, new Vector3(...lifted.position).distanceTo(new Vector3(...rendezvous.position)) / 14);
  return seconds => {
    if (seconds <= 0) return from;
    if (seconds < climb) {
      return { target: from.target, position: [from.position[0], from.position[1] +
        (lifted.position[1] - from.position[1]) * smooth(seconds / climb), from.position[2]] };
    }
    const elapsed = seconds - climb;
    const view = routeView(start + elapsed / DRONE_PERIOD_SECONDS);
    if (elapsed >= join) return view;
    const blend = smooth(elapsed / join);
    // Keep one orbit direction throughout the join, even when the moving rail
    // crosses the opposite azimuth. Gradually inherit its forward velocity.
    const entry = orbitLerpView(lifted, rendezvous, blend);
    for (const key of ["position", "target"]) {
      entry[key] = entry[key].map((v, i) => v + blend * (view[key][i] - rendezvous[key][i]));
    }
    return entry;
  };
}
