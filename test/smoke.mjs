import { checkChats } from "./chat-smoke.mjs";
import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const cache = path.join(homedir(), ".cache");
await mkdir(cache, { recursive: true });
const dir = await mkdtemp(path.join(cache, "pi-orca-"));
let browser;
try {
  process.env.HOME = dir;
  process.env.PI_CODING_AGENT_DIR = path.join(dir, "agent");
  const binary = path.join(dir, "pi");
  await writeFile(binary, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "pi 0.5.42"; else echo "[]"; fi\n', { mode: 0o755 });
  process.env.PI_COMMAND = binary;
  const { default: activate, deactivate } = await import("../dist/pi-rust/worker.mjs");
  const storage = new Map();
  const handlers = new Map();
  const workspace = { id: "folder:demo", name: "Demo", path: dir, hostId: "local", kind: "folder" };
  const host = {
    panels: { handle: (name, handler) => handlers.set(name, handler) },
    storage,
    host: { call: async method => {
      if (method === "workspace.readContext") return { workspaceId: workspace.id };
      assert.equal(method, "workspace.list");
      return { workspaces: [workspace, { ...workspace, hostId: "ssh:other" }] };
    } },
  };
  activate(host);
  const request = (name, input) => handlers.get(name)(input);
  assert.equal((await request("local.workspaces")).length, 1);
  assert.equal(await request("local.current"), dir);
  assert.equal((await request("pi.overview", {})).pi.version, "0.5.42");
  await assert.rejects(request("pi.executable.write", { command: dir }));
  const second = path.join(dir, "pi2");
  await writeFile(second, '#!/bin/sh\necho "pi 0.5.43"\n', { mode: 0o755 });
  await request("pi.executable.write", { command: second });
  assert.equal((await request("pi.overview", {})).pi.version, "0.5.43");
  await request("pi.executable.write", { command: "" });
  const custom = path.join(dir, "custom");
  const runner = path.join(dir, "pi-ext-workflows");
  await mkdir(custom);
  await writeFile(runner, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  await assert.rejects(request("local.preferences.save", { directory: binary }));
  await assert.rejects(request("local.preferences.save", { runnerPath: dir }));
  const prefs = { directory: custom, runnerPath: runner, defaultBackground: false, notifyOnFinish: true };
  await request("local.preferences.save", prefs);
  await deactivate();
  handlers.clear();
  activate(host);
  assert.deepEqual((await request("local.preferences")).values, prefs);
  assert.equal((await request("pi.overview", {})).agentDir, custom);
  assert.equal((await request("pi.overview", {})).workflows.runner, runner);
  const info = await request("local.trust", dir);
  const change = { file: info.file, target: info.target, previous: null, decision: false };
  await request("local.trust.change", change);
  await assert.rejects(request("local.trust.change", change));
  assert.equal((await request("local.trust", dir)).decision, false);
  await request("local.preferences.save", {});
  await assert.rejects(request("local.trust.change", { ...change, previous: false, decision: null }));
  console.log("Worker OK", handlers.size, "handlers");
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error.message.slice(0,200)); });
  await page.exposeFunction("request", request);
  await page.addInitScript(() => {
    window.orca = { plugin: { request: window.request }, locale: "zh-CN", on() {} };
  });
  await page.goto(new URL("../dist/pi-rust/panel.html", import.meta.url).href);
  await page.getByText("Demo", { exact: true }).first().waitFor();
  await page.getByText("新会话默认设置", { exact: true }).first().click();
  await page.getByText("Pi 可执行文件", { exact: true }).first().waitFor();
  const tools = page.getByRole("group", { name: "默认工具" });
  const codemode = tools.getByRole("checkbox", { name: "codemode" });
  await codemode.waitFor();
  for (const [width, columns] of [[320, 2], [636, 4], [950, 4]]) {
    await page.setViewportSize({ width, height: 800 });
    const layout = await tools.evaluate(group => ({
      columns: getComputedStyle(group).gridTemplateColumns.split(" ").length,
      overflow: group.scrollWidth > group.clientWidth,
    }));
    assert.deepEqual(layout, { columns, overflow: false });
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await tools.getByText("codemode", { exact: true }).click();
  assert.equal(await codemode.isChecked(), true);
  await codemode.uncheck();
  const click = name => page.getByRole("button", { name, exact: true }).first().click();
  await click("设置");
  await page.getByText("插件设置", { exact: true }).waitFor();
  await page.getByLabel("Pi 配置目录", { exact: true }).fill(custom);
  await page.getByLabel("工作流运行程序", { exact: true }).fill(runner);
  await page.getByRole("switch", { name: "默认在后台运行" }).click();
  await click("保存偏好");
  await page.waitForFunction(() => window.__queries.getQueryData(["local.preferences"])?.values.defaultBackground === false);
  await page.reload();
  await click("设置");
  await page.getByText("插件设置", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Pi 配置目录", { exact: true }).inputValue(), custom);
  assert.equal(await page.getByLabel("工作流运行程序", { exact: true }).inputValue(), runner);
  await click("恢复默认值");
  await click("保存偏好");
  await page.waitForFunction(() => window.__queries.getQueryData(["local.preferences"])?.values.directory === "");
  await click("信任");
  assert.equal((await request("local.trust", dir)).decision, null);
  await click("确认更改");
  await page.getByText("已保存的决定").waitFor();
  assert.equal((await request("local.trust", dir)).decision, true);
  await click("移除记录");
  await click("确认更改");
  await page.getByText("已保存的决定").waitFor({ state: "hidden" });
  assert.equal((await request("local.trust", dir)).decision, null);
  await click("新会话默认设置");
  await page.getByText("插件设置", { exact: true }).waitFor({ state: "hidden" });
  const tabs = page.getByRole("tab");
  for (let i = 0; i < 11; i++) {
    await tabs.nth(i).click();
    await page.waitForFunction(index => document.querySelectorAll('[role="tab"]')[index]?.querySelector("div")?.style.fontWeight === "600", i);
  }
  assert.equal(await page.getByRole("button", { name: "Pi 会话" }).count(), 0);
  await checkChats({ dir, page, request });
  assert.deepEqual(errors, []);
  console.log("Panel OK");
  await deactivate();
} finally {
  await browser?.close();
  await rm(dir, { recursive: true, force: true });
}
