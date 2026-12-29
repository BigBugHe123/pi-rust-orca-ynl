import { execFile } from "node:child_process";
import { open } from "node:fs/promises";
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

async function liveChats() {
  const { worktrees } = await cli("worktree", "ps");
  return worktrees.flatMap(w => {
    if (w.hostId !== "local" || !path.isAbsolute(w.path || "")) return [];
    return w.agents.filter(a => a.agentType === "pi" &&
      a.paneKey?.startsWith("structured-agent-session-") && id.safeParse(a.orcaSessionId).success)
      .map(a => ({ chat: a.orcaSessionId, cwd: w.path }));
  });
}

export function registerChats(orca, scoped) {
  const handle = (name, fn) => orca.panels.handle(name, async input =>
    JSON.parse(JSON.stringify(await scoped(() => fn(input)))));
  handle("chat.history", async input => {
    const { sessionId, cwd } = z.object({ sessionId: id, cwd: z.string().min(1) }).parse(input);
    return agentStatusRpc.output.parse(await readAgentStatus({
      id: sessionId, provider: "pi", isPi: true, workspaceId: null, cwd, sessionId,
    }));
  });
  handle("chat.activity", async input => {
    const chat = id.parse(input);
    const row = (await liveChats()).find(row => row.chat === chat);
    if (!row) throw new Error("This Pi chat is no longer open.");
    const sessionId = await identify(row);
    return agentStatusRpc.output.parse(await readAgentStatus({
      id: chat, provider: "pi", isPi: true, workspaceId: null,
      cwd: row.cwd, sessionId,
    }));
  });
}
