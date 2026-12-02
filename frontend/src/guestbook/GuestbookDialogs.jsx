import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "../ui/Alert.jsx";
import { Button } from "../ui/Button.jsx";
import { Segmented } from "../ui/Segmented.jsx";
import { GENDERS, GRADES, validateVisitor } from "./visitorForm.mjs";

const EMPTY = { student_id: "", grade: "", name: "", gender: "" };
const GRADE_OPTIONS = GRADES.map((grade) => ({ value: String(grade), label: `${grade}학년` }));
// 대화상자를 화면 위쪽에 고정한다. 가운데 정렬이면 오류 줄이 생길 때 위아래로 커지며 확인 단추가 포인터 밑에서 움직인다.
const TOP_ANCHORED = "top-[12vh] translate-y-0 data-[state=open]:slide-in-from-top-[10%] data-[state=closed]:slide-out-to-top-[10%]";
const DANGER_ARMED = "border border-[color:color-mix(in_srgb,var(--colors-semantic-danger)_40%,var(--colors-surface-1))] bg-[var(--colors-semantic-danger-wash)] text-[color:color-mix(in_srgb,var(--colors-semantic-danger)_75%,var(--colors-ink))] hover:bg-[var(--colors-semantic-danger-wash)] hover:text-[color:color-mix(in_srgb,var(--colors-semantic-danger)_75%,var(--colors-ink))]";
const DANGER_IDLE = "text-danger hover:text-danger";

const errorId = (id) => `${id}-error`;

function Field({ id, label, error, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p id={errorId(id)} className="text-caption text-danger">{error}</p>}
    </div>
  );
}

// 방명록 작성: 학번·학년·이름·성별을 받아 공인 서버에 쓴다. 쓰기에 성공하면 서버가 열린 모든 화면에 입장 연출을 보낸다.
// 이미 있는 학번이면 서버(DB UNIQUE)가 409로 거절하고, 그 이유를 학번 칸 아래에 보인다.
// 입력값은 쓰기에 성공했을 때만 비운다. 실수로 닫았다가 다시 열어도 적던 내용이 남는다.
export function GuestbookWriteDialog({ open, client, onClose }) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [pending, setPending] = useState(false);
  const ids = { student_id: useId(), grade: useId(), name: useId(), gender: useId() };
  useEffect(() => {
    if (!open) return;
    setFailure(null);
  }, [open]);
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }));
  const described = (key) => (errors[key] ? errorId(ids[key]) : undefined);
  const submit = async (event) => {
    event.preventDefault();
    if (pending) return;
    const checked = validateVisitor(form);
    setErrors(checked.ok ? {} : checked.errors);
    if (!checked.ok) {
      // 오류가 난 첫 칸으로 초점을 옮겨 스크린 리더가 그 칸과 연결된 오류 문구를 읽게 한다.
      const first = ["student_id", "grade", "name", "gender"].find((key) => checked.errors[key]);
      const field = document.getElementById(ids[first]);
      (field?.matches("input") ? field : field?.querySelector("[role=radio]"))?.focus();
      return;
    }
    setPending(true);
    setFailure(null);
    try {
      await client.add(checked.value);
      setForm(EMPTY);
      onClose();
    } catch (error) {
      if (error.code === "duplicate_student") {
        setErrors({ student_id: error.message });
        document.getElementById(ids.student_id)?.focus();
      }
      else setFailure(error.message);
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !pending) onClose(); }}>
      <DialogContent data-qa="guestbook-write" className={`max-w-md ${TOP_ANCHORED}`}>
        <DialogHeader>
          <DialogTitle>방명록 작성</DialogTitle>
          <DialogDescription className="break-keep [text-wrap:balance]">확인을 누르면 공인 서버의 모든 화면에서 공과대학 3호관 입장 장면이 재생됩니다.</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
          {failure && <Alert tone="danger" source="guestbook" title={failure} />}
          <Field id={ids.student_id} label="학번" error={errors.student_id}>
            <Input id={ids.student_id} inputMode="numeric" autoComplete="off" placeholder="예: 20239901" value={form.student_id}
              aria-invalid={Boolean(errors.student_id)} aria-describedby={described("student_id")}
              onChange={(event) => set("student_id")(event.target.value)} autoFocus />
          </Field>
          <Field id={ids.grade} label="학년" error={errors.grade}>
            <Segmented kind="radio" id={ids.grade} label="학년" options={GRADE_OPTIONS} value={form.grade}
              aria-describedby={described("grade")} onChange={set("grade")} className="w-full" />
          </Field>
          <Field id={ids.name} label="이름" error={errors.name}>
            <Input id={ids.name} autoComplete="off" placeholder="예: 김순천" value={form.name} maxLength={20}
              aria-invalid={Boolean(errors.name)} aria-describedby={described("name")}
              onChange={(event) => set("name")(event.target.value)} />
          </Field>
          <Field id={ids.gender} label="성별" error={errors.gender}>
            <Segmented kind="radio" id={ids.gender} label="성별" options={GENDERS} value={form.gender}
              aria-describedby={described("gender")} onChange={set("gender")} className="w-full" />
          </Field>
          <DialogFooter className="gap-2">
            <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>취소</Button>
            <Button type="submit" variant="primary" data-qa="guestbook-submit" loading={pending}>확인</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const formatTime = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

