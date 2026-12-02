// 브라우저 localStorage. 사생활 보호 모드나 저장소 차단에서는 가져오는 것만으로 SecurityError가 나므로 그때는 null이다.
// 저장소를 쓰는 곳은 모두 이 함수로 가져오고, 읽기·쓰기 실패는 각자 처리한다(저장하지 못해도 이번 방문은 계속된다).
export function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch (error) {
    if (error instanceof DOMException) return null;
    throw error;
  }
}
