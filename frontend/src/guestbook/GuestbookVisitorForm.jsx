import { useEffect, useState } from "react";
import { GuestbookWriteDialog } from "./GuestbookDialogs.jsx";
import { createVisitorClient } from "./visitorClient.mjs";
import { useVisitorForm, visitorFormStore } from "./visitorFormStore.mjs";

// 공인 화면의 방명록 작성 창. 조작 대시보드가 열면 뜨고, 이 화면의 방문자가 그 창의 request_id로 제출한다.
// 창마다(request_id) 새로 그려 이전 방문자가 적던 값이 남지 않게 하고, 남은 시간이 다 되면 스스로 닫는다.
export function GuestbookVisitorForm() {
  const form = useVisitorForm();
  const [client] = useState(() => createVisitorClient());
  useEffect(() => {
    if (!form) return undefined;
    const timer = setTimeout(() => visitorFormStore.dismiss(form.request_id), Math.max(0, form.deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [form]);
  if (!form) return null;
  return (
    <GuestbookWriteDialog key={form.request_id} open
      onSubmit={(visitor) => client.submit(form.request_id, visitor)}
      onClose={() => visitorFormStore.dismiss(form.request_id)} />
  );
}
