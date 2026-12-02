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

export function pickVisitorCharacter(gender, seed) {
  const list = VISITOR_CHARACTERS[gender] ?? VISITOR_CHARACTERS.female;
  const index = ((Math.trunc(Number(seed)) % list.length) + list.length) % list.length;
  return list[Number.isFinite(index) ? index : 0];
}
