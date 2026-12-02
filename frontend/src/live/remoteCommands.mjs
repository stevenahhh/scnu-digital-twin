import { useEffect, useRef } from "react";

// 조작 대시보드의 원격 UI 명령(서버 /live/command -> SSE ui.command)을 이 화면에서 실행하는 곳.
// 화면의 각 부분(도우미, 패널 탭, 카메라, 에너지 옥상 편집기 ...)이 자기 kind의 처리기를 등록한다.
// 명령 종류는 서버의 REMOTE_COMMANDS(weather/api/guestbook.py)와 같아야 한다.
export function createRemoteCommandRegistry() {
  const handlers = new Map();
  return {
    register(kind, handler) {
      handlers.set(kind, handler);
      return () => {
        if (handlers.get(kind) === handler) handlers.delete(kind);
      };
    },
    // 처리기가 없거나 실패하면 그 이유를 돌려준다. 한 명령이 실패해도 연결과 다른 명령은 계속된다.
    run(command) {
      const handler = handlers.get(command?.kind);
      if (!handler) return { ok: false, reason: "unhandled" };
      try {
        handler(command.args ?? {}, command);
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: error?.message ?? String(error) };
      }
    },
  };
}

export const remoteCommands = createRemoteCommandRegistry();

// 컴포넌트가 붙어 있는 동안 kind의 처리기를 등록한다. 처리기는 매번 최신 것을 부른다.
export function useRemoteCommand(kind, handler) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => remoteCommands.register(kind, (args, command) => latest.current(args, command)), [kind]);
}
