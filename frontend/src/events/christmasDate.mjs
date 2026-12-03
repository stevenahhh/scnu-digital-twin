import { campusEventDay } from "./imagineerExhibition.mjs";

export function isChristmas(date) {
  const day = campusEventDay(date ?? new Date());
  return day.endsWith("-12-24") || day.endsWith("-12-25");
}
