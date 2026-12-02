import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, Object3D } from "three";
import { D4_SCENE as C } from "../ui/sceneTokens.mjs";

// Illustrative furnishings. Keep the directory's real room IDs and widths independent
// of the furniture counts; the entire floor's fittings share a single draw call.
function furnishingParts(cells) {
  const parts = [];
  for (const { room, x, z, width } of cells) {
    if (room.isSelectable === false) continue;
    const outer = Math.sign(z);
    const add = (dx, y, dz, w, h, d, color) =>
      parts.push({ position: [x + dx, y, z + outer * dz], size: [w, h, d], color });
    if (room.specialType === "server") {
      const count = Math.max(1, Math.floor(width / .80));
      for (let i = 0; i < count; i++) {
        const dx = ((i + .5) / count - .5) * width;
        add(dx, .53, .24, .45, .84, .55, C.rail);
        for (let j = 0; j < 4; j++) add(dx, .27 + j * .15, -.045, .37, .095, .025, C.equipment);
      }
      continue;
    }
    const columns = Math.max(1, Math.floor(width / 1.18));
    const seminar = room.specialType === "seminar";
    const teacher = room.specialType === "faculty" || room.specialType === "office";
    const count = teacher || seminar ? 1 : columns;
    const deskWidth = Math.min(width - .38, seminar ? 1.9 : .78);
    for (let i = 0; i < count; i++) {
      const dx = ((i + .5) / count - .5) * width;
      for (const dz of (room.specialType === "classroom" ? [-.34, .45] : [.16])) {
        add(dx, .47, dz, deskWidth, .09, seminar ? .62 : .40, C.desk);
        for (const side of [-1, 1]) add(dx + side * deskWidth * .36, .28, dz, .055, .34, .31, C.rail);
        add(dx, .26, dz - .34, .31, .09, .31, C.seat);
        add(dx, .34, dz - .48, .31, .27, .06, C.seat);
        add(dx, .17, dz - .35, .15, .16, .15, C.rail);
        if (room.specialType === "lab" || teacher) {
          add(dx, .55, dz + .09, .08, .12, .08, C.rail);
          add(dx, .69, dz + .09, .37, .23, .05, C.equipment);
        }
      }
    }
  }
  return parts;
}

export function D4FloorFurniture({ cells }) {
  const ref = useRef(null);
  const parts = useMemo(() => furnishingParts(cells), [cells]);
  useLayoutEffect(() => {
    const mesh = ref.current, box = new Object3D(), color = new Color();
    parts.forEach((part, i) => {
      box.position.fromArray(part.position);
      box.scale.fromArray(part.size);
      box.updateMatrix();
      mesh.setMatrixAt(i, box.matrix);
      mesh.setColorAt(i, color.set(part.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [parts]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, parts.length]} castShadow receiveShadow raycast={() => null}>
      <boxGeometry />
      <meshStandardMaterial roughness={.82} />
    </instancedMesh>
  );
}
