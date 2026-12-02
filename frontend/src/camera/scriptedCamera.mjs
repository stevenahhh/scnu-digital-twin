// 장면 연출(방명록 입장 등)이 카메라를 직접 움직이는 동안 켜 두는 표시. 켜져 있으면 CityModel이 근접만으로 건물 패널이나
// D4 상세를 열지 않는다(연출이 지나가는 건물이 모든 화면에서 열리지 않게). 연출이 여럿 겹칠 수 있어 개수로 센다.
let active = 0;

export const scriptedCamera = {
  begin() {
    active += 1;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      active -= 1;
    };
  },
  isActive: () => active > 0,
};
