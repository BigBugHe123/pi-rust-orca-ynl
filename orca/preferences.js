import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { pluginSettings } from "../shared/contracts";
import { readText, withPiConfigLock, writeAtomic } from "../server/fsutil";
import { agentDir, expandHome, piCommandPath, which, withPiProvider } from "../server/pi";
import { workflowsExtension } from "../server/runs";
import { withSettings } from "../server/settings";
import { projectTrusted, savedTrust } from "../server/trust";

const filePath = z.string().trim().max(4096).refine(value => !value.includes("\0"));
const preferences = z.object({
  directory: filePath.default(""),
  runnerPath: filePath.default(""),
  defaultBackground: z.boolean().default(true),
  notifyOnFinish: z.boolean().default(false),
}).strict();
const storageKey = "pi.preferences";
const trustFile = z.record(z.string(), z.boolean().nullable());

async function directory(value) {
  const expanded = expandHome(value);
  if (!path.isAbsolute(expanded) || !(await stat(expanded)).isDirectory()) {
    throw new Error("Expected an existing absolute directory or ~/ path.");
  }
  return realpath(expanded);
}

async function validate(input) {
  const next = preferences.parse(input);
  if (next.directory) next.directory = await directory(next.directory);
  if (next.runnerPath) {
    const file = expandHome(next.runnerPath);
    if (!path.isAbsolute(file) || !which(file)) throw new Error("Workflow runner is missing or not executable.");
    next.runnerPath = file;
  }
  return next;
}

async function trustEntries(file) {
  const text = await readText(file);
  return text === null ? {} : trustFile.parse(JSON.parse(text.replace(/^\uFEFF/, "")));
}

async function trustInfo(cwd) {
  const file = path.join(agentDir(), "trust.json");
  const entries = await trustEntries(file);
  const target = cwd ? await directory(cwd) : "";
  return {
    file, target,
    trusted: target ? projectTrusted(target) : null,
    decision: entries[target] ?? null,
    saved: target ? savedTrust(target) : null,
    entries: Object.entries(entries).filter(([, value]) => value !== null),
  };
}

const change = z.object({
  file: filePath, target: filePath.min(1), previous: z.boolean().nullable(), decision: z.boolean().nullable(),
}).strict();

async function changeTrust(input) {
  const { file, target, previous, decision } = change.parse(input);
  if (file !== path.join(agentDir(), "trust.json")) throw new Error("Pi directory changed. Reopen settings.");
  if (!path.isAbsolute(target) || (decision !== null && await directory(target) !== target)) {
    throw new Error("Workspace path changed. Reopen settings.");
  }
  await withPiConfigLock(file, async () => {
    const entries = await trustEntries(file);
    if ((entries[target] ?? null) !== previous) throw new Error("Trust changed. Reopen settings.");
    if (decision === null) delete entries[target];
    else entries[target] = decision;
    await writeAtomic(file, JSON.stringify(entries, null, 2) + "\n", 0o600);
  });
  return true;
}

export function registerPreferences(orca, providerFor) {
  const read = async () => preferences.parse((await orca.storage.get(storageKey)) ?? {});
  const run = (values, work) => {
    const provider = providerFor(values.directory);
    return withSettings(pluginSettings.schema.parse({
      runnerPath: values.runnerPath, defaultBackground: values.defaultBackground,
    }), () => withPiProvider(provider, () => work(provider)));
  };
  const scoped = async work => run(await read(), work);
  const describe = values => run(values, async () => ({
    values, directory: agentDir(), extensions: path.join(agentDir(), "extensions"),
    binary: piCommandPath(), runner: (await workflowsExtension()).runner?.command ?? null,
  }));
  orca.panels.handle("local.preferences", async () => describe(await read()));
  orca.panels.handle("local.preferences.save", async input => {
    const values = await validate(input);
    const result = await describe(values);
    await orca.storage.set(storageKey, values);
    return result;
  });
  orca.panels.handle("local.trust", input => scoped(() => trustInfo(filePath.parse(input))));
  orca.panels.handle("local.trust.change", input => scoped(() => changeTrust(input)));
  return scoped;
}
