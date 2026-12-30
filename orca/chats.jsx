import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { SessionActivity } from "../client/status";
import { usePiTranslation } from "../client/messages";
import { IconButton, Spinner, UiModal, UiProvider } from "../client/ui";
import { Icon, SettingsSelect, notify } from "./ui.jsx";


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

export function ChatPanel({ theme, compact }) {
  const style = Object.fromEntries(Object.entries(theme.colors).map(([key, value]) => ["--" + key, value]));
  style["--accentText"] = theme.colors.surface0 === "#ffffff" ? theme.colors.accent : "#95b8ff";
  return <UiProvider theme={theme} compact={compact}>
    <div className="pi-chat" style={style}><ChatPicker /></div>
  </UiProvider>;
}

function ChatPicker() {
  const t = useText();
  const [selected, select] = useState("");
  const [drafts, setDrafts] = useState({});
  const [sending, setSending] = useState(false);
  const list = useQuery({ queryKey: ["chat.list"], queryFn: () => request("chat.list", {}), refetchInterval: 2000 });
  const install = useMutation({
    mutationFn: () => request("chat.install", {}),
    onSuccess: () => list.refetch(),
  });
  const chats = list.data?.chats ?? [];
  const row = selected ? chats.find(r => r.chat === selected) : !list.error && chats.find(r => r.active);
  const [picking, setPicking] = useState(false);
  const switchLabel = selected ? t("恢复跟随", "Follow chat") : t("切换", "Switch");
  return <>
    <header>
      <div className="line">
        <div className="title"><Icon name="MessagesSquare" color="var(--accentText)" />{t("Pi 会话", "Pi chats")}</div>
        <div className="line">
          {row && <button className="link" disabled={sending} onClick={() => { if (selected) select(""); setPicking(!selected && !picking); }}>
            <Icon name={selected ? "Pin" : "ArrowLeftRight"} size={13} color="currentColor" />{switchLabel}
          </button>}
          <button title={t("刷新", "Refresh")} aria-label={t("刷新", "Refresh")} onClick={() => list.refetch()}>
            <Icon name="RefreshCw" size={14} color="var(--foregroundMuted)" />
          </button>
        </div>
      </div>
      {list.isLoading && <Spinner />}
      {list.error && <div className="error">{list.error.message}</div>}
      {list.data && !chats.length && <div className="note">{t("先在 Orca 打开一个本地 Pi 聊天。", "Open a local Pi chat in Orca first.")}</div>}
      {row && <div className="identity">
        <div className="line">
          <span className="name">{row.title}</span>
          <small>{selected ? t("已固定会话", "Pinned") : t("跟随当前聊天", "Following chat")}</small>
        </div>
        <div className="path muted" title={row.cwd}>
          <Icon name="Folder" size={13} color="currentColor" /><span>{row.cwd.split(/[\\/]/).filter(Boolean).pop() || row.cwd}</span>
          <span>·</span><span className="identifier">{row.chat.slice(0, 8)}</span>
        </div>
      </div>}
      {chats.length > 0 && (!row || picking) && <SettingsSelect label={t("发送到", "Send to")} disabled={sending}
        value={selected} onValueChange={value => { select(value); setPicking(false); }}
        options={[{ value: "", label: t("跟随当前聊天", "Follow active chat") },
          ...chats.map(r => ({ value: r.chat, label: r.title + " · " + r.chat.slice(0, 8) }))]} />}
    </header>
    {row && <ChatControls key={row.chat} row={row} follow={!selected} setSending={setSending} installed={list.data.installed}
      draft={drafts[row.chat] ?? ""} setDraft={value => setDrafts(prev => ({ ...prev, [row.chat]: value }))} />}
    {list.data && !list.data.installed && <section>
      <button className="link" disabled={install.isPending} onClick={() => install.mutate()}>{t("安装或更新 Pi 会话扩展", "Install or update Pi session extension")}</button>
      {install.error && <div className="error">{install.error.message}</div>}
    </section>}
  </>;
}

