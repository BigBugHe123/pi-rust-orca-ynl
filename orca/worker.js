import path from "node:path";
import { homedir } from "node:os";
import { registerHandlers } from "../server/handlers";
import { agentDir } from "../server/pi";
import { startWatcher } from "../server/runs";
import { registerChats } from "./chats.js";
import { registerPreferences } from "./preferences";
import { stopCommandSessions } from "../server/extensions";
import { stopLogins } from "../server/mcp";
import { stopProviderLogins } from "../server/provider-login";

const watchers = new Map();

async function workspaces(host) {
  const { workspaces } = await host.call("workspace.list", {});
  return workspaces.filter(w => (w.hostId === "local" || w.hostId === null) && path.isAbsolute(w.path))
    .map(w => ({
      id: w.id, projectId: w.projectId || w.id, projectDisplayName: w.project || w.name,
      projectRootPath: w.path, workspaceDirectory: w.path, name: w.name,
      workspaceKind: w.kind === "folder" ? "directory" : "worktree",
      gitRuntime: { currentBranch: w.branch },
    }));
}

export default function activate(orca) {
  const scoped = registerPreferences(orca, directory => ({
    config: {
      async get() {
        const command = await orca.storage.get("pi.command");
        const PATH = [process.env.PATH, path.join(homedir(), ".cargo/bin"), "/opt/homebrew/bin", "/usr/local/bin"]
          .filter(Boolean).join(path.delimiter);
        return { config: { envOverrides: { PATH, ...(directory && { PI_CODING_AGENT_DIR: directory }) }, providers: { pi: command ? { command: [command] } : {} } } };
      },
      async patch({ providers }) {
        await orca.storage.set("pi.command", providers.pi.command[0]);
      },
    },
  }));
  orca.panels.handle("local.workspaces", () => workspaces(orca.host));
  orca.panels.handle("local.current", async () => {
    const context = await orca.host.call("workspace.readContext", {});
    if (!context?.workspaceId) return "";
    return (await workspaces(orca.host)).find(w => w.id === context.workspaceId)?.workspaceDirectory ?? "";
  });

  registerChats(orca, scoped);
  registerHandlers({
    handle(contract, handler) {
      orca.panels.handle(contract.name, async input => {
        const parsed = contract.input.parse(input);
        const result = await scoped(async provider => {
          const output = await handler(parsed, provider);
          if (contract.name === "runs.start" || (contract.name === "runs.control" && ["resume", "foreground"].includes(parsed.action))) {
            if (!watchers.has(agentDir())) watchers.set(agentDir(), startWatcher());
          }
          return output;
        });
        // Drop optional undefined fields before crossing Orca's JSON bridge.
        return JSON.parse(JSON.stringify(contract.output.parse(result)));
      });
    },
  });
}

export async function deactivate() {
  stopCommandSessions();
  stopLogins();
  stopProviderLogins();
  await Promise.all([...watchers.values()].map(stop => stop()));
  watchers.clear();
}
