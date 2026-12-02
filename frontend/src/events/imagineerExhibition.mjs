const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});
const poster = `${import.meta.env?.BASE_URL ?? "/"}events/imagineer.webp`;
export const imagineerExhibition = {
  title: "인공지능공학부 이매지니어 프로젝트 결과 전시회", place: "D4 실험실 1층",
  from: "2026-12-02", until: "2026-12-03", poster, href: poster,
};
export const campusEventDay = (date = new Date()) => calendar.format(date);
export function isImagineerFloor(wingId, floor, sceneDate) {
  if (wingId !== "left" || floor !== 1 || sceneDate == null) return false;
  const day = campusEventDay(sceneDate);
  return day >= imagineerExhibition.from && day <= imagineerExhibition.until;
}
