import { Color, Float32BufferAttribute, Mesh, SphereGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Merge the coloured details of each moving joint into one draw.
export function sculpt(material, draw) {
  const parts = [];
  function add(source, color) {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    g.deleteAttribute("uv");
    const tint = new Color(color);
    const rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
    g.setAttribute("color", new Float32BufferAttribute(rgb, 3));
    parts.push(g);
  }
  function oval(x,y,z,rx,ry,rz,color,tilt = 0) {
    add(new SphereGeometry(1,20,14).scale(rx,ry,rz).rotateZ(tilt).translate(x,y,z), color);
  }
  draw({oval,add});
  const mesh = new Mesh(mergeGeometries(parts),material);
  parts.forEach(g => g.dispose());
  mesh.receiveShadow = true;
  return mesh;
}
