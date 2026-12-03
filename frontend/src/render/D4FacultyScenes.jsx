import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Group, Raycaster, Vector3 } from "three";
import { loadHeightfield, sampleHeight } from "../terrain/heightfield.mjs";
import { d4WalkwayPoint } from "./D4Walkway";
import { attachLayerPlayback, layerPaused, pointInView } from "./layerPlayback.mjs";
import { facultyFigure, gesture, sit } from "./facultyFigures.mjs";
import { sizeNamePin } from "./personNamePin.mjs";
import { facultyPins } from "./facultyDialogue.mjs";

const frontYaw=Math.atan2(.967,.254);
const roster=[
  ["신창선","dean","#2f4356",{sash:true,glasses:true}],
  ["박철영","toss","#446281",{}],
  ["심춘보","listener","#736048",{glasses:true}],
  ["조용윤","bench","#466d65",{glasses:true,hair:"#605655"}],
  ["박장우","bench","#564958",{hair:"#575659"}],
  ["장가연","helper","#a55c68",{student:true}],["주아리","helper","#667cab",{student:true}],
  ["안순광","helper","#79805a",{student:true}],["권문혁","helper","#aa7952",{student:true}],
  ["대학원생","radio","#647287",{student:true,receiver:true}],
];
const tossOffsets=[[-.57,-.46],[.56,-.46],[-.57,.46],[.56,.46]];

function spawnFaculty(scene,field,santa) {
  const root=new Group();
  root.name="D4 교수님 장면";
  const staff=roster.map(([name,job,coat,options])=>{
    const person=facultyFigure({coat,...options,santa:santa && !options.student});
    const anchor=new Group();
    anchor.name=name;
    anchor.userData.facultyRadio=job==="radio"||job==="listener";
    const {tag:pin,speech:talking}=facultyPins(name);
    anchor.add(person.root,pin);
    if(talking) anchor.add(talking);
    root.add(anchor);
    return {name,job,person,anchor,pin,talking};
  });
  const ground=(actor,along,across)=>{
    const [x,z]=d4WalkwayPoint(along,across);
    actor.anchor.position.set(x,sampleHeight(field,x,z)+.018,z);
  };
  const [dean,prof,listener,cho,park,...students]=staff;
  const [rx,rz]=d4WalkwayPoint(-13,-2.3);
  const rayOrigin=scene.localToWorld(new Vector3(rx,140,rz));
  const building=scene.getObjectByName("BLD_D4");
  const roofHit=building && new Raycaster(rayOrigin,new Vector3(0,-1,0)).intersectObject(building,true)[0];
  if(roofHit) dean.anchor.position.copy(scene.worldToLocal(roofHit.point.clone()));
  dean.anchor.visible=Boolean(roofHit);
  dean.person.root.rotation.y=frontYaw;
  ground(prof,6.5,3.0);
  prof.person.root.rotation.set(0,frontYaw,0);
  students.slice(0,4).forEach((a,i)=>{
    const [side,across]=tossOffsets[i];
    ground(a,6.5+side,3+across);
    a.person.root.rotation.y=Math.atan2(prof.anchor.position.x-a.anchor.position.x,prof.anchor.position.z-a.anchor.position.z);
  });
  [cho,park].forEach((a,i)=>{
    ground(a,-12.8+(i?1.08:-1.08),.76);
    a.person.root.scale.setScalar(.86);
    sit(a.person,.35/.86);
    a.person.root.rotation.y=frontYaw+(i ? -.80 : .80);
  });
  function walk(a,time) {
    const t=time*.118;
    const along=-13+8.6*Math.sin(t), across=3.5+.68*Math.cos(t);
    ground(a,along,across);
    const [nx,nz]=d4WalkwayPoint(along+8.6*Math.cos(t)*.01,across-.68*Math.sin(t)*.01);
    a.person.root.rotation.y=Math.atan2(nx-a.anchor.position.x,nz-a.anchor.position.z);
    const swing=.42*Math.sin(time*4.3);
    a.person.legs.forEach((leg,i)=>{
      leg.rotation.x=i?swing:-swing;
      a.person.knees[i].rotation.x=Math.max(0,leg.rotation.x)*.62;
      a.person.arms[i].rotation.x=a.job==="radio"?-.49:-leg.rotation.x*.67;
      a.person.elbows[i].rotation.x=a.job==="radio"?-.95:-.22;
    });
  }
  function pose(time) {
    dean.person.arms.forEach((arm,i)=>{arm.rotation.z=(i?1:-1)*(2.55+.14*Math.sin(time*2));});
    const phase=time*2.0, lift=(1-Math.cos(phase))*.5;
    prof.person.root.position.y=.55+1.30*lift;
    // Pivot about the waist: the four students catch the professor horizontally.
    prof.person.hip.rotation.z=1.47+.12*lift;
    prof.person.arms.forEach((arm,i)=>{arm.rotation.z=(i?1:-1)*(.6+.35*lift);});
    students.slice(0,4).forEach((a,i)=>{
      const effort=(1-Math.cos(phase+.10*(i%2)))*.5;
      a.person.hip.position.y=.66+.12*effort;
      a.person.arms.forEach((arm,j)=>{arm.rotation.set(-1.64-.76*effort,0,(j?1:-1)*.25);});
    });
    gesture(cho.person,time);gesture(park.person,time+2.6);
    walk(listener,time);walk(students[4],time-1.70);
    // On the tight ends of the loop the companion keeps a lateral walking lane.
    const carrier=students[4];
    carrier.anchor.position.x+=.43*Math.cos(carrier.person.root.rotation.y);
    carrier.anchor.position.z-=.43*Math.sin(carrier.person.root.rotation.y);
    carrier.anchor.position.y=sampleHeight(field,carrier.anchor.position.x,carrier.anchor.position.z)+.018;
    for(const a of staff) {
      const height=a.job==="bench"?1.26:a.job==="toss"?a.person.root.position.y+1.13:1.80;
      a.pin.position.y=height+(santa && a.talking ? .20 : 0);
      if(a.talking) a.talking.position.y=a.pin.position.y;
    }
  }
  pose(0);
  return {root,staff,pose,dispose(){
    for(const a of staff){
      a.person.dispose();
      for(const p of [a.pin,a.talking]) if(p){p.material.map.dispose();p.material.dispose();}
    }
  }};
}

