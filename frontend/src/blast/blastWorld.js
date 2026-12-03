import * as THREE from "three";
import { MeshBVH, acceleratedRaycast } from "three-mesh-bvh";
import {
  blastDamage, collapsePose, craterProfile, damageStage, distanceToFootprint, nextHealth,
} from "./blastDamage.mjs";
import { ParticleField } from "./particleField.js";
import { createMushroomCloud } from "./mushroomCloud.js";

// 폭파 시뮬레이션의 장면 상태. 캠퍼스 GLB를 복제해 건물·소품·나무를 피해 단위로 나누고,
// 지면 재질은 스텐실 검사를 켠 사본으로 바꾼다. 크레이터마다 구멍 마스크가 스텐실 1을 쓰면
// 그 안의 지면은 그려지지 않고, 지면 아래로 판 그릇 메시가 보인다.
// GLTFLoader는 같은 이름의 두 번째 노드에 _1을 붙인다(Context 아래 Ground_1, Buildings_1).
const GROUND_GROUP = /^Ground(_\d+)?$/;
const HIDDEN_GROUP = /^Pick_Proxies(_\d+)?$/;
const BUILDING_GROUP = /^(Buildings|CampusBuildings)(_\d+)?$/;
const LAMP_POOL_MATERIAL = "Lamp_Pool";
const HOLE_STENCIL = 1;
const BVH_MIN_TRIANGLES = 4000;
const LARGE_UNIT_EXTENT = 150;
const GRAVITY = 14;
const DEBRIS_MAX = 2600;
const MAX_BURNING = 60;
const RIM_SHARE = 0.6;
const LIGHT_POOL = 2;

const color = (hex) => new THREE.Color(hex);
const PALETTE = {
  char: color("#1f1b18"),
  ember: color("#ff5a12"),
  fireHot: color("#ffe3a1"),
  fire: color("#ff8a2a"),
  smokeDark: color("#2d2926"),
  smokeGrey: color("#7a746e"),
  dust: color("#a08b6e"),
  craterBottom: color("#2a1f17"),
  craterWall: color("#4e3b2b"),
  craterRim: color("#6b5540"),
  craterEdge: color("#3a3129"),
  debris: [color("#8d8a84"), color("#6e655b"), color("#4a423b"), color("#a39c90")],
};
const CHAR_BY_STAGE = { intact: 0, scorched: 0.35, damaged: 0.62, collapsed: 0.82 };
const IDENTITY = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function isPrimitiveGroup(object) {
  return !object.isMesh && object.children.length > 0 && object.children.every(
    (child) => child.isMesh && !child.isInstancedMesh && child.children.length === 0 && child.matrix.equals(IDENTITY),
  );
}

function unitKind(object, height, extent) {
  if (BUILDING_GROUP.test(object.parent?.name ?? "")) return object.parent.parent?.name === "Context" ? "context" : "building";
  return height > 8 || extent > 25 ? "structure" : "prop";
}

function makeUnit(object) {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return null;
  const center = box.getCenter(new THREE.Vector3());
  const height = box.max.y - box.min.y;
  const extent = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z);
  const parentWorld = object.parent.matrixWorld.clone();
  return {
    object,
    kind: unitKind(object, height, extent),
    footprint: { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z },
    center,
    height,
    extent,
    base: new THREE.Vector3(center.x, box.min.y, center.z),
    parentWorld,
    parentInverse: parentWorld.clone().invert(),
    local0: object.matrix.clone(),
    health: 1,
    stage: "intact",
    pose: { scaleY: 1, tilt: 0 },
    target: { scaleY: 1, tilt: 0 },
    tiltAxis: new THREE.Vector3(1, 0, 0),
    materials: null,
    char: 0,
    ember: 0,
    gone: false,
  };
}

function classify(root) {
  const ground = [];
  const units = [];
  const instanced = [];
  const visit = (object, inGround) => {
    if (HIDDEN_GROUP.test(object.name) || object.userData?.pickProxy) {
      object.visible = false;
      return;
    }
    if (object.isMesh && object.material?.name === LAMP_POOL_MATERIAL) {
      object.visible = false;
      return;
    }
    if (!object.visible) return;
    const groundBranch = inGround || GROUND_GROUP.test(object.name);
    if (groundBranch) {
      if (object.isMesh) ground.push(object);
      object.children.forEach((child) => visit(child, true));
      return;
    }
    if (object.isInstancedMesh) {
      instanced.push(object);
      return;
    }
    if (BUILDING_GROUP.test(object.name)) {
      object.children.forEach((child) => {
        if (BUILDING_GROUP.test(child.name)) visit(child, false);
        else if (child.visible) {
          const unit = makeUnit(child);
          if (unit) units.push(unit);
        }
      });
      return;
    }
    if (object.isMesh || isPrimitiveGroup(object)) {
      const unit = makeUnit(object);
      if (unit) units.push(unit);
      return;
    }
    object.children.forEach((child) => visit(child, false));
  };
  root.children.forEach((child) => visit(child, false));
  return { ground, units, instanced };
}

