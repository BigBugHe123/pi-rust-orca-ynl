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
if (args[0] === "agent" && args[1] === "send") {
  if (args[3] !== "chat1" || !args.includes(args.includes("--now") ? "--text=check draft" : "--text=queued text")) process.exit(1);
  console.log(JSON.stringify({ok:true,result:{status:"accepted"}}));
  process.exit(0);
}
if (args[0] !== "worktree" || args[1] !== "ps") process.exit(1);
console.log(JSON.stringify({ ok: true, result: { worktrees: [{ hostId: "local", path: dir, worktreeId: "work", isActive: true,
  agents: [agent, { ...agent, orcaSessionId: "sleep", state: "done" }] }] } }));
`, { mode: 0o755 });
  const profile = path.join(dir, "profiles", "local-default");
  await mkdir(profile, { recursive: true });
  await writeFile(path.join(dir, "orca-profile-index.json"), JSON.stringify({ activeProfileId: "local-default" }));
  const selection = new DatabaseSync(path.join(profile, "profile-state.db"));
  selection.exec("CREATE TABLE profile_state_document_parts(domain TEXT, part_key TEXT PRIMARY KEY, payload TEXT)");
  const part = (key, value) => selection.prepare("INSERT OR REPLACE INTO profile_state_document_parts VALUES ('workspaceSession',?,?)")
    .run(JSON.stringify(key), JSON.stringify(value));
  part(["activeWorktreeId"], "work");
  part(["activeWorkspaceExecutionHostId"], "local");
  part(["activeTabTypeByWorktree", "work"], "agent-session");
  part(["activeGroupIdByWorktree", "work"], "group2");
  const focus = chat => part(["tabGroups", "work"], [
    {id: "group1", activeTabId: "structured-agent-session-sleep"},
    {id: "group2", activeTabId: "structured-agent-session-" + chat},
  ]);
  focus("chat1");
  const db = new DatabaseSync(path.join(dir, "agent-session-domain.db"));
  try {
    db.exec("CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY, record_json TEXT)");
    db.prepare("INSERT INTO agent_session_records VALUES ('chat1', ?)").run(
      JSON.stringify({ provider: "pi", providerHandleChain: [{ handle: { nativeId: file } }] }));
    await request("chat.install");
    await page.goto(new URL("../dist/pi-rust/chats.html", import.meta.url).href);
    const picker = page.getByLabel("发送到");
    await page.getByText("Test task", { exact: true }).waitFor();
    assert.equal(await picker.count(), 0);
    const draft = page.getByPlaceholder("输入消息");
    await draft.fill("check draft");
    const tools = page.getByRole("group", { name: "当前会话工具" });
    const find = tools.getByRole("checkbox", { name: "find" });
    assert.equal(await find.isDisabled(), true);
    focus("sleep");
    await assert.rejects(request("chat.send", { chat: "chat1", follow: true, action: "queue", text: "queued text" }), /Active chat changed/);
    await page.getByText("sleep", { exact: true }).waitFor();
    await page.getByText("Test task", { exact: true }).waitFor({ state: "hidden" });
    assert.equal(await draft.inputValue(), "");
    const initial = await find.isChecked();
    await find.click();
    await page.getByText(/已保存。此会话/).waitFor();
    assert.equal(await find.isChecked(), !initial);
    assert.equal((await request("chat.status", "sleep")).selected.includes("find"), !initial);
    assert.equal((await request("chat.status", "chat1")).selected.includes("find"), initial);
    for (const width of [320, 390, 720]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(await tools.evaluate(el => el.scrollWidth <= el.clientWidth), true);
    }
    await page.setViewportSize({ width: 390, height: 800 });
    focus("chat1");
    await page.getByText("chat1", { exact: true }).waitFor();
    assert.equal(await draft.inputValue(), "check draft");
    await page.getByRole("button", { name: "引导" }).click();
    await page.waitForFunction(() => document.querySelector("textarea").value === "");
    assert.equal(await page.getByRole("button", { name: "追加" }).isDisabled(), true);
    await draft.fill("queued text");
    await page.getByRole("button", { name: "排队" }).click();
    await page.waitForFunction(() => document.querySelector("textarea").value === "");
    await page.getByRole("button", { name: "会话详情" }).click();
    await page.getByText("Test task", { exact: true }).waitFor();
    assert.equal((await request("chat.activity", "sleep")).agent.sessionId ?? null, null);
    await assert.rejects(request("chat.send", { chat: "unknown", action: "queue", text: "do not send" }));
    await assert.rejects(request("chat.send", { chat: "chat1", action: "followUp", sessionId: "demo", text: "do not send" }));
    await assert.rejects(request("chat.tool", { chat: "chat1", sessionId: "demo", name: "bad", enabled: true }));
    await request("chat.install");
    assert.equal((await request("chat.list")).installed, true);
    await assert.rejects(request("chat.activity", "unknown"));
  } finally {
    selection.close();
    db.close();
  }
}
