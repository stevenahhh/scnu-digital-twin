import { BoxGeometry, Color, Float32BufferAttribute } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// X runs along the facade, +Z faces the plaza. Coordinates are in model units.
export function buildD4Bench() {
  const pieces = [];
  const length = 4.8;
  function board(x,y,z,width,height,depth,paint,tilt=0) {
    const part = new BoxGeometry(width,height,depth);
    part.rotateX(tilt).translate(x,y,z);
    const rgb = new Color(paint);
    const colors = new Float32Array(3*part.attributes.position.count);
    for (let i=0;i<colors.length;i+=3) rgb.toArray(colors,i);
    part.setAttribute("color",new Float32BufferAttribute(colors,3));
    pieces.push(part);
  }
  const frame = "#424a49";
  const timber = ["#aa7452","#bf8960"];
  for (let i=0;i<4;i++) board(0,.32,-.146+i*.097,length,.055,.086,timber[i%2]);
  for (let i=0;i<2;i++) board(0,.46+i*.12,-.19-i*.018,length,.103,.055,timber[i],-.13);
  for (const x of [-2.08,0,2.08]) {
    board(x,.14,0,.078,.32,.27,frame);
    board(x,.275,0,.095,.06,.39,frame);
    board(x,.435,-.20,.065,.36,.052,frame,-.13);
  }
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return geometry;
}
