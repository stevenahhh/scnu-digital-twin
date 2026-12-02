import { Euler, Quaternion, SphereGeometry } from "three";
import { Kit, rgb } from "./lib/solids.mjs";
import { ball, box, limb, part } from "./lib/toyParts.mjs";
import { signLetters } from "./lib/signLetters.mjs";

const rotate = (x,y,z) => new Quaternion().setFromEuler(new Euler(x,y,z));
const leaf = new SphereGeometry(1,8,5);
const centre = [83,-119]; // Clearing on the hillside between the E7 and E8 wings.

// An illustrative planted plot. Heights follow the same terrain used by the campus.
export function addHillsideGarden(glb,node,ground) {
  const y = (x,z) => ground(centre[0]+x,centre[1]+z);
  const beds = new Kit();
  const soil = rgb("#865b3c"), ridge = rgb("#a07752");
  // Sections across the yellow outline, in the existing garden's local frame.
  // The cultivated strip tapers toward the wall at the uphill end.
  const sections = [[-4.3,-2.8,1.2],[-3.5,-3.9,4.0],[0,-4.0,4.5],
    [6,-4.1,3.9],[17.8,-5.4,2.8],[26,-6.4,-.4],[30.8,-6.4,-5.5]];
  const leftRight = z => {
    const i = sections.findIndex((p,index) => index>0 && z<=p[0]);
    const [a,b] = [sections[i-1],sections[i]];
    const t=(z-a[0])/(b[0]-a[0]);
    return [1,2].map(k=>a[k]+t*(b[k]-a[k]));
  };
  const rows=4;
  function band(z, fraction) {
    const [left,right]=leftRight(z);
    return left+(right-left)*fraction;
  }
  function strip(start,end,lo,hi,top,color) {
    const divisions=Math.ceil((end-start)/.45);
    for(let i=0;i<divisions;i++) {
      const z=start+(end-start)*i/divisions, back=i+1===divisions?end:start+(end-start)*(i+1)/divisions;
      const slices=Math.ceil(Math.max(band(z,hi)-band(z,lo),band(back,hi)-band(back,lo))/.45);
      for(let j=0;j<slices;j++){
        const a=lo+(hi-lo)*j/slices,b=lo+(hi-lo)*(j+1)/slices;
        const ring=[[band(z,a),z],[band(z,b),z],[band(back,b),back],[band(back,a),back]];
        beds.prism(ring,(x,t)=>y(x,t)-.12,(x,t)=>y(x,t)+top,color);
      }
    }
  }
  for(let i=1;i<sections.length;i++) strip(sections[i-1][0],sections[i][0],0,1,.13,soil);

  // Share one low-poly seedling mesh across rows; leave cross paths between plots.
  const crop=new Kit();
  for(let i=0;i<5;i++){
    const a=i*2*Math.PI/5;
    part(crop,leaf,[.105*Math.sin(a),.1,.105*Math.cos(a)],[.085,.10,.17],
      i%2 ? "#638f41" : "#427c42",rotate(-.55,a,0));
  }
  part(crop,leaf,[0,.17,0],[.11,.13,.11],"#87aa50");
  const translations=[],rotations=[];
  for(const [start,end] of [[-3.3,3.4],[4.5,11.1],[12.1,18.7],[19.8,26.5],[27.4,29.5]]) {
    for(let row=0;row<rows;row++){
      const mid=(row+.5)/rows;
      strip(start,end,mid-.055,mid+.055,.26,ridge);
      for(let z=start+.32;z<end-.15;z+=.85) {
        const x=band(z,mid);
        translations.push(x,y(x,z)+.26,z);
        rotations.push(...rotate(0,row+z,0).toArray());
      }
    }
  }

  const plantings=node("GardenPlantings",crop,{extensions:glb.instancingExtension({
    translations:Float32Array.from(translations), rotations:Float32Array.from(rotations),
    scales:new Float32Array(translations.length).fill(1),
  })});

  // Across the red strip, level stone treads rise from the parking apron to the cross path.
  const stairs=new Kit();
  const foot=[19,-6],head=[3.95,3.96],dx=head[0]-foot[0],dz=head[1]-foot[1];
  const length=Math.hypot(dx,dz),side=[-dz/length,dx/length],halfWidth=1.72;
  const edge=(t,w)=>[foot[0]+dx*t+side[0]*w,foot[1]+dz*t+side[1]*w];
  let lastTop=y(...foot);
  const steps=31;
  for(let i=0;i<steps;i++){
    const lo=i/steps,hi=(i+1)/steps;
    const ring=[edge(lo,-halfWidth),edge(lo,halfWidth),edge(hi,halfWidth),edge(hi,-halfWidth)];
    const heights=[];
    for(const t of [lo,(lo+hi)/2,hi])
      for(const w of [-halfWidth,-halfWidth/2,0,halfWidth/2,halfWidth])
        heights.push(y(...edge(t,w)));
    const top=Math.max(lastTop+.045,Math.max(...heights)+.14);
    lastTop=top;
    stairs.prism(ring,(x,z)=>y(x,z)-.17,top,{
      top:rgb(["#aaa79e","#b3afa5","#a6a59d"][i%3]),side:rgb("#787870")
    });
  }
  const sign=new Kit();
  part(sign,box,[0,.85,0],[2.55,.72,.09],"#384f41");
  for(const x of [-.92,.92]) part(sign,box,[x,.38,0],[.1,.76,.1],"#9b7954");
  const face={o:[-1.08,.65,.052],u:[1,0],v:[0,1]};
  for(const glyph of signLetters("흙배삶 텃밭",{lengthM:3.45,heightM:.63}))
    for(const shape of glyph.shapes) sign.extrusion(face,shape.outer,shape.holes,[0,.012],rgb("#fff4d4"));
  const signNode=node("GardenSign",sign,{translation:[3.85,y(3.85,1.5),1.5],rotation:rotate(0,1.18,0).toArray()});

  function farmer(name,x,z,yaw,watering) {
    const body=new Kit(), arms=new Kit();
    const shirt=watering ? "#697f9c" : "#b56b48", pants="#344c4a", skin="#dfac87";
    for(const side of [-.14,.14]) {
      limb(body,[side,.52,0],[side,.14,.04],.10,pants);
      part(body,ball,[side,.095,.07],[.12,.09,.18],"#66503e");
    }
    part(body,ball,[0,.69,0],[.29,.31,.20],shirt);
    part(body,ball,[0,1.12,.04],[.25,.25,.23],skin);
    part(body,ball,[0,1.20,-.04],[.25,.22,.20],"#514137");
    for(const side of [-.09,.09]) part(body,ball,[side,1.14,.25],[.024,.034,.014],"#37332d");
    part(body,ball,[0,1.08,.26],[.042,.037,.043],skin);
    part(body,ball,[0,1.02,.246],[.040,.012,.014],"#945e4c");
    part(body,ball,[0,1.31,0],[.36,.052,.33],"#d5b579");
    part(body,ball,[0,1.35,0],[.23,.14,.21],"#b89153");
    for(const side of [-.20,.20]){
      limb(arms,[side,0,0],[side,-.14,.16],.086,shirt);
      limb(arms,[side,-.14,.16],[side*.53,-.20,.32],.068,"#ece0c2");
    }
    if(watering){
      part(arms,ball,[0,-.34,.43],[.19,.19,.22],"#5f9c9b");
      limb(arms,[0,-.40,.55],[0,-.27,.8],.054,"#598d88");
      part(arms,ball,[0,-.26,.80],[.068,.06,.06],"#416e70");
    } else {
      limb(arms,[0,-.12,.24],[0,-.68,.66],.038,"#aa8057");
      part(arms,box,[0,-.74,.68],[.25,.17,.055],"#657477",rotate(.27,0,0));
    }
    const pivot=node(name+"_hands",arms,{translation:[0,.84,.02]});
    const root=node(name,body,{translation:[x,y(x,z)+.09,z],rotation:rotate(0,yaw,0).toArray(),children:[pivot]});
    const beats=watering ? [[0,-.18],[1.2,.47],[2.3,.47],[3.5,-.18]] : [[0,-.45],[.65,-.72],[.96,.40],[1.22,.40],[1.9,-.45]];
    glb.json.animations.push({name:name+"_work",samplers:[{
      input:glb.addAccessor(Float32Array.from(beats,([t])=>t),"SCALAR",{target:null,minMax:true}),
      output:glb.addAccessor(Float32Array.from(beats.flatMap(([,r])=>rotate(r,0,0).toArray())),"VEC4",{target:null}),interpolation:"LINEAR"
    }],channels:[{sampler:0,target:{node:pivot,path:"rotation"}}]});
    return root;
  }
  glb.addNode({name:"E7_E8_HillsideGarden",translation:[centre[0],0,centre[1]],
    extras:{label:"흙배삶 텃밭",placement:"Illustrative hillside plot between E7 and E8"},
    children:[node("GardenBeds",beds),node("GardenStoneSteps",stairs),plantings,signNode,farmer("GardenHoe",-.12,-1.6,-1.15,false),farmer("GardenWater",1.9,1.1,1.1,true)]
  },{root:true});
}