export function D4FacultyScenes({scene,groupRef,obscured,onFocus,santa}) {
  const [cast,setCast]=useState(null);
  const {gl,invalidate}=useThree();
  const playback=useRef(null),time=useRef(0),point=useRef(new Vector3());
  const radio=useRef(null);
  const speaker=useRef(null);
  useEffect(()=>{
    const silence=()=>{if(document.hidden)radio.current?.pause();};
    document.addEventListener("visibilitychange",silence);
    return ()=>{document.removeEventListener("visibilitychange",silence);radio.current?.pause();};
  },[]);
  useEffect(()=>{if(obscured){radio.current?.pause();speaker.current=null;}},[obscured]);
  const select=event=>{
    if(obscured||!cast||event.delta>4||event.button!==0)return;
    let target=event.object;
    while(target && target.parent!==cast.root)target=target.parent;
    if(!target?.visible)return;
    event.stopPropagation();
    const focus=target.getWorldPosition(point.current);
    focus.y+=target.children[0].position.y+1;
    speaker.current=speaker.current===target ? null : target;
    if(speaker.current)onFocus(focus);
    invalidate();
    if(!target.userData.facultyRadio)return;
    if(!radio.current)radio.current=new Audio(new URL("../assets/faculty/campus-english-radio.wav",import.meta.url));
    const clip=radio.current;
    if(!clip.paused){clip.pause();return;}
    clip.volume=.32;
    clip.play().catch(()=>{});
  };
  useEffect(()=>{
    let live=true,owned;
    playback.current=attachLayerPlayback(gl,invalidate);
    loadHeightfield().then(field=>{
      if(!live||!field)return;
      owned=spawnFaculty(scene,field,santa);setCast(owned);invalidate();
    });
    return ()=>{live=false;playback.current.dispose();playback.current=null;owned?.dispose();};
  },[scene,gl,invalidate,santa]);
  useFrame(({camera,size},dt)=>{
    if(!cast||!playback.current)return;
    const paused=layerPaused(playback.current,obscured);
    let visible=false;
    const occupied=[];
    for(const a of cast.staff) {
      const world=a.anchor.getWorldPosition(point.current);
      const distance=world.distanceTo(camera.position);
      const inView=pointInView(world,camera,150);
      visible ||= inView;
      const helper=a.job==="helper"||a.job==="radio";
      const show=!obscured&&inView&&(!helper||distance<24);
      const speech=a.talking && speaker.current===a.anchor;
      a.pin.visible=show&&!speech;
      if(a.talking)a.talking.visible=Boolean(show&&speech);
      if(!show)continue;
      const pin=speech?a.talking:a.pin;
      sizeNamePin(pin,camera,size.height);
      const p=pin.getWorldPosition(point.current).project(camera);
      const [w,h]=pin.userData.labelSize;
      const x=(p.x+1)*size.width/2, y=(1-p.y)*size.height/2;
      let bottom=y;
      // Keep the names readable even when two seated or cheering people align.
      for(const box of occupied.slice().sort((u,v)=>v.bottom-u.bottom)){
        if(Math.abs(box.x-x)<(box.w+w)/2+2 && bottom>box.top && bottom-h<box.bottom)bottom=box.top-1;
      }
      occupied.push({x,w,bottom,top:bottom-h});
      pin.center.y=(bottom-y)/h;
    }
    if(visible&&!paused){time.current+=Math.min(dt,.07);cast.pose(time.current);invalidate();}
  });
  return cast ? <primitive object={cast.root} ref={groupRef} onClick={select}
    onPointerUp={event=>{if(!obscured)event.stopPropagation();}}/> : null;
}
