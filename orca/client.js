import { useQuery } from "@tanstack/react-query";
const { orca } = window;

export function useRpc(contract) {
  return async input => {
    const result = await orca.plugin.request(contract.name, JSON.parse(JSON.stringify(contract.input.parse(input))), { timeoutMs: 120000 });
    return contract.output.parse(result);
  };
}

export const listWorkspaces = () => orca.plugin.request("local.workspaces");
export const preferencesKey = ["local.preferences"];
export function usePreferences() {
  return useQuery({
    queryKey: preferencesKey,
    queryFn: () => orca.plugin.request("local.preferences"),
    staleTime: 30000,
  });
}

export function useSettings(definition) {
  const { data, error } = usePreferences();
  if (!data) return error ? { status: "error", error: error.message } : { status: "loading" };
  return { status: "ready", values: definition.schema.parse(data.values) };
}

export async function openExternalUrl(url) {
  return orca.host.call("shell.openExternal", { url });
}

export function defineTranslations({ resources }) {
  const locale = (orca.locale || navigator.language).startsWith("zh") ? "zh-CN" : "en";
  const messages = resources[locale];
  const rules = new Intl.PluralRules(locale);
  function message(key, values = {}) {
    const suffix = typeof values.count === "number" ? "_" + rules.select(values.count) : "";
    const template = messages[key + suffix] ?? messages[key] ?? resources.en[key + suffix] ?? resources.en[key] ?? key;
    return template.replace(/{{\s*(\w+)\s*}}/g, (_, name) => String(values[name] ?? ""));
  }
  return { locale, message };
}
export const useTranslation = messages => ({ locale: messages.locale, t: messages.message });
