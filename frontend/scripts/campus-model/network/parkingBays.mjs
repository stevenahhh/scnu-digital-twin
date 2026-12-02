// Export the painted bay layout in the traffic simulator's east/north metre frame.
// Run: node frontend/scripts/campus-model/network/parkingBays.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { sceneToTm, tmToSimulation, wgs84ToSimulation } from "../../../src/geo/epsg5186.mjs";
import { loadParking, rowFrame, rowLayout } from "../stages/parking.mjs";
import { loadRoadMarkings } from "../stages/roadMarkings.mjs";
import { loadPaintedDividers } from "./parkingPaint.mjs";

const backend = new URL("../../../../backend/simulation/data/", import.meta.url);
const read = url => JSON.parse(readFileSync(url,"utf8"));
const forms = read(new URL("../data/building-forms.json",import.meta.url)).buildings;
const xy=({x,z})=>[x,z];
const footprints = forms.flatMap(form => {
  const code = /(?:^|\s)([A-F]\d{1,2})(?:\s|$)/.exec(form.label)?.[1]
    ?? /^BLD_(?:SCNU_)?([A-F]\d{1,2})(?:\.|$)/.exec(form.key)?.[1];
  if (!code) return [];
  return form.masses.map(m => ({id:"BLD_"+code,ring:m.outer.map(p => xy(wgs84ToSimulation(...p)))}));
});
function edgeDistance(p,a,b) {
  const dx=b[0]-a[0],dz=b[1]-a[1];
  const u=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/(dx*dx+dz*dz || 1)));
  return Math.hypot(p[0]-a[0]-u*dx,p[1]-a[1]-u*dz);
}
function owner(p) {
  let best=Infinity, id;
  for(const wall of footprints){
    for(let i=0;i<wall.ring.length;i++){
      const distance=edgeDistance(p,wall.ring[i],wall.ring[(i+1)%wall.ring.length]);
      if(distance<best){best=distance;id=wall.id;}
    }
  }
  return id;
}
const transport=read(new URL("campus_transport_network.geojson",backend)).features;
const roads=transport.filter(f=>f.properties.kind==="allowed_road" && f.properties.allowed_types?.includes("car"));
const roadNodes=new Set(roads.flatMap(f=>[f.properties.from_node,f.properties.to_node]));
const nodes=transport.filter(f=>f.properties.feature_type==="node" && roadNodes.has(f.id));
function polygon(kind,rings){
  const xs=rings[0].map(p=>p[0]),zs=rings[0].map(p=>p[1]);
  return {kind,rings,box:[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]};
}
const polygons=read(new URL("road_polygons.geojson",backend)).features.flatMap(f=>
  (f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates).map(rings=>polygon(f.properties.class,rings)));
const forbidden = polygons.filter(p => p.kind === "road" || p.kind === "island");
const areaBoxes = new Map();
for (const piece of loadRoadMarkings().pieces) {
  const ring = piece.rings[0].map(point => xy(tmToSimulation(...sceneToTm(...point))));
  if (piece.kind === "area") {
    // Reserve the whole area inside a bus-stop box or a hatched marking, including gaps in its paint.
    const area = areaBoxes.get(piece.record) ?? [];
    area.push(...ring);
    areaBoxes.set(piece.record, area);
  } else {
    forbidden.push(polygon(piece.kind, [ring]));
  }
}
for (const points of areaBoxes.values()) {
  const [a,b,c,d] = polygon("area",[points]).box;
  forbidden.push(polygon("restricted area", [[[a,b],[c,b],[c,d],[a,d]]]));
}
// The transport sidecar omits many small aisles. Use the model's actual rendered
// asphalt/lot polygons as further drivable ground, not a straight-line snap over grass.
for(const p of read(new URL("../data/ground/parcels.json",import.meta.url)).parcels){
  if(!["road","lot"].includes(p.class))continue;
  polygons.push(polygon(p.class,[p.ring,...p.holes].map(r=>r.map(v=>xy(tmToSimulation(...v))))));
}
for(const f of footprints)polygons.push(polygon("building",[f.ring]));
function inside([x,z],ring){
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[i],[c,d]=ring[j];
    if ((b>z)!==(d>z) && x<(c-a)*(z-b)/(d-b)+a) hit=!hit;
  }
  return hit;
}
const inPolygon=(p,poly)=>p[0]>=poly.box[0]&&p[0]<=poly.box[2]&&p[1]>=poly.box[1]&&p[1]<=poly.box[3]
  &&inside(p,poly.rings[0])&&!poly.rings.slice(1).some(r=>inside(p,r));
