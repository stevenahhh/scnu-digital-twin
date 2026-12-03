import { useEffect, useState } from "react";
import { useThree } from "@react-three/fiber";
import { BufferGeometry, CanvasTexture, Float32BufferAttribute, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from "three";
import { loadHeightfield, sampleHeight } from "../terrain/heightfield.mjs";
import { buildD4Bench } from "./d4Bench.mjs";

// Model-frame corner of the south wing at the passage. Along follows the facade
// toward the north wing; across is positive toward the plaza.
const origin = [54.5, -264.2];
const angle = Math.atan2(0.254, 0.967);
const sin = Math.sin(angle), cos = Math.cos(angle);
const point = (along, across) => [origin[0]+along*sin+across*cos, origin[1]-along*cos+across*sin];
export { point as d4WalkwayPoint };
export function onD4Pavement(x,z) {
  const along=(x-origin[0])*sin-(z-origin[1])*cos;
  const across=(x-origin[0])*cos+(z-origin[1])*sin;
  return (along>=-26 && along<=32 && across>=0 && across<=5.5)
    || (along>=.1 && along<=12.2 && across>=-16.8 && across<=0);
}

function scooterBayTexture() {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#306a91";ctx.fillRect(0,0,256,256);
  ctx.strokeStyle=ctx.fillStyle="#f1f3ec";ctx.lineWidth=5;ctx.strokeRect(5,5,246,246);
  ctx.font="bold 96px sans-serif";ctx.textAlign="center";ctx.fillText("P",128,115);
  ctx.lineWidth=7;ctx.lineCap="round";ctx.lineJoin="round";
  for(const x of [87,167]) {ctx.beginPath();ctx.arc(x,186,11,0,Math.PI*2);ctx.stroke();}
  ctx.beginPath();ctx.moveTo(87,178);ctx.lineTo(138,178);ctx.lineTo(158,158);
  ctx.moveTo(167,181);ctx.lineTo(150,139);ctx.lineTo(137,139);ctx.stroke();
  const map=new CanvasTexture(canvas);map.colorSpace=SRGBColorSpace;return map;
}

function slabTexture(marble) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const pixels = ctx.createImageData(256,256);
  for (let y=0;y<256;y++) for (let x=0;x<256;x++) {
    const row = Math.floor(y/64);
    const col = Math.floor((x+(row%2)*64)/128);
    const seam = y%64 < 2 || (x+(row%2)*64)%128 < 2;
    const grain = Math.sin(x*127+y*83)*2;
    const vein = Math.abs(Math.sin((x+y)*Math.PI/64 + .36*Math.sin(y*Math.PI/32)));
    const shade = (marble ? 174 : 183) + (row+col)%3*3 + grain
      - (marble ? 7*Math.exp(-vein*9) : 0) - (seam ? 29 : 0);
    const i = (y*256+x)*4;
    pixels.data.set([shade,shade,shade+(marble?2:-3),255],i);
  }
  ctx.putImageData(pixels,0,0);
  const map = new CanvasTexture(canvas);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.colorSpace = SRGBColorSpace;
  return map;
}

function pavement(field, alongStart, alongEnd, inner, outer) {
  const vertices=[], uv=[], index=[];
  const rows=Math.ceil(alongEnd-alongStart), cols=Math.ceil(outer-inner);
  for(let r=0;r<=rows;r++) for(let c=0;c<=cols;c++) {
    const s=alongStart+(alongEnd-alongStart)*r/rows, t=inner+(outer-inner)*c/cols;
    const [x,z]=point(s,t);
    vertices.push(x,sampleHeight(field,x,z)+.018,z);
    uv.push(s/2.4,t/2.4);
    if(r<rows && c<cols) {
      const a=r*(cols+1)+c,b=a+cols+1;
      index.push(a,a+1,b,b,a+1,b+1);
    }
  }
  const g=new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(vertices,3));
  g.setAttribute("uv",new Float32BufferAttribute(uv,2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const noRaycast = () => null;

export function D4Walkway({scene,onPointerUp}) {
  const [surfaces,setSurfaces]=useState(null);
  const invalidate=useThree(state=>state.invalidate);
  useEffect(()=>{
    let active=true;
    const restore=[];
    loadHeightfield().then(field=>{
      if(!active || !field) return;
      const materials=[false,true].map(marble=>new MeshStandardMaterial({
        map:slabTexture(marble),roughness:marble?.64:.9,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-3
      }));
      const [walk,marble]=materials;
      const paths=[
        [pavement(field,-26,32,0,5.5),walk],
        [pavement(field,.1,12.2,-16.8,0),marble],
      ];
      // Use the existing steps and landings, including the slope at the back.
      const steps=scene.getObjectByName("RS-LS-D4STEPS");
      if(steps?.isMesh) {
        const geometry=steps.geometry.clone(), pos=geometry.attributes.position, uv=[];
        for(let i=0;i<pos.count;i++){
          const x=pos.getX(i)+steps.position.x-origin[0], z=pos.getZ(i)+steps.position.z-origin[1];
          uv.push((x*sin-z*cos)/2.4,(x*cos+z*sin+pos.getY(i))/2.4);
        }
        geometry.setAttribute("uv",new Float32BufferAttribute(uv,2));
        const previousGeometry=steps.geometry, previousMaterial=steps.material;
        steps.geometry=geometry; steps.material=marble;
        restore.push(()=>{steps.geometry=previousGeometry;steps.material=previousMaterial;geometry.dispose();});
      }
      // Align the painted stall to the walkway, immediately outside the rack canopy.
      const bay=pavement(field,-3.3,-.65,1.55,4.4);
      const bayUv=bay.attributes.uv;
      for(let i=0;i<bayUv.count;i++){
        bayUv.setXY(i,(bayUv.getX(i)*2.4+3.3)/2.65,(4.4-bayUv.getY(i)*2.4)/2.85);
      }
      bay.translate(0,.043,0);
      const paint=new MeshStandardMaterial({map:scooterBayTexture(),roughness:.92,
        polygonOffset:true,polygonOffsetFactor:-8,polygonOffsetUnits:-8});
      materials.push(paint);
      paths.push([bay,paint]);
      const benchMaterial = new MeshStandardMaterial({vertexColors:true,roughness:.84});
      materials.push(benchMaterial);
      for (const [name,along] of [["D4 실험동 앞 벤치",-12.8],["D4 교수동 앞 벤치",21]]) {
        const [x,z] = point(along,.77);
        const geometry = buildD4Bench();
        geometry.rotateY(Math.PI/2-angle).translate(x,sampleHeight(field,x,z)+.018,z);
        paths.push([geometry,benchMaterial,name]);
      }
      restore.push(()=>{for(const [g] of paths)g.dispose();for(const m of materials){m.map?.dispose();m.dispose();}});
      setSurfaces(paths);
      invalidate();
    });
    return ()=>{active=false;for(const undo of restore)undo();};
  },[scene,invalidate]);
  return surfaces?.map(([geometry,material,name],i)=><mesh key={name ?? i} name={name}
    geometry={geometry} material={material} receiveShadow castShadow={Boolean(name)}
    raycast={name ? undefined : noRaycast} onPointerUp={name ? onPointerUp : undefined} dispose={null}/>) ?? null;
}
