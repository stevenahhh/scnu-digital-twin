// 조작 대시보드가 공인 서버와의 연결·연결 확인·작성 창·명령 결과를 한 줄 한국어로 보이는 규칙.
// 상태 객체는 useOperatorLink가 만든다: { state: "checking"|"ok"|"error", viewers, form, error, check }.

export function linkSummary(link) {
  if (link.state === "checking") return "공인 서버 확인 중";
  if (link.state === "error") return link.error ?? "공인 서버에 연결할 수 없습니다";
  return `공인 서버 연결됨 · 열린 화면 ${link.viewers}개`;
}

// 연결이 정상이 아닐 때 보내기 단추를 끄는 이유(title로 보인다). 정상이면 null.
export function linkBlockReason(link) {
  if (link.state === "ok") return null;
  if (link.state === "checking") return "공인 서버 연결을 확인하는 중입니다";
  return "공인 서버에 연결되어 있지 않습니다";
}

// ping 하나의 결과: 그 ping_id에 대한 응답(ack)만 세고 왕복 시간을 평균한다.
export function summarizeCheck(ping, status) {
  const acks = status?.last_ping?.ping_id === ping.ping_id ? status.last_ping.acks : [];
  const average = acks.length ? Math.round(acks.reduce((sum, ack) => sum + ack.rtt_ms, 0) / acks.length) : null;
  return { pending: false, sent: ping.viewers, acked: acks.length, average };
}

export function checkSummary(check) {
  if (!check) return null;
  if (check.pending) return "연결 확인 중";
  if (check.failed) return "연결 확인 실패";
  if (check.sent === 0) return "열린 화면이 없습니다";
  return `화면 ${check.sent}개 중 ${check.acked}개 응답${check.average === null ? "" : ` · 평균 ${check.average} ms`}`;
}

export function formSummary(form) {
  if (!form) return null;
  const minutes = Math.floor(form.ttl_s / 60);
  return `공인 화면에 작성 창 열림 · ${minutes}:${String(form.ttl_s % 60).padStart(2, "0")} 남음`;
}

// 명령 하나를 보낸 결과. 서버는 받은 화면 수(viewers)를 돌려준다.
export function sendSummary(result, error = null) {
  if (error) return `보내지 못했습니다: ${error.message}`;
  if (result.viewers === 0) return "보냈지만 지금 열린 공인 화면이 없습니다";
  return `공인 화면 ${result.viewers}개에 보냈습니다`;
}
