import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUp, Check, ChevronDown, ChevronUp, Copy, History, Maximize2, Minimize2, Sparkles, SquarePen, Square, Trash2, X,
} from "lucide-react";
import { Button, FOCUS_RING } from "../ui/Button.jsx";
import { Spinner } from "../ui/Spinner.jsx";
import { StatusBadge } from "../ui/StatusBadge.jsx";
import { cx } from "../ui/cx.mjs";
import { ASSISTANT_LOGIN_NOTICE } from "./assistantClient.mjs";
import { CARD_TOKENS, cardDocument, splitAnswer } from "./assistantMarkdown.mjs";
import { previewRoads } from "../restrictions/restrictionPreview.mjs";
import { DOCK_KEY_STEP_PX, dockHeightBounds, resizeDockHeight } from "./dockResize.mjs";
import { useRemoteCommand } from "../live/remoteCommands.mjs";
import { typingFrames } from "../live/screenCommands.mjs";

const FLAGS = [
  ["estimated", "추정", "estimate"],
  ["stale", "저장된 기상 데이터", "warning"],
  ["sample", "샘플 데이터", "sample"],
  ["simulation", "시뮬레이션 시나리오", "neutral"],
];
const TOOL_STATES = { start: "처리 중", ok: "완료", error: "실패" };
const TOOL_LABELS = {
  find_place: "장소 검색", campus_weather: "캠퍼스 날씨", building_status: "건물 상태",
  comfort_rank: "쾌적도 비교", campus_status: "캠퍼스 현황", ui_action: "화면 이동",
  eval: "자료 분석", read: "자료 읽기", search: "자료 검색", simulation_overview: "교통 시뮬레이션",
  restriction_create: "통제 시나리오 생성", restriction_remove: "통제 시나리오 삭제",
  simulation_control: "시뮬레이션 제어", todo: "작업 목록",
};
const NOTICE = "질문과 답변은 외부 AI 서비스로 전송됩니다";
// 정렬 기준: 바깥 여백 16px(px-4). 도우미 답변 본문은 아이콘 28px(h-7) + 간격 12px(gap-3) = 40px(ml-10) 열에서 시작하고,
// 답변에 딸린 상태·오류·확인·작업 목록도 같은 열에 맞춘다. 사용자 말풍선은 반대쪽에서 같은 40px을 비운다.
const ANSWER_COLUMN = "ml-10";
const PANEL = "rounded-control bg-surface-2 p-3";
// 접힌 입력 막대 높이. 펼치면 막대 위로 그 네 배만큼 대화창이 자란다(폰은 화면 비율로 따로 정한다).
const BAR_PX = 76;
// 데스크톱에서 하단 왼쪽 시간 카드(16~400px)와 오른쪽 카메라 단추 열(지도 오른쪽 끝에서 58px) 사이의 빈 띠 가운데에 둔다.
const HUD_LEFT_PX = 416;
const HUD_RIGHT_PX = 74;
const HEIGHTS = {
  desktop: { open: `${BAR_PX * 5}px`, max: "min(80vh, 860px)" },
  phone: { open: "62dvh", max: "88dvh" },
};
// 원격 질문(assistant.ask)을 입력창에 채우는 한 단계의 간격. 최대 24단계라 1초아량 보인 뒤 보낸다.
const TYPE_STEP_MS = 45;

