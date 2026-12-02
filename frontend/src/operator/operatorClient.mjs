// 조작 대시보드(Mac 전용)가 공인 서버를 부르는 클라이언트. 모든 요청에 조작 키(X-Operator-Key)를 싣는다.
// 서버 쪽은 weather/api/guestbook.py. 관리자 계정 토큰과는 별개다(공개 서버는 게스트 관리자 토큰을 누구에게나 준다).
export const OPERATOR_KEY = import.meta.env?.VITE_OPERATOR_KEY ?? "";
export const OPERATOR_API_URL = (import.meta.env?.VITE_OPERATOR_API_URL ?? "").replace(/\/+$/, "");
// 키와 조작할 서버 주소가 둘 다 있는 빌드(Mac의 frontend/.env.development.local: 개발 서버만 읽고 테스트·배포 빌드에는 들어가지 않는다)에서만 조작 대시보드를 그린다.
export const operatorEnabled = Boolean(OPERATOR_KEY && OPERATOR_API_URL);

export class OperatorError extends Error {
  constructor(code, message, status = null) {
    super(message);
    this.name = "OperatorError";
    this.code = code;
    this.status = status;
  }
}

// 응답이 없는 요청은 이 시간 뒤 실패로 끝낸다(작성 Modal이 무기한 잠기지 않게).
export const REQUEST_TIMEOUT_MS = 8000;

// 방명록 서버에 JSON을 주고받는 요청 하나. 서버의 거절은 code와 한국어 문구를 담은 OperatorError로 바꾼다.
// 조작 대시보드(조작 키 헤더)와 공인 화면의 방명록 제출(헤더 없음)이 함께 쓴다.
export function createJsonRequest({ apiBase, headers: extraHeaders = {}, fetchImpl = (...args) => globalThis.fetch(...args), timeoutMs = REQUEST_TIMEOUT_MS }) {
  return async function request(path, { method = "GET", body } = {}) {
    const headers = { Accept: "application/json", ...extraHeaders };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetchImpl(`${apiBase}${path}`, { method, headers, signal: AbortSignal.timeout(timeoutMs), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch (error) {
      if (error?.name === "TimeoutError") throw new OperatorError("timeout", "서버가 응답하지 않습니다");
      if (!(error instanceof TypeError)) throw error;
      throw new OperatorError("unreachable", "서버에 연결할 수 없습니다");
    }
    if (response.status === 204) return undefined;
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = payload?.detail;
      throw new OperatorError(
        detail?.code ?? `http_${response.status}`,
        detail?.message_ko ?? (Array.isArray(detail) ? "입력값을 확인해 주세요" : `요청이 실패했습니다 (HTTP ${response.status})`),
        response.status,
      );
    }
    return payload;
  };
}

// 조작 대시보드는 방명록을 직접 쓰지 않는다. 공인 화면에 작성 창을 열고(openForm) 닫으며(cancelForm), 목록을 보고 지운다.
export function createOperatorClient({ apiBase = OPERATOR_API_URL, operatorKey = OPERATOR_KEY, fetchImpl, timeoutMs } = {}) {
  const request = createJsonRequest({ apiBase, headers: { "X-Operator-Key": operatorKey }, fetchImpl, timeoutMs });
  return {
    list: () => request("/guestbook"),
    openForm: () => request("/guestbook/form", { method: "POST" }),
    cancelForm: () => request("/guestbook/form", { method: "DELETE" }),
    remove: (id) => request(`/guestbook/${encodeURIComponent(id)}`, { method: "DELETE" }),
    ping: () => request("/live/ping", { method: "POST" }),
    // 공인 화면들에 원격 UI 명령을 보낸다(종류는 weather/api/guestbook.py의 REMOTE_COMMANDS).
    command: (kind, args = {}) => request("/live/command", { method: "POST", body: { kind, args } }),
    status: () => request("/live/status"),
  };
}
