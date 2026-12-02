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
  function groundStrip(left,right,start,end,top,color) {
    for(let z=start; z<end; z+=.5) {
      const back=Math.min(end,z+.5);
      for(let x=left; x<right; x+=.5) {
        const edge=Math.min(right,x+.5);
        beds.prism([[x,z],[edge,z],[edge,back],[x,back]],
          (s,t)=>y(s,t)-.07,(s,t)=>y(s,t)+top,color);
      }
    }
  }
  groundStrip(-3.8,3.8,-3.5,3.5,.09,soil);
  for(let row=0;row<4;row++) {
    const x=-2.8+row*1.8;
    groundStrip(x-.45,x+.45,-3.1,2.9,.22,ridge);
    for(let col=0;col<8;col++) {
      const z=-2.8+col*.76, h=y(x,z)+.24;
      for(let i=0;i<5;i++){
        const a=i*2*Math.PI/5+col*.3;
        part(beds,leaf,[x+.105*Math.sin(a),h+.1,z+.105*Math.cos(a)],
          [.085,.10,.17],i%2 ? "#638f41" : "#427c42",rotate(-.55,a,0));
      }
      part(beds,leaf,[x,h+.17,z],[.11,.13,.11],row%2 ? "#92af49" : "#70a454");
    }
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
    children:[node("GardenBeds",beds),signNode,farmer("GardenHoe",-.12,-1.6,-1.15,false),farmer("GardenWater",1.9,1.1,1.1,true)]
  },{root:true});
}
