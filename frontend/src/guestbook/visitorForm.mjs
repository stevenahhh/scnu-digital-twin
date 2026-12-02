// 방명록 입력 검증. 서버(weather/api/guestbook.py VisitorIn)와 같은 규칙이라 서버가 거절하기 전에 칸 옆에 이유를 보인다.
// 중복 판정은 서버 DB(UNIQUE)가 하고, 여기서는 표기만 맞춘다.
export const GENDERS = Object.freeze([{ value: "male", label: "남" }, { value: "female", label: "여" }]);
export const GRADES = Object.freeze([1, 2, 3, 4, 5, 6]);

export const normalizeStudentId = (value) => String(value ?? "").normalize("NFKC").replace(/[\s-]/g, "");

export function validateVisitor({ student_id, grade, name, gender }) {
  const errors = {};
  const id = normalizeStudentId(student_id);
  if (!/^\d{8,10}$/.test(id)) errors.student_id = "학번은 숫자 8-10자리입니다";
  const year = Number(grade);
  if (!GRADES.includes(year)) errors.grade = "학년을 골라 주세요";
  const cleanName = String(name ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (cleanName.length < 1 || cleanName.length > 20) errors.name = "이름은 1-20자입니다";
  if (!GENDERS.some((g) => g.value === gender)) errors.gender = "성별을 골라 주세요";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { student_id: id, grade: year, name: cleanName, gender } };
}
