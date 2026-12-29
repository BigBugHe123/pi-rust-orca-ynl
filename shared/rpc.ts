import type { z } from "zod";

export interface PluginRpcContract<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  name: string;
  input: I;
  output: O;
}

export function defineRpc<I extends z.ZodType, O extends z.ZodType>(contract: PluginRpcContract<I, O>) {
  return contract;
}

export type RpcInput<T extends PluginRpcContract> = z.output<T["input"]>;
export type RpcOutput<T extends PluginRpcContract> = z.output<T["output"]>;
