import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CanvasTexture, Group, Mesh, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from "three";
import { contactShadowResources } from "../simulation/components/ContactShadow";
import { loadHeightfield, sampleHeight } from "../terrain/heightfield.mjs";
import { attachLayerPlayback, layerPaused, pointInView } from "./layerPlayback.mjs";
import { buildMascot } from "./mascotFigures.mjs";
import { MASCOT_HEIGHT, mascotWalks, walkFrameTime, walkPose } from "./mascotWalks.mjs";

// The pin has a fixed pixel size like a building label. A depth-tested sprite
// lets the actual campus geometry hide it when a building is in front.
const PIN_WIDTH = 53, PIN_HEIGHT = 32;
const UP = new Vector3(0,1,0);
// Returning from the medical-site scene resumes each walk where it stopped.
const savedWalkTimes = new WeakMap();
function namePin(name) {
  const canvas = document.createElement("canvas");
  canvas.width = PIN_WIDTH*3;
  canvas.height = PIN_HEIGHT*3;
  const ctx = canvas.getContext("2d");
  ctx.scale(3,3);
  ctx.fillStyle = "#20262b";
  ctx.strokeStyle = "#dce4e5";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(1,1,PIN_WIDTH-2,20,8);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(PIN_WIDTH/2,21);
  ctx.lineTo(PIN_WIDTH/2,29);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(PIN_WIDTH/2,29,2,0,Math.PI*2);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.font = '600 12px "Wanted Sans Variable", "Malgun Gothic", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name,PIN_WIDTH/2,11.5);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const pin = new Sprite(new SpriteMaterial({map:texture,sizeAttenuation:false,depthWrite:false,toneMapped:false,fog:false}));
  pin.center.set(.5,0);
  pin.position.y = MASCOT_HEIGHT+.14;
  return pin;
}

function move(actor, field) {
  const {route,rig,root,shadow,normal} = actor;
  const {x,z,yaw,stride} = walkPose(route,actor.time);
  root.position.set(x,sampleHeight(field,x,z)+route.surface,z);
  rig.figure.rotation.y = yaw;
  const groundX = sampleHeight(field,x+.35,z)-sampleHeight(field,x-.35,z);
  const groundZ = sampleHeight(field,x,z+.35)-sampleHeight(field,x,z-.35);
  shadow.quaternion.setFromUnitVectors(UP,normal.set(-groundX,.70,-groundZ).normalize());
  rig.body.rotation.z = .018*stride;
  for (let i=0;i<2;i++) {
    const swing = i === 0 ? stride : -stride;
    rig.legs[i].rotation.x = swing*.42;
    rig.legs[i].position.y = rig.legLength*Math.cos(swing*.42)+Math.max(0,swing)*.026;
    rig.arms[i].rotation.x = -swing*.51;
  }
}

function spawn(route,field,time) {
  const root = new Group();
  root.name = route.name;
  const rig = buildMascot(route.id,MASCOT_HEIGHT);
  const pin = namePin(route.name);
  pin.name = route.name+" 이름표";
  const {geometry,material} = contactShadowResources();
  const shadow = new Mesh(geometry,material);
  shadow.scale.set(2.3,1,1.62);
  shadow.position.y = .03;
  shadow.raycast = () => {};
  root.add(rig.figure,pin,shadow);
  const actor = {root,rig,pin,route,shadow,normal:new Vector3(),time};
  move(actor,field);
  return actor;
}

export function CampusMascots({scene,obscured,onPointerUp}) {
  const [actors,setActors] = useState([]);
  const field = useRef(null);
  const playback = useRef(null);
  const {gl,invalidate} = useThree();
  const point = useMemo(()=>new Vector3(),[]);
  useEffect(()=>{
    let mounted = true;
    let owned = [];
    playback.current = attachLayerPlayback(gl,invalidate);
    loadHeightfield().then(terrain=>{
      if (!mounted || !terrain) return;
      field.current = terrain;
      const saved = savedWalkTimes.get(scene);
      owned = mascotWalks.map(route=>spawn(route,terrain,saved?.get(route.id) ?? route.phase));
      setActors(owned);
      invalidate();
    });
    return ()=>{
      mounted = false;
      playback.current.dispose();
      playback.current = null;
      if (owned.length) savedWalkTimes.set(scene,new Map(owned.map(actor=>[actor.route.id,actor.time])));
      for (const {rig,pin} of owned) {
        rig.dispose();
        pin.material.map.dispose();
        pin.material.dispose();
      }
    };
  },[gl,invalidate,scene]);
  useFrame(({camera,size},dt)=>{
    if (!playback.current) return;
    const paused = layerPaused(playback.current,obscured);
    const pixel = 2*Math.tan(camera.fov*Math.PI/360)/(camera.zoom*size.height);
    for (const actor of actors) {
      actor.pin.scale.set(PIN_WIDTH*pixel,PIN_HEIGHT*pixel,1);
      actor.pin.visible = !obscured;
      if (paused || !pointInView(actor.root.getWorldPosition(point),camera,620)) continue;
      actor.time += walkFrameTime(dt);
      move(actor,field.current);
      invalidate();
    }
  });
  return actors.map(({root})=><primitive key={root.name} object={root} onPointerUp={onPointerUp}/>);
}
