import { useEffect, useState } from "react";
import { WEATHER_API_URL } from "../simulation/utils/apiConfig.js";
import { visitorFormStore } from "../guestbook/visitorFormStore.mjs";
import { operatorEnabled } from "../operator/operatorClient.mjs";
import { remoteCommands } from "./remoteCommands.mjs";

// 조작 키가 든 빌드(Mac)는 명령을 보내는 쪽이라 자기 화면에서 원격 명령을 실행하지 않는다.
const runCommand = (command) => { if (!operatorEnabled) remoteCommands.run(command); };

// 공인 화면이 조작 대시보드의 명령을 받는 통로(서버: weather/api/guestbook.py의 /live/events, SSE).
// ping에는 /live/ack로 답해 조작 쪽이 연결을 확인하게 하고, guestbook.enter는 event_id마다 한 번만 넘긴다.
// guestbook.form.open/close(조작 대시보드가 연 방명록 작성 창)는 onForm으로 넘긴다. 기본은 이 화면의 작성 창 저장소다.
// EventSource는 끊기면 스스로 다시 붙는다. 다시 붙어도 놓친 이벤트를 되돌려 받지 않으므로 같은 입장이 두 번 재생되지 않는다.
export function createClientId(random = globalThis.crypto) {
  const bytes = random.getRandomValues(new Uint8Array(12));
  return `v-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function createLiveConnection({
  apiBase = WEATHER_API_URL, clientId = createClientId(), EventSourceImpl = globalThis.EventSource,
  fetchImpl = (...args) => globalThis.fetch(...args), onEnter = () => {}, onForm = (event) => visitorFormStore.apply(event), onCommand = runCommand, onState = () => {},
} = {}) {
  if (typeof EventSourceImpl !== "function") return { close() {} };
  const played = new Set();
  const source = new EventSourceImpl(`${apiBase}/live/events?client_id=${encodeURIComponent(clientId)}`);
  const parse = (event) => {
    try {
      return JSON.parse(event.data);
    } catch {
      return null;
    }
  };
  onState("connecting");
  source.addEventListener("open", () => onState("open"));
  source.addEventListener("hello", () => onState("open"));
  source.addEventListener("error", () => onState("connecting"));
  source.addEventListener("ping", (event) => {
    const data = parse(event);
    if (!data?.ping_id) return;
    fetchImpl(`${apiBase}/live/ack`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ping_id: data.ping_id, client_id: clientId }),
    }).catch(() => {});
  });
  source.addEventListener("guestbook.enter", (event) => {
    const data = parse(event);
    if (!data?.event_id || played.has(data.event_id)) return;
    played.add(data.event_id);
    onEnter(data);
  });
  source.addEventListener("guestbook.form.open", (event) => {
    const data = parse(event);
    if (data?.request_id) onForm({ type: "open", request_id: data.request_id, ttl_s: Number(data.ttl_s) || 0 });
  });
  source.addEventListener("guestbook.form.close", (event) => {
    const data = parse(event);
    if (data?.request_id) onForm({ type: "close", request_id: data.request_id, reason: data.reason });
  });
  const ranCommands = new Set();
  source.addEventListener("ui.command", (event) => {
    const data = parse(event);
    if (!data?.command_id || !data.kind || ranCommands.has(data.command_id)) return;
    ranCommands.add(data.command_id);
    onCommand({ command_id: data.command_id, kind: data.kind, args: data.args ?? {} });
  });
  return {
    close() {
      source.close();
      onState("closed");
    },
  };
}

// 화면 하나에 연결 하나. 입장 이벤트는 onEnter로 넘기고 연결 상태를 돌려준다.
export function useLiveEvents(onEnter) {
  const [state, setState] = useState("connecting");
  useEffect(() => {
    const connection = createLiveConnection({ onEnter: (data) => onEnter(data), onState: setState });
    return () => connection.close();
  }, [onEnter]);
  return state;
}
