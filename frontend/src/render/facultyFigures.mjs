import {
  BoxGeometry, CanvasTexture, Color, Float32BufferAttribute, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { santaHat, santaRed, santaFur } from "./santaClothing.mjs";

const skin = "#dfae91", ink = "#302d30", trousers = "#434954", ivory = "#eee9de";
const ball = (c,x,y,z,w,h,d) => [false,c,x,y,z,w,h,d];
const box = (c,x,y,z,w,h,d) => [true,c,x,y,z,w,h,d];

function solid(parts, material) {
  const shapes = parts.map(([square,color,x,y,z,w,h,d])=>{
    const g = square ? new BoxGeometry(1,1,1) : new SphereGeometry(.5,12,9);
    g.scale(w,h,d).translate(x,y,z);
    const rgb = new Color(color), colors = new Float32Array(3*g.attributes.position.count);
    for(let i=0;i<colors.length;i+=3) rgb.toArray(colors,i);
    g.setAttribute("color",new Float32BufferAttribute(colors,3));
    return g;
  });
  const mesh = new Mesh(mergeGeometries(shapes),material);
  shapes.forEach(g=>g.dispose());
  mesh.receiveShadow = true;
  return mesh;
}

function printedPanel(width,height,paint,textureHeight=320) {
  const canvas=document.createElement("canvas");
  canvas.width=192;canvas.height=textureHeight;
  paint(canvas.getContext("2d"));
  const texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  return new Mesh(new PlaneGeometry(width,height),new MeshBasicMaterial({map:texture,toneMapped:false}));
}

function deanSash() {
  const sash=printedPanel(.15,.60,ctx=>{
    ctx.fillStyle="#164456";ctx.fillRect(0,0,192,320);
    ctx.fillStyle="#e9bd61";ctx.fillRect(4,0,7,320);ctx.fillRect(181,0,7,320);
    ctx.font='bold 48px "Malgun Gothic", sans-serif';ctx.textAlign="center";
    [..."공과대학장"].forEach((ch,i)=>ctx.fillText(ch,96,53+i*58));
  });
  sash.position.set(0,.32,.132);
  sash.rotation.z=-.55;
  return sash;
}

function radio(material) {
  const r=solid([
    box("#60584e",0,0,0,.48,.27,.15), box("#d1b994",0,0,.078,.44,.22,.012),
    ball("#42474b",-.105,0,.09,.185,.185,.026),ball("#899391",-.105,0,.103,.11,.11,.014),
    box("#25434d",.104,.04,.09,.145,.055,.009),box("#eaa25c",.07,.04,.099,.012,.044,.007),
    ball("#5d6562",.115,-.056,.098,.063,.063,.015),
    box(ink,-.125,.171,0,.024,.09,.024),box(ink,.125,.171,0,.024,.09,.024),box(ink,0,.214,0,.27,.023,.024),
  ],material);
  const antenna=solid([box("#afb7ba",0,.19,0,.015,.38,.015)],material);
  antenna.position.set(-.20,.13,0);antenna.rotation.z=.25;r.add(antenna);
  r.name="휴대용 영어 라디오";
  r.position.set(0,.24,.235);
  return r;
}

export function facultyFigure({coat,hair="#403b39",pants=trousers,glasses=false,sash=false,receiver=false,student=false,santa=false}) {
  if(santa){coat=santaRed;pants="#96303b";}
  const material=new MeshStandardMaterial({vertexColors:true,roughness:.85});
  const hip=new Group();
  const root=new Group();
  root.add(hip);hip.position.y=.75;
  hip.add(solid([
    ball(coat,0,.267,0,.50,.59,.276),box(ivory,0,.43,.101,.12,.197,.055),
    box(student?coat:"#536d78",0,.38,.137,.033,.135,.013),ball(skin,0,.57,0,.14,.14,.14),
  ],material));
  const face=[
    ball(skin,0,.115,0,.338,.405,.307),ball(hair,0,.24,-.032,.354,.228,.311),
    ball(hair,-.086,.226,.079,.182,.096,.160),ball(skin,0,.095,.149,.048,.075,.039),
    ball("#a56f64",0,.045,.141,.065,.014,.016),
  ];
  for(const sign of [-1,1]){
    face.push(ball(skin,sign*.162,.111,0,.057,.082,.047),ball(ink,sign*.066,.145,.138,.028,.026,.018));
    if(glasses) {
      for(const y of [.116,.175]) face.push(box(ink,sign*.066,y,.15,.088,.011,.012));
      for(const offset of [-.044,.044]) face.push(box(ink,sign*.066+offset,.145,.15,.011,.065,.012));
    }
  }
  if(glasses) face.push(box(ink,0,.151,.152,.047,.009,.01));
  const head=solid(face,material);
  hip.add(head);head.position.y=.57;
  const arms=[],elbows=[],legs=[],knees=[];
  for(const side of [-1,1]){
    const arm=solid([ball(coat,0,-.115,0,.137,.285,.159)],material);
    arm.position.set(side*.225,.465,0);
    const elbow=solid([ball(coat,0,-.088,0,.115,.22,.128),ball(skin,0,-.21,.012,.116,.14,.121)],material);
    elbow.position.y=-.234;arm.add(elbow);hip.add(arm);
    const leg=solid([ball(pants,0,-.17,0,.18,.405,.207)],material);
    leg.position.x=side*.112;
    const knee=solid([ball(pants,0,-.151,0,.153,.38,.18),ball("#31343a",0,-.319,.045,.16,.115,.268)],material);
    knee.position.y=-.37;leg.add(knee);hip.add(leg);
    arms.push(arm);elbows.push(elbow);legs.push(leg);knees.push(knee);
  }
  if(sash) hip.add(deanSash());
  if(santa){
    const hat=santaHat(material);hat.position.set(0,.29,-.012);hat.scale.set(.20,.235,.195);head.add(hat);
    const trim=solid([ball(santaFur,0,.49,.03,.35,.09,.25),ball(santaFur,0,.065,0,.42,.09,.25),
      box(santaFur,0,.29,.145,.046,.34,.019),box("#392e2a",0,.175,.133,.43,.055,.039),
      box("#f6c366",0,.175,.156,.068,.052,.012)],material);
    trim.name="산타 코트";hip.add(trim);
    elbows.forEach(elbow=>elbow.add(solid([ball(santaFur,0,-.17,.005,.124,.068,.13)],material)));
  }
  if(receiver) hip.add(radio(material));
  return {root,hip,head,arms,elbows,legs,knees,dispose(){
    root.traverse(obj=>{
      obj.geometry?.dispose();
      if(obj.material && obj.material!==material){obj.material.map?.dispose();obj.material.dispose();}
    });
    material.dispose();
  }};
}

export function sit(person,seatHeight) {
  person.hip.position.y=seatHeight+.08;
  person.legs.forEach((leg,i)=>{leg.rotation.x=-1.38;person.knees[i].rotation.x=1.47;});
}

export function gesture(person,time) {
  person.arms[1].rotation.set(-.84+.21*Math.sin(time*1.7),0,.29);
  person.elbows[1].rotation.x=-.68+.22*Math.cos(time*1.7);
  person.head.rotation.y=.19*Math.sin(time*.91);
}
