import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useTexture } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { BoxGeometry, Color, Float32BufferAttribute, SphereGeometry, SRGBColorSpace } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { imagineerExhibition } from "../events/imagineerExhibition.mjs";
import { attachLayerPlayback, layerPaused } from "../render/layerPlayback.mjs";

const asset = name => `${import.meta.env.BASE_URL}events/${name}.webp`;
const booths = [
  { poster: imagineerExhibition.poster, x: -4.65, z: -1.22, yaw: .20, coat: "#315466", skin: "#d6a17d", hair: "#332c2a" },
  { poster: asset("campus-temperature"), monitor: true, x: -.95, z: -1.14, yaw: .07, coat: "#af6552", skin: "#edbd96", hair: "#413128" },
  { poster: asset("campus-solar"), x: 2.75, z: -1.24, yaw: -.15, coat: "#638575", skin: "#dfa783", hair: "#242a31" },
  { poster: asset("imagineer-booth-1"), x: -4.44, z: 1.84, yaw: 3.02, coat: "#6b6394", skin: "#dfad87", hair: "#372a32" },
  { poster: asset("imagineer-booth-2"), x: -1.54, z: 1.91, yaw: 2.90, coat: "#5a8193", skin: "#c78e6e", hair: "#242a30" },
  { poster: asset("imagineer-booth-3"), x: 1.27, z: 1.82, yaw: 3.17, coat: "#b58a47", skin: "#e9b899", hair: "#48352f" },
  { poster: asset("imagineer-booth-4"), x: 4.12, z: 1.85, yaw: 3.28, coat: "#7d5366", skin: "#dba282", hair: "#322f2c" },
];
const imageUrls = [...booths.map(booth => booth.poster), asset("twin-monitor-campus"), asset("twin-monitor-solar")];

// Static coloured pieces are batched by joint. Local +Z is the face of the poster/student.
const box = (color, at, size, rotation) => ({ color, at, size, rotation });
const oval = (color, at, size) => ({ color, at, size, round: true });
function batch(pieces) {
  const geometries = pieces.map(({ color, at, size, rotation, round }) => {
    const g = round ? new SphereGeometry(.5, 12, 9) : new BoxGeometry(1, 1, 1);
    g.scale(...size);
    if (rotation) g.rotateX(rotation[0]).rotateY(rotation[1]).rotateZ(rotation[2]);
    g.translate(...at);
    const tint = new Color(color), rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
    g.setAttribute("color", new Float32BufferAttribute(rgb, 3));
    return g;
  });
  const joined = mergeGeometries(geometries);
  geometries.forEach(g => g.dispose());
  return joined;
}

function easel() {
  const wood = "#ac7951";
  return batch([
    box(wood, [-.32,.81,.05], [.065,1.64,.08], [0,0,-.12]),
    box(wood, [.32,.81,.05], [.065,1.64,.08], [0,0,.12]),
    box(wood, [0,.72,-.22], [.08,1.50,.08], [.32,0,0]),
    box(wood, [0,.50,.08], [.94,.075,.22]),
    box("#f5eddb", [0,1.09,.08], [.92,1.24,.065]),
    box(wood, [0,1.73,.09], [.18,.065,.13]),
  ]);
}

function student({ skin, hair, coat }) {
  const pants = "#3d454e", shoes = "#eee9db";
  const body = [
    oval(coat, [0,.60,0], [.34,.48,.22]),
    box("#e7dec6", [0,.66,.111], [.06,.10,.02]),
    oval(skin, [0,.81,0], [.13,.14,.14]),
    oval(coat, [.17,.59,.005], [.12,.31,.13]),
    oval(skin, [.18,.43,.025], [.085,.14,.10]),
  ];
  const head = [
    oval(skin, [0,.095,0], [.25,.30,.23]),
    oval(hair, [0,.19,-.025], [.27,.18,.24]),
    oval(hair, [-.055,.185,.065], [.16,.095,.11]),
    oval(skin, [0,.08,.112], [.04,.045,.04]),
    oval("#985e53", [0,.040,.103], [.046,.013,.018]),
  ];
  for (const side of [-1,1]) {
    body.push(oval(pants,[side*.09,.25,0],[.14,.43,.16]), oval(shoes,[side*.095,.055,.035],[.15,.105,.23]));
    head.push(oval("#322d2c",[side*.049,.111,.106],[.025,.029,.015]));
  }
  return {
    body: batch(body), head: batch(head),
    sleeve: batch([oval(coat,[0,-.115,0],[.12,.26,.13])]),
    hand: batch([oval(skin,[0,-.095,0],[.078,.215,.083]), oval(skin,[-.02,-.204,.01],[.086,.102,.075])]),
  };
}

