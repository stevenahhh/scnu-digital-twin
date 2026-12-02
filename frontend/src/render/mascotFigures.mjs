import {
  Box3, BufferGeometry, CatmullRomCurve3, Color, ExtrudeGeometry, Float32BufferAttribute,
  Group, Mesh, MeshStandardMaterial, Shape, SphereGeometry, TubeGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const blue = "#09669c", blush = "#f5aca5", white = "#fffaf0";
const ginger = "#ffd58a", wood = "#98725e", pink = "#ee8fa9";

// Merge the coloured details of each moving joint into one draw.
function sculpt(material, draw) {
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
  function line(points, width, color) {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
    add(new TubeGeometry(curve,points.length*3,width,8,false),color);
  }
  // A rounded, bevelled outline with a real front, back and edge.
  function patch(points, z, depth, color, bevel = .012) {
    const shape = new Shape();
    const last = points.at(-1), first = points[0];
    shape.moveTo((last[0]+first[0])/2,(last[1]+first[1])/2);
    points.forEach(([x,y],i) => {
      const next = points[(i+1)%points.length];
      shape.quadraticCurveTo(x,y,(x+next[0])/2,(y+next[1])/2);
    });
    const g = new ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelThickness:bevel,bevelSize:bevel,bevelSegments:3,curveSegments:5});
    add(g.translate(0,0,z),color);
  }
  // Wrap thin face markings onto curved fur, preserving their relief and smooth normals.
  function onSurface(surface, drawMark) {
    const start = parts.length;
    drawMark();
    const normal = new Vector3();
    for (const g of parts.slice(start)) {
      const pos = g.attributes.position, normals = g.attributes.normal;
      for (let i=0;i<pos.count;i++) {
        const x=pos.getX(i), y=pos.getY(i);
        const dx=(surface(x+.001,y)-surface(x-.001,y))/.002;
        const dy=(surface(x,y+.001)-surface(x,y-.001))/.002;
        pos.setZ(i,pos.getZ(i)+surface(x,y));
        normal.fromBufferAttribute(normals,i);
        normal.set(normal.x-dx*normal.z,normal.y-dy*normal.z,normal.z).normalize();
        normals.setXYZ(i,normal.x,normal.y,normal.z);
      }
    }
  }
  draw({oval,line,patch,add,onSurface});
  const mesh = new Mesh(mergeGeometries(parts),material);
  parts.forEach(g => g.dispose());
  mesh.receiveShadow = true;
  return mesh;
}

function badge({patch,line}, x,y,z, size) {
  const hex = Array.from({length:6},(_,i) => [x+size*Math.sin(i*Math.PI/3),y+size*Math.cos(i*Math.PI/3)]);
  patch(hex,z,.012,blue,.005);
  const rim = hex.map(([px,py]) => [x+(px-x)*.77,y+(py-y)*.77,z+.021]);
  line([...rim,rim[0]],size*.055,white);
  line([[x-size*.35,y+.01,z+.022],[x,y-size*.16,z+.022],[x+size*.35,y+.01,z+.022]],size*.08,white);
}

function sleepyEye({patch,oval}, x,y,z, size, color) {
  const outline = [[-1,.45],[-.35,.67],[.84,.48],[1,.16],[.74,-.68],[.15,-.95],[-.63,-.75],[-1,-.19]];
  const shape = k => outline.map(([px,py]) => [x+px*size*k,y+py*size*k*.79]);
  patch(shape(1),z,.009,blue,.005);
  patch(shape(.89),z+.013,.009,color,.003);
  oval(x+.014,y+.017,z+.029,size*.22,size*.32,.014,blue);
  oval(x+.002,y+.04,z+.041,size*.062,size*.079,.006,white);
}

function chongjang(p) {
  const {oval,line,patch} = p;
  oval(0,.65,0,.33,.47,.25,ginger);
  oval(0,.54,.203,.174,.141,.064,white);
  oval(.355,.32,-.17,.20,.135,.135,ginger,-.52);
  oval(0,.93,0,.319,.081,.235,"#179cc7");
  badge(p,0,.894,.244,.095);
  oval(0,1.45,0,.62,.476,.428,ginger);
  for (const s of [-1,1]) {
    patch([[s*.21,1.81],[s*.52,2.065],[s*.563,2.07],[s*.515,1.62]],-.12,.228,ginger,.035);
    patch([[s*.31,1.81],[s*.507,1.993],[s*.48,1.71]],.118,.018,blush);
    const face = (x,y) => .428*Math.sqrt(Math.max(0,1-(x/.62)**2-((y-1.45)/.476)**2));
    p.onSurface(face,()=>{
      oval(s*.095,1.862,.003,.03,.039,.009,"#eab56c");
      oval(s*.395,1.319,.004,.096,.059,.013,blush);
      sleepyEye(p,s*.273,1.48,.004,.19,"#f4f3b8");
    });
    for (const tilt of [-.036,.055]) {
      line([[s*.372,1.289+tilt,.326],[s*.52,1.272+tilt*.7,.32],[s*.643,1.249+tilt*1.5,.291]],.009,blue);
    }
  }
  oval(0,1.382,.423,.032,.029,.013,white);
  oval(0,1.367,.433,.029,.013,.008,blush);
}

