import { useId, useState } from "react";
import { BookOpenText, BookX, Bot, Camera, House, ListChecks, MessageSquareOff, MessageSquareText, PanelsTopLeft, Plane, RefreshCw, Send, Sun, Wifi } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "../../ui/Button.jsx";
import { SectionHeader } from "../../ui/SectionHeader.jsx";
import { Segmented } from "../../ui/Segmented.jsx";
import { StatusBadge } from "../../ui/StatusBadge.jsx";
import { useThemeMode } from "../../hooks/useThemeMode.mjs";
import { GuestbookManageDialog } from "../../guestbook/GuestbookDialogs.jsx";
import { createOperatorClient, OPERATOR_API_URL, operatorEnabled } from "../operatorClient.mjs";
import { checkSummary, formSummary, linkBlockReason, linkSummary, sendSummary } from "./operatorLink.mjs";
import {
  ASSISTANT_TEXT_MAX,
  OPERATOR_BUILDINGS,
  OPERATOR_CAMERA_PRESETS,
  OPERATOR_TABS,
  QUICK_PROMPTS,
  assistantAsk,
  assistantClose,
  assistantOpen,
  buildingSelect,
  cameraPreset,
  energyRooftop,
  panelTab,
  screenIdle,
  screenReset,
} from "./operatorCommands.mjs";
import { STATUS_POLL_MS, useOperatorLink } from "./useOperatorLink.mjs";

const THEME_OPTIONS = [
  { value: "light", label: "라이트" },
  { value: "system", label: "시스템" },
  { value: "dark", label: "다크" },
];
const LINK_TONE = { ok: "success", error: "danger", checking: "neutral" };
const icon = (Icon) => <Icon aria-hidden="true" className="h-4 w-4" />;

function Section({ id, title, subtitle, result, children }) {
  return (
    <Card data-qa={`operator-section-${id}`} className="flex flex-col gap-4 bg-surface-1 p-5">
      <SectionHeader title={title} level={2} subtitle={subtitle} />
      {children}
      {result && <p data-qa={`operator-result-${id}`} role="status" className="text-caption text-ink-muted">{result}</p>}
    </Card>
  );
}

function ButtonRow({ label, children }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-caption text-ink-muted">{label}</span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

// 조작 키가 없는 빌드: 아무것도 보내지 않고 키를 넣는 방법만 알린다.
function OperatorKeyMissing() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-16">
      <Card data-qa="operator-key-missing" className="flex flex-col gap-3 bg-surface-1 p-6">
        <SectionHeader title="조작 키가 없어 대시보드를 열 수 없습니다" level={1} />
        <p className="text-body text-ink">
          조작 대시보드는 Mac의 <code>frontend/.env.development.local</code>에 있는 <code>VITE_OPERATOR_KEY</code>와{" "}
          <code>VITE_OPERATOR_API_URL</code>을 읽는 개발 서버에서만 동작합니다.
        </p>
        <p className="text-body text-ink-muted">
          그 파일을 둔 Mac에서 <code>bun run --cwd frontend dev:operator</code>로 다시 여세요. 이 화면은 공인 서버에 아무 요청도 보내지 않습니다.
        </p>
      </Card>
    </main>
  );
}

