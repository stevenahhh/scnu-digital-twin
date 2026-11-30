// 챗봇이 제안한 도로 통제(관리자 확인 대기)를 지도에서 미리 보이기 위한 순수 함수들.

/** 확인 이벤트에서 도로 통제 제안만 고른다. items가 없는 이전 형식은 tool/args 한 건으로 읽는다. */
export function previewRoads(confirm) {
  if (!confirm) return [];
  const items = Array.isArray(confirm.items) ? confirm.items : [{ tool: confirm.tool, args: confirm.args, summary_ko: confirm.summary_ko }];
  return items
    .filter((item) => item?.tool === "restriction_create" && item.args?.target_type === "road" && typeof item.args.target_id === "string")
    .map((item) => ({ targetId: item.args.target_id, summary: item.summary_ko ?? item.args.target_id }));
}

/** segments(시뮬레이션 [x, z] 선들)를 toWorld로 옮긴 뒤의 가운데와 긴 변. 점이 없으면 null. */
export function segmentsBounds(segments, toWorld) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const line of segments) {
    for (const point of line) {
      const [x, z] = toWorld(point);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { center: [(minX + maxX) / 2, (minZ + maxZ) / 2], extent: Math.max(maxX - minX, maxZ - minZ) };
}