let scorchTexture = null;
function sharedScorchTexture() {
  if (scorchTexture) return scorchTexture;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, "rgba(18,14,11,0.92)");
  gradient.addColorStop(0.45, "rgba(26,20,16,0.7)");
  gradient.addColorStop(1, "rgba(30,24,18,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  scorchTexture = new THREE.CanvasTexture(canvas);
  scorchTexture.colorSpace = THREE.SRGBColorSpace;
  return scorchTexture;
}

// Material.clone()은 onBeforeCompile과 프로그램 캐시 키를 복사하지 않는다. CityModel이 넣은 셀이더 패치(보행 구역 알파, 환경맵 반사 끄기)를 그대로 옮긴다.
function cloneMaterial(material) {
  const copy = material.clone();
  copy.onBeforeCompile = material.onBeforeCompile;
  copy.customProgramCacheKey = material.customProgramCacheKey;
  return copy;
}

function testHoleStencil(material) {
  material.stencilWrite = true;
  material.stencilWriteMask = 0;
  material.stencilRef = HOLE_STENCIL;
  material.stencilFunc = THREE.NotEqualStencilFunc;
  material.stencilFail = THREE.KeepStencilOp;
  material.stencilZFail = THREE.KeepStencilOp;
  material.stencilZPass = THREE.KeepStencilOp;
  return material;
}

