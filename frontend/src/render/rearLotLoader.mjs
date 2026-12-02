import { Box3, Matrix4, Vector3 } from "three";
import { CAMPUS_HEIGHTFIELD_URLS, loadHeightfield, sampleHeight } from "../terrain/heightfield.mjs";
import { rearLotHeight } from "../terrain/d4RearLot.mjs";

// Apply once, before the scene builds its raycast trees, grass and clearance grids.
export function rearLotLoader() {
  return {name:"D4RearLotGrade", async afterRoot({scene}) {
    if (!scene.getObjectByName("Ground_Asphalt_PARCEL_ASPHALT_ROAD_ZONE_12")) return;
    const field=await loadHeightfield(CAMPUS_HEIGHTFIELD_URLS);
    if (!field) return;
    const raw={...field, grade:undefined};
    const offset=(x,z)=>{
      if(x<18 || x>49 || z< -306 || z> -233) return 0;
      const h=sampleHeight(raw,x,z);
      return h===null ? 0 : rearLotHeight(x,z,h)-h;
    };
    const bounds=new Box3(), point=new Vector3(), matrix=new Matrix4();
    scene.updateMatrixWorld(true);
    scene.traverse(mesh=>{
      if (!mesh.isMesh) return;
      if (mesh.isInstancedMesh) {
        if(!/^(Trees_|Lamps_)/.test(mesh.name)) return;
        let changed=false;
        for(let i=0;i<mesh.count;i++) {
          mesh.getMatrixAt(i,matrix);
          point.setFromMatrixPosition(matrix).applyMatrix4(mesh.matrixWorld);
          const dy=offset(point.x,point.z);
          if (!dy) continue;
          matrix.elements[13]+=dy;
          mesh.setMatrixAt(i,matrix);
          changed=true;
        }
        if(changed){mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();}
        return;
      }
      if (mesh.userData.editable?.kind === "wheel_stop") {
        mesh.getWorldPosition(point);
        mesh.position.y+=offset(point.x,point.z);
        return;
      }
      const ground=/^(Ground|Road_Marking|Kerb)/.test(mesh.material?.name);
      if (!ground && mesh.name!=="SD-D4-WALL-W") return;
      const geometry=mesh.geometry;
      if(!geometry.boundingBox) geometry.computeBoundingBox();
      bounds.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      if(bounds.max.x<18 || bounds.min.x>49 || bounds.max.z< -306 || bounds.min.z> -233) return;
      const pos=geometry.attributes.position;
      const adjusted=[];
      let changed=false;
      for(let i=0;i<pos.count;i++) {
        point.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
        const dy=offset(point.x,point.z);
        if(!dy) continue;
        pos.setY(i,pos.getY(i)+dy);
        adjusted.push(i);
        changed=true;
      }
      if(changed) {
        pos.needsUpdate=true;
        const original=geometry.attributes.normal;
        geometry.deleteAttribute("normal");
        geometry.computeVertexNormals();
        if(original) {
          const normals=geometry.attributes.normal;
          for(const i of adjusted) original.setXYZ(i,normals.getX(i),normals.getY(i),normals.getZ(i));
          original.needsUpdate=true;
          geometry.setAttribute("normal",original);
        }
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
      }
    });
  }};
}
