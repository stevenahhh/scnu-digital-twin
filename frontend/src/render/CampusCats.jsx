import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { loadHeightfield } from "../terrain/heightfield.mjs";
import { buildCampusCat, campusCats } from "./campusCatModel.mjs";
import { poseCampusCat } from "./campusCatMotion.mjs";
import { attachLayerPlayback, layerPaused, pointInView } from "./layerPlayback.mjs";

function createCat(cat, field) {
  const root = new Group();
  root.name = cat.name;
  root.userData.catViewYaw = cat.viewYaw ?? cat.yaw + .2;
  root.scale.setScalar(.64);
  const material = new MeshStandardMaterial({ vertexColors:true, roughness:.92 });
  const joints = {};
  for (const [name, geometry] of Object.entries(buildCampusCat(cat))) {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    joints[name] = mesh;
  }
  joints.head.add(joints.eyes);
  joints.eyes.position.y = .023;
  joints.legs = [joints.frontLeft, joints.hindLeft, joints.frontRight, joints.hindRight];
  poseCampusCat(root, joints, cat, field, cat.phase);
  return { root, joints, cat, time:cat.phase, dispose() {
    root.traverse(child => child.geometry?.dispose());
    material.dispose();
  }};
}

export function CampusCats({ obscured, onPointerUp, controlsRef, activePresetId, onGroupChange }) {
  const [field, setField] = useState(null);
  const {gl, invalidate} = useThree();
  const playback = useRef(null);
  const point = useMemo(() => new Vector3(), []);
  const cats = useMemo(() => field ? campusCats.map(cat => createCat(cat, field)) : [], [field]);
  useEffect(() => () => { cats.forEach(cat => cat.dispose()); }, [cats]);
  useEffect(() => {
    let active = true;
    playback.current = attachLayerPlayback(gl, invalidate);
    loadHeightfield().then(result => { if (active) setField(result); });
    return () => { active = false; playback.current.dispose(); };
  }, [gl,invalidate]);
  useFrame(({camera}, dt) => {
    if (!playback.current || layerPaused(playback.current, obscured)) return;
    for (const actor of cats) {
      if (!pointInView(actor.root.getWorldPosition(point),camera,65)) continue;
      actor.time += Math.min(dt,.5);
      poseCampusCat(actor.root, actor.joints, actor.cat, field, actor.time);
      const orbit = controlsRef?.current;
      if (orbit && activePresetId === `cat:${actor.root.name}` && !camera.userData.campusFlying) {
        actor.root.getWorldPosition(point);
        point.y += .23;
        point.sub(orbit.target);
        // Only track after arrival. Keep the viewing angle as the cat walks.
        if (point.lengthSq() < 4) {
          point.multiplyScalar(1 - Math.exp(-6 * dt));
          camera.position.add(point);
          orbit.target.add(point);
        }
      }
      invalidate();
    }
  });
  return cats.length ? (
    <group ref={onGroupChange}>
      {cats.map(({root}) => <primitive key={root.name} object={root} onPointerUp={onPointerUp} />)}
    </group>
  ) : null;
}
