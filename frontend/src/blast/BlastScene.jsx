import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CAMPUS_MODEL_URL } from "../campusModelAsset.mjs";
import { extendCampusLoader } from "../render/campusGltfLoader.js";
import { createBlastWorld } from "./blastWorld.js";

const CLICK_SLOP_PX = 6;
const PULL_RATE = 0.06;
const INITIAL_OFFSET = [0, 380, 480];
const focusedControls = new WeakSet();

function useRoomEnvironment() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = generator.fromScene(room, 0.04);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.55;
    return () => {
      scene.environment = null;
      target.dispose();
      room.dispose?.();
      generator.dispose();
    };
  }, [gl, scene]);
}

// 캠퍼스 복제본과 폭발 효과를 장면에 올리고, 클릭(드래그가 아닌 짧은 누름)을 투하 명령으로 바꾼다.
export function BlastScene({ weaponRef, controlsRef, onStats, onDetonate, onReady, onFire }) {
  const { scene: source } = useGLTF(CAMPUS_MODEL_URL, true, true, extendCampusLoader);
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const world = useMemo(() => createBlastWorld(source), [source]);
  const pointer = useRef({ ndc: new THREE.Vector2(), dirty: false, inside: false, point: null });
  const shakeOffset = useRef(new THREE.Vector3());
  const pull = useRef(0);
  useRoomEnvironment();

  useEffect(() => {
    world.on("stats", onStats);
    world.on("detonate", onDetonate);
    onStats(world.stats());
    const controls = controlsRef.current;
    if (controls && !focusedControls.has(controls)) {
      focusedControls.add(controls);
      controls.target.copy(world.focus);
      camera.position.copy(world.focus).add(new THREE.Vector3(...INITIAL_OFFSET));
      controls.update();
    }
    onReady();
    return () => world.dispose();
  }, [world, camera, controlsRef, onStats, onDetonate, onReady]);

  useEffect(() => {
    const element = gl.domElement;
    let down = null;
    const toNdc = (event, target) => {
      const rect = element.getBoundingClientRect();
      target.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    };
    const handleMove = (event) => {
      toNdc(event, pointer.current.ndc);
      pointer.current.dirty = true;
      pointer.current.inside = true;
    };
    const handleDown = (event) => {
      if (event.button === 0) down = { x: event.clientX, y: event.clientY };
    };
    const handleUp = (event) => {
      if (!down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved > CLICK_SLOP_PX) return;
      const ndc = new THREE.Vector2();
      toNdc(event, ndc);
      const point = world.pick(ndc, camera);
      if (!point) return;
      onFire();
      world.drop(point, weaponRef.current);
    };
    const handleLeave = () => {
      pointer.current.inside = false;
      pointer.current.point = null;
    };
    element.addEventListener("pointermove", handleMove);
    element.addEventListener("pointerdown", handleDown);
    element.addEventListener("pointerup", handleUp);
    element.addEventListener("pointerleave", handleLeave);
    return () => {
      element.removeEventListener("pointermove", handleMove);
      element.removeEventListener("pointerdown", handleDown);
      element.removeEventListener("pointerup", handleUp);
      element.removeEventListener("pointerleave", handleLeave);
    };
  }, [gl, camera, world, weaponRef, onFire]);

  // OrbitControls(-1)보다 먼저: 지난 프레임의 흔들림을 되돌리고, 큰 폭발이면 카메라를 뒤로 뺀다.
  useFrame(() => {
    camera.position.sub(shakeOffset.current);
    shakeOffset.current.set(0, 0, 0);
    const controls = controlsRef.current;
    if (!controls) return;
    pull.current = Math.max(pull.current, world.takePull());
    if (pull.current <= 0) return;
    const offset = camera.position.clone().sub(controls.target);
    const distance = offset.length();
    if (distance >= pull.current * 0.98) {
      pull.current = 0;
      return;
    }
    camera.position.copy(controls.target).add(offset.setLength(distance + (pull.current - distance) * PULL_RATE));
  }, -2);

  useFrame((state, delta) => {
    world.update(Math.min(delta, 0.05));
    if (pointer.current.dirty && pointer.current.inside) {
      pointer.current.dirty = false;
      pointer.current.point = world.pick(pointer.current.ndc, camera);
    }
    world.setHover(pointer.current.inside ? pointer.current.point : null, weaponRef.current);
    world.setPointScale(state.gl.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)));
    const amount = world.shake;
    if (amount > 0.01) {
      shakeOffset.current.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(amount * 2);
      camera.position.add(shakeOffset.current);
    }
  });

  return <primitive object={world.object} />;
}
