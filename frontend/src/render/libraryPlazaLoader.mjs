import { Float32BufferAttribute, Vector3 } from "three";
import { SCENE_UNITS_PER_METRE } from "../geo/epsg5186.mjs";

// Parcel meshes fill cutouts in the terrain. Keep their elevations and picking
// geometry, and continue the library sidewalk across both former forecourts.
const forecourts = [
  "PARCEL_PAVING_PAVING_VR_PLAZA_PAVING_PLAZA_PAVING_VR_SCENE_C1__2",
  "PARCEL_PAVING_PAVING_BAND_GREY_BAND_VR_PLAZA_PAVING_PLAZA_PAVI",
  "PARCEL_PAVING_PAVING_VR_PLAZA_PAVING_PLAZA_PAVING_VR_SCENE_E1_",
];

export function libraryPlazaLoader() {
  return {
    name: "LibraryPlazaPaving",
    afterRoot({ scene }) {
      const sidewalk = scene.getObjectByName("Ground_Pavers_PARCEL_PAVING_WAY_1364516955");
      if (!sidewalk) return;
      const paving = sidewalk.material.clone();
      paving.color.setRGB(0.70, 0.70, 0.70);
      const repeat = paving.userData.repeatM * SCENE_UNITS_PER_METRE;
      scene.updateMatrixWorld(true);
      const point = new Vector3();
      for (const parcel of forecourts) {
        const surface = scene.getObjectByName(`Ground_Plaza_${parcel}`);
        if (!surface) continue;
        const positions = surface.geometry.getAttribute("position");
        const uv = new Float32Array(positions.count * 2);
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(surface.matrixWorld);
          uv[2*i] = point.x / repeat;
          uv[2*i+1] = point.z / repeat;
        }
        surface.geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
        surface.material = paving;
      }
      // The nine shallow lawn squares overlap the renovation crew's paving bed.
      for (let id = 15; id <= 23; id++) {
        const lawn = scene.getObjectByName(`OB${String(id).padStart(4, "0")}`);
        if (lawn?.userData.editable?.kind === "plaza_structure/planter") lawn.removeFromParent();
      }
    },
  };
}
