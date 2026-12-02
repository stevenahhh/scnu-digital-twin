import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpenText, BookX, ListChecks, LoaderCircle, RadioTower, Wifi, WifiOff } from "lucide-react";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Button } from "../ui/Button.jsx";
import { Popover } from "../ui/Popover.jsx";
import { cx } from "../ui/cx.mjs";
import { GuestbookManageDialog } from "../guestbook/GuestbookDialogs.jsx";
import { createOperatorClient, OPERATOR_API_URL } from "./operatorClient.mjs";

const STATUS_POLL_MS = 5000;
const ACK_WAIT_MS = 1500;

// 조작할 공인 서버와의 연결 상태. 5초마다 /live/status를 읽는다. check()는 ping을 보내고 응답(ack)을 모은다.
function useOperatorLink(client) {
  const [link, setLink] = useState({ state: "checking", viewers: null, form: null, error: null, check: null });
  const refresh = useCallback(async () => {
    try {
      const status = await client.status();
      setLink((previous) => ({ ...previous, state: "ok", viewers: status.viewers, form: status.form ?? null, error: null }));
      return status;
    } catch (error) {
      setLink((previous) => ({ ...previous, state: "error", viewers: null, form: null, error: error.message }));
      return null;
    }
  }, [client]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, STATUS_POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  const checking = useRef(false);
  const check = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    setLink((previous) => ({ ...previous, check: { pending: true } }));
    try {
      const ping = await client.ping();
      await new Promise((resolve) => setTimeout(resolve, ACK_WAIT_MS));
      const status = await refresh();
      const acks = status?.last_ping?.ping_id === ping.ping_id ? status.last_ping.acks : [];
      const average = acks.length ? Math.round(acks.reduce((sum, ack) => sum + ack.rtt_ms, 0) / acks.length) : null;
      setLink((previous) => ({ ...previous, check: { pending: false, sent: ping.viewers, acked: acks.length, average } }));
    } catch (error) {
      setLink((previous) => ({ ...previous, state: "error", error: error.message, check: { pending: false, failed: true } }));
    } finally {
      checking.current = false;
    }
  }, [client, refresh]);
  return { ...link, refresh, runCheck: check };
}

function linkSummary(link) {
  if (link.state === "checking") return "공인 서버 확인 중";
  if (link.state === "error") return link.error ?? "공인 서버에 연결할 수 없습니다";
  return `공인 서버 연결됨 · 열린 화면 ${link.viewers}개`;
}

function checkSummary(check) {
  if (!check) return null;
  if (check.pending) return "연결 확인 중";
  if (check.failed) return "연결 확인 실패";
  if (check.sent === 0) return "열린 화면이 없습니다";
  return `화면 ${check.sent}개 중 ${check.acked}개 응답${check.average === null ? "" : ` · 평균 ${check.average} ms`}`;
}

function formSummary(form) {
  if (!form) return null;
  const minutes = Math.floor(form.ttl_s / 60);
  return `공인 화면에 작성 창 열림 · ${minutes}:${String(form.ttl_s % 60).padStart(2, "0")} 남음`;
}

// Mac 전용 조작 대시보드(operatorEnabled인 빌드에만 그린다). 공인 서버의 모든 화면을 조작 키로 움직인다.
export function OperatorConsole() {
  const [client] = useState(() => createOperatorClient());
  const link = useOperatorLink(client);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(null);
  const ok = link.state === "ok";
  // 방명록 작성은 이 Mac이 아니라 공인 화면에서 한다. 여기서는 공인 화면들에 작성 창을 열고 닫기만 한다.
  const openForm = async () => {
    try {
      const opened = await client.openForm();
      setNotice(opened.viewers === 0 ? "작성 창을 열었지만 지금 열린 공인 화면이 없습니다" : `공인 화면 ${opened.viewers}개에 작성 창을 열었습니다`);
    } catch (error) {
      setNotice(`작성 창을 열지 못했습니다: ${error.message}`);
    }
    void link.refresh();
  };
  const cancelForm = async () => {
    try {
      await client.cancelForm();
      setNotice("작성 창을 닫았습니다");
    } catch (error) {
      setNotice(error.message);
    }
    void link.refresh();
  };
  const check = checkSummary(link.check);
  // HUD는 지도 클릭을 통과시키므로(pointer-events-none) 더보기 메뉴처럼 이 영역만 다시 클릭을 받는다.
  return (
    <div className="pointer-events-auto relative inline-block">
      <Popover
        label="조작 대시보드"
        role="menu"
        align="end"
        className="min-w-64"
        renderTrigger={(props) => (
          // 연결 상태는 색 점과 함께 아이콘 모양(연결됨·끊김·확인 중)과 접근성 이름·툴팁으로도 알린다.
          <Button {...props} variant="secondary" data-qa="operator-console" data-link={link.state} title={linkSummary(link)}
            icon={ok ? <RadioTower aria-hidden="true" className="h-4 w-4" />
              : link.state === "error" ? <WifiOff aria-hidden="true" className="h-4 w-4 text-danger" />
                : <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />}>
            <span>조작 대시보드</span>
            <span aria-hidden="true" className={cx("h-2 w-2 rounded-pill", ok ? "bg-success" : link.state === "error" ? "bg-danger" : "bg-ink-muted")} />
            <span className="sr-only">{`, ${linkSummary(link)}`}</span>
          </Button>
        )}
      >
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span data-qa="operator-link" data-state={link.state} className="flex items-center gap-2 text-caption text-ink">
            <Wifi aria-hidden="true" className={cx("h-4 w-4", ok ? "text-success" : "text-danger")} />
            {linkSummary(link)}
          </span>
          <span className="truncate text-caption font-normal text-ink-muted">{OPERATOR_API_URL}</span>
          {check && <span data-qa="operator-check" className="text-caption font-normal text-ink-muted">{check}</span>}
          {link.form && <span data-qa="operator-form" className="text-caption font-normal text-ink">{formSummary(link.form)}</span>}
          {notice && <span data-qa="operator-notice" role="status" className="text-caption font-normal text-ink-muted">{notice}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-qa="operator-guestbook-write" disabled={!ok} onSelect={(event) => { event.preventDefault(); void openForm(); }}>
          <BookOpenText aria-hidden="true" className="text-ink-muted" />
          <span className="flex-1">{link.form ? "작성 창 다시 열기" : "방명록 작성"}</span>
        </DropdownMenuItem>
        {link.form && (
          <DropdownMenuItem data-qa="operator-guestbook-cancel" onSelect={(event) => { event.preventDefault(); void cancelForm(); }}>
            <BookX aria-hidden="true" className="text-ink-muted" />
            <span className="flex-1">작성 창 닫기</span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem data-qa="operator-guestbook-manage" disabled={!ok} onSelect={() => setDialog("manage")}>
          <ListChecks aria-hidden="true" className="text-ink-muted" />
          <span className="flex-1">방명록 관리</span>
        </DropdownMenuItem>
        <DropdownMenuItem data-qa="operator-check-link" onSelect={(event) => { event.preventDefault(); void link.runCheck(); }}>
          <Wifi aria-hidden="true" className="text-ink-muted" />
          <span className="flex-1">연결 확인</span>
        </DropdownMenuItem>
      </Popover>
      <GuestbookManageDialog open={dialog === "manage"} client={client} onClose={() => setDialog(null)} onWrite={() => { setDialog(null); void openForm(); }} />
    </div>
  );
}