// 관리자 확인 창. 한 응답의 변경이 여럿이면(items) 목록으로 보여 주고 한 번에 적용·취소한다.
// 도로 통제가 있으면 지도가 그 도로들을 위에서 보여 주며 깜빡인다(useRestrictionPreviewSync).
function ConfirmCard({ assistant }) {
  const proposal = assistant.pendingConfirm;
  const items = Array.isArray(proposal.items) ? proposal.items : [];
  const many = items.length > 1;
  const roads = previewRoads(proposal).length;
  return (
    <div role="group" aria-label="시뮬레이션 변경 확인" data-qa="assistant-confirm" className={cx(ANSWER_COLUMN, "flex flex-col gap-3 rounded-card border border-primary/40 bg-surface-2 p-4")}>
      <p className="font-semibold">{many ? `변경 ${items.length}건을 한 번에 확인합니다` : proposal.summary_ko}</p>
      {many && (
        <ul data-qa="assistant-confirm-items" className="flex flex-col gap-1 text-caption text-ink">
          {items.map((item, index) => <li key={index}>{item.summary_ko}</li>)}
        </ul>
      )}
      {roads > 0 && <p className="text-caption text-ink-muted">지도에서 깜빡이는 도로가 통제됩니다.</p>}
      <p className="text-caption text-ink-muted">{proposal.expires_in_s}초 이내에 적용 여부를 선택해 주세요.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" data-qa="assistant-confirm-approve" disabled={assistant.confirming} onClick={() => assistant.confirm("approve")}>
          {many ? `모두 적용 (${items.length}건)` : "적용"}
        </Button>
        <Button disabled={assistant.confirming} onClick={() => assistant.confirm("reject")}>{many ? "모두 취소" : "취소"}</Button>
      </div>
    </div>
  );
}

// 모델이 ```html 블록으로 보낸 자료: 스크립트 없는 sandbox 문서로 띄우고 내용 높이에 맞춘다.
function HtmlCard({ html, complete }) {
  const frame = useRef(null);
  const [height, setHeight] = useState(48);
  const [doc, setDoc] = useState("");
  const [scheme, setScheme] = useState("dark");
  const observer = useRef(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  useLayoutEffect(() => {
    const root = getComputedStyle(document.documentElement);
    // 부모와 color-scheme이 다르면 Chrome이 iframe 바탕을 흰색으로 칠한다.
    const scheme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    setScheme(scheme);
    setDoc(cardDocument(html, {
      scheme, font: root.fontFamily,
      tokens: Object.fromEntries(Object.entries(CARD_TOKENS).map(([name, token]) => [name, root.getPropertyValue(token).trim()])),
    }));
  }, [html]);
  const measure = () => {
    const body = frame.current?.contentDocument?.documentElement;
    if (!body) return;
    const fit = () => setHeight(Math.min(Math.max(body.scrollHeight, 24), 1600));
    fit();
    observer.current?.disconnect();
    observer.current = new ResizeObserver(fit);
    observer.current.observe(body);
  };
  if (!complete) return <div className="rounded-control bg-surface-2 px-3 py-2 text-caption text-ink-muted" data-qa="assistant-card-pending">시각 자료를 만드는 중입니다</div>;
  return (
    <div className="min-w-0 overflow-hidden rounded-control border border-hairline bg-canvas" data-qa="assistant-card">
      <iframe ref={frame} title="도우미 자료" sandbox="allow-same-origin" srcDoc={doc} onLoad={measure}
        className="block w-full border-0 bg-canvas" style={{ height, colorScheme: scheme }} />
    </div>
  );
}

function AnswerBody({ text }) {
  const segments = splitAnswer(text);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {segments.map((segment, index) => segment.type === "card"
        ? <HtmlCard key={index} html={segment.html} complete={segment.complete} />
        // eslint-disable-next-line react/no-danger -- DOMPurify에서 거른 마크다운 HTML이다.
        : <div key={index} className="assistant-md min-w-0" dangerouslySetInnerHTML={{ __html: segment.html }} />)}
    </div>
  );
}

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <Button size="sm" variant="ghost" iconOnly label={done ? "복사됨" : "답변 복사"}
      icon={done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      onClick={async () => { await navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }} />
  );
}

