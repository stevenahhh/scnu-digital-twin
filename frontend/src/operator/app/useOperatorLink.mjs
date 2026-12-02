import { useCallback, useEffect, useRef, useState } from "react";
import { summarizeCheck } from "./operatorLink.mjs";

export const STATUS_POLL_MS = 5000;
const ACK_WAIT_MS = 1500;

// 조작할 공인 서버와의 연결 상태. 5초마다 /live/status를 읽는다. runCheck()는 ping을 보내고 응답(ack)을 모은다.
export function useOperatorLink(client) {
  const [link, setLink] = useState({ state: "checking", viewers: null, form: null, error: null, check: null, updatedAt: null });
  const refresh = useCallback(async () => {
    try {
      const status = await client.status();
      setLink((previous) => ({ ...previous, state: "ok", viewers: status.viewers, form: status.form ?? null, error: null, updatedAt: Date.now() }));
      return status;
    } catch (error) {
      setLink((previous) => ({ ...previous, state: "error", viewers: null, form: null, error: error.message, updatedAt: Date.now() }));
      return null;
    }
  }, [client]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, STATUS_POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  const checking = useRef(false);
  const runCheck = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    setLink((previous) => ({ ...previous, check: { pending: true } }));
    try {
      const ping = await client.ping();
      // 각 화면이 ack를 보낼 시간을 준 뒤 그 ping에 대한 응답을 센다.
      await new Promise((resolve) => setTimeout(resolve, ACK_WAIT_MS));
      const status = await refresh();
      setLink((previous) => ({ ...previous, check: summarizeCheck(ping, status) }));
    } catch (error) {
      setLink((previous) => ({ ...previous, state: "error", error: error.message, check: { pending: false, failed: true } }));
    } finally {
      checking.current = false;
    }
  }, [client, refresh]);
  return { ...link, refresh, runCheck };
}
