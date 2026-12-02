import { Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import { Html, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { simulationToThree } from "../simulation/utils/coordinateTransform";
import { prefersReducedMotion } from "../camera/useFlyTo.mjs";
import { scriptedCamera } from "../camera/scriptedCamera.mjs";
import { entranceFrame, entrancePath, liftedView } from "./entrance.mjs";
import { VISITOR_CLIPS, moveSkinUvs, paintSkinAtlas, pickVisitorCharacter, visitorSkinColumn } from "./visitorCharacters.mjs";
import { entranceQueue, useCurrentEntrance } from "./entranceQueue.mjs";

// 캐릭터 키(m)와 카메라 구도(m). 장면 단위로는 coordinateConfig.scale을 곱한다.
// 북쪽 끝면 앞은 큰 나무(수관 밑면 높이 약 2.2 m)가 덮고 있어 위에서 내려다보면 캐릭터가 가려진다. 카메라는 수관 아래 눈높이에 둔다.
// 높이는 CityModel의 지면 여유(CAMERA_GROUND_CLEARANCE, 약 2.4 m)보다 높아야 하고, 문에서는 건물 위로 올려 잡은
// 지면 격자 한 칸(약 6.4 m)보다 멀어야 한다. 그렇지 않으면 그 보정이 매 프레임 카메라를 지붕 높이로 들어 올려 이름표가 어긋난다.
const VISITOR_HEIGHT_M = 2.2;
const SHOT_FROM_DOOR_M = 7;
const SHOT_UP_M = 2.6;
const SHOT_SIDE_M = 11;
const CAMERA_FLY_MS = 900;
const FOLLOW_RATE = 2.5;
// 이름표는 머리 뼈(Kenney 리그의 head) 위로, 발에서 머리 뼈까지 높이의 이 비율만큼 띄운다(큰 머리를 넘긴다).
const LABEL_ABOVE_HEAD = 1.1;
const headWorld = new THREE.Vector3();

// 피부색을 칠한 팔레트 사본. 캐릭터 텍스처(useGLTF 캐시에 있는 것)마다 한 번만 만들고 방문객들이 같이 쓴다.
const skinAtlases = new WeakMap();
function skinAtlas(map) {
  if (!map?.image) return map;
  let atlas = skinAtlases.get(map);
  if (!atlas) {
    atlas = map.clone();
    atlas.source = new THREE.Source(paintSkinAtlas(map.image, document.createElement("canvas")));
    atlas.needsUpdate = true;
    skinAtlases.set(map, atlas);
  }
  return atlas;
}

// 머리·손의 피부 정점을 칠한 칸으로 옮긴다. 지오메트리는 원본 GLB와 공유하므로 복제본에서 바꾼다.
function applySkinTone(mesh, column) {
  if (column === undefined || !mesh.isSkinnedMesh) return false;
  mesh.geometry = mesh.geometry.clone();
  const uv = mesh.geometry.getAttribute("uv");
  const joints = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const four = (attribute, i) => [attribute.getX(i), attribute.getY(i), attribute.getZ(i), attribute.getW(i)];
  const moved = moveSkinUvs({
    count: uv.count,
    uv: (i) => [uv.getX(i), uv.getY(i)],
    setUv: (i, u, v) => uv.setXY(i, u, v),
    joints: (i) => four(joints, i),
    weights: (i) => four(weights, i),
    boneNames: mesh.skeleton.bones.map((bone) => bone.name),
  }, column);
  if (moved > 0) {
    uv.needsUpdate = true;
    mesh.material.map = skinAtlas(mesh.material.map);
  }
  return true;
}

// 한 명의 입장(5초): 경로 옆 구도로 카메라를 옮기고, 캐릭터가 걸어 정문으로 들어가 사라진 뒤 카메라를 되돌린다.
function VisitorEntrance({ visit, coordinateConfig, resolveHeight, controlsRef, onDone }) {
  const url = pickVisitorCharacter(visit.gender, visit.seed);
  const gltf = useGLTF(url);
  const scale = coordinateConfig.scale ?? 1;
  const path = useMemo(() => entrancePath(), []);
  const toScene = useCallback((point) => {
    const p = simulationToThree({ x: point.x, y: 0, z: point.z }, coordinateConfig);
    return new THREE.Vector3(p.x, resolveHeight(p), p.z);
  }, [coordinateConfig, resolveHeight]);

  const { model, mixer, height, materials, geometries, head } = useMemo(() => {
    const root = cloneSkinned(gltf.scene);
    const owned = [];
    const ownedGeometries = [];
    const skinColumn = visitorSkinColumn(url);
    root.traverse((object) => {
      if (!object.isMesh) return;
      object.material = object.material.clone();
      if (applySkinTone(object, skinColumn)) ownedGeometries.push(object.geometry);
      // 페이드는 반투명 대신 alphaHash(디더링)로 한다. 반투명 정렬은 D4 유리와 엇갈리고 팔다리가 몸 너머로 비쳐 보인다.
      // 교통 에이전트처럼 해 그림자 맵에는 그리지 않는다(그림자 다시 굽기에 굳어 남지 않게).
      object.material.transparent = false;
      object.castShadow = false;
      object.frustumCulled = false;
      owned.push(object.material);
    });
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const factor = (VISITOR_HEIGHT_M * scale) / (size.y || 1);
    root.scale.setScalar(factor);
    const animation = new THREE.AnimationMixer(root);
    const clip = (name) => THREE.AnimationClip.findByName(gltf.animations, name);
    animation.clipAction(clip(VISITOR_CLIPS.walk) ?? gltf.animations[0]).play();
    return { model: root, mixer: animation, height: VISITOR_HEIGHT_M * scale, materials: owned, geometries: ownedGeometries, head: root.getObjectByName("head") };
  }, [gltf, scale, url]);

  const shot = useMemo(() => {
    const start = toScene(path.start);
    const door = toScene(path.door);
    const along = door.clone().sub(start).setY(0).normalize();
    const side = new THREE.Vector3(along.z, 0, -along.x);
    // side는 걸어가는 방향의 왼쪽이다. 북쪽 끝면 앞에서 왼쪽(동쪽)은 도로로 트여 있고 오른쪽(서쪽)은 숲이다.
    // 카메라는 왼쪽 앞 눈높이에서 다가오는 캐릭터를 비스듬히 마주본다. 얼굴과 들어갈 면이 함께 보인다.
    const target = start.clone().lerp(door, 0.5).add(new THREE.Vector3(0, height * 0.5, 0));
    const position = door.clone()
      .addScaledVector(along, -SHOT_FROM_DOOR_M * scale)
      .addScaledVector(side, SHOT_SIDE_M * scale);
    position.y = resolveHeight(position) + SHOT_UP_M * scale;
    return { target, position, heading: Math.atan2(along.x, along.z) };
  }, [height, path, resolveHeight, scale, toScene]);

  const clock = useRef({ elapsed: 0, from: null, back: null, backElapsed: 0, finished: false });
  const labelRef = useRef(null);
  const tagRef = useRef(null);
  const reduced = useMemo(() => prefersReducedMotion(), []);
  useEffect(() => scriptedCamera.begin(), []);
  // 사용자가 카메라를 잡으면(OrbitControls start) 연출은 카메라를 놓고 되돌리지도 않는다. 동작 줄이기 설정이면 처음부터 놓는다.
  useEffect(() => {
    if (reduced) clock.current.released = true;
    const controls = controlsRef?.current;
    if (!controls) return undefined;
    const release = () => { clock.current.released = true; };
    controls.addEventListener("start", release);
    return () => controls.removeEventListener("start", release);
  }, [controlsRef, reduced]);
  useEffect(() => () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    materials.forEach((material) => material.dispose());
    geometries.forEach((geometry) => geometry.dispose());
  }, [geometries, materials, mixer, model]);

  useFrame((state, delta) => {
    const controls = controlsRef?.current;
    const run = clock.current;
    const step = Math.min(delta, 0.1) * 1000;
    if (controls && !run.from) {
      run.from = { position: controls.object.position.toArray(), target: controls.target.toArray() };
    }
    const applyView = (view) => {
      controls.object.position.fromArray(view.position);
      controls.target.fromArray(view.target);
      controls.update();
    };
    if (run.finished) {
      // 캐릭터는 이미 문 안으로 사라졌다. 카메라를 원래 자리로 되돌린 뒤 이 입장을 끝낸다(언마운트되며 모델을 치운다).
      model.visible = false;
      if (labelRef.current) labelRef.current.visible = false;
      run.backElapsed += step;
      const t = run.released ? 1 : Math.min(run.backElapsed / CAMERA_FLY_MS, 1);
      if (controls && run.back && !run.released) applyView(liftedView(run.back, run.from, t));
      if (t >= 1 && !run.doneSent) {
        run.doneSent = true;
        onDone();
      }
      state.invalidate();
      return;
    }
    run.elapsed += step;
    const frame = entranceFrame(path, run.elapsed);
    const position = toScene(frame);
    model.position.copy(position);
    model.rotation.y = shot.heading;
    mixer.update(step / 1000);
    model.updateMatrixWorld(true);
    if (head) head.getWorldPosition(headWorld);
    else headWorld.copy(position).setY(position.y + height);
    labelRef.current?.position.set(headWorld.x, headWorld.y + (headWorld.y - position.y) * LABEL_ABOVE_HEAD, headWorld.z);
    const fading = frame.opacity < 1;
    materials.forEach((material) => {
      if (material.alphaHash !== fading) {
        material.alphaHash = fading;
        material.needsUpdate = true;
      }
      material.opacity = frame.opacity;
    });
    if (tagRef.current) tagRef.current.style.opacity = String(frame.opacity);
    if (controls && !run.released) {
      const fly = Math.min(run.elapsed / CAMERA_FLY_MS, 1);
      const follow = shot.target.clone().lerp(position.clone().add(new THREE.Vector3(0, height * 0.6, 0)), 0.4);
      const goal = { position: shot.position.toArray(), target: follow.toArray() };
      const view = fly < 1 ? liftedView(run.from, goal, fly) : goal;
      if (fly >= 1) {
        const k = 1 - Math.exp(-FOLLOW_RATE * (step / 1000));
        const target = controls.target.clone().lerp(follow, k);
        view.target = target.toArray();
      }
      applyView(view);
    }
    if (frame.done) {
      run.finished = true;
      run.back = controls ? { position: controls.object.position.toArray(), target: controls.target.toArray() } : null;
    }
    state.invalidate();
  });

  return (
    <group>
      <primitive object={model} />
      <group ref={labelRef}>
        <Html center zIndexRange={[7, 3]} style={{ pointerEvents: "none" }}>
          <span ref={tagRef} data-qa="guestbook-visitor-name" className="whitespace-nowrap rounded-control border border-hairline bg-surface-1 px-2 py-1 text-caption font-semibold text-ink shadow-popover">
            {visit.name}
          </span>
        </Html>
      </group>
    </group>
  );
}

// 대기열(entranceQueue)의 방명록 입장을 한 명씩 차례로 재생한다. 삭제는 연출하지 않는다.
export function GuestbookEntranceLayer({ coordinateConfig, resolveHeight, controlsRef }) {
  const current = useCurrentEntrance();
  const finish = useCallback(() => { if (current) entranceQueue.finish(current.event_id); }, [current]);
  if (!current) return null;
  return (
    <Suspense fallback={null}>
      <VisitorEntrance key={current.event_id} visit={current} coordinateConfig={coordinateConfig}
        resolveHeight={resolveHeight} controlsRef={controlsRef} onDone={finish} />
    </Suspense>
  );
}