function ChatControls({ row, follow, draft, setDraft, setSending, installed }) {
  const { chat } = row;
  const t = useText();
  const [details, showDetails] = useState(false);
  const cache = useQueryClient();
  const status = useQuery({ queryKey: ["chat.status", chat], queryFn: () => request("chat.status", chat), refetchInterval: 3000 });
  const state = status.data;
  const connected = !!state?.sessionId;
  const working = connected ? !state.idle : row.state === "working";
  const send = useMutation({
    onMutate: () => setSending(true),
    onSettled: () => setSending(false),
    mutationFn: action => request("chat.send", { chat, follow, action, text: draft, sessionId: state?.sessionId ?? undefined }),
    onSuccess: () => { setDraft(""); notify(t("已提交", "Submitted")); status.refetch(); },
  });
  const toggle = useMutation({
    mutationFn: change => request("chat.tool", { chat, follow, sessionId: state.sessionId, ...change }),
    onSuccess: async next => {
      await cache.cancelQueries({ queryKey: ["chat.status", chat] });
      cache.setQueryData(["chat.status", chat], next);
    },
  });
  const disabled = !draft.trim() || send.isPending;
  return <>
    <Activity chat={chat} working={working} details={details} showDetails={showDetails} />
    <section className="editor">
      <textarea placeholder={t("输入消息", "Message")} rows={3} maxLength={8000} value={draft}
        disabled={send.isPending} onChange={e => setDraft(e.target.value)} />
      <div className="actions">
        <button disabled={disabled || !connected || !working} onClick={() => send.mutate("followUp")}>
          <Icon name="ListPlus" size={15} color="currentColor" />{t("追加", "Follow up")}
        </button>
        <button disabled={disabled || !working} onClick={() => send.mutate("steer")}>
          <Icon name="CornerUpRight" size={14} color="currentColor" />{t("引导", "Steer")}
        </button>
        <button className="send" disabled={disabled} onClick={() => send.mutate("queue")}>
          {working ? t("排队", "Queue") : t("发送", "Send")}<Icon name={working ? "ListOrdered" : "ArrowUp"} size={14} color="currentColor" />
        </button>
      </div>
    </section>
    {send.error && <div className="error">{send.error.message}</div>}
    <section className="tools">
      <div className="line">
        <div className="title"><Icon name="SlidersHorizontal" size={15} color="var(--foregroundMuted)" />{t("当前会话工具", "Session tools")}</div>
        {state && <small>{t("已选", "Enabled")} {state.selected.length} / {state.tools.length}</small>}
      </div>
      {status.isLoading && <Spinner />}
      {state && <div className="tool-grid" role="group" aria-label={t("当前会话工具", "Session tools")}>
        {state.tools.map(name => <label key={name} className="tool">
          <Icon name={toolIcons[name] || "Wrench"} color="var(--foregroundMuted)" size={14} />
          <code>{name}</code>
          <input type="checkbox" aria-label={name} checked={state.selected.includes(name)}
            disabled={working || toggle.isPending || !!status.error || (!installed && !connected)}
            onChange={event => toggle.mutate({ name, enabled: event.target.checked })} />
        </label>)}
      </div>}
      <div role="status" className="note">{working ? t("任务结束后可修改工具。", "Edit tools once the turn ends.")
        : connected ? t("勾选后立即生效，仅用于当前会话。", "Changes apply immediately to this chat only.")
        : !installed ? t("请先安装或更新会话扩展。", "Install or update the session extension first.")
        : state?.pending ? t("已保存。此会话下次启动 Pi 时生效。", "Saved for the next Pi launch in this chat.")
        : t("Pi 尚未连接。按默认工具显示，更改将在此会话下次启动 Pi 时生效。", "Showing defaults until Pi connects. Changes apply when Pi next starts in this chat.")}</div>
      {(status.error || toggle.error) && <div className="error">{(status.error || toggle.error).message}</div>}
    </section>
  </>;
}

const toolIcons = { read: "FileText", bash: "Terminal", powershell: "Terminal", edit: "Pencil", write: "FilePlus2",
  grep: "TextSearch", find: "Search", ls: "FolderOpen", codemode: "CodeXml" };

function Activity({ chat, working, details, showDetails }) {
  const t = useText();
  const title = t("会话详情", "Session details");
  const { data, isLoading, error } = useQuery({
    queryKey: ["chat.status", "composer", chat],
    queryFn: () => request("chat.activity", chat),
    refetchInterval: 3000,
  });
  const groups = [
    ["SquareTerminal", t("后台任务", "Tasks"), data?.tasks, "name"],
    ["Workflow", t("工作流", "Workflows"), data?.runs, "workflow"],
    ["Target", t("目标", "Goals"), data?.goals, "title"],
    ["AlarmClock", t("定时器", "Timers"), data?.timers, "label"],
  ];
  return <section>
    <div className="line">
      <div className="title">{t("会话活动", "Activity")}<span className={working ? "badge busy" : "badge"}>{working ? t("运行中", "Running") : t("空闲", "Idle")}</span></div>
      <button className="link" onClick={() => showDetails(true)}>{title}<Icon name="ChevronRight" size={13} color="currentColor" /></button>
    </div>
    <div className="metrics">
      {groups.map(([icon, label, items]) => <div className="metric" key={icon}>
        <strong><Icon name={icon} size={15} color={items?.length ? "var(--accentText)" : "var(--foregroundMuted)"} />{items?.length ?? "–"}</strong>
        <small>{label}</small>
      </div>)}
    </div>
    {!details && groups.map(([icon, label, items, field]) => items?.length ? <button key={icon} className="preview" onClick={() => showDetails(true)}>
      <Icon name={icon} size={14} color="var(--foregroundMuted)" /><span>{items[0][field]}</span>
      {items.length > 1 && <small>+{items.length - 1}</small>}<Icon name="ChevronRight" size={13} color="var(--foregroundMuted)" />
    </button> : null)}
    {error && <div className="error">{error.message}</div>}
    {details && <UiModal title={title} open onClose={() => showDetails(false)}>
      <SessionActivity data={data} loading={isLoading} error={error} close={() => showDetails(false)} />
    </UiModal>}
  </section>;
}