function Solid({ geometry }) {
  return <mesh geometry={geometry} castShadow receiveShadow><meshStandardMaterial vertexColors roughness={.85} /></mesh>;
}

const screenSize = [1.869, 1.05];
const screenHeight = 1.40;

function demoStand() {
  return batch([
    box("#394449", [0,.045,0], [.8,.09,.44]),
    box("#98a6a8", [0,.68,-.03], [.09,1.26,.08]),
    box("#536065", [0,screenHeight,-.04], [.36,.24,.13]),
    box("#263136", [0,screenHeight,.038], [screenSize[0]+.09,screenSize[1]+.08,.075]),
    box("#78b9a1", [.88,screenHeight-.545,.077], [.026,.012,.008]),
  ]);
}

export function D4GraduationShow() {
  const maps = useTexture(imageUrls);
  const frame = useMemo(easel, []);
  const monitor = useMemo(demoStand, []);
  const screen = useRef(null);
  const students = useMemo(() => booths.map(student), []);
  const poses = useRef([]), heads = useRef([]), arms = useRef([]), elbows = useRef([]);
  const { gl, invalidate } = useThree();
  const playback = useRef(null), phase = useRef(0);
  useLayoutEffect(() => {
    for (const map of maps) {
      if (map.colorSpace !== SRGBColorSpace) { map.colorSpace = SRGBColorSpace; map.needsUpdate = true; }
    }
    invalidate();
  }, [maps, invalidate]);
  useEffect(() => {
    const state = attachLayerPlayback(gl, invalidate);
    playback.current = state;
    const tick = window.setInterval(() => { if (!layerPaused(state, false)) invalidate(); }, 1000 / 24);
    return () => { clearInterval(tick); state.dispose(); playback.current = null; };
  }, [gl, invalidate]);
  useEffect(() => () => {
    frame.dispose();
    monitor.dispose();
    students.forEach(parts => Object.values(parts).forEach(g => g.dispose()));
  }, [frame, monitor, students]);
  useFrame((_, dt) => {
    if (!playback.current || layerPaused(playback.current, false)) return;
    phase.current += Math.min(dt,.1);
    if (screen.current) screen.current.map = maps[booths.length + Math.floor(phase.current / 6) % 2];
    booths.forEach((_, i) => {
      const t = phase.current * (.95 + i * .09) + i * 2.4;
      const point = (.5 + .5 * Math.sin(t)) ** 1.5;
      poses.current[i].rotation.y = -.30 - .38 * point;
      heads.current[i].rotation.set(.055 * Math.sin(t * 2.7), -.48 * point + .16, .04 * Math.cos(t));
      arms.current[i].rotation.set(-.38, 0, -.40 - 1.22 * point);
      elbows.current[i].rotation.set(-.72 + .48 * point, 0, -.25 - .23 * Math.sin(t * 1.8));
    });
  });
  return <group name="D4_Imagineer_Exhibition">
    {booths.map((booth, i) => {
      const parts = students[i];
      return <group key={booth.x} position={[booth.x,.015,booth.z]} rotation={[0,booth.yaw,0]}>
        <Solid geometry={frame} />
        {[0, Math.PI].map(angle => (
          <mesh key={angle} position={[0,1.09,angle === 0 ? .118 : .043]} rotation={[0,angle,0]}>
            <planeGeometry args={[.84,1.18]} />
            <meshBasicMaterial map={maps[i]} toneMapped={false} />
          </mesh>
        ))}
        {booth.monitor && <group name="D4_DigitalTwin_DemoMonitor" position={[-1.59,0,-.23]} rotation={[0,.12,0]}>
          <Solid geometry={monitor} />
          <mesh position={[0,screenHeight,.078]}>
            <planeGeometry args={screenSize} />
            <meshBasicMaterial ref={screen} map={maps[booths.length]} toneMapped={false} />
          </mesh>
        </group>}
        <group ref={node => { poses.current[i] = node; }} position={[.79,0,.62]} rotation={[0,-.4,0]} scale={1.21}>
          <Solid geometry={parts.body} />
          <group ref={node => { heads.current[i] = node; }} position={[0,.82,0]}><Solid geometry={parts.head} /></group>
          <group ref={node => { arms.current[i] = node; }} position={[-.15,.73,0]} rotation={[-.38,0,-.84]}>
            <Solid geometry={parts.sleeve} />
            <group ref={node => { elbows.current[i] = node; }} position={[0,-.23,0]} rotation={[-.55,0,-.3]}>
              <Solid geometry={parts.hand} />
            </group>
          </group>
        </group>
      </group>;
    })}
  </group>;
}
