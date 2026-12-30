// Pi extension bundled with Pi Rust for Orca. Do nothing outside a local structured chat.
import { execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export default function (pi) {
  const chat = process.env.ORCA_AGENT_SESSION_ID;
  if (process.env.ORCA_STRUCTURED_SESSION !== "1" || !/^[a-zA-Z0-9_-]{1,64}$/.test(chat || "")) return;
  // Embedded Pi exposes only argv[0]. Refuse restricted launches and unknown hosts.
  if (!["darwin", "linux"].includes(process.platform)) return;
  let command;
  try {
    command = execFileSync("/bin/ps", ["-ww", "-p", String(process.pid), "-o", "command="], { encoding: "utf8", timeout: 1500 });
  } catch { return; }
  if (!/\s--mode[=\s]+rpc(?:\s|$)/.test(command) ||
      /\s(--(no-)?(builtin-)?tools|--exclude-tools|--no-mcp|-t|-nt|-nbt|-xt)(=|\s|$)/.test(command)) return;
  const dir = join(process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"), "ext", "orca-chat");
  const basic = ["read", "bash", "powershell", "edit", "write", "grep", "find", "ls", "codemode"];
  let server;
  function stop() {
    server?.close();
    server = undefined;
  }
  pi.on("session_shutdown", stop);
  pi.on("session_start", (_, ctx) => {
    stop();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const info = lstatSync(dir);
    if (!info.isDirectory() || (info.mode & 0o077) || info.uid !== process.getuid()) return;
    const endpoint = join(dir, chat + "." + process.pid + ".sock");
    try {
      const changes = JSON.parse(readFileSync(join(dir, chat + ".json"), "utf8"));
      const registered = new Set(pi.getAllTools().map(t => t.name));
      const active = new Set(pi.getActiveTools());
      for (const name of basic) {
        if (!registered.has(name) || typeof changes?.[name] !== "boolean") continue;
        if (changes[name]) active.add(name);
        else active.delete(name);
      }
      pi.setActiveTools([...active]);
    } catch (err) {
      if (err.code !== "ENOENT") console.error("Pi Rust session tools:", err.message);
    }
    function handle(msg) {
      const sessionId = ctx.sessionManager.getSessionId();
      if (msg.chat !== chat || (msg.action !== "status" && msg.sessionId !== sessionId)) throw Error("Session changed");
      const registered = new Set(pi.getAllTools().map(t => t.name));
      const tools = basic.filter(t => registered.has(t));
      if (msg.action === "tool") {
        if (!ctx.isIdle() || !tools.includes(msg.name) || typeof msg.enabled !== "boolean") throw Error("Tool change unavailable");
        const current = new Set(pi.getActiveTools());
        if (msg.enabled) current.add(msg.name);
        else current.delete(msg.name);
        pi.setActiveTools([...current]);
      } else if (msg.action === "followUp") {
        if (ctx.isIdle() || typeof msg.text !== "string" || !msg.text.trim() || msg.text.length > 8000) throw Error("No running turn");
        pi.sendUserMessage(msg.text, { deliverAs: "followUp" });
      } else if (msg.action !== "status") throw Error("Unknown action");
      return { sessionId, idle: ctx.isIdle(), tools, selected: pi.getActiveTools().filter(t => tools.includes(t)) };
    }
    server = createServer(socket => {
      let data = "";
      socket.on("error", () => socket.destroy());
      socket.setTimeout(3000, () => socket.destroy());
      socket.setEncoding("utf8");
      socket.on("data", chunk => {
        if (data === null) return;
        data += chunk;
        if (data.length > 50000) return socket.destroy();
        if (!data.includes("\n")) return;
        const line = data;
        data = null;
        try { socket.end(JSON.stringify(handle(JSON.parse(line))) + "\n"); }
        catch (err) { socket.end(JSON.stringify({ error: err.message }) + "\n"); }
      });
    });
    server.on("error", err => console.error("Pi Rust chat:", err.message));
    server.listen(endpoint);
  });
}
