import type { z } from "zod";
import type { PluginRpcContract } from "../shared/rpc";
import type { RawWorkspace } from "../client/workspaces";

export function useRpc<I extends z.ZodType, O extends z.ZodType>(contract: PluginRpcContract<I,O>): (input: z.input<I>) => Promise<z.output<O>>;
export function listWorkspaces(): Promise<RawWorkspace[]>;
export function useSettings<S extends z.ZodType>(definition: {schema: S}):
  {status: "loading"} | {status: "error"; error: string} | {status: "ready"; values: z.output<S>};
export function openExternalUrl(url: string): Promise<void>;
type Translate = (key: string, values?: Record<string, unknown>) => string;
type Messages = {locale: string; message: Translate};
export function defineTranslations(options: {resources: Record<string, Record<string,string>>}): Messages;
export function useTranslation(messages: Messages): {locale: string; t: Translate};
