import { AsyncLocalStorage } from "node:async_hooks";
import { pluginSettings, type PluginSettingsValues } from "../shared/contracts";

let settings = pluginSettings.schema.parse({});

const scoped = new AsyncLocalStorage<PluginSettingsValues>();

export function withSettings<T>(values: PluginSettingsValues, work: () => T): T {
  return scoped.run(values, work);
}

export function currentSettings(): PluginSettingsValues {
  return scoped.getStore() ?? settings;
}

export function applySettings(values: PluginSettingsValues): void {
  settings = values;
}
