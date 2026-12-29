import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { ManagerScreen } from "../client/manager";
import { setClient } from "../client/host";
import { SettingsButton } from "./settings.jsx";
import { ChatPanel, HistoryButton } from "./chats.jsx";
import { notify } from "./ui.jsx";

const root = createRoot(document.getElementById("root"));
const queries = window.__queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
let params = {};
let chatSessionId;
let chats = document.body.dataset.chats === "true";

function render() {
  const light = document.documentElement.classList.contains("light");
  const colors = light
    ? { surface0: "#ffffff", surface1: "#fafafa", surface2: "#f4f4f5", border: "#e4e4e7", foreground: "#18181b", foregroundMuted: "#62626b", accent: "#185abc", accentForeground: "#ffffff", statusSuccess: "#267048", statusWarning: "#855900", statusDanger: "#b42318" }
    : { surface0: "#18181b", surface1: "#202024", surface2: "#2b2b30", border: "#393940", foreground: "#fafafa", foregroundMuted: "#aaaab2", accent: "#3466ca", accentForeground: "#ffffff", statusSuccess: "#78c398", statusWarning: "#ecbb65", statusDanger: "#ff958c" };
  const theme = window.__theme = { colors };
  const compact = window.__compact = innerWidth < 700;
  root.render(<QueryClientProvider client={queries}>
    {chats
      ? <ChatPanel theme={theme} compact={compact} chatSessionId={chatSessionId} />
      : <ManagerScreen SettingsButton={SettingsButton} Activity={HistoryButton} theme={theme} layout={{ compact, platform: "web" }} params={params} />}
  </QueryClientProvider>);
}
setClient({ openScreen(screen) { chats = false; params = screen.params; render(); } });
async function start() {
  try {
    params.cwd = await window.orca.plugin.request("local.current");
  } catch (error) {
    notify(error.message);
  }
  render();
  window.orca.on("theme", render);
  window.addEventListener("resize", render);
}
if (chats) window.orca.plugin.on?.("chat.context", context => {
  if (!context?.sessionId) return;
  chatSessionId = context.sessionId;
  render();
});
void start();
