import { installed, install, session, chatTools, changeTool } from "./session-client.js";
import { PI_BASIC_TOOL_NAMES } from "../shared/contracts";
import { execFile } from "node:child_process";
import { open, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { agentDir } from "../server/pi";
import { readAgentStatus } from "../server/status";
import { agentStatusRpc } from "../shared/status";

const execute = promisify(execFile);
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
async function cli(...args) {
  const command = process.env.ORCA_CLI_COMMAND ||
    (process.env.ORCA_CLI_BIN_DIR && path.join(process.env.ORCA_CLI_BIN_DIR, "orca"));
  if (!command) throw new Error("Orca CLI unavailable in this plugin host.");
  let stdout;
  try {
    ({ stdout } = await execute(command, [...args, "--json"], {
      timeout: 15000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    }));
  } catch (error) {
    stdout = error.stdout;
  }
  let reply;
  try { reply = JSON.parse(stdout); } catch { throw new Error("No Orca receipt. Check the chat before retrying."); }
  if (!reply.ok) throw new Error(reply.error?.message || "Orca rejected this request.");
  return reply.result;
}

// The public CLI identifies the chat, not the Pi transcript. Read only the provider
// handle, never infer a session by picking the newest file in a cwd.
async function metadata(chat) {
  if (!process.env.ORCA_USER_DATA_PATH) return null;
  let db;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    db = new DatabaseSync(path.join(process.env.ORCA_USER_DATA_PATH, "agent-session-domain.db"), { readOnly: true });
    return db.prepare(`SELECT json_extract(record_json,'$.providerHandleChain[#-1].handle.nativeId') AS file
      FROM agent_session_records WHERE session_id=? AND json_extract(record_json,'$.provider')='pi'`).get(chat);
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

async function identify(row) {
  const meta = await metadata(row.chat);
  if (!meta?.file || !meta.file.endsWith(".jsonl") ||
      !meta.file.startsWith(path.join(agentDir(), "sessions") + path.sep)) return null;
  const file = await open(meta.file, "r").catch(() => null);
  if (!file) return null;
  try {
    const buffer = Buffer.alloc(8192);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    const header = JSON.parse(buffer.toString("utf8", 0, bytesRead).split("\n")[0]);
    if (header.type !== "session" || header.cwd !== row.cwd || !id.safeParse(header.id).success) return null;
    return header.id;
  } catch {
    return null;
  } finally {
    await file.close();
  }
}

// The public workspace context has no selected tab. Read only the current desktop
// group's selection. The document row can be stale after incremental part writes.
async function activeTab() {
  const root = process.env.ORCA_USER_DATA_PATH;
  if (!root) return null;
  let db;
  try {
    const { activeProfileId } = JSON.parse(await readFile(path.join(root, "orca-profile-index.json"), "utf8"));
    if (!id.safeParse(activeProfileId).success) return null;
    const { DatabaseSync } = await import("node:sqlite");
    db = new DatabaseSync(path.join(root, "profiles", activeProfileId, "profile-state.db"), { readOnly: true });
    db.exec("BEGIN");
    const part = db.prepare("SELECT payload FROM profile_state_document_parts WHERE domain='workspaceSession' AND part_key=?");
    const get = (...keys) => JSON.parse(part.get(JSON.stringify(keys))?.payload ?? "null");
    const workspace = get("activeWorktreeId");
    if (!workspace || get("activeWorkspaceExecutionHostId") !== "local" ||
        get("activeTabTypeByWorktree", workspace) !== "agent-session") return null;
    const group = get("activeGroupIdByWorktree", workspace);
    const tab = get("tabGroups", workspace)?.find(g => g.id === group)?.activeTabId;
    return tab ? { workspace, tab } : null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

async function liveChats() {
  const [{ worktrees }, focus] = await Promise.all([cli("worktree", "ps"), activeTab()]);
  return worktrees.flatMap(w => {
    if (w.hostId !== "local" || !path.isAbsolute(w.path || "")) return [];
    return w.agents.filter(a => a.agentType === "pi" &&
      a.paneKey?.startsWith("structured-agent-session-") && id.safeParse(a.orcaSessionId).success)
      .map(a => ({
        chat: a.orcaSessionId, cwd: w.path, title: a.conversationName || path.basename(w.path), state: a.state,
        active: !!(focus && w.isActive && w.worktreeId === focus.workspace &&
          focus.tab === "structured-agent-session-" + a.orcaSessionId),
      }));
  });
}

export function registerChats(orca, scoped) {
  const handle = (name, fn) => orca.panels.handle(name, async input =>
    JSON.parse(JSON.stringify(await scoped(() => fn(input)))));
  // Share the inventory across the list, activity and tool queries. Writes always recheck.
  let inventory;
  let expires = 0;
  function readChats() {
    if (Date.now() >= expires) {
      expires = Date.now() + 1500;
      inventory = liveChats();
    }
    return inventory;
  }
  async function findChat(chat, follow = false, write = false) {
    const row = (await (write ? liveChats() : readChats())).find(row => row.chat === chat);
    if (!row) throw new Error("This Pi chat is no longer open.");
    if (follow && !row.active) throw new Error("Active chat changed. Check the selected chat.");
    return row;
  }
  handle("chat.list", async () => ({ chats: await readChats(), installed: await installed() }));
  handle("chat.install", install);
  handle("chat.status", async input => {
    const row = await findChat(id.parse(input));
    return chatTools(row.chat);
  });
  handle("chat.tool", async input => {
    const change = z.object({ chat: id, follow: z.boolean().optional(), sessionId: id.nullable(), name: z.enum(PI_BASIC_TOOL_NAMES), enabled: z.boolean() }).parse(input);
    const row = await findChat(change.chat, change.follow, true);
    if (!change.sessionId && row.state === "working") throw Error("Pi is busy");
    return changeTool(change);
  });
  handle("chat.send", async input => {
    const { chat, action, text, sessionId, follow } = z.object({
      chat: id, follow: z.boolean().optional(), action: z.enum(["queue", "steer", "followUp"]), text: z.string().max(8000).refine(v => v.trim() && !v.includes("\0")), sessionId: id.optional(),
    }).parse(input);
    const row = await findChat(chat, follow, true);
    if (action === "followUp") {
      await session(chat, { action, sessionId: id.parse(sessionId), text });
      return true;
    }
    if (action === "steer") {
      const state = await session(chat);
      if (state ? state.idle || (sessionId && state.sessionId !== sessionId) : row.state !== "working") throw Error("No running turn");
    }
    const result = await cli("agent", "send", "--id", chat, "--text=" + text, ...(action === "steer" ? ["--now"] : []));
    if (result.status !== "accepted") throw Error("No send receipt. Check the chat before retrying.");
    return true;
  });
  handle("chat.history", async input => {
    const { sessionId, cwd } = z.object({ sessionId: id, cwd: z.string().min(1) }).parse(input);
    return agentStatusRpc.output.parse(await readAgentStatus({
      id: sessionId, provider: "pi", isPi: true, workspaceId: null, cwd, sessionId,
    }));
  });
  handle("chat.activity", async input => {
    const chat = id.parse(input);
    const row = await findChat(chat);
    const sessionId = (await session(chat).catch(() => null))?.sessionId ?? await identify(row);
    return agentStatusRpc.output.parse(await readAgentStatus({
      id: chat, provider: "pi", isPi: true, workspaceId: null,
      cwd: row.cwd, sessionId,
    }));
  });
}
