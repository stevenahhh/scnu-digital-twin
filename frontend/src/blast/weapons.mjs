// 폭파 시뮬레이션 모드의 무기 목록. 반경과 크레이터 크기는 게임용 설정값이며 실제 무기 성능을 나타내지 않는다.
// blastRadius: 건물이 피해를 입는 반경(m). craterRadius·craterDepth: 지형이 파이는 크기(m).
// fireballRadius: 화구 최대 반경(m). shockSeconds: 충격파가 blastRadius까지 퍼지는 시간.
// fallSeconds: 투하부터 폭발까지. mushroomHeight: 버섯구름 높이(핵무기만). flash: 화면 섬광 세기(0..1).
// shake: 카메라 흔들림(m). debris: 튀어 오르는 파편 수.
const weapon = (spec) => Object.freeze({ nuclear: false, mushroomHeight: 0, flash: 0, ...spec });

export const WEAPONS = Object.freeze([
  weapon({
    id: "grenade", hotkey: "1", name: "수류탄", detail: "TNT 0.2 kg급",
    blastRadius: 8, craterRadius: 1.6, craterDepth: 0.7, fireballRadius: 3,
    shockSeconds: 0.35, fallSeconds: 0.8, shake: 0.15, debris: 40,
  }),
  weapon({
    id: "mortar", hotkey: "2", name: "120mm 박격포탄", detail: "고폭탄 1발",
    blastRadius: 18, craterRadius: 3.5, craterDepth: 1.4, fireballRadius: 7,
    shockSeconds: 0.45, fallSeconds: 1.1, shake: 0.4, debris: 90,
  }),
  weapon({
    id: "missile", hotkey: "3", name: "순항미사일", detail: "탄두 450 kg급",
    blastRadius: 45, craterRadius: 9, craterDepth: 3.5, fireballRadius: 16,
    shockSeconds: 0.7, fallSeconds: 1.4, shake: 1.2, debris: 220,
  }),
  weapon({
    id: "bunker-buster", hotkey: "4", name: "벙커버스터", detail: "관통 탄두 2.4 t급",
    blastRadius: 60, craterRadius: 16, craterDepth: 18, fireballRadius: 20,
    shockSeconds: 0.9, fallSeconds: 1.6, shake: 2, debris: 320,
  }),
  weapon({
    id: "thermobaric", hotkey: "5", name: "열압력폭탄", detail: "대형 연료기화탄 11 t급",
    blastRadius: 140, craterRadius: 22, craterDepth: 4, fireballRadius: 70,
    shockSeconds: 1.5, fallSeconds: 2.2, shake: 4, debris: 450, flash: 0.35,
  }),
  weapon({
    id: "tactical-nuke", hotkey: "6", name: "전술 핵폭탄", detail: "10 kt급",
    blastRadius: 380, craterRadius: 55, craterDepth: 14, fireballRadius: 140,
    shockSeconds: 3, fallSeconds: 2.6, shake: 9, debris: 700, flash: 0.9,
    nuclear: true, mushroomHeight: 900,
  }),
  weapon({
    id: "tsar-bomba", hotkey: "7", name: "차르 봄바", detail: "50 Mt급 수소폭탄",
    blastRadius: 2600, craterRadius: 260, craterDepth: 45, fireballRadius: 900,
    shockSeconds: 6, fallSeconds: 3, shake: 22, debris: 1200, flash: 1,
    nuclear: true, mushroomHeight: 3200,
  }),
]);

export const DEFAULT_WEAPON_ID = "missile";

const BY_ID = new Map(WEAPONS.map((entry) => [entry.id, entry]));

export function weaponById(id) {
  return BY_ID.get(id) ?? BY_ID.get(DEFAULT_WEAPON_ID);
}