function Message({ message, last, assistant }) {
  if (message.role === "user") {
    return (
      <li className="flex justify-end pl-10">
        <p className="whitespace-pre-wrap rounded-card bg-primary px-4 py-2 text-body text-on-primary [overflow-wrap:anywhere]">{message.text}</p>
      </li>
    );
  }
  const live = last && assistant.running;
  const tools = last ? assistant.tools : [];
  // 답이 오기 전에 끝난 차례(오류, 중지)는 아이콘만 남기지 않는다. 오류는 대화 아래 같은 열에 따로 보인다.
  if (!message.text && !live && tools.length === 0) return null;
  return (
    <li className="flex min-w-0 gap-3" data-qa="assistant-message">
      <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface-2 text-primary"><Sparkles className="h-4 w-4" /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
        {tools.length > 0 && (
          <ul aria-label="도구 실행 상태" className="flex flex-wrap gap-1.5">
            {tools.map((tool) => (
              <li key={tool.call_id}><StatusBadge tone={tool.state === "error" ? "danger" : "neutral"}>
                {TOOL_LABELS[tool.name] ?? tool.name} · {TOOL_STATES[tool.state]}{tool.ms != null ? ` · ${tool.ms}ms` : ""}</StatusBadge>
              </li>
            ))}
          </ul>
        )}
        {message.text ? <AnswerBody text={message.text} /> : live && (
          <div data-qa="assistant-typing"><Spinner delayMs={0} label={assistant.status || "답변을 준비하고 있습니다"} /></div>
        )}
        {message.flags && FLAGS.some(([flag]) => message.flags[flag]) && (
          <div className="flex flex-wrap gap-2">
            {FLAGS.filter(([flag]) => message.flags[flag]).map(([flag, label, tone]) => <StatusBadge key={flag} tone={tone}>{label}</StatusBadge>)}
          </div>
        )}
        {(message.usage || (message.text && !live)) && (
          <div className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
            {message.observed_at && <span>자료 기준 시각: {message.observed_at}</span>}
            {message.usage && <span>토큰 사용량 추정 · 입력 {message.usage.est_input} · 출력 {message.usage.est_output} · 문맥 {message.usage.est_context}</span>}
            {message.text && !live && <CopyButton text={message.text} />}
          </div>
        )}
      </div>
    </li>
  );
}

