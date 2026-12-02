import { useEffect } from "react";
import { simulationStore } from "../stores/simulationStore";
import { SIMULATION_WS_URL } from "../utils/apiConfig";
import { connectionLabel, reconnectDelayMs } from "./simulationSocketCore.mjs";

// 주소마다 연결 하나를 여러 사용처(관리자 대시보드, 위험 토스트)가 나눠 쓴다. 마지막 사용처가 떠나면 닫는다.
const connections = new Map();

function openConnection(url) {
  if (typeof WebSocket === "undefined") {
    simulationStore.setConnectionStatus("연결 불가", "현재 환경에서 WebSocket을 지원하지 않습니다.");
    return () => {};
  }
  let socket = null;
  let retryTimer = null;
  let retryCount = 0;
  let disposed = false;

  const connect = () => {
    if (disposed) return;
    simulationStore.setConnectionStatus(retryCount ? "재연결 중" : "연결 중");
    try {
      socket = new WebSocket(url);
    } catch (error) {
      scheduleReconnect(error);
      return;
    }
    socket.onopen = () => {
      retryCount = 0;
      simulationStore.setConnectionStatus("연결됨");
    };
    socket.onmessage = (event) => {
      try {
        simulationStore.applyMessage(event.data);
      } catch (error) {
        console.warn("잘못된 시뮬레이션 메시지를 무시했습니다.", error);
      }
    };
    socket.onerror = () => simulationStore.setConnectionStatus("오류", "WebSocket 연결 오류");
    socket.onclose = () => {
      if (!disposed) scheduleReconnect(new Error("WebSocket 연결이 종료되었습니다."));
    };
  };

  const scheduleReconnect = (error) => {
    if (disposed) return;
    retryCount += 1;
    simulationStore.setConnectionStatus(
      connectionLabel(retryCount),
      error?.message || null,
    );
    const delay = reconnectDelayMs(retryCount);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, delay);
  };

  connect();
  return () => {
    disposed = true;
    clearTimeout(retryTimer);
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "component unmounted");
    simulationStore.setConnectionStatus("연결 끊김");
  };
}

export function useSimulationSocket(url = SIMULATION_WS_URL) {
  useEffect(() => {
    const existing = connections.get(url);
    if (existing) existing.users += 1;
    else connections.set(url, { users: 1, close: openConnection(url) });
    return () => {
      const connection = connections.get(url);
      connection.users -= 1;
      if (connection.users > 0) return;
      connections.delete(url);
      connection.close();
    };
  }, [url]);
}
