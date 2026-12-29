import { defineTranslations, useTranslation } from "../orca/client";
import en from "./locales/en.json";
import zhCN from "./locales/zh-CN.json";

export const messages = defineTranslations({ resources: { en, "zh-CN": zhCN } });

export function usePiTranslation() {
  return useTranslation(messages);
}

export type PiMessageKey = keyof typeof en;
export type PiTranslate = ReturnType<typeof usePiTranslation>["t"];