function describeList(status, entries) {
  if (status === "loading") return "목록을 불러오는 중입니다";
  if (status === "error") return "목록을 불러오지 못했습니다";
  return `방문자 ${entries.length}명`;
}

// 방명록 관리: 목록과 삭제. 삭제는 두 번 눌러 확정하고 입장 장면 같은 연출은 보내지 않는다.
// 삭제한 뒤에는 초점을 다음 행(없으면 이전 행, 목록이 비면 닫기)의 삭제 단추로 옮겨 키보드 흐름을 잇는다.
export function GuestbookManageDialog({ open, client, onClose, onWrite }) {
  const [entries, setEntries] = useState([]);
  const [status, setStatus] = useState("loading");
  const [failure, setFailure] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [focusAfter, setFocusAfter] = useState(null);
  const closeRef = useRef(null);
  const listRef = useRef(null);
  const load = useCallback(async () => {
    setStatus("loading");
    setFailure(null);
    try {
      setEntries((await client.list()).entries);
      setStatus("ok");
    } catch (error) {
      setFailure(error.message);
      setStatus("error");
    }
  }, [client]);
  useEffect(() => {
    if (!open) return;
    setConfirming(null);
    void load();
  }, [load, open]);
  useEffect(() => {
    if (focusAfter === null) return;
    const target = focusAfter === "close" ? closeRef.current : listRef.current?.querySelector(`[data-entry-id="${focusAfter}"] button`);
    target?.focus();
    setFocusAfter(null);
  }, [entries, focusAfter]);
  const remove = async (entry, index) => {
    if (confirming !== entry.id) {
      setConfirming(entry.id);
      return;
    }
    setRemoving(entry.id);
    setFailure(null);
    try {
      await client.remove(entry.id);
      const neighbour = entries[index + 1] ?? entries[index - 1];
      setEntries((previous) => previous.filter((item) => item.id !== entry.id));
      setConfirming(null);
      setFocusAfter(neighbour ? neighbour.id : "close");
    } catch (error) {
      setFailure(`${entry.name} 삭제 실패: ${error.message}`);
    } finally {
      setRemoving(null);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      {/* 열 때는 목록이 아직 없어 Radix가 대화상자 전체에 초점을 둔다. 닫기 단추에 초점을 둔다. */}
      <DialogContent data-qa="guestbook-manage" className={`max-w-lg ${TOP_ANCHORED}`}
        onOpenAutoFocus={(event) => { event.preventDefault(); closeRef.current?.focus(); }}>
        <DialogHeader>
          <DialogTitle>방명록 관리</DialogTitle>
          <DialogDescription>{describeList(status, entries)}</DialogDescription>
        </DialogHeader>
        {failure && (
          <div className="flex flex-col items-start gap-2">
            <Alert tone="danger" source="guestbook" title={failure} className="w-full" />
            {status === "error" && <Button size="sm" variant="secondary" data-qa="guestbook-retry" onClick={load}>다시 불러오기</Button>}
          </div>
        )}
        {status === "ok" && entries.length === 0 && (
          <div className="flex flex-col items-start gap-2">
            <p className="text-body text-ink-muted">아직 방명록을 쓴 사람이 없습니다.</p>
            {onWrite && <Button size="sm" variant="secondary" onClick={onWrite}>방명록 작성</Button>}
          </div>
        )}
        {status === "ok" && entries.length > 0 && (
          <ul ref={listRef} aria-label="방명록 목록" className="-mx-2 flex max-h-[50vh] flex-col overflow-y-auto">
            {entries.map((entry, index) => (
              <li key={entry.id} data-qa="guestbook-entry" data-entry-id={entry.id} className="flex min-h-11 items-center gap-3 rounded-control px-2 hover:bg-surface-2">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body font-semibold text-ink">{entry.name}</span>
                  <span className="text-caption tabular-nums text-ink-muted">
                    {`${entry.student_id} · ${entry.grade}학년 · ${entry.gender === "male" ? "남" : "여"} · ${formatTime(entry.created_at)}`}
                  </span>
                </div>
                <Button size="sm" variant="ghost" loading={removing === entry.id}
                  className={confirming === entry.id ? DANGER_ARMED : DANGER_IDLE}
                  icon={<Trash2 aria-hidden="true" className="h-4 w-4" />} onClick={() => remove(entry, index)}
                  aria-label={confirming === entry.id ? `${entry.name} 삭제 확인` : `${entry.name} 삭제`}>
                  {confirming === entry.id ? "삭제 확인" : "삭제"}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button ref={closeRef} variant="secondary" onClick={onClose}>닫기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
