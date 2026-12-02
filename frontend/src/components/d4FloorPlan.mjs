// Diagram units. Room widths retain the proportions of each row on the D4 directory.
export function d4FloorPlan(wingId, floor, rooms) {
  const upper = floor >= 2;
  const outside = wingId === "left" ? -1 : 1;
  const terraceWidth = floor > 0 ? 1.8 : 0;
  const rowWidth = 16 - terraceWidth - 1.3;
  const rowCenter = -outside * (terraceWidth - 1.3) / 2;
  const rowTotals = new Map();
  for (const room of rooms) {
    rowTotals.set(room.row, Math.max(rowTotals.get(room.row) ?? 0, room.colOffset + room.colWidth));
  }
  const cells = rooms.map(room => {
    const scale = rowWidth / rowTotals.get(room.row);
    return {
      room,
      x: rowCenter - rowWidth / 2 + (room.colOffset + room.colWidth / 2) * scale,
      z: room.row === 0 ? -3.45 : 3.45,
      width: room.colWidth * scale,
    };
  });
  return { upper, terraceWidth, terraceX: outside * (8 - terraceWidth / 2), liftX: -outside * 4.95, cells };
}
