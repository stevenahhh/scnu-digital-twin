import { WORKSITE_COLORS, addWorksiteUpperBody } from "./lib/worksiteMascot.mjs";
import { Euler, Quaternion } from "three";
import { Kit, rgb } from "./lib/solids.mjs";
import { ball, box, limb, part, soft } from "./lib/toyParts.mjs";

const turn = (x, y, z) => new Quaternion().setFromEuler(new Euler(x, y, z));

// The tree-lined C1 plaza runs from RS-LS-C1STEPS past the oval water feature.
// Place the repair bay on the paving just beyond its east end.
export function addLibraryWorksite(glb, node, ground) {
  const plaza = [268, 0, -227.2];
  const yaw = Math.PI / 2 - Math.atan(.264);
  const orange = "#ed762e", navy = "#294754", lime = "#f2d754";
  const glove = WORKSITE_COLORS.cream;
  const paving = new Kit();
  const block = (kit, pos, size, color) => part(kit, soft, pos, size, color);
  const oval = (kit, pos, size, color) => part(kit, ball, pos, size, color);
  // A staggered edge separates finished paving from the sand bed.
  const tile = (x, z, y, color) =>
    part(paving, box, [x,y,z], [.94,.105,.47], color);
  const stones = ["#aaa99e", "#bcb9ab", "#a5aaab", "#c4bfb2"];
  for (let row=0; row<8; row++) {
    const z = -1.75 + row*.5;
    for (let col=0; col<8; col++) {
      const x = -3.5 + col;
      const base = floor(x,z);
      part(paving,box,[x,base+.022,z],[1.001,.09,.503],"#b99b70");
      if (col < (row%3===0 ? 4 : 5)) {
        tile(x,z,base+.113,stones[(row+col)%stones.length]);
      }
    }
  }
  for (let i=0; i<3; i++) {
    for (let level=0; level<4; level++) {
      const z = .3 + i*.51;
      tile(2.9,z,floor(2.9,z)+.15+level*.11,stones[level]);
    }
  }

  const worker = new Kit();
  for (const x of [-.23,.23]) {
    limb(worker,[x,.22,0],[x,-.19,-.26],.16,navy);
    limb(worker,[x,-.19,-.26],[x,-.22,.23],.14,navy);
    block(worker,[x,-.17,.28],[.29,.25,.4],"#56483e");
  }
  const paverTorso = new Kit();
  addWorksiteUpperBody(paverTorso,WORKSITE_COLORS);
  const bib = node("C1_PaverBibAndFace",paverTorso,{
    translation:[0,-.18,0],rotation:turn(0,Math.PI,0).toArray()
  });
  limb(worker,[-.33,.76,0],[-.45,.64,.01],.13,orange);
  limb(worker,[-.45,.64,.01],[-.44,.92,.07],.093,glove);
  const arm = new Kit();
  limb(arm,[0,0,0],[.15,-.05,-.32],.13,orange);
  limb(arm,[.15,-.05,-.32],[.16,.03,-.61],.095,glove);
  limb(arm,[.16,.03,-.61],[.16,-.6,-.75],.052,"#a97748");
  block(arm,[.16,-.65,-.76],[.44,.24,.22],navy);
  const shoulder = node("C1_MalletArm",arm,{translation:[.32,.57,-.08]});
  const figure = node("C1_PlazaWorker",worker,{translation:[.92,floor(.92,-.35)+.44,-.35],
    rotation:turn(0,2.0,0).toArray(),children:[bib,shoulder]});

  const fence = new Kit();
  function floor(x,z) {
    return ground(plaza[0]+x*Math.cos(yaw)+z*Math.sin(yaw),plaza[2]-x*Math.sin(yaw)+z*Math.cos(yaw));
  }
  // Follow the road-facing verge and the outer tree rows back to the library steps.
  const outline = [[-28,-34],[-27,-36],[24,-36],[27,-34],[28,-31],
    [28,8],[26,11],[21,12],[-25,12],[-28,10],[-29,7],[-29,-31]];
  const posts = [];
  for (const [i,[x,z]] of outline.entries()) {
    const [nx,nz] = outline[(i+1)%outline.length];
    const bays = Math.ceil(Math.hypot(nx-x,nz-z)/3.6);
    for (let j=0;j<bays;j++) posts.push([x+(nx-x)*j/bays,z+(nz-z)*j/bays]);
  }
  for (const [i,[x,z]] of posts.entries()) {
    const y = floor(x,z);
    part(fence,box,[x,y+.07,z],[.41,.16,.38],navy);
    part(fence,box,[x,y+.78,z],[.14,1.56,.14],orange);
    const [px,pz] = posts[(i+posts.length-1)%posts.length], py = floor(px,pz);
    for (const h of [.55,1.28]) {
      for (let band=0;band<6;band++) {
        const start=band/6, end=(band+1)/6;
        const point=t=>[px+(x-px)*t,py+(y-py)*t+h,pz+(z-pz)*t];
        fence.beam(point(start),point(end),.16,.36,rgb(band%2 ? navy : lime));
      }
    }
  }
  // Both standing figures face +Z. Tools and gloved hands share a pivot.
  function landscapeWorker(name,x,z,planting) {
    const body = new Kit(), hands = new Kit(), site = new Kit();
    const jacket = planting ? "#398569" : "#dd6635";
    const helmet = planting ? "#f2d754" : "#f4eee4";
    for (const side of [-.24,.24]) {
      limb(body,[side,.86,0],[side,.22,.08],.16,navy);
      block(body,[side,.14,.13],[.32,.25,.45],"#58483f");
    }
    const torso = new Kit();
    addWorksiteUpperBody(torso,{...WORKSITE_COLORS,orange:jacket,lemon:helmet});
    for (const side of [-.32,.32]) {
      limb(hands,[side,0,0],[side,-.19,.27],.13,jacket);
      limb(hands,[side,-.19,.27],[side*.53,-.23,.55],.105,glove);
    }
    if (planting) {
      limb(hands,[-.22,.19,.39],[.18,-.88,.76],.052,"#a67645");
      block(hands,[.19,-.98,.80],[.35,.39,.1],steel);
      oval(site,[.68,.10,1.08],[.85,.2,.72],"#946c45");
      limb(site,[.68,.1,1.08],[.65,2.15,1.09],.075,"#88653e");
      oval(site,[.62,2.25,1.08],[.51,.74,.49],"#629846");
      oval(site,[.88,1.98,1.12],[.39,.42,.38],"#407d45");
    } else {
      block(hands,[0,-.23,.65],[.48,.28,.42],orange);
      block(hands,[0,-.22,1.22],[.22,.06,1.08],navy);
      block(hands,[0,-.22,1.22],[.18,.068,1.02],steel);
      site.pole([0,1.39],0,2.85,.43,.35,rgb("#886244"));
      for (const [h,r] of [[1.8,1.18],[2.6,.95],[3.25,.66]]) {
        site.pole([0,1.39],h,h+1.55,r,0,rgb("#39734a"));
      }
      for (const side of [-.35,.35]) {
        limb(site,[side+.98,.16,.45],[side+1.15,.18,1.72],.15,"#976f49");
      }
    }
    const pivot = node(name+"_Arms",hands,{translation:[0,.99,0]});
    const upper = node(name+"_UpperBody",torso,{translation:[0,.47,0],children:[pivot]});
    const root = node(name,body,{translation:[x,floor(x,z),z],children:[upper,node(name+"_Site",site)]});
    return {root,pivot,upper};
  }
  const steel = "#88999b";
  const cutter = landscapeWorker("C1_TreeCutter",-8,-8,false);
  const planter = landscapeWorker("C1_TreePlanter",8,-3,true);
  glb.addNode({name:"C1_PlazaWorksite",translation:plaza,rotation:turn(0,yaw,0).toArray(),
    extras:{building:"BLD_C1",placement:"Illustrative library forecourt repaving"},
    children:[figure,cutter.root,planter.root,node("C1_PlazaPaving",paving),node("C1_Barriers",fence)]},{root:true});
  function animateArm(name,pivot,beats,rotation = angle => turn(angle,0,0)) {
    (glb.json.animations ??= []).push({name,samplers:[{
      input:glb.addAccessor(Float32Array.from(beats,([time])=>time),"SCALAR",{target:null,minMax:true}),
      output:glb.addAccessor(Float32Array.from(beats.flatMap(([,angle])=>rotation(angle).toArray())),"VEC4",{target:null}),interpolation:"LINEAR"
    }],channels:[{sampler:0,target:{node:pivot,path:"rotation"}}]});
  }
  animateArm("C1_SetPaver",shoulder,[[0,.36],[.43,.88],[.59,-.6],[.69,-.62],[.87,.46],[1.01,-.6],[1.12,-.6],[1.5,.36]]);
  // Yaw both joints about the vertical axis so the bar sweeps across the trunk at one height.
  const yawOnly = angle => turn(0,angle,0);
  animateArm("C1_CutTree",cutter.pivot,[[0,-.15],[.48,.15],[.60,.15],[1.08,-.15],[1.2,-.15]],yawOnly);
  animateArm("C1_PlantSapling",planter.pivot,[[0,-.44],[.72,.53],[1,.56],[1.55,-.49],[2.1,-.44]]);
  animateArm("C1_SawTurn",cutter.upper,[[0,-.045],[.48,.045],[.60,.045],[1.08,-.045],[1.2,-.045]],yawOnly);
  animateArm("C1_DigLean",planter.upper,[[0,-.08],[.72,.31],[1,.33],[1.55,-.12],[2.1,-.08]]);

}
