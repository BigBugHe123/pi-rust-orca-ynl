import type { ComponentType, ReactNode } from "react";
export { ScrollView, TextInput, FlatList } from "react-native";
type Props = { children?: ReactNode; [key: string]: unknown };
export const Icon: ComponentType<Props>;
export const Modal: ComponentType<Props & {open: boolean; onOpenChange(open: boolean): void}> & {Content: ComponentType<Props>};
export const StreamedText: ComponentType<Props>;
export const Markdown: ComponentType<Props>;
export const SettingsSection: ComponentType<Props>;
export const SettingsCard: ComponentType<Props>;
export const SettingsRow: ComponentType<Props>;
export const SettingsAction: ComponentType<Props & {onPress(): void}>;
export const SettingsSwitch: ComponentType<Props & {value: boolean; onValueChange(value: boolean): void}>;
export function SettingsToolGrid<T extends string>(props: {
  label: string; tools: readonly T[]; selected: ReadonlySet<T>; disabled: boolean;
  onToggle(tool: T, enabled: boolean): void;
}): ReactNode;
export function SettingsSelect<T extends string>(props: Props & {value: T; onValueChange(value: T): void}): ReactNode;
export function copyText(text: string): Promise<void>;
export function useToast(): {show(message: string): void; error(message: string): void};