const cross = (a,b,p) => (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
function intersects(a,b,c,d) {
  if ([0,1].some(i => Math.max(a[i],b[i]) < Math.min(c[i],d[i]) || Math.max(c[i],d[i]) < Math.min(a[i],b[i]))) return false;
  return cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0;
}
function overlaps(ring,other) {
  const [xmin,zmin,xmax,zmax]=other.box;
  if (ring.every(p=>p[0]<xmin) || ring.every(p=>p[0]>xmax) || ring.every(p=>p[1]<zmin) || ring.every(p=>p[1]>zmax)) return false;
  if (ring.some(p=>inPolygon(p,other)) || other.rings[0].some(p=>inside(p,ring))) return true;
  return other.rings.some(r=>r.some((p,j)=>ring.some((a,i)=>intersects(a,ring[(i+1)%ring.length],p,r[(j+1)%r.length]))));
}
function driveable(a,b){
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
  const n=Math.max(1,Math.ceil(length/.9));
  const candidates=polygons.filter(({box})=>box[0]<=Math.max(a[0],b[0])+1 && box[2]>=Math.min(a[0],b[0])-1
    && box[1]<=Math.max(a[1],b[1])+1 && box[3]>=Math.min(a[1],b[1])-1);
  for(let i=0;i<=n;i++)for(const side of [-.91,0,.91]){
    const p=[a[0]+dx*i/n-side*dz/(length||1),a[1]+dz*i/n+side*dx/(length||1)];
    if(candidates.some(poly=>(poly.kind==="island" || poly.kind==="building") && inPolygon(p,poly)) ||
      !candidates.some(poly=>["lot","road"].includes(poly.kind) && inPolygon(p,poly)))return false;
  }
  return true;
}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const rounded=p=>p.map(n=>Math.round(n*1000)/1000);
function alongRoad(aisle,centre) {
  const candidates=[];
  for(const road of roads){
    if(!road.properties.bidirectional)continue;
    const line=road.geometry.coordinates;
    let best=null;
    for(let i=1;i<line.length;i++){
      const [ax,az]=line[i-1],[bx,bz]=line[i],dx=bx-ax,dz=bz-az;
      const t=Math.max(0,Math.min(1,((aisle[0]-ax)*dx+(aisle[1]-az)*dz)/(dx*dx+dz*dz || 1)));
      const p=[ax+t*dx,az+t*dz],d=distance(aisle,p);
      if(d<=23 && (!best || d<best.d))best={p,d,i};
    }
    if(!best)continue;
    const dir=[aisle[0]-centre[0],aisle[1]-centre[1]];
    if((best.p[0]-aisle[0])*dir[0]+(best.p[1]-aisle[1])*dir[1] < -Math.hypot(...dir)*1.3)continue;
    if(!driveable(best.p,aisle))continue;
    const from=distance(best.p,line[0])<distance(best.p,line.at(-1));
    const tail=from ? line.slice(1,best.i) : line.slice(best.i,-1).reverse();
    const node=from?road.properties.from_node:road.properties.to_node;
    candidates.push({d:best.d,node,via:[...tail,best.p].map(rounded),road:road.id,roadIds:road.properties.road_ids??[]});
  }
  return candidates.sort((a,b)=>a.d-b.d)[0];
}
const { length: carLength, width: carWidth } = read(new URL("risk_config.json",backend)).agent_dimensions.car;
const modelArg = process.argv.indexOf("--model");
const isPainted = await loadPaintedDividers(modelArg < 0 ? undefined : process.argv[modelArg + 1]);
// A lot polygon can contain a through route. Protect the swept road lanes too:
// the centreline may pass straight through recorded paint in a shared asphalt parcel.
function corridor(points, lateralOffset = 0) {
  const out = [];
  for (let i=1; i<points.length; i++) {
    const a=points[i-1], b=points[i], length=distance(a,b);
    if (length<.001) continue;
    const dx=(b[0]-a[0])/length, dz=(b[1]-a[1])/length;
    const width=carWidth/2+.1+lateralOffset, end=carLength/2+.1;
    const at=(along,side)=>[a[0]+dx*along+dz*side,a[1]+dz*along-dx*side];
    out.push(polygon("vehicle sweep",[[at(-end,-width),at(length+end,-width),at(length+end,width),at(-end,width)]]));
    if (i+1<points.length) {
      const next=points[i+1], norm=distance(b,next);
      if (norm>.001 && (dx*(next[0]-b[0])+dz*(next[1]-b[1]))/norm < .985) {
        const radius=Math.hypot(carWidth/2,carLength/2)+.1+lateralOffset;
        // Circumscribed regular polygon includes all intermediate turning angles.
        out.push(polygon("turning clearance",[Array.from({length:12},(_,j)=>{
          const angle=j*Math.PI/6, r=radius/Math.cos(Math.PI/12);
          return [b[0]+r*Math.cos(angle), b[1]+r*Math.sin(angle)];
        })]));
      }
    }
  }
  return out;
}
const roadCorridors=roads.flatMap(road=>corridor(road.geometry.coordinates,road.properties.lane_offset_cap_m ?? 3.2));
const capacities={}, candidates=[], bodies=new Map(), approaches=new Map();
const nodePosition=new Map(nodes.map(n=>[n.id,n.geometry.coordinates]));
for(const lot of loadParking().lots)for(const row of lot.rows){
  const frame=rowFrame(row);
  const paint = new Map();
  const divider = s => {
    if (!paint.has(s)) paint.set(s,isPainted(lot.id,frame,s,row.depthM));
    return paint.get(s);
  };
  const sim = (s,t)=>xy(tmToSimulation(...frame.at(s,t)));
  for(const cell of rowLayout(row,frame.length).cells){
    const kind=cell.stall?.kind ?? "general";if(kind==="pm")continue;
    const middle=(cell.s0+cell.s1)/2;
    const at=t=>xy(tmToSimulation(...frame.at(middle,t)));
    const centre=at(row.depthM/2),building=owner(centre);
    capacities[building]=(capacities[building]??0)+1;
    if(kind!=="general" || !divider(cell.s0) || !divider(cell.s1))continue;
    const footprint = [sim(cell.s0,0),sim(cell.s1,0),sim(cell.s1,row.depthM),sim(cell.s0,row.depthM)];
    const aisleTip=at(row.depthM), length=distance(aisleTip,centre);
    if (!length) continue;
    const [ux,uz]=aisleTip.map((v,i)=>(v-centre[i])/length);
    const body = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([f,r])=>[
      centre[0]+ux*f*carLength/2+uz*r*carWidth/2, centre[1]+uz*f*carLength/2-ux*r*carWidth/2]);
    if (body.some(p=>!inside(p,footprint) || footprint.some((a,i)=>edgeDistance(p,a,footprint[(i+1)%4]) < .065))) continue;
    if (forbidden.some(zone=>overlaps(footprint,zone))) continue;
    if (roadCorridors.some(zone=>overlaps(body,zone))) continue;
    const aisle=at(row.depthM+2.4),rear=at(.03);
    if(!driveable(rear,aisle))continue;
    const candidate=nodes.map(n=>({n,d:distance(n.geometry.coordinates,aisle)})).filter(v=>v.d<=28)
      .sort((a,b)=>a.d-b.d).find(({n})=>{
        // Enter from the mouth of the bay, not by cutting through its back.
        const p=n.geometry.coordinates,dx=aisle[0]-centre[0],dz=aisle[1]-centre[1];
        if((p[0]-aisle[0])*dx+(p[1]-aisle[1])*dz < -Math.hypot(dx,dz)*1.3)return false;
        return driveable(p,aisle);
      });
    const access=candidate ? {node:candidate.n.id} : alongRoad(aisle,centre);
    if(access){
      const {node,via,roadIds}=access;
      const id=row.id+"/S"+cell.index;
      candidates.push({id,building,node,via,roadIds,aisle:rounded(aisle),centre:rounded(centre),footprint:footprint.map(rounded)});
      bodies.set(id,body);
      approaches.set(id,corridor([nodePosition.get(node),...(via??[]),aisle,centre]));
    }
  }
}
// Never make two stalls simultaneously eligible if a parked car in either
// one obstructs the other's access aisle or reverse manoeuvre.
const conflicts=new Map(candidates.map(bay=>[bay.id,new Set()]));
for (const bay of candidates) for (const other of candidates) {
  if (other.id!==bay.id && approaches.get(bay.id).some(zone=>overlaps(bodies.get(other.id),zone))) {
    conflicts.get(bay.id).add(other.id);
    conflicts.get(other.id).add(bay.id);
  }
}
const unavailable=new Set();
for (const bay of [...candidates].sort((a,b)=>conflicts.get(a.id).size-conflicts.get(b.id).size || a.id.localeCompare(b.id))) {
  if (!unavailable.has(bay.id)) for (const id of conflicts.get(bay.id)) unavailable.add(id);
}
const bays=candidates.filter(bay=>!unavailable.has(bay.id));
const output = new URL("parking_bays.json",backend);
const catalogue = JSON.stringify({capacities,bays})+"\n";
if (process.argv.includes("--check")) {
  if (readFileSync(output,"utf8") !== catalogue) throw new Error("The parking catalogue differs from the packed model; regenerate it.");
} else writeFileSync(output,catalogue);
console.log(Object.values(capacities).reduce((a,b)=>a+b,0),"marked car spaces;",bays.length,"car-accessible ordinary bays");