// Horizontal rings follow the swept top and the pointed, uneven foliage hem.
function cypress() {
  const rings = [
    [.46,.03,.03,0,0],[.48,.477,.32,0,.105],[.70,.495,.333,0,.042],
    [1.14,.455,.307,.015,.015],[1.49,.355,.24,.039,.015],
    [1.72,.227,.165,.092,.01],[1.88,.159,.108,.174,0],[2.016,.098,.062,.29,0],[2.10,.003,.003,.417,0],
  ];
  const vertices = [], indices = [], count = 48;
  for (const [y,rx,rz,shift,fringe] of rings) {
    for (let i=0;i<count;i++) {
      const a = i*2*Math.PI/count;
      vertices.push(shift+rx*Math.sin(a),y+(i%2)*fringe,rz*Math.cos(a));
    }
  }
  for (let row=0;row<rings.length-1;row++) for (let i=0;i<count;i++) {
    const a=row*count+i, b=row*count+(i+1)%count;
    indices.push(a,b,a+count,b,b+count,a+count);
  }
  const g = new BufferGeometry();
  g.setAttribute("position",new Float32BufferAttribute(vertices,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function usong(p) {
  const {oval,line,patch,add} = p;
  add(cypress(),"#58a7a0");
  for (const s of [-1,1]) {
    for(let i=0;i<5;i++) {
      const y=.67+i*.17, x=.017*i+s*(.49-i*.032);
      patch([[x-s*.076,y+.105],[x+s*.049,y-.069],[x-s*.062,y-.034]],-.04,.1,"#58a7a0");
    }
    oval(s*.103,.965,.318,.087,.095,.025,blue);
    oval(s*.103,.968,.338,.078,.085,.017,white);
    oval(s*.095,.977,.355,.029,.034,.012,blue);
    oval(s*.092-.009,.991,.366,.008,.009,.006,white);
    oval(s*.194,.869,.30,.062,.055,.03,blush);
  }
  line([[-.073,.855,.327],[-.035,.823,.338],[0,.85,.342],[.034,.822,.338],[.067,.849,.327]],.009,blue);
  line([[.018,1.859,.021],[.07,1.832,.13],[.163,1.779,.155],[.294,1.727,.081]],.028,"#127db0");
  patch([[.15,1.77],[.212,1.745],[.219,1.604],[.15,1.63]],.126,.018,"#187fb5");
  badge(p,.183,1.766,.157,.075);
}

function cherini(p) {
  const {oval,line,patch} = p;
  // A side-swept blossom in front and a larger three-lobed train behind.
  oval(.194,.91,-.18,.436,.431,.246,pink,-.34);
  oval(.483,.81,-.21,.282,.289,.193,pink);
  oval(.283,.584,-.18,.246,.227,.184,pink);
  oval(-.104,.964,.025,.339,.389,.242,pink);
  oval(-.142,1.29,.035,.38,.331,.265,pink);
  oval(-.10,1.53,.038,.418,.268,.282,pink,-.08);
  oval(-.389,1.54,.060,.203,.194,.205,pink);
  oval(-.426,1.57,.225,.112,.125,.054,"#ffe4df",-.24);
  for (const [x,y,r] of [[-.258,1.403,.115],[-.108,1.416,.118],[.026,1.426,.088]]) {
    oval(x,y,.257,r,.094,.064,pink);
  }
  for (const s of [-1,1]) {
    sleepyEye(p,-.15+s*.117,1.292,.282,.091,white);
    oval(-.15+s*.168,1.183,.274,.054,.052,.022,"#f5dca6");
  }
  line([[-.186,1.192,.305],[-.14,1.17,.312],[-.104,1.192,.305]],.009,blue);
  line([[-.005,1.74,.018],[.051,1.844,.025],[.273,1.75,.025],[.226,1.644,.025]],.022,blue);
  line([[.093,1.717,.027],[.146,1.813,.027]],.023,blue);
  line([[.154,1.686,.028],[.205,1.789,.028]],.020,blue);
  patch([[.389,1.061],[.471,1.024],[.496,.97]],-.025,.009,"#f7b4c5");
}

export function buildMascot(id, height) {
  const cat = id === "chongjang", tree = id === "usong";
  const material = new MeshStandardMaterial({vertexColors:true,roughness:.87});
  const figure = new Group();
  const body = sculpt(material,{chongjang,usong,cherini}[id]);
  figure.add(body);
  const legs = [], arms = [];
  const middle = id === "cherini" ? -.13 : 0;
  const limbColor = cat ? ginger : wood;
  const tips = cat ? white : wood;
  const legLength = cat ? .28 : tree ? .52 : .59;
  const shoulder = cat ? .803 : tree ? .57 : 1.04;
  for (const s of [-1,1]) {
    const leg = sculpt(material,({oval}) => {
      oval(0,-legLength*.45,0,cat ? .104 : .065,legLength*.55,.074,limbColor);
      oval(s*.025,-legLength+.056,.035,cat ? .109 : .092,.056,.122,tips);
      if (tree) oval(s*.024,-.24,.062,.022,.064,.014,"#bc9392");
    });
    leg.position.set(middle+s*(cat ? .148 : .11),legLength,0);
    const arm = sculpt(material,({oval}) => {
      oval(s*.028,-.122,0,cat ? .068 : .043,.163,.058,limbColor,s*.20);
      oval(s*.059,-.257,.016,.071,.071,.066,tips);
    });
    arm.position.set(middle+s*.298,shoulder,.055);
    legs.push(leg); arms.push(arm); figure.add(leg,arm);
  }
  const bounds = new Box3().setFromObject(figure);
  figure.scale.setScalar(height/(bounds.max.y-bounds.min.y));
  return {figure,body,legs,arms,legLength,dispose() {
    figure.children.forEach(part=>part.geometry.dispose());
    material.dispose();
  }};
}
