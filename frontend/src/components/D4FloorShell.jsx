import { Fragment } from "react";
import { D4_SCENE as C } from "../ui/sceneTokens.mjs";

export function Block({ at, size, color }) {
  return (
    <mesh position={at} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.87} />
    </mesh>
  );
}

function Guard({ x = 0, z = 0, length, across = false }) {
  const posts = Math.ceil(length / 1.4);
  return (
    <group position={[x, 0, z]} rotation={[0, across ? Math.PI / 2 : 0, 0]}>
      <Block at={[0, .46, 0]} size={[length, .065, .065]} color={C.rail} />
      <Block at={[0, .23, 0]} size={[length, .035, .035]} color={C.rail} />
      {Array.from({ length: posts + 1 }, (_, i) => (
        <Block key={i} at={[length * (i / posts - .5), .24, 0]} size={[.055, .48, .055]} color={C.rail} />
      ))}
    </group>
  );
}

export function D4FloorShell({ plan }) {
  const { upper, terraceWidth, terraceX, liftX } = plan;
  // Separate slabs leave a real 10 x 3.4 opening. The corridor runs around all four sides.
  const slabs = upper
    ? [[0, -3.05, 16, 2.7], [0, 3.05, 16, 2.7], [-6.5, 0, 3, 3.4], [6.5, 0, 3, 3.4]]
    : [[0, 0, 16, 8.8]];
  return (
    <>
      {slabs.map(([x, z, w, d]) => (
        <Fragment key={`${x},${z}`}>
          <Block at={[x, -.20, z]} size={[w, .34, d]} color={C.slab} />
          <Block at={[x, -.02, z]} size={[w, .04, d]} color={C.corridor} />
        </Fragment>
      ))}
      {upper && <>
        {[-1, 1].map(side => (
          <Fragment key={side}>
            <Block at={[0, -1.30, side * 2.0]} size={[10.65, .16, .60]} color={C.slab} />
            <Block at={[side * 5.16, -1.30, 0]} size={[.32, .16, 3.42]} color={C.slab} />
            {[-4.98, 0, 4.98].map(x =>
              <Block key={x} at={[x, -.80, side * 1.80]} size={[.16, 1.0, .18]} color={C.slab} />
            )}
          </Fragment>
        ))}
        <Guard z={-1.72} length={10.04} />
        <Guard z={1.72} length={10.04} />
        <Guard x={-Math.sign(liftX) * 5.02} length={3.44} across />
        {[-1, 1].map(side => (
          <Guard key={side} x={Math.sign(liftX) * 5.02} z={side * 1.27} length={.90} across />
        ))}
      </>}
      {!upper && Array.from({ length: 7 }, (_, i) =>
        <Block key={i} at={[(i - 3) * 1.6, .004, 0]} size={[.016, .006, 4.9]} color={C.slab} />
      )}
      {!upper && [-1.6, 0, 1.6].map(z =>
        <Block key={z} at={[0, .008, z]} size={[12.3, .006, .016]} color={C.slab} />
      )}
      {terraceWidth > 0 && <>
        <Block at={[terraceX, .035, 0]} size={[terraceWidth, .07, 8.8]} color={C.terrace} />
        {Array.from({ length: 13 }, (_, i) =>
          <Block key={i} at={[terraceX, .073, (i - 6) * .65]} size={[terraceWidth - .12, .008, .018]} color={C.rail} />
        )}
        <Guard x={Math.sign(terraceX) * 7.94} length={8.7} across />
        {[-1, 1].map(side => <Guard key={side} x={terraceX} z={side * 4.32} length={terraceWidth} />)}
      </>}
      <group position={[liftX, 0, 0]}>
        <Block at={[0, upper ? -.02 : .63, 0]} size={[1.16, upper ? 2.56 : 1.26, 1.72]} color={C.lift} />
        {[-1, 1].map(side => <Block key={side} at={[Math.sign(liftX) * .59, .50, side * .22]} size={[.025, .99, .42]} color={C.rail} />)}
      </group>
    </>
  );
}
