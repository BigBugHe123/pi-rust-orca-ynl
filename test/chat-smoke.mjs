import { strict as assert } from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

export async function checkChats({ dir, page, request }) {
  const agent = process.env.PI_CODING_AGENT_DIR;
  const file = path.join(agent, "sessions", "demo.jsonl");
  const task = path.join(agent, "ext/background-tasks/sessions/demo/job");
  await mkdir(path.dirname(file), { recursive: true });
  await mkdir(task, { recursive: true });
  await writeFile(file, JSON.stringify({ type: "session", id: "demo", cwd: dir }) + "\n");
  await writeFile(path.join(task, "task.json"), JSON.stringify({ id: "job", status: "completed", name: "Test task", cwd: dir }));
  process.env.ORCA_USER_DATA_PATH = dir;
  process.env.ORCA_CLI_COMMAND = path.join(dir, "fake-orca");
  await writeFile(process.env.ORCA_CLI_COMMAND, `#!${process.execPath}
const args = process.argv.slice(2);
const dir = process.env.ORCA_USER_DATA_PATH;
const agent = { agentType: "pi", structuredHostOwned: true, paneKey: "structured-agent-session-chat1",
  orcaSessionId: "chat1", conversationName: "Test Pi", state: "working" };
if (args[0] !== "worktree" || args[1] !== "ps") process.exit(1);
console.log(JSON.stringify({ ok: true, result: { worktrees: [{ hostId: "local", path: dir,
  agents: [agent, { ...agent, orcaSessionId: "sleep" }] }] } }));
`, { mode: 0o755 });
  const db = new DatabaseSync(path.join(dir, "agent-session-domain.db"));
  try {
    db.exec("CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY, record_json TEXT)");
    db.prepare("INSERT INTO agent_session_records VALUES ('chat1', ?)").run(
      JSON.stringify({ provider: "pi", providerHandleChain: [{ handle: { nativeId: file } }] }));
    await page.goto(new URL("../dist/pi-rust/chats.html", import.meta.url).href);
    await page.evaluate(() => window.openActivity({ sessionId: "chat1" }));
    await page.getByText("Test task", { exact: true }).waitFor();
    assert.equal(await page.getByPlaceholder("输入消息").count(), 0);
    await page.evaluate(() => window.openActivity({ sessionId: "sleep" }));
    await page.getByText("尚未关联 Pi 会话", { exact: false }).waitFor();
    assert.equal(await page.getByText("Test task", { exact: true }).count(), 0);
    await assert.rejects(request("chat.activity", "unknown"));
  } finally {
    db.close();
  }
}
