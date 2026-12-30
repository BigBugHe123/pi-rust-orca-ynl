import { createHash } from "node:crypto";
import { readDefaultTools } from "../server/default-tools";
import { readText, withPiConfigLock, writeAtomic } from "../server/fsutil";
import { createConnection } from "node:net";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { agentDir } from "../server/pi";
import { PI_BASIC_TOOL_NAMES } from "../shared/contracts";

const extensionPath = () => path.join(agentDir(), "extensions", "pi-orca-session.js");
const source = () => readFile(new URL("./pi-session.js", import.meta.url), "utf8");
export async function installed() {
  return await readFile(extensionPath(), "utf8").catch(() => null) === await source();
}
export async function install() {
  if (await installed()) return true;
  await mkdir(path.dirname(extensionPath()), { recursive: true });
  const previous = await readText(extensionPath());
  if (previous === null) await writeFile(extensionPath(), await source(), { flag: "wx", mode: 0o600 });
  else {
    // Only replace the exact previous bundled version, never a user's own extension.
    if (createHash("sha256").update(previous).digest("hex") !== "eb7afef58035d3714b8f536c03675bd3f100a71831134cd2edd56843a447c906") {
      throw Error("A different pi-orca-session.js already exists.");
    }
    await writeAtomic(extensionPath(), await source(), 0o600);
  }
  return true;
}

const tool = z.enum(PI_BASIC_TOOL_NAMES);
const status = z.object({ sessionId: z.string().min(1).max(128), idle: z.boolean(), tools: z.array(tool), selected: z.array(tool) });
function exchange(file, input) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(file);
    let reply = "";
    socket.on("connect", () => socket.write(JSON.stringify(input) + "\n"));
    socket.on("error", reject);
    socket.setTimeout(3000, () => socket.destroy(new Error("Pi session timed out")));
    socket.setEncoding("utf8");
    socket.on("data", chunk => {
      reply += chunk;
      if (reply.length > 4096) socket.destroy(new Error("Invalid Pi reply"));
    });
    socket.on("end", () => {
      try {
        const value = JSON.parse(reply);
        if (value.error) throw Error(value.error);
        resolve(status.parse(value));
      } catch (error) { reject(error); }
    });
  });
}

// Resolve exactly one live Pi process. Never replay a mutation on another socket.
export async function session(chat, change) {
  const dir = path.join(agentDir(), "ext", "orca-chat");
  const files = await readdir(dir).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const active = [];
  for (const name of files) {
    if (!name.startsWith(chat + ".") || !/^\d+\.sock$/.test(name.slice(chat.length + 1))) continue;
    const file = path.join(dir, name);
    try { active.push({ file, state: await exchange(file, { action: "status", chat }) }); }
    catch (error) {
      if (error.code !== "ECONNREFUSED" && error.code !== "ENOENT") throw error;
    }
  }
  if (active.length > 1) throw Error("Multiple Pi processes for this chat");
  if (!change) return active[0]?.state ?? null;
  if (!active.length || active[0].state.sessionId !== change.sessionId) throw Error("Pi session changed");
  return exchange(active[0].file, { ...change, chat });
}

// Store only explicit changes. Project defaults and extension tools stay under Pi's control.
const overrides = z.partialRecord(tool, z.boolean());
const toolFile = chat => path.join(agentDir(), "ext", "orca-chat", chat + ".json");
async function readOverrides(file) {
  return overrides.parse(JSON.parse(await readText(file) ?? "{}"));
}

async function pendingTools(chat) {
  const [{ available, selected }, changes] = await Promise.all([readDefaultTools({}), readOverrides(toolFile(chat))]);
  return {
    sessionId: null, tools: available,
    selected: available.filter(name => changes[name] ?? selected.includes(name)),
    pending: Object.keys(changes).length > 0,
  };
}

export async function chatTools(chat) {
  return await session(chat) ?? await pendingTools(chat);
}

export async function changeTool(change) {
  const { chat, name, enabled, sessionId } = change;
  const file = toolFile(chat);
  return withPiConfigLock(file, async () => {
    const state = await chatTools(chat);
    if (state.sessionId !== sessionId || !state.tools.includes(name) || state.idle === false) {
      throw Error("Pi session changed or is busy. Refresh the tool list.");
    }
    if (!sessionId && !await installed()) throw Error("Install the Pi session extension first.");
    const changes = await readOverrides(file);
    const live = sessionId ? await session(chat, { ...change, action: "tool" }) : null;
    if (live && live.selected.includes(name) !== enabled) throw Error("Pi did not accept this tool change.");
    await writeAtomic(file, JSON.stringify({ ...changes, [name]: enabled }) + "\n", 0o600);
    return live ?? pendingTools(chat);
  });
}