export function createBlastWorld(source) {
  const root = source.clone(true);
  // CityModel은 지면층·노면 표시·건물 외관을 포인터 제외 레이어로 옮긴다. 복제본은 레이어 0만 보는 카메라와 레이캐스트에 모두 보여야 한다.
  root.traverse((child) => child.layers.enableAll());
  root.updateMatrixWorld(true);
  const { ground, units, instanced } = classify(root);
  const owned = [];
  const own = (resource) => {
    owned.push(resource);
    return resource;
  };
  const object = new THREE.Group();
  object.add(root);
  const fx = new THREE.Group();
  object.add(fx);

  const groundMaterials = new Map();
  const swapGround = (material) => {
    if (!groundMaterials.has(material)) groundMaterials.set(material, own(testHoleStencil(cloneMaterial(material))));
    return groundMaterials.get(material);
  };
  const groundEntries = ground.map((mesh) => {
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swapGround) : swapGround(mesh.material);
    const geometry = mesh.geometry;
    const triangles = (geometry.index?.count ?? geometry.attributes.position.count) / 3;
    if (!mesh.isInstancedMesh && !geometry.boundsTree && triangles >= BVH_MIN_TRIANGLES) {
      geometry.boundsTree = new MeshBVH(geometry, { indirect: true });
    }
    if (geometry.boundsTree) mesh.raycast = acceleratedRaycast;
    return { mesh, box: new THREE.Box3().setFromObject(mesh) };
  });
  const groundMeshes = ground;

  const unitMeshes = [];
  for (const unit of units) {
    unit.object.traverse((child) => {
      if (!child.isMesh) return;
      child.userData.blastUnit = unit;
      if (unit.kind !== "prop") unitMeshes.push(child);
    });
  }
  const pickTargets = [...groundMeshes, ...unitMeshes];

  const campusBox = new THREE.Box3();
  units.filter((unit) => unit.kind === "building").forEach((unit) => {
    campusBox.expandByPoint(unit.base);
    campusBox.expandByPoint(unit.center);
  });
  const focus = campusBox.isEmpty() ? new THREE.Vector3() : campusBox.getCenter(new THREE.Vector3());
  focus.y = campusBox.isEmpty() ? 0 : campusBox.min.y;

  const instancedEntries = instanced.map((mesh) => {
    const world = mesh.matrixWorld;
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const positions = [];
    for (let i = 0; i < mesh.count; i += 1) {
      mesh.getMatrixAt(i, matrix);
      position.setFromMatrixPosition(matrix.premultiply(world));
      positions.push(position.clone());
    }
    return { mesh, positions, alive: new Array(mesh.count).fill(true) };
  });

  const smoke = new ParticleField(6000);
  const fire = new ParticleField(3000, { additive: true });
  fx.add(smoke.points, fire.points);
  own(smoke);
  own(fire);

  const debrisGeometry = own(new THREE.BoxGeometry(1, 1, 1));
  const debrisMaterial = own(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }));
  const debrisMesh = new THREE.InstancedMesh(debrisGeometry, debrisMaterial, DEBRIS_MAX);
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DEBRIS_MAX * 3).fill(1), 3);
  debrisMesh.count = 0;
  debrisMesh.frustumCulled = false;
  debrisMesh.castShadow = false;
  fx.add(debrisMesh);
  const debris = Array.from({ length: DEBRIS_MAX }, () => ({
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    rotation: new THREE.Euler(),
    spin: new THREE.Vector3(),
    size: new THREE.Vector3(1, 1, 1),
    floor: 0,
    settled: true,
  }));
  let debrisCursor = 0;
  const debrisMatrix = new THREE.Matrix4();
  const debrisQuaternion = new THREE.Quaternion();

  const lights = Array.from({ length: LIGHT_POOL }, () => {
    const light = new THREE.PointLight(PALETTE.fire, 0, 1, 0);
    fx.add(light);
    return { light, peak: 0, tau: 1, t: 0 };
  });
  let lightCursor = 0;

  const reticleGeometry = own(new THREE.RingGeometry(0.985, 1, 160));
  const reticleMaterial = (hex) => own(new THREE.MeshBasicMaterial({
    color: hex, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  }));
  const reticle = new THREE.Group();
  const reticleBlast = new THREE.Mesh(reticleGeometry, reticleMaterial("#ff3b30"));
  const reticleCrater = new THREE.Mesh(reticleGeometry, reticleMaterial("#ffb020"));
  for (const ring of [reticleBlast, reticleCrater]) {
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 20;
    reticle.add(ring);
  }
  reticle.visible = false;
  fx.add(reticle);

  const sphereGeometry = own(new THREE.IcosahedronGeometry(1, 3));
  const ringGeometry = own(new THREE.RingGeometry(0.9, 1, 128));
  const domeGeometry = own(new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2));
  const discGeometry = own(new THREE.CircleGeometry(1, 72));

  const raycaster = new THREE.Raycaster();
  raycaster.firstHitOnly = true;
  const projectiles = [];
  const explosions = [];
  const clouds = [];
  const hits = [];
  const burning = [];
  const animating = new Set();
  let now = 0;
  let shake = 0;
  let pullDistance = 0;
  let blasts = 0;
  let statsDirty = true;
  const listeners = { stats: null, detonate: null };

  const shown = (mesh) => {
    for (let node = mesh; node; node = node.parent) if (!node.visible) return false;
    return true;
  };

  function groundHeightAt(x, z, fallback) {
    raycaster.set(new THREE.Vector3(x, fallback + 3000, z), DOWN);
    raycaster.far = 6000;
    const candidates = groundEntries
      .filter(({ box }) => x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z)
      .map(({ mesh }) => mesh);
    const hit = raycaster.intersectObjects(candidates, false)[0];
    raycaster.far = Infinity;
    return hit ? hit.point.y : fallback;
  }

  function pick(ndc, camera) {
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(pickTargets, false).find((candidate) => shown(candidate.object));
    if (!hit) return null;
    const point = hit.point.clone();
    if (hit.object.userData.blastUnit) point.y = groundHeightAt(point.x, point.z, hit.object.userData.blastUnit.base.y);
    return point;
  }

  function setHover(point, weapon) {
    reticle.visible = Boolean(point);
    if (!point) return;
    reticle.position.set(point.x, point.y + 0.4, point.z);
    reticleBlast.scale.setScalar(weapon.blastRadius);
    reticleCrater.scale.setScalar(weapon.craterRadius);
  }

  function spawnDebris(spec) {
    const piece = debris[debrisCursor];
    debrisCursor = (debrisCursor + 1) % DEBRIS_MAX;
    debrisMesh.count = Math.max(debrisMesh.count, debrisCursor === 0 ? DEBRIS_MAX : debrisCursor);
    piece.position.copy(spec.position);
    piece.velocity.copy(spec.velocity ?? new THREE.Vector3());
    piece.rotation.set(rand(0, Math.PI), rand(0, Math.PI), rand(0, Math.PI));
    piece.spin.set(rand(-6, 6), rand(-6, 6), rand(-6, 6));
    piece.size.set(spec.size * rand(0.6, 1.4), spec.size * rand(0.4, 1), spec.size * rand(0.6, 1.4));
    piece.floor = spec.floor;
    piece.settled = Boolean(spec.settled);
    piece.crater = spec.crater ?? null;
    const index = (debrisCursor + DEBRIS_MAX - 1) % DEBRIS_MAX;
    debrisMesh.setColorAt(index, PALETTE.debris[Math.floor(Math.random() * PALETTE.debris.length)]);
    debrisMesh.instanceColor.needsUpdate = true;
    writeDebris(index);
  }

  function writeDebris(index) {
    const piece = debris[index];
    debrisQuaternion.setFromEuler(piece.rotation);
    debrisMatrix.compose(piece.position, debrisQuaternion, piece.size);
    debrisMesh.setMatrixAt(index, debrisMatrix);
    debrisMesh.instanceMatrix.needsUpdate = true;
  }

  function updateDebris(dt) {
    for (let index = 0; index < debrisMesh.count; index += 1) {
      const piece = debris[index];
      if (piece.settled) continue;
      piece.velocity.y -= GRAVITY * dt;
      piece.position.addScaledVector(piece.velocity, dt);
      piece.rotation.x += piece.spin.x * dt;
      piece.rotation.y += piece.spin.y * dt;
      piece.rotation.z += piece.spin.z * dt;
      let floor = piece.floor;
      if (piece.crater) {
        const r = Math.hypot(piece.position.x - piece.crater.center.x, piece.position.z - piece.crater.center.z);
        floor = piece.crater.center.y + craterProfile(r, piece.crater);
      }
      if (piece.position.y <= floor + piece.size.y * 0.4 && piece.velocity.y < 0) {
        piece.position.y = floor + piece.size.y * 0.4;
        piece.settled = true;
      }
      writeDebris(index);
    }
  }

  function ownMaterials(unit) {
    if (unit.materials) return;
    unit.materials = [];
    const swap = (material) => {
      const copy = own(cloneMaterial(material));
      copy.userData.baseColor = copy.color?.clone() ?? null;
      copy.userData.baseEmissive = copy.emissive?.clone() ?? null;
      unit.materials.push(copy);
      return copy;
    };
    unit.object.traverse((child) => {
      if (!child.isMesh) return;
      child.material = Array.isArray(child.material) ? child.material.map(swap) : swap(child.material);
    });
  }

  const deltaMatrix = new THREE.Matrix4();
  const step = new THREE.Matrix4();
  function applyPose(unit) {
    const { base, pose } = unit;
    deltaMatrix.makeTranslation(base.x, base.y, base.z)
      .multiply(step.makeRotationAxis(unit.tiltAxis, THREE.MathUtils.degToRad(pose.tilt)))
      .multiply(step.makeScale(1, pose.scaleY, 1))
      .multiply(step.makeTranslation(-base.x, -base.y, -base.z));
    unit.object.matrixAutoUpdate = false;
    unit.object.matrix.copy(unit.parentInverse).multiply(deltaMatrix).multiply(unit.parentWorld).multiply(unit.local0);
    unit.object.matrixWorldNeedsUpdate = true;
  }

  function tintUnit(unit) {
    for (const material of unit.materials ?? []) {
      if (material.userData.baseColor) material.color.copy(material.userData.baseColor).lerp(PALETTE.char, unit.char);
      if (material.userData.baseEmissive) material.emissive.copy(material.userData.baseEmissive).lerp(PALETTE.ember, unit.ember * 0.8);
    }
  }

  function puff(field, spec) {
    field.spawn(spec);
  }

  function collapseDust(unit) {
    const count = clamp(Math.round(unit.extent / 3), 4, 30);
    const size = clamp(unit.height * 0.45, 3, 40);
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = unit.extent * 0.35 * Math.random();
      puff(smoke, {
        x: unit.center.x + Math.cos(angle) * radius, y: unit.base.y + size * 0.3, z: unit.center.z + Math.sin(angle) * radius,
        vx: Math.cos(angle) * rand(2, 6), vy: rand(1, 4), vz: Math.sin(angle) * rand(2, 6),
        size, grow: size * 0.35, life: rand(7, 13), color: PALETTE.dust, alpha: 0.7, drag: 0.9, buoyancy: 0.3,
      });
    }
    const pieces = clamp(Math.round(unit.extent / 2), 4, 40);
    for (let i = 0; i < pieces; i += 1) {
      const size = clamp(unit.height * rand(0.05, 0.14), 0.4, 5);
      spawnDebris({
        position: new THREE.Vector3(
          rand(unit.footprint.minX, unit.footprint.maxX), unit.base.y + size * 0.4, rand(unit.footprint.minZ, unit.footprint.maxZ),
        ),
        size, floor: unit.base.y, settled: true,
      });
    }
    if (burning.length < MAX_BURNING) {
      burning.push({ x: unit.center.x, y: unit.base.y + Math.max(2, unit.height * 0.08), z: unit.center.z, size: clamp(unit.extent * 0.12, 2, 12), t: 0, life: rand(25, 45), next: 0 });
    }
  }

  function vaporize(unit) {
    unit.gone = true;
    unit.object.visible = false;
    animating.delete(unit);
    statsDirty = true;
  }

  function applyHit(hit) {
    const { unit } = hit;
    if (unit.gone) return;
    if (hit.vaporize || (unit.kind === "prop" && hit.damage > 0.5)) {
      if (unit.kind !== "prop") collapseDust(unit);
      vaporize(unit);
      return;
    }
    unit.health = nextHealth(unit.health, hit.damage);
    const stage = damageStage(unit.health);
    ownMaterials(unit);
    unit.ember = Math.min(1, unit.ember + hit.damage * 1.5);
    if (stage !== unit.stage) {
      const pose = collapsePose(stage);
      unit.target = { scaleY: pose.scaleY, tilt: pose.tiltDeg * rand(0.6, 1.3) };
      unit.tiltAxis.set(hit.direction.z, 0, -hit.direction.x).normalize();
      if (stage === "collapsed" && unit.stage !== "collapsed") collapseDust(unit);
      unit.stage = stage;
      statsDirty = true;
    }
    animating.add(unit);
  }

  function updateUnits(dt) {
    const poseRate = 1 - Math.exp(-dt * 2.2);
    for (const unit of animating) {
      const charTarget = CHAR_BY_STAGE[unit.stage];
      unit.char += (charTarget - unit.char) * (1 - Math.exp(-dt * 3));
      unit.ember *= Math.exp(-dt * 0.6);
      unit.pose.scaleY += (unit.target.scaleY - unit.pose.scaleY) * poseRate;
      unit.pose.tilt += (unit.target.tilt - unit.pose.tilt) * poseRate;
      applyPose(unit);
      tintUnit(unit);
      const settled = Math.abs(unit.target.scaleY - unit.pose.scaleY) < 0.002
        && Math.abs(unit.target.tilt - unit.pose.tilt) < 0.02
        && Math.abs(charTarget - unit.char) < 0.005
        && unit.ember < 0.01;
      if (settled) animating.delete(unit);
    }
  }

  function buildCrater(center, weapon) {
    const crater = { center, radius: weapon.craterRadius, depth: weapon.craterDepth };
    const outer = crater.radius * (1 + RIM_SHARE);
    const rings = 24;
    const segments = 64;
    const positions = [0, crater.depth * -1, 0];
    const colors = [PALETTE.craterBottom.r, PALETTE.craterBottom.g, PALETTE.craterBottom.b];
    const vertexColor = new THREE.Color();
    for (let ring = 1; ring <= rings; ring += 1) {
      const r = outer * (ring / rings);
      for (let segment = 0; segment < segments; segment += 1) {
        const angle = (segment / segments) * Math.PI * 2;
        const x = Math.cos(angle) * r;
        const z = Math.sin(angle) * r;
        const lift = groundHeightAt(center.x + x, center.z + z, center.y) - center.y;
        positions.push(x, lift + craterProfile(r, crater), z);
        if (r < crater.radius) {
          const u = r / crater.radius;
          vertexColor.copy(PALETTE.craterWall).lerp(PALETTE.craterBottom, 1 - u * u);
        } else {
          vertexColor.copy(PALETTE.craterRim).lerp(PALETTE.craterEdge, (r - crater.radius) / (outer - crater.radius));
        }
        vertexColor.multiplyScalar(rand(0.82, 1.12));
        colors.push(vertexColor.r, vertexColor.g, vertexColor.b);
      }
    }
    const index = [];
    for (let segment = 0; segment < segments; segment += 1) index.push(0, 1 + ((segment + 1) % segments), 1 + segment);
    for (let ring = 1; ring < rings; ring += 1) {
      for (let segment = 0; segment < segments; segment += 1) {
        const a = 1 + (ring - 1) * segments + segment;
        const b = 1 + (ring - 1) * segments + ((segment + 1) % segments);
        const c = a + segments;
        const d = b + segments;
        index.push(a, b, d, a, d, c);
      }
    }
    const geometry = own(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const bowl = new THREE.Mesh(geometry, own(new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })));
    bowl.position.copy(center);
    const mask = new THREE.Mesh(discGeometry, own(new THREE.MeshBasicMaterial({
      colorWrite: false, depthWrite: false, depthTest: false,
      stencilWrite: true, stencilRef: HOLE_STENCIL, stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp, stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp,
    })));
    mask.rotation.x = -Math.PI / 2;
    mask.scale.setScalar(crater.radius);
    mask.position.copy(center);
    mask.renderOrder = -1000;
    const scorchRadius = Math.min(weapon.blastRadius * 0.8, crater.radius * 4);
    const scorch = new THREE.Mesh(discGeometry, own(testHoleStencil(new THREE.MeshBasicMaterial({
      map: sharedScorchTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }))));
    scorch.rotation.x = -Math.PI / 2;
    scorch.scale.setScalar(scorchRadius);
    scorch.position.set(center.x, center.y + 0.2, center.z);
    scorch.renderOrder = 1;
    fx.add(mask, bowl, scorch);
    return crater;
  }

  function createExplosion(center, weapon) {
    const flame = (hex, opacity) => own(new THREE.MeshBasicMaterial({
      color: hex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    const fireball = new THREE.Mesh(sphereGeometry, flame(PALETTE.fireHot, 1));
    const core = new THREE.Mesh(sphereGeometry, flame("#ffffff", 1));
    const ring = new THREE.Mesh(ringGeometry, own(new THREE.MeshBasicMaterial({
      color: "#fff6e0", transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide,
    })));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(center.x, center.y + 0.6, center.z);
    const parts = [fireball, core, ring];
    let dome = null;
    if (weapon.nuclear) {
      dome = new THREE.Mesh(domeGeometry, own(new THREE.MeshBasicMaterial({
        color: "#ffffff", transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide,
      })));
      dome.position.copy(center);
      parts.push(dome);
    }
    fx.add(...parts);
    const radius = weapon.fireballRadius;
    const grow = 0.18 + radius / 300;
    const hold = weapon.nuclear ? 3 : grow * 1.2;
    const fade = weapon.nuclear ? 7 : grow * 3;
    const shockEnd = weapon.shockSeconds * 1.3;
    const slot = lights[lightCursor];
    lightCursor = (lightCursor + 1) % LIGHT_POOL;
    slot.light.position.set(center.x, center.y + radius * 0.6, center.z);
    slot.light.distance = weapon.blastRadius * 5;
    slot.peak = weapon.nuclear ? 40 : 6 + Math.log2(1 + radius) * 3;
    slot.tau = grow * 2 + (weapon.nuclear ? 2.5 : 0.2);
    slot.t = 0;
    const tone = new THREE.Color();
    let t = 0;
    return {
      update(dt) {
        t += dt;
        const growth = Math.min(1, t / grow);
        const size = radius * (1 - (1 - growth) ** 3) * (1 + Math.max(0, t - grow) * 0.05);
        const rise = weapon.nuclear ? Math.min(t, 12) * radius * 0.06 : 0;
        fireball.scale.setScalar(Math.max(size, 0.01));
        fireball.position.set(center.x, center.y + size * 0.55 + rise, center.z);
        core.scale.setScalar(Math.max(size * 0.55, 0.01));
        core.position.copy(fireball.position);
        const life = (t - grow - hold) / fade;
        const opacity = life <= 0 ? 1 : Math.max(0, 1 - life);
        tone.copy(PALETTE.fireHot).lerp(PALETTE.fire, Math.min(1, t / (grow + hold)));
        fireball.material.color.copy(tone);
        fireball.material.opacity = opacity;
        core.material.opacity = Math.max(0, 1 - t / (grow * 2.5));
        const shock = Math.min(1, t / shockEnd);
        ring.scale.setScalar(Math.max(weapon.blastRadius * 1.3 * shock, 0.01));
        ring.material.opacity = 0.7 * (1 - shock);
        ring.visible = shock < 1;
        if (dome) {
          dome.scale.setScalar(Math.max(weapon.blastRadius * 1.1 * shock, 0.01));
          dome.material.opacity = 0.22 * (1 - shock);
          dome.visible = shock < 1;
        }
        const alive = opacity > 0 || shock < 1;
        if (!alive) fx.remove(...parts);
        return alive;
      },
    };
  }

  function burst(center, weapon) {
    const radius = weapon.fireballRadius;
    const fireCount = clamp(Math.round(30 + radius * 2), 30, 400);
    for (let i = 0; i < fireCount; i += 1) {
      const direction = new THREE.Vector3(rand(-1, 1), rand(0, 1), rand(-1, 1)).normalize();
      const speed = radius * rand(1.5, 3.2);
      puff(fire, {
        x: center.x + direction.x * radius * 0.3, y: center.y + direction.y * radius * 0.3 + 0.5, z: center.z + direction.z * radius * 0.3,
        vx: direction.x * speed, vy: direction.y * speed, vz: direction.z * speed,
        size: radius * rand(0.25, 0.55), grow: radius * 0.3, life: rand(0.5, 1.4) * (weapon.nuclear ? 3 : 1),
        color: Math.random() < 0.4 ? PALETTE.fireHot : PALETTE.fire, alpha: 0.9, drag: 2.5, buoyancy: radius * 0.3,
      });
    }
    const smokeCount = clamp(Math.round(20 + radius * 1.2), 20, 260);
    for (let i = 0; i < smokeCount; i += 1) {
      const direction = new THREE.Vector3(rand(-1, 1), rand(0.1, 1), rand(-1, 1)).normalize();
      puff(smoke, {
        x: center.x + direction.x * radius * 0.5, y: center.y + direction.y * radius * 0.5, z: center.z + direction.z * radius * 0.5,
        vx: direction.x * radius * 0.6, vy: radius * rand(0.2, 0.5), vz: direction.z * radius * 0.6,
        size: radius * rand(0.6, 1.1), grow: radius * 0.15, life: rand(8, 16),
        color: PALETTE.smokeDark.clone().lerp(PALETTE.smokeGrey, Math.random()), alpha: 0.6, drag: 0.8, buoyancy: radius * 0.05,
      });
    }
    const dustCount = clamp(Math.round(16 + weapon.blastRadius), 16, 200);
    const outward = (weapon.blastRadius / weapon.shockSeconds) * 0.35;
    for (let i = 0; i < dustCount; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const start = weapon.craterRadius * 1.2;
      puff(smoke, {
        x: center.x + Math.cos(angle) * start, y: center.y + 1, z: center.z + Math.sin(angle) * start,
        vx: Math.cos(angle) * outward * rand(0.6, 1.1), vy: rand(0.5, 2), vz: Math.sin(angle) * outward * rand(0.6, 1.1),
        size: weapon.craterRadius * 0.6 + 2, grow: weapon.craterRadius * 0.3, life: rand(4, 8),
        color: PALETTE.dust, alpha: 0.6, drag: 2,
      });
    }
  }

  function scatterDebris(center, weapon, crater) {
    for (let i = 0; i < weapon.debris; i += 1) {
      const range = weapon.blastRadius * 0.7 * rand(0.15, 1);
      const angle = Math.random() * Math.PI * 2;
      const elevation = rand(0.5, 1.25);
      const speed = Math.sqrt(GRAVITY * range / Math.sin(2 * Math.min(elevation, Math.PI / 4)));
      spawnDebris({
        position: new THREE.Vector3(
          center.x + rand(-0.5, 0.5) * weapon.craterRadius, center.y + 0.5, center.z + rand(-0.5, 0.5) * weapon.craterRadius,
        ),
        velocity: new THREE.Vector3(
          Math.cos(angle) * Math.cos(elevation) * speed, Math.sin(elevation) * speed, Math.sin(angle) * Math.cos(elevation) * speed,
        ),
        size: clamp(weapon.craterRadius * rand(0.03, 0.12), 0.15, 8),
        floor: center.y,
        crater,
      });
    }
  }

  function scheduleDamage(center, weapon) {
    const { blastRadius, craterRadius, shockSeconds } = weapon;
    for (const unit of units) {
      if (unit.gone) continue;
      const large = unit.extent > LARGE_UNIT_EXTENT;
      const centerDistance = Math.hypot(unit.center.x - center.x, unit.center.z - center.z);
      const distance = large ? Math.max(0, centerDistance - unit.extent * 0.25) : distanceToFootprint(center.x, center.z, unit.footprint);
      const damage = blastDamage(distance, blastRadius);
      if (damage <= 0) continue;
      const vaporize = large ? centerDistance < craterRadius : distance < craterRadius * 0.9;
      const direction = new THREE.Vector3(unit.center.x - center.x, 0, unit.center.z - center.z);
      if (direction.lengthSq() < 1e-6) direction.set(1, 0, 0);
      direction.normalize();
      hits.push({ at: now + shockSeconds * Math.min(1.25, distance / blastRadius), unit, damage, vaporize, direction });
    }
    for (const entry of instancedEntries) {
      entry.positions.forEach((position, index) => {
        if (!entry.alive[index]) return;
        const distance = Math.hypot(position.x - center.x, position.z - center.z);
        if (blastDamage(distance, blastRadius) < 0.45) return;
        hits.push({ at: now + shockSeconds * Math.min(1.25, distance / blastRadius), instance: { entry, index } });
      });
    }
  }

  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  function applyInstanceHit({ entry, index }) {
    if (!entry.alive[index]) return;
    entry.alive[index] = false;
    entry.mesh.setMatrixAt(index, zeroMatrix);
    entry.mesh.instanceMatrix.needsUpdate = true;
    const position = entry.positions[index];
    if (Math.random() < 0.3) {
      puff(fire, {
        x: position.x, y: position.y + 2, z: position.z, vy: rand(1, 3), size: rand(2, 5), grow: 1, life: rand(0.8, 1.6),
        color: PALETTE.fire, alpha: 0.8, drag: 1, buoyancy: 1,
      });
    }
    puff(smoke, {
      x: position.x, y: position.y + 3, z: position.z, vy: rand(1, 2), size: rand(3, 6), grow: 1.5, life: rand(5, 9),
      color: PALETTE.smokeDark, alpha: 0.55, drag: 0.6, buoyancy: 0.4,
    });
    statsDirty = true;
  }

  function detonate(center, weapon) {
    blasts += 1;
    statsDirty = true;
    const crater = buildCrater(center, weapon);
    explosions.push(createExplosion(center, weapon));
    burst(center, weapon);
    scatterDebris(center, weapon, crater);
    if (weapon.nuclear) {
      const cloud = createMushroomCloud(center, weapon.mushroomHeight);
      fx.add(cloud.points);
      clouds.push(cloud);
    }
    scheduleDamage(center, weapon);
    shake = Math.max(shake, weapon.shake);
    if (weapon.blastRadius >= 100) {
      const fit = Math.max(weapon.blastRadius * 2.4, weapon.mushroomHeight * 1.6);
      pullDistance = Math.max(pullDistance, Math.min(fit, 9000));
    }
    listeners.detonate?.(weapon);
  }

  const bombBody = own(new THREE.CylinderGeometry(0.35, 0.35, 2.2, 12));
  const bombNose = own(new THREE.ConeGeometry(0.35, 0.8, 12));
  const bombFin = own(new THREE.BoxGeometry(1.1, 0.5, 0.06));
  const bombMaterial = own(new THREE.MeshStandardMaterial({ color: "#3a3f44", roughness: 0.5, metalness: 0.6 }));
  function createBomb(weapon) {
    const bomb = new THREE.Group();
    const body = new THREE.Mesh(bombBody, bombMaterial);
    const nose = new THREE.Mesh(bombNose, bombMaterial);
    nose.position.y = -1.5;
    nose.rotation.x = Math.PI;
    const finA = new THREE.Mesh(bombFin, bombMaterial);
    const finB = new THREE.Mesh(bombFin, bombMaterial);
    finA.position.y = finB.position.y = 1;
    finB.rotation.y = Math.PI / 2;
    bomb.add(body, nose, finA, finB);
    bomb.scale.setScalar(clamp(weapon.blastRadius / 30, 0.35, 20));
    return bomb;
  }

  function drop(point, weapon) {
    const height = clamp(weapon.blastRadius * 1.5, 60, 2500);
    const start = point.clone().add(new THREE.Vector3(height * 0.25, height, height * 0.12));
    const bomb = createBomb(weapon);
    bomb.quaternion.setFromUnitVectors(DOWN, point.clone().sub(start).normalize());
    bomb.position.copy(start);
    fx.add(bomb);
    projectiles.push({ bomb, start, impact: point.clone(), weapon, t: 0, trail: 0 });
  }

  function updateProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i -= 1) {
      const projectile = projectiles[i];
      projectile.t += dt;
      const u = Math.min(1, projectile.t / projectile.weapon.fallSeconds);
      projectile.bomb.position.lerpVectors(projectile.start, projectile.impact, u * u);
      projectile.trail += dt;
      if (projectile.trail > 0.03) {
        projectile.trail = 0;
        const scale = projectile.bomb.scale.x;
        puff(smoke, {
          x: projectile.bomb.position.x, y: projectile.bomb.position.y + scale, z: projectile.bomb.position.z,
          size: scale * 1.2, grow: scale * 0.8, life: 1.6, color: PALETTE.smokeGrey, alpha: 0.45, drag: 1,
        });
      }
      if (u >= 1) {
        fx.remove(projectile.bomb);
        projectiles.splice(i, 1);
        detonate(projectile.impact, projectile.weapon);
      }
    }
  }

  function updateBurning(dt) {
    for (let i = burning.length - 1; i >= 0; i -= 1) {
      const source = burning[i];
      source.t += dt;
      if (source.t > source.life) {
        burning.splice(i, 1);
        continue;
      }
      source.next -= dt;
      if (source.next > 0) continue;
      source.next = 0.14;
      const intensity = 1 - source.t / source.life;
      puff(smoke, {
        x: source.x + rand(-1, 1) * source.size * 0.3, y: source.y, z: source.z + rand(-1, 1) * source.size * 0.3,
        vx: rand(-0.5, 0.5), vy: rand(2, 4), vz: rand(-0.5, 0.5),
        size: source.size * 0.6, grow: source.size * 0.25, life: rand(8, 12),
        color: PALETTE.smokeDark, alpha: 0.4 * intensity, drag: 0.3, buoyancy: 0.6,
      });
      if (Math.random() < intensity) {
        puff(fire, {
          x: source.x + rand(-1, 1) * source.size * 0.3, y: source.y, z: source.z + rand(-1, 1) * source.size * 0.3,
          vy: rand(2, 5), size: source.size * rand(0.2, 0.45), grow: -source.size * 0.1, life: rand(0.5, 1.1),
          color: Math.random() < 0.5 ? PALETTE.fire : PALETTE.fireHot, alpha: 0.85, drag: 1, buoyancy: 1,
        });
      }
    }
  }

  function stats() {
    const buildings = units.filter((unit) => unit.kind === "building");
    return {
      blasts,
      buildings: buildings.length,
      destroyed: buildings.filter((unit) => unit.gone || unit.stage === "collapsed").length,
      damaged: buildings.filter((unit) => !unit.gone && unit.stage === "damaged").length,
      trees: instancedEntries.reduce((sum, entry) => sum + entry.alive.filter((alive) => !alive).length, 0),
    };
  }

  function update(dt) {
    now += dt;
    updateProjectiles(dt);
    hits.sort((a, b) => a.at - b.at);
    while (hits.length && hits[0].at <= now) {
      const hit = hits.shift();
      if (hit.instance) applyInstanceHit(hit.instance);
      else applyHit(hit);
    }
    updateUnits(dt);
    updateDebris(dt);
    updateBurning(dt);
    for (let i = explosions.length - 1; i >= 0; i -= 1) if (!explosions[i].update(dt)) explosions.splice(i, 1);
    for (let i = clouds.length - 1; i >= 0; i -= 1) {
      if (clouds[i].update(dt)) continue;
      fx.remove(clouds[i].points);
      clouds[i].dispose();
      clouds.splice(i, 1);
    }
    for (const slot of lights) {
      slot.t += dt;
      slot.light.intensity = slot.peak * Math.exp(-slot.t / slot.tau);
    }
    smoke.update(dt);
    fire.update(dt);
    shake *= Math.exp(-dt * 1.4);
    if (statsDirty) {
      statsDirty = false;
      listeners.stats?.(stats());
    }
  }

  return {
    object,
    focus,
    pick,
    drop,
    setHover,
    update,
    stats,
    on(event, listener) { listeners[event] = listener; },
    get shake() { return shake; },
    takePull() {
      const distance = pullDistance;
      pullDistance = 0;
      return distance;
    },
    setPointScale(scale) {
      smoke.setScale(scale);
      fire.setScale(scale);
      clouds.forEach((cloud) => cloud.setScale(scale));
    },
    dispose() {
      clouds.forEach((cloud) => cloud.dispose());
      debrisMesh.dispose();
      owned.forEach((resource) => resource.dispose?.());
    },
  };
}
