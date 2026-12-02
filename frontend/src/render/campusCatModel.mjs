import {
  BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute,
  SphereGeometry, TubeGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Model-frame coordinates: D4's front walkway, the A5 tower forecourt,
// the A1 main doors and the A13 entrance sign respectively.
export const campusCats = [
  { name: "D4 회색 줄무늬 고양이", x: 59, z: -269, yaw: 1.1, coat: "grey", phase: 5, pavingHeight: .018 },
  { name: "진리관 턱시도 고양이", x: 312, z: -107.8, yaw: 2.8, coat: "tuxedo", phase: 2 },
  { name: "대학본부 치즈 고양이", x: 298.25, z: -125.8, yaw: 1.31, viewYaw: 0, acrossRadius: .25, coat: "ginger", phase: 8 },
  { name: "웅지관 치즈 고양이", x: 341.9, z: -55.8, yaw: -1.7, coat: "cream", resting: true, phase: 1 },
];

const coats = {
  grey:   { fur: "#919598", stripe: "#525455", bib: "#d9d8d1", eye: "#aec270" },
  tuxedo: { fur: "#252627", stripe: null, bib: "#fff6e6", eye: "#d7af46" },
  ginger: { fur: "#dc9959", stripe: "#a05f32", bib: "#f2d4ad", eye: "#ab9b63" },
  cream:  { fur: "#e8b579", stripe: "#c18b54", bib: "#f5dbb3", eye: "#968763" },
};

export function buildCampusCat({ coat }) {
  const { fur, stripe, bib, eye } = coats[coat];
  const parts = [];
  const rig = {};
  const ink = "#302d2a";
  function joint(name) {
    rig[name] = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    parts.length = 0;
  }
  function paint(geometry, color) {
    const tint = new Color(color);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    geometry.deleteAttribute("uv");
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    parts.push(geometry);
  }
  function oval(x, y, z, rx, ry, rz, color, tilt = 0) {
    const g = new SphereGeometry(1, 14, 10);
    g.scale(rx, ry, rz).rotateX(tilt).translate(x, y, z);
    paint(g, color);
  }
  function stroke(points, radius, color) {
    const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
    paint(new TubeGeometry(path, points.length * 3, radius, 6, false), color);
  }
  function triangle(a, b, c, color) {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute([...a, ...b, ...c, ...c, ...b, ...a], 3));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    g.computeVertexNormals();
    paint(g, color);
  }

  oval(0,0,-.045, .16,.265,.165,fur,.24);
  oval(0,.075,.048, .142,.19,.133,fur,.23);
  oval(0,.098,.125, .107,.152,.074,bib,.20);
  joint("body");
  for (const side of [-1,1]) {
    for (const front of [true,false]) {
      if (!front) {
        oval(0,-.084,-.015, .085,.134,.097,fur);
        if (stripe) for (const z of [-.032,.018]) {
          stroke([[side*.06,-.026,z-.02],[side*.078,-.072,z],[side*.078,-.108,z+.023]],.008,stripe);
        }
      }
      oval(0,-.14,0, .044,.143,.051,fur);
      oval(0,-.253,.023, .049,.035,.070,coat === "tuxedo" ? bib : fur);
      joint((front ? "front" : "hind") + (side < 0 ? "Left" : "Right"));
    }
  }
  // Tail hugs the haunch and curls back towards the front paws.
  const tail = [[0,0,0],[-.13,-.04,-.07],[-.207,-.085,.05],
    [-.22,-.093,.23],[-.19,-.096,.35],[-.135,-.095,.372]];
  stroke(tail, .036, fur);
  oval(...tail.at(-1), .036,.036,.036, fur);
  joint("tail");


  oval(0, 0, 0, .156, .137, .133, fur);
  for (const s of [-1,1]) {
    const outer = [s*.153,.064,.023];
    const inner = [s*.044,.099,.060];
    const tip = [s*.137,.218,-.009];
    const back = [s*.099,.075,-.078];
    triangle(outer, inner, tip, fur);
    triangle(outer, tip, back, fur);
    triangle(inner, back, tip, fur);
    triangle([s*.134,.092,.035],[s*.075,.108,.054],
      [s*.13,.183,.012], "#c78f82");
    oval(s*.032, -.045, .119, .052,.044,.040, bib);
    if (stripe) {
      stroke([[s*.024,.129,.024],[s*.031,.110,.073],
        [s*.039,.079,.101]],.008,stripe);
      stroke([[s*.151,.007,.028],[s*.132,-.004,.072],
        [s*.111,-.012,.092]],.008,stripe);
    }
    for (const slope of [-.015,.018]) {
      stroke([[s*.051,-.046,.149],[s*.118,-.044+slope*.4,.158],
        [s*.185,-.044+slope,.151]], .0022, "#e7ddd0");
    }
  }
  if (coat === "tuxedo") oval(0,.002,.126,.024,.053,.011,bib);
  oval(0,-.027,.154,.023,.016,.012,coat === "tuxedo" ? ink : "#ac766d");
  joint("head");
  for (const s of [-1, 1]) {
    oval(s*.068,0,.108, .034,.024,.018,ink);
    oval(s*.068,0,.119, .026,.020,.011,eye);
    oval(s*.067,0,.129, .009,.017,.005,ink);
    oval(s*.067-.007,.008,.133, .005,.006,.003,"#fff9e6");
  }
  joint("eyes");
  return rig;
}