function HistoryList({ assistant, busy, onClose }) {
  return (
    // 제목 버튼은 왼쪽 끝에 붙여 버튼 안쪽 여백(16px)으로 글자가 바깥 여백 16px 선에 오게 한다. 삭제 단추는 머리줄 단추처럼 오른쪽 8px에 둔다.
    <div role="dialog" aria-label="대화 목록" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2 pr-2">
      {assistant.sessions.length === 0 ? <p className="px-4 py-3 text-caption text-ink-muted">저장된 대화가 없습니다</p> : (
        <ul className="flex flex-col">
          {assistant.sessions.map((item) => (
            <li key={item.session_id} className="flex min-w-0 items-center gap-1">
              <Button variant="ghost" disabled={busy} aria-current={assistant.sid === item.session_id ? "true" : undefined}
                onClick={() => { void assistant.restore(item.session_id); onClose(); }}
                className="h-auto min-h-10 min-w-0 flex-1 justify-start whitespace-normal text-left">
                {item.title || "제목 없는 대화"}
              </Button>
              <Button size="sm" variant="ghost" iconOnly label={`${item.title || "제목 없는 대화"} 삭제`} disabled={busy}
                icon={<Trash2 className="h-4 w-4" />} onClick={() => assistant.remove(item.session_id)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// 3D 화면 하단 가운데의 도우미. 접힌 상태는 긴 입력 막대이고, 질문을 보내면 막대 위쪽으로만 대화창이 자란다.
export function AssistantDock({ assistant, mode = "desktop", insetRight = "0px", bottom, hidden = false, sheetRaised = false, onExpand }) {
  const [draft, setDraft] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // 위쪽 가장자리를 끌어 정한 높이(px). null이면 기본·크게 보기 높이를 쓴다.
  const [dragHeight, setDragHeight] = useState(null);
  const [resizing, setResizing] = useState(false);
  const section = useRef(null);
  const thread = useRef(null);
  const input = useRef(null);
  const noticeId = useId();
  const phone = mode === "phone";
  const busy = assistant.running || assistant.loading;
  const hasConversation = assistant.messages?.length > 0;

  const open = (next) => {
    setExpanded(next);
    if (next) onExpand?.();
    if (!next) { setMaximized(false); setHistoryOpen(false); }
  };
  const send = (text) => {
    const question = text.trim();
    if (busy || !assistant.available || !question) return;
    setDraft("");
    stick.current = true;
    open(true);
    void assistant.send(question);
  };

  // 조작 대시보드의 원격 명령. 질문은 입력창에 글자가 채워지는 모습을 보인 뒤 평소의 전송 길(send)로 보낸다.
  // 도우미를 쓸 수 없거나(로그인 없음) 답변 중이면 대화창만 열고 입력은 건드리지 않는다.
  const sendRef = useRef(send);
  sendRef.current = send;
  const typing = useRef(null);
  const stopTyping = () => {
    window.clearInterval(typing.current);
    typing.current = null;
  };
  useEffect(() => stopTyping, []);
  useRemoteCommand("assistant.open", () => open(true));
  useRemoteCommand("assistant.close", () => {
    stopTyping();
    open(false);
  });
  useRemoteCommand("assistant.ask", ({ text }) => {
    const question = typeof text === "string" ? text.trim() : "";
    if (!question) throw new Error("assistant.ask needs text");
    open(true);
    setHistoryOpen(false);
    if (busy || !assistant.available || typing.current) return;
    const frames = typingFrames(question);
    let index = 0;
    typing.current = window.setInterval(() => {
      setDraft(frames[index]);
      index += 1;
      if (index < frames.length) return;
      stopTyping();
      sendRef.current(question);
    }, TYPE_STEP_MS);
  });

  // 새 토큰이 들어오면 맨 아래를 따라간다. 사용자가 위로 올려 읽는 중이면 따라가지 않는다.
  const stick = useRef(true);
  useEffect(() => {
    const node = thread.current;
    const content = node?.firstElementChild;
    if (!node || !content) return undefined;
    node.scrollTop = node.scrollHeight;
    const observer = new ResizeObserver(() => { if (stick.current) node.scrollTop = node.scrollHeight; });
    observer.observe(content);
    return () => observer.disconnect();
  }, [expanded, historyOpen]);

  useLayoutEffect(() => {
    const node = input.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, phone ? 96 : 140)}px`;
  }, [draft, phone]);

  const bounds = () => {
    const node = section.current;
    const parentTop = node?.offsetParent?.getBoundingClientRect().top ?? 0;
    return dockHeightBounds({ viewportHeight: (node?.getBoundingClientRect().bottom ?? window.innerHeight) - parentTop, bottomPx: 0 });
  };
  const startResize = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const startY = event.clientY;
    const startHeight = section.current.getBoundingClientRect().height;
    const limits = bounds();
    handle.setPointerCapture(event.pointerId);
    setResizing(true);
    const move = (moveEvent) => setDragHeight(resizeDockHeight(startHeight, startY, moveEvent.clientY, limits));
    const end = () => {
      setResizing(false);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  const resizeByKey = (event) => {
    const step = { ArrowUp: DOCK_KEY_STEP_PX, ArrowDown: -DOCK_KEY_STEP_PX }[event.key];
    if (!step) return;
    event.preventDefault();
    const current = section.current.getBoundingClientRect().height;
    setDragHeight(resizeDockHeight(current, 0, -step, bounds()));
  };

  if (hidden || (sheetRaised && !expanded)) return null;
  const size = HEIGHTS[phone ? "phone" : "desktop"];
  const available = Boolean(assistant.available);
  const band = `(100% - ${insetRight} - ${HUD_LEFT_PX + HUD_RIGHT_PX}px)`;
  const width = phone ? "calc(100% - 16px)" : `min(760px, calc(${band} - 16px))`;

  return (
    <section ref={section} aria-label="도우미 대화" data-qa="assistant-dock" data-expanded={expanded ? "true" : "false"}
      onKeyDown={(event) => { if (event.key === "Escape" && expanded) { event.stopPropagation(); open(false); } }}
      className={cx("pointer-events-auto absolute z-30 flex flex-col overflow-hidden rounded-card border border-hairline bg-surface-1 text-body text-ink shadow-popover transition-[height] duration-surface motion-reduce:transition-none", resizing && "transition-none select-none")}
      style={{
        left: phone ? "8px" : `calc(${HUD_LEFT_PX}px + ${band} / 2)`, transform: phone ? undefined : "translateX(-50%)",
        bottom: bottom ?? (phone ? "104px" : "20px"), width,
        height: expanded ? (dragHeight ? `${dragHeight}px` : maximized ? size.max : size.open) : "auto",
      }}>
      {expanded && (
        // 위쪽 가장자리 끌기(아래 모서리는 고정). 키보드는 위·아래 화살표로 40px씩 바꾼다.
        <div role="separator" aria-orientation="horizontal" aria-label="도우미 창 높이 조절" tabIndex={0} data-qa="assistant-resize"
          aria-valuenow={Math.round(dragHeight ?? section.current?.getBoundingClientRect().height ?? 0)}
          onPointerDown={startResize} onKeyDown={resizeByKey}
          className={cx("group absolute inset-x-0 top-0 z-10 flex h-3 cursor-ns-resize touch-none justify-center pt-1", FOCUS_RING)}>
          <span aria-hidden="true" className={cx("h-1 w-10 rounded-pill bg-hairline transition-colors group-hover:bg-ink-muted", resizing && "bg-ink-muted")} />
        </div>
      )}
      {expanded && (
        <header className="flex h-12 shrink-0 items-center gap-1 border-b border-hairline pl-4 pr-2">
          <Sparkles aria-hidden="true" className="h-4 w-4 text-primary" />
          <h2 className="mr-auto truncate text-body font-semibold">{historyOpen ? "이전 대화" : "도우미"}</h2>
          <Button size="sm" variant="ghost" iconOnly label="이전 대화" aria-expanded={historyOpen} icon={<History className="h-4 w-4" />} onClick={() => setHistoryOpen((value) => !value)} />
          <Button size="sm" variant="ghost" iconOnly label="새 대화" disabled={busy} icon={<SquarePen className="h-4 w-4" />} onClick={() => { assistant.newConversation(); setDraft(""); setHistoryOpen(false); }} />
          {assistant.sid && <Button size="sm" variant="ghost" iconOnly label="대화 삭제" disabled={busy} icon={<Trash2 className="h-4 w-4" />} onClick={() => assistant.remove()} />}
          <Button size="sm" variant="ghost" iconOnly label={maximized ? "작게 보기" : "크게 보기"} icon={maximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />} onClick={() => { setDragHeight(null); setMaximized((value) => !value); }} />
          <Button size="sm" variant="ghost" iconOnly label="대화창 접기" icon={<ChevronDown className="h-4 w-4" />} onClick={() => open(false)} />
        </header>
      )}
      {expanded && historyOpen && <HistoryList assistant={assistant} busy={busy} onClose={() => setHistoryOpen(false)} />}
      {expanded && !historyOpen && (
        <div ref={thread} onScroll={(event) => { const node = event.currentTarget; stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80; }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]">
          <div className="flex min-h-full flex-col gap-4 p-4">
          {assistant.loading && <p role="status" className="text-caption text-ink-muted">대화를 불러오는 중입니다</p>}
          {!hasConversation && !assistant.loading && (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <Sparkles aria-hidden="true" className="h-6 w-6 text-primary" />
              <p>캠퍼스 날씨, 건물 상태, 통제 구간을 물어보세요.</p>
            </div>
          )}
          <ol aria-label="대화 내용" className="flex min-w-0 flex-col gap-4 empty:hidden">
            {assistant.messages?.map((message, index) => (
              <Message key={index} message={message} last={index === assistant.messages.length - 1} assistant={assistant} />
            ))}
          </ol>
          {assistant.todo?.length > 0 && (
            <ul aria-label="작업 목록" className={cx(ANSWER_COLUMN, PANEL, "flex flex-col gap-1 text-caption")}>
              {assistant.todo.map((item, index) => <li key={index}>{item.done ? "완료" : "진행 예정"} · {item.text}</li>)}
            </ul>
          )}
          {assistant.status && !assistant.running && <p role="status" className={cx(ANSWER_COLUMN, "text-caption text-ink-muted")}>{assistant.status}</p>}
          {assistant.pendingConfirm && assistant.role === "admin" && <ConfirmCard assistant={assistant} />}
          {assistant.error && (
            <div className={cx(ANSWER_COLUMN, PANEL, "flex flex-col items-start gap-2")}>
              <p role="alert">{assistant.error}</p>
              <Button size="sm" disabled={busy} onClick={assistant.retry}>다시 연결</Button>
            </div>
          )}
          </div>
        </div>
      )}
      {!expanded && !hasConversation && available && assistant.prompts?.length > 0 && (
        <div className="flex gap-2 overflow-x-auto px-2 pt-2 [scrollbar-width:none]">
          {assistant.prompts.map((prompt) => (
            <Button key={prompt.name} size="sm" variant="ghost" disabled={busy} onClick={() => send(prompt.text ?? prompt.title)}
              className="shrink-0">{prompt.title}</Button>
          ))}
        </div>
      )}
      <form onSubmit={(event) => { event.preventDefault(); send(draft); }} className={cx("flex shrink-0 items-end gap-2 p-2", expanded && "border-t border-hairline")}>
        {!expanded && hasConversation && (
          <Button size="sm" variant="ghost" iconOnly label="대화창 펼치기" icon={<ChevronUp className="h-4 w-4" />} onClick={() => open(true)} />
        )}
        {!expanded && !hasConversation && assistant.sessions?.length > 0 && (
          <Button size="sm" variant="ghost" iconOnly label="이전 대화" icon={<History className="h-4 w-4" />} onClick={() => { open(true); setHistoryOpen(true); }} />
        )}
        {!available ? <p role="status" className="min-h-10 flex-1 px-2 py-2 text-ink-muted">{ASSISTANT_LOGIN_NOTICE}</p> : <textarea ref={input} aria-label="질문" aria-describedby={noticeId} rows={1} value={draft}
          disabled={!available || busy}
          placeholder="캠퍼스에 대해 무엇이든 물어보세요"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(draft); }
          }}
          className={cx("min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-body text-ink caret-primary outline-none placeholder:text-ink-muted disabled:opacity-60", FOCUS_RING, "rounded-control")} />}
        {available && (assistant.running
          ? <Button variant="secondary" iconOnly label="답변 중지" icon={<Square className="h-4 w-4" />} onClick={assistant.stop} />
          : <Button type="submit" variant="primary" iconOnly label="전송" disabled={busy || !available || !draft.trim()} icon={<ArrowUp className="h-4 w-4" />} />)}
        {expanded && phone && <Button size="sm" variant="ghost" iconOnly label="닫기" icon={<X className="h-4 w-4" />} onClick={() => open(false)} />}
      </form>
      <p id={noticeId} className={cx("px-4 pb-2 text-caption text-ink-muted", !expanded && available && "sr-only")}>
        {NOTICE}
      </p>
    </section>
  );
}
