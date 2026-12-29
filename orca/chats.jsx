import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SessionActivity } from "../client/status";
import { usePiTranslation } from "../client/messages";
import { IconButton, Spinner, Stack, Txt, UiModal, UiProvider } from "../client/ui";
import { ScrollView } from "./ui.jsx";


const request = (name, input) => window.orca.plugin.request(name, input);
function useText() {
  const { locale } = usePiTranslation();
  return (zh, en) => locale.startsWith("zh") ? zh : en;
}

export function HistoryButton({ sessionId, cwd }) {
  const [open, setOpen] = useState(false);
  const text = useText();
  const title = text("会话活动", "Session activity");
  const query = useQuery({
    queryKey: ["chat.status", "history", sessionId, cwd],
    queryFn: () => request("chat.history", { sessionId, cwd }), enabled: open, refetchInterval: open ? 3000 : false,
  });
  return <>
    <IconButton icon="Activity" label={title + " " + sessionId.slice(0, 8)} onPress={() => setOpen(true)} />
    {open && <UiModal title={title} open onClose={() => setOpen(false)}>
      <SessionActivity data={query.data} loading={query.isLoading} error={query.error} close={() => setOpen(false)} />
    </UiModal>}
  </>;
}

export function ChatPanel({ theme, compact, chatSessionId }) {
  return <UiProvider theme={theme} compact={compact}>
    <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }}>
      {chatSessionId ? <CurrentActivity key={chatSessionId} chat={chatSessionId} /> : <Spinner />}
    </ScrollView>
  </UiProvider>;
}

function CurrentActivity({ chat }) {
  const text = useText();
  const status = useQuery({
    queryKey: ["chat.status", "composer", chat],
    queryFn: () => request("chat.activity", chat),
    refetchInterval: 3000,
  });
  return <Stack gap={10}>
    <Txt weight="600">{text("后台任务与工作流", "Tasks and workflows")}</Txt>
    {status.data && !status.data.agent.sessionId && <Txt size="xs" tone="muted">
      {text("尚未关联 Pi 会话，仅显示目录活动。", "Waiting for Pi. Showing folder activity only.")}
    </Txt>}
    <SessionActivity data={status.data} loading={status.isLoading} error={status.error} close={() => {}} />
  </Stack>;
}
