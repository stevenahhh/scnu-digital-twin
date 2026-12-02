import { WEATHER_API_URL } from "../simulation/utils/apiConfig.js";
import { createJsonRequest } from "../operator/operatorClient.mjs";

// 공인 화면에서 방문자가 방명록을 제출한다. 조작 키 없이, 조작 대시보드가 연 작성 창의 request_id로만 쓸 수 있다
// (서버: weather/api/guestbook.py의 POST /guestbook/visitors).
export function createVisitorClient({ apiBase = WEATHER_API_URL, fetchImpl, timeoutMs } = {}) {
  const request = createJsonRequest({ apiBase, fetchImpl, timeoutMs });
  return {
    submit: (requestId, visitor) => request("/guestbook/visitors", { method: "POST", body: { ...visitor, request_id: requestId } }),
  };
}
