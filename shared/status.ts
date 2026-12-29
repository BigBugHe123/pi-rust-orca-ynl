// Live status of the pi work around an agent: background tasks, timers, goals, and workflow runs.
import { defineRpc } from "./rpc";
import { z } from "zod";
import { RunSummarySchema } from "./runs";

export const BG_STATUSES = ["running", "completed", "failed", "killed", "timed_out", "lost"] as const;
export type BgStatus = (typeof BG_STATUSES)[number];

export const BgTaskSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  command: z.string(),
  cwd: z.string(),
  status: z.enum(BG_STATUSES),
  exitCode: z.number().nullable(),
  error: z.string().nullable(),
  startedAt: z.number().nullable(),
  endedAt: z.number().nullable(),
  timeoutSeconds: z.number().nullable(),
  isAgent: z.boolean(),
  outputBytes: z.number(),
});
export type BgTask = z.infer<typeof BgTaskSchema>;

export const TimerSchema = z.object({
  id: z.string(),
  kind: z.enum(["heartbeat", "schedule"]),
  label: z.string(),
  detail: z.string(),
  nextAt: z.number().nullable(),
  count: z.number(),
  max: z.number().nullable(),
});
export type Timer = z.infer<typeof TimerSchema>;

export const GoalSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  tasksDone: z.number(),
  taskCount: z.number(),
  currentTask: z.string().nullable(),
  waitReason: z.string().nullable(),
  waitUntil: z.number().nullable(),
  activeSeconds: z.number().nullable(),
  tokensUsed: z.number().nullable(),
  updatedAt: z.number().nullable(),
});
export type Goal = z.infer<typeof GoalSchema>;

export const agentStatusRpc = defineRpc({
  name: "status.agent",
  input: z.object({ agentId: z.string().min(1) }),
  output: z.object({
    agent: z.object({ id: z.string(), provider: z.string(), cwd: z.string(), sessionId: z.string().nullable(), isPi: z.boolean() }),
    tasks: z.array(BgTaskSchema),
    timers: z.array(TimerSchema),
    goals: z.array(GoalSchema),
    runs: z.array(RunSummarySchema),
  }),
});

export const taskLogRpc = defineRpc({
  name: "status.task.log",
  input: z.object({ sessionId: z.string().min(1), taskId: z.string().min(1), maxBytes: z.number().int().positive().optional() }),
  output: z.object({ text: z.string(), bytes: z.number(), truncated: z.boolean() }),
});

export const taskStopRpc = defineRpc({
  name: "status.task.stop",
  input: z.object({ sessionId: z.string().min(1), taskId: z.string().min(1) }),
  output: z.object({ message: z.string() }),
});

export function isBad(status: BgStatus): boolean {
  return status === "failed" || status === "timed_out" || status === "lost";
}

export function bgLabel(status: BgStatus): string {
  return status === "timed_out" ? "timed out" : status === "killed" ? "stopped" : status;
}