function OperatorDashboard() {
  const [client] = useState(() => createOperatorClient());
  const link = useOperatorLink(client);
  const [themeMode, setThemeMode] = useThemeMode();
  const [results, setResults] = useState({});
  const [pending, setPending] = useState(null);
  const [question, setQuestion] = useState("");
  const [manageOpen, setManageOpen] = useState(false);
  const questionId = useId();
  const blocked = linkBlockReason(link);
  const check = checkSummary(link.check);
  const form = formSummary(link.form);

  const report = (section, text) => setResults((previous) => ({ ...previous, [section]: text }));

  // 버튼 하나의 요청. 같은 시각에 하나만 보내고, 결과 문장을 그 카드 아래에 보인다.
  const run = async (section, action, request, describe = sendSummary) => {
    if (pending) return;
    setPending(action);
    try {
      report(section, describe(await request()));
    } catch (error) {
      report(section, sendSummary(null, error));
    } finally {
      setPending(null);
    }
  };
  const send = (section, action, payload) => run(section, action, () => client.command(payload.kind, payload.args));
  const actionProps = (action) => ({ disabled: Boolean(blocked), disabledReason: blocked ?? undefined, loading: pending === action, "data-qa": `operator-${action}` });

  const openForm = () => run("guestbook", "guestbook-open", () => client.openForm(), (opened) =>
    opened.viewers === 0 ? "작성 창을 열었지만 지금 열린 공인 화면이 없습니다" : `공인 화면 ${opened.viewers}개에 작성 창을 열었습니다`)
    .then(() => link.refresh());
  const cancelForm = () => run("guestbook", "guestbook-cancel", () => client.cancelForm(), () => "작성 창을 닫았습니다")
    .then(() => link.refresh());
  const ask = (text, action) => {
    const payload = assistantAsk(text);
    if (payload) void send("assistant", action, payload);
  };

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-hairline bg-surface-1">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-title text-ink">조작 대시보드</h1>
            <p data-qa="operator-server" className="truncate text-caption text-ink-muted">{OPERATOR_API_URL}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-col items-end gap-1">
              <StatusBadge data-qa="operator-link" data-state={link.state} tone={LINK_TONE[link.state]}>{linkSummary(link)}</StatusBadge>
              <span className="text-caption text-ink-muted">{`${STATUS_POLL_MS / 1000}초마다 갱신`}</span>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Button size="sm" icon={icon(Wifi)} loading={link.check?.pending} data-qa="operator-check-link" onClick={() => void link.runCheck()}>연결 확인</Button>
              {check && <span data-qa="operator-check" className="text-caption text-ink-muted">{check}</span>}
            </div>
            <Segmented kind="radio" label="테마" size="sm" options={THEME_OPTIONS} value={themeMode} onChange={setThemeMode} className="w-56" />
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-4 px-6 py-6 lg:grid-cols-2">
        <Section id="guestbook" title="방명록" subtitle="작성은 공인 화면에서 방문자가 합니다" result={results.guestbook}>
          <p data-qa="operator-form" className="text-body text-ink">{form ?? "열린 작성 창 없음"}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={icon(BookOpenText)} {...actionProps("guestbook-open")} onClick={openForm}>
              {link.form ? "작성 창 다시 열기" : "작성 창 열기"}
            </Button>
            <Button icon={icon(BookX)} {...actionProps("guestbook-cancel")} disabled={Boolean(blocked) || !link.form}
              disabledReason={blocked ?? "열린 작성 창이 없습니다"} onClick={cancelForm}>작성 창 닫기</Button>
            <Button icon={icon(ListChecks)} {...actionProps("guestbook-manage")} onClick={() => setManageOpen(true)}>방명록 관리</Button>
          </div>
        </Section>

        <Section id="assistant" title="도우미 채팅" subtitle="공인 화면의 도우미에게 질문을 보냅니다" result={results.assistant}>
          <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); ask(question, "assistant-send"); }}>
            <Label htmlFor={questionId}>질문</Label>
            <div className="flex gap-2">
              <Input id={questionId} data-qa="operator-assistant-input" value={question} maxLength={ASSISTANT_TEXT_MAX}
                placeholder="예: 공대 3호관은 어디야?" onChange={(event) => setQuestion(event.target.value)} />
              <Button type="submit" variant="primary" icon={icon(Send)} {...actionProps("assistant-send")}
                disabled={Boolean(blocked) || !question.trim()} disabledReason={blocked ?? "질문을 입력하세요"}>보내기</Button>
            </div>
          </form>
          <ButtonRow label="바로 묻기">
            {QUICK_PROMPTS.map((prompt, index) => (
              <Button key={prompt} size="sm" icon={icon(MessageSquareText)} {...actionProps(`assistant-quick-${index}`)} onClick={() => ask(prompt, `assistant-quick-${index}`)}>{prompt}</Button>
            ))}
          </ButtonRow>
          <ButtonRow label="도우미 창">
            <Button size="sm" icon={icon(Bot)} {...actionProps("assistant-open")} onClick={() => send("assistant", "assistant-open", assistantOpen())}>열기</Button>
            <Button size="sm" icon={icon(MessageSquareOff)} {...actionProps("assistant-close")} onClick={() => send("assistant", "assistant-close", assistantClose())}>닫기</Button>
          </ButtonRow>
        </Section>

        <Section id="screen" title="화면" subtitle="모든 공인 화면의 시점과 패널을 바꿉니다" result={results.screen}>
          <ButtonRow label="카메라 시점">
            {OPERATOR_CAMERA_PRESETS.map((preset) => (
              <Button key={preset.id} size="sm" icon={icon(Camera)} title={preset.description} {...actionProps(`camera-${preset.id}`)}
                onClick={() => send("screen", `camera-${preset.id}`, cameraPreset(preset.id))}>{preset.title}</Button>
            ))}
          </ButtonRow>
          <ButtonRow label="패널 탭">
            {OPERATOR_TABS.map((tab) => (
              <Button key={tab.value} size="sm" icon={icon(PanelsTopLeft)} {...actionProps(`tab-${tab.value}`)}
                onClick={() => send("screen", `tab-${tab.value}`, panelTab(tab.value))}>{tab.label}</Button>
            ))}
          </ButtonRow>
          <ButtonRow label="건물 선택">
            {OPERATOR_BUILDINGS.map((building) => (
              <Button key={building.id} size="sm" {...actionProps(`building-${building.id}`)}
                onClick={() => send("screen", `building-${building.id}`, buildingSelect(building.id))}>{building.name}</Button>
            ))}
          </ButtonRow>
          <div className="flex flex-wrap gap-2">
            <Button icon={icon(House)} {...actionProps("screen-reset")} onClick={() => send("screen", "screen-reset", screenReset())}>처음 화면으로</Button>
            <Button icon={icon(Plane)} title="드론 카메라가 캠퍼스를 도는 대기 화면. 공인 화면을 한 번 누르면 끝납니다"
              {...actionProps("screen-idle")} onClick={() => send("screen", "screen-idle", screenIdle())}>대기모드로 들어가기</Button>
          </div>
        </Section>

        <Section id="energy" title="에너지" subtitle="공대 3호관 옥상 태양광 배치(추정)를 공인 화면에 띄웁니다" result={results.energy}>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={icon(Sun)} {...actionProps("energy-rooftop-auto")}
              onClick={() => send("energy", "energy-rooftop-auto", energyRooftop("auto"))}>옥상 태양광 배치</Button>
            <Button icon={icon(RefreshCw)} {...actionProps("energy-rooftop-show")}
              onClick={() => send("energy", "energy-rooftop-show", energyRooftop("show"))}>옥상 편집기 보기</Button>
          </div>
        </Section>
      </main>
      <GuestbookManageDialog open={manageOpen} client={client} onClose={() => setManageOpen(false)}
        onWrite={() => { setManageOpen(false); void openForm(); }} />
    </div>
  );
}

// Mac 전용 조작 대시보드: 공인 서버의 모든 화면을 조작 키로 움직인다. 3D 장면은 불러오지 않는다.
export function OperatorApp() {
  return operatorEnabled ? <OperatorDashboard /> : <OperatorKeyMissing />;
}
