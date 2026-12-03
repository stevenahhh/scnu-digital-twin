import { personNamePin } from "./personNamePin.mjs";

// Original lines written for the staged campus scenes.
const lines = {
  신창선: "여러분의 졸업을 축하합니다!",
  박철영: "하나, 둘, 셋! 다 같이 맞춰 볼까요?",
  심춘보: "오늘은 어떤 영어 표현이 나올까요?",
  조용윤: "벤치에 앉으니 바람이 시원하네요.",
  박장우: "조금 더 쉬었다 갈까요?",
  박상현: "이 방법을 고른 이유가 뭘까요?",
  오원근: "조건을 바꾸면 결과도 달라질까요?",
  김종호: "두 영상에서 어떤 차이가 보이나요?",
  한대현: "How would you test it?",
};

export function facultyPins(name) {
  const title = Object.hasOwn(lines,name) ? name+" 교수님" : name;
  const tag = personNamePin(title);
  const speech = Object.hasOwn(lines,name) ? personNamePin(title,lines[name]) : null;
  if (speech) {
    speech.name = title+" 멘트";
    speech.visible = false;
  }
  return {tag,speech};
}
