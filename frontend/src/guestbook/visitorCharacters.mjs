// 방명록 입장 캐릭터: Kenney "Mini Characters 2.0" (CC0, frontend/public/characters/License.txt).
// 모두 같은 7관절 리그(root, 다리 둘, 몸통, 팔 둘, 머리)와 동작(idle, walk, emote-yes 등)을 쓰고, 텍스처 한 장(Textures/colormap.png)을 같이 참조한다.
// 성별만 반영하고 그 안에서는 서버가 정한 seed로 고르므로 모든 화면에 같은 캐릭터가 나온다.
// female-a는 몸 메시에 목발이 붙어 있어 걷는 장면에서 들고 있는 물건처럼 보이므로 쓰지 않는다.
const BASE = `${import.meta.env?.BASE_URL ?? "/"}characters/`;
const files = (gender, letters) => letters.split("").map((letter) => `${BASE}character-${gender}-${letter}.glb`);

export const VISITOR_CHARACTERS = Object.freeze({
  male: Object.freeze(files("male", "abcdefg")),
  female: Object.freeze(files("female", "bcdef")),
});

export const VISITOR_CLIPS = Object.freeze({ walk: "walk", idle: "idle", wave: "emote-yes" });

// 피부색은 캐릭터마다 다르게(연한 살구색·갈색·연분홍) 칠해져 있지만 방문객은 모두 이 한 가지 동아시아인 피부색으로 보인다.
export const VISITOR_SKIN_TONE = "#f1c9a5";
// colormap.png는 16열 x 4행 팔레트이고 각 칸은 위에서 아래로 어두워지는 세로 그러데이션이다. 2행 0~7열이 피부색 네 쌍이다.
// 캐릭터마다 얼굴(머리 뼈의 220개 정점 묶음)과 손이 쓰는 2행의 열(GLB UV를 세어 확인했다). 같은 칸을 머리카락·옷에 쓰는 캐릭터도 있어서
// 칸 전체를 다시 칠하지 않고, 머리·팔 뼈에 속한 이 열의 정점만 비어 있는(검은) 1행 10~12열로 옮긴 뒤 그 칸을 VISITOR_SKIN_TONE으로 칠한다.
export const VISITOR_SKIN_COLUMN = Object.freeze({
  "male-a": 3, "male-b": 5, "male-c": 5, "male-d": 5, "male-e": 5, "male-f": 1, "male-g": 5,
  "female-b": 5, "female-c": 1, "female-d": 5, "female-e": 5, "female-f": 5,
});
const ATLAS_COLUMNS = 16;
const ATLAS_ROWS = 4;
const SKIN_ROW = 2;
const SKIN_BONES = new Set(["head", "arm-left", "arm-right"]);
// 칠할 칸: 1행 10~12열. 중앙 열(11)을 읽어서 밉맵에서도 이웃 칸 색이 섞이지 않는다.
const TARGET_ROW = 1;
const TARGET_COLUMNS = [10, 12];
const TARGET_U = (11 + 0.5) / ATLAS_COLUMNS;
// 명암은 원래 가장 많이 쓰이는 피부 칸(2행 5열)의 세로 그러데이션 비율을 그대로 따른다.
const SHADE_COLUMN = 5;

export function visitorSkinColumn(url) {
  const match = /character-((?:male|female)-[a-z])\.glb$/.exec(url);
  return match ? VISITOR_SKIN_COLUMN[match[1]] : undefined;
}

// 피부 정점의 UV를 칠한 칸으로 옮기고 옮긴 정점 수를 반환한다. 세로 위치(v)는 한 행 위로 같은 높이에 두어 명암이 유지된다.
// mesh는 { count, uv(i) -> [u, v], setUv(i, u, v), joints(i) -> 뼈 번호 4개, weights(i) -> 가중치 4개, boneNames } 형태다.
export function moveSkinUvs(mesh, column) {
  let moved = 0;
  for (let i = 0; i < mesh.count; i += 1) {
    const [u, v] = mesh.uv(i);
    if (Math.floor(u * ATLAS_COLUMNS) !== column || Math.floor(v * ATLAS_ROWS) !== SKIN_ROW) continue;
    const weights = mesh.weights(i);
    const strongest = weights.indexOf(Math.max(...weights));
    if (!SKIN_BONES.has(mesh.boneNames[mesh.joints(i)[strongest]])) continue;
    mesh.setUv(i, TARGET_U, v - (SKIN_ROW - TARGET_ROW) / ATLAS_ROWS);
    moved += 1;
  }
  return moved;
}

// 팔레트를 캔버스에 복사하고 1행 10~12열을 VISITOR_SKIN_TONE 그러데이션으로 칠한다. 원본 텍스처는 그대로 둔다.
export function paintSkinAtlas(image, canvas) {
  const { width, height } = image;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const cellWidth = width / ATLAS_COLUMNS;
  const rowHeight = height / ATLAS_ROWS;
  const shade = context.getImageData(Math.floor((SHADE_COLUMN + 0.5) * cellWidth), SKIN_ROW * rowHeight, 1, rowHeight).data;
  const tone = [1, 3, 5].map((at) => parseInt(VISITOR_SKIN_TONE.slice(at, at + 2), 16));
  const left = TARGET_COLUMNS[0] * cellWidth;
  const span = (TARGET_COLUMNS[1] + 1) * cellWidth - left;
  const paint = context.createImageData(span, rowHeight);
  for (let y = 0; y < rowHeight; y += 1) {
    const pixel = tone.map((value, c) => Math.round(value * (shade[y * 4 + c] / shade[c])));
    for (let x = 0; x < span; x += 1) paint.data.set([...pixel, 255], (y * span + x) * 4);
  }
  context.putImageData(paint, left, TARGET_ROW * rowHeight);
  return canvas;
}

export function pickVisitorCharacter(gender, seed) {
  const list = VISITOR_CHARACTERS[gender] ?? VISITOR_CHARACTERS.female;
  const index = ((Math.trunc(Number(seed)) % list.length) + list.length) % list.length;
  return list[Number.isFinite(index) ? index : 0];
}
