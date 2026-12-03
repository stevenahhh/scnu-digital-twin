import { ConeGeometry } from "three";
import { sculpt } from "./figureSculpt.mjs";

export const santaRed="#c52838", santaFur="#fff2db";
export function santaHat(material) {
  const mesh=sculpt(material,({add,oval})=>{
    const cap=new ConeGeometry(1,1.3,24,10), pos=cap.attributes.position;
    for(let i=0;i<pos.count;i++){
      const h=(pos.getY(i)+.65)/1.3;
      pos.setXYZ(i,pos.getX(i)+1.05*h*h,1.65*h-.92*h*h*h,pos.getZ(i)*.86);
    }
    cap.computeVertexNormals();add(cap,santaRed);
    oval(0,.05,0,1.025,.19,.89,santaFur);
    oval(1.07,.69,0,.235,.245,.23,santaFur);
  });
  mesh.name="산타 모자";return mesh;
}
