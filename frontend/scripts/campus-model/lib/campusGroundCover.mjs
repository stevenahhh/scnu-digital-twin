import { EXTENT, geoToModel } from "./frame.mjs";
import { pointInRing, segmentDistance } from "./geometry.mjs";
import { LANDCOVER } from "./landcover.mjs";

// Estimated pedestrian aprons, sampled only where the parcel meshes leave base terrain exposed.
const hillside = [[64,-133],[85,-134],[103,-127],[103,-120],[91,-108],[88,-84],[68,-82]];
const plazaAngle = Math.PI / 2 - Math.atan(.264);
const libraryPlaza = [[-28,-35],[26,-35],[28,-31],[28,9],[22,12],[-26,12],[-29,8]].map(([x,z]) =>
  [268+x*Math.cos(plazaAngle)+z*Math.sin(plazaAngle), -227.2-x*Math.sin(plazaAngle)+z*Math.cos(plazaAngle)]);

export function campusGroundCover(landcoverAt, buildings) {
  const width = EXTENT.maxX - EXTENT.minX, height = EXTENT.maxZ - EXTENT.minZ;
  const cover = new Uint8Array(width * height);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) cover[j*width+i] = landcoverAt(EXTENT.minX+i+.5, EXTENT.minZ+j+.5);
  }
  function paint(ring, margin, classify) {
    const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
    const x0 = Math.max(EXTENT.minX, Math.floor(Math.min(...xs)-margin));
    const x1 = Math.min(EXTENT.maxX, Math.ceil(Math.max(...xs)+margin));
    const z0 = Math.max(EXTENT.minZ, Math.floor(Math.min(...zs)-margin));
    const z1 = Math.min(EXTENT.maxZ, Math.ceil(Math.max(...zs)+margin));
    for (let z=z0; z<z1; z++) for (let x=x0; x<x1; x++) {
      const p = [x+.5,z+.5];
      if (!pointInRing(p,ring) && !(margin && ring.some((a,i) => segmentDistance(p,a,ring[(i+1)%ring.length]) <= margin))) continue;
      const cell = (z-EXTENT.minZ)*width+x-EXTENT.minX;
      cover[cell] = classify(cover[cell]);
    }
  }
  for (const building of buildings) {
    if (!building.nodeId || ["demolished","removed"].includes(building.status)) continue;
    for (const [outer] of building.polygons) paint(outer.map(p => geoToModel(...p)), 5, () => LANDCOVER.PAVED);
  }
  paint(libraryPlaza, 0, () => LANDCOVER.PAVED);
  paint(hillside, 0, c => c === LANDCOVER.SOIL || c === LANDCOVER.TREE ? c : LANDCOVER.GRASS);
  return (x,z) => cover[Math.max(0,Math.min(height-1,Math.floor(z-EXTENT.minZ)))*width
    + Math.max(0,Math.min(width-1,Math.floor(x-EXTENT.minX)))];
}
