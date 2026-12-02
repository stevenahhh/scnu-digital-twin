import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { Color, Float32BufferAttribute, SphereGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { attachLayerPlayback, layerPaused, pointInView } from "./layerPlayback.mjs";

// Group the small coloured parts into a single draw per moving body part.
function model(parts) {
  const shapes = parts.map(([position, radius, paint, tilt = 0]) => {
    const g = new SphereGeometry(1, 12, 9);
    g.scale(...radius).rotateX(tilt).translate(...position);
    const c = new Color(paint), colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors,i);
    g.setAttribute("color",new Float32BufferAttribute(colors,3));
    return g;
  });
  const merged = mergeGeometries(shapes);
  shapes.forEach(g => g.dispose());
  return merged;
}

const skin = "#e4aa86", hair = "#302a28", jacket = "#35495d";
function studentParts() {
  const body = [
    [[0,.47,0],[.156,.2,.104],jacket], [[0,.635,-.055],[.12,.078,.083],"#536777"],
    [[0,.764,0],[.126,.142,.119],skin], [[0,.843,-.028],[.131,.097,.123],hair],
    [[-.071,.837,.076],[.072,.054,.058],hair], [[0,.751,.114],[.023,.025,.021],skin],
    [[0,.715,.109],[.026,.008,.01],"#8b5949"],
    [[-.146,.476,.019],[.052,.142,.056],jacket], [[-.15,.352,.024],[.039,.05,.04],skin],
    [[.146,.52,.027],[.055,.098,.064],jacket,-.18],
  ];
  for (const x of [-.067,.067]) {
    body.push([[x,.212,0],[.061,.197,.069],"#526778"],
      [[x,.044,.032],[.064,.042,.094],"#e2dfd4"],
      [[x*.72,.777,.107],[.013,.019,.009],hair]);
  }
  const arm = [
    [[0,-.007,.078],[.047,.052,.099],jacket],
    [[-.03,.015,.168],[.047,.04,.047],skin],
    [[-.048,.05,.225],[.009,.009,.059],"#eee8d9",-.65],
    [[-.048,.081,.268],[.01,.011,.011],"#d77e50"],
  ];
  return {body:model(body),arm:model(arm)};
}

function Student({ obscured, onPointerUp }) {
  const torso = useRef(), arm = useRef(), smoke = useRef(), playback = useRef(), phase = useRef(0);
  const {gl,invalidate} = useThree();
  const parts = useMemo(studentParts,[]);
  const point = useMemo(()=>new Vector3(),[]);
  useEffect(()=>{
    playback.current = attachLayerPlayback(gl,invalidate);
    return ()=>playback.current.dispose();
  },[gl,invalidate]);
  useEffect(()=>()=>{parts.body.dispose();parts.arm.dispose();},[parts]);
  useFrame(({camera},dt)=>{
    const state=playback.current;
    if (!state || layerPaused(state,obscured) || !pointInView(torso.current.getWorldPosition(point),camera,65)) return;
    phase.current=(phase.current+Math.min(dt,.08))%6;
    const t=phase.current;
    const lift=Math.min(1,t/.95,Math.max(0,(3.3-t)/1.1));
    arm.current.rotation.x=-1.08*lift*lift*(3-2*lift);
    const plume=Math.min(1,Math.max(0,(t-2.5)/2));
    smoke.current.position.set(.11+plume*.1,.73+plume*.35,.16+plume*.12);
    smoke.current.scale.set(.022+plume*.055,.037+plume*.10,.023+plume*.06);
    smoke.current.material.opacity=.22*Math.sin(plume*Math.PI);
    invalidate();
  });
  return <group ref={torso} position={[.25,.421,.35]} rotation={[0,.55,0]} scale={1.17} onPointerUp={onPointerUp}>
    <mesh geometry={parts.body}><meshStandardMaterial vertexColors roughness={.89}/></mesh>
    <mesh ref={arm} geometry={parts.arm} position={[.13,.46,.055]}><meshStandardMaterial vertexColors roughness={.86}/></mesh>
    <mesh ref={smoke} raycast={()=>null}><sphereGeometry args={[1,10,8]}/><meshBasicMaterial transparent opacity={0} depthWrite={false} color="#d4d7d7"/></mesh>
  </group>;
}

export function PavilionStudent({pavilion,...props}) {
  return createPortal(<Student {...props}/>,pavilion);
}
