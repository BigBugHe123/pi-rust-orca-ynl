import { usePiTranslation } from "./messages";
import { useQueryClient } from "@tanstack/react-query";
import type { RpcOutput } from "../shared/rpc";
import {
  FlatList,
  Icon,
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "../orca/ui";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { defaultToolsReadRpc, defaultToolsWriteRpc, modelsRpc, piExecutableReadRpc, piExecutableWriteRpc, type PiBasicTool } from "../shared/contracts";
import { THINKING_LEVELS } from "../shared/workflow";
import { useRpcMutation, useRpcQuery } from "./queries";
import { Button, ErrorBox, Field, Row, Spinner, Txt, UiModal, useUi } from "./ui";

function PathSetting({
  label, hint, placeholder, value, pending, error, onSave,
}: {
  label: string;
  hint: string;
  placeholder: string;
  value: string;
  pending: boolean;
  error?: string | null;
  onSave: (path: string) => void;
}) {
  const { t } = usePiTranslation();
  const [draft, setDraft] = useState(value);
  return (
    <SettingsRow label={label} hint={hint} error={error}>
      <Row gap={8} wrap>
        <Field value={draft} onChangeText={setDraft} placeholder={placeholder} accessibilityLabel={label} />
        <Button label={t("save")} accessibilityLabel={`${t("save")} · ${label}`} variant="outline"
          busy={pending} disabled={pending || draft === value} onPress={() => onSave(draft)} />
      </Row>
    </SettingsRow>
  );
}

export function PiExecutableSetting() {
  const { t } = usePiTranslation();
  const queries = useQueryClient();
  const current = useRpcQuery(piExecutableReadRpc, {});
  const save = useRpcMutation(piExecutableWriteRpc, {
    invalidates: ["local.preferences", "pi.overview", "pi.doctor", modelsRpc.name, defaultToolsReadRpc.name, "pi.auth.check"],
    onSuccess: ({ command }) => queries.setQueryData([piExecutableReadRpc.name, {}], { command }),
  });
  if (current.error) return <ErrorBox error={current.error} />;
  if (!current.data) return <Spinner />;
  const { command } = current.data;
  return (
    <PathSetting
      key={command}
      label={t("piBinary")}
      hint={t("piExecutableHostHint")}
      placeholder="pi"
      value={command}
      pending={save.isPending}
      error={save.error?.message}
      onSave={(command) => save.mutate({ command })}
    />
  );
}

export function SessionDefaultsSettings() {
  const { t } = usePiTranslation();
  const query = useRpcQuery(defaultToolsReadRpc, {});
  return (
    <SettingsSection title={t("piSessionDefaults")} testID="pi-default-tools-settings">
      <SettingsCard><PiExecutableSetting /></SettingsCard>
      <SettingsCard>
        {query.isError ? (
          <SettingsAction
            label={t("piSessionDefaults")}
            error={query.error.message}
            actionLabel={t("retryDefaultTools")}
            onPress={() => void query.refetch()}
          />
        ) : query.data ? (
          <DefaultToolsFields
            key={JSON.stringify(query.data)}
            defaults={query.data}
            refreshing={query.isFetching}
          />
        ) : (
          <SettingsRow label={t("loading")} />
        )}
      </SettingsCard>
    </SettingsSection>
  );
}

type DefaultModel = RpcOutput<typeof defaultToolsReadRpc>["model"];

function DefaultModelSetting({
  value,
  onChange,
  disabled,
}: {
  value: DefaultModel;
  onChange: (model: DefaultModel) => void;
  disabled: boolean;
}) {
  const { t } = usePiTranslation();
  const { theme } = useUi();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const models = useRpcQuery(modelsRpc, {}, { staleTime: 5 * 60_000, enabled: open });
  const title = t("defaultModel");
  const automatic = t("piChooseDefaultModelAutomatically");
  const choices = new Map<string, { label: string; model: DefaultModel }>([
    ["automatic", { label: automatic, model: null }],
  ]);
  for (const model of [value, ...(models.data?.models ?? [])]) {
    if (!model) continue;
    const { provider, id } = model;
    const label = provider ? `${provider}/${id}` : id;
    choices.set(JSON.stringify([provider, id]), { label, model: { provider, id } });
  }
  const selectedKey = value ? JSON.stringify([value.provider, value.id]) : "automatic";
  const selectedLabel = choices.get(selectedKey)?.label ?? automatic;
  const query = filter.trim().toLowerCase();
  const options = [...choices].filter(([, { label }]) => label.toLowerCase().includes(query));
  const error = models.error?.message ?? models.data?.error;
  const close = () => {
    setOpen(false);
    setFilter("");
  };
  return (
    <>
      <SettingsRow label={title} testID="pi-session-default-model">
        <Button
          label={selectedLabel}
          accessibilityLabel={`${title} · ${selectedLabel}`}
          variant="outline"
          icon="ChevronsUpDown"
          disabled={disabled}
          onPress={() => setOpen(true)}
        />
      </SettingsRow>
      <UiModal title={title} open={open} onClose={close} scrollable={false}>
        {open ? <Field value={filter} onChangeText={setFilter} placeholder={t("searchModels")} autoFocus /> : null}
        {models.isLoading ? <Spinner /> : null}
        {error ? <ErrorBox error={error} /> : null}
        <FlatList
          data={options}
          keyExtractor={([key]) => key}
          style={{ flex: 1, minHeight: 0 }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={!models.isLoading && !error ? <Txt tone="muted">{t("noModelsMatch")}</Txt> : null}
          renderItem={({ item: [key, { label, model }] }) => {
            const checked = key === selectedKey;
            return (
              <Pressable
                accessibilityRole="radio"
                aria-checked={checked}
                onPress={() => {
                  onChange(model);
                  close();
                }}
                style={({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  padding: 10,
                  borderRadius: 8,
                  backgroundColor: checked || hovered || pressed ? theme.colors.surface2 : "transparent",
                })}
              >
                <Txt style={{ flex: 1 }}>{label}</Txt>
                {checked ? <Icon name="Check" size={16} color={theme.colors.accent} /> : null}
              </Pressable>
            );
          }}
        />
      </UiModal>
    </>
  );
}

function DefaultToolsFields({
  defaults,
  refreshing,
}: {
  defaults: RpcOutput<typeof defaultToolsReadRpc>;
  refreshing: boolean;
}) {
  const { t } = usePiTranslation();
  const [selected, setSelected] = useState<ReadonlySet<PiBasicTool>>(() => new Set(defaults.selected));
  const [model, setModel] = useState(defaults.model);
  const [thinking, setThinking] = useState(defaults.thinking);
  const save = useRpcMutation(defaultToolsWriteRpc, {
    invalidates: [defaultToolsReadRpc.name, "pi.settings.read", "pi.overview"],
    success: () => t("piSessionDefaultsSaved"),
  });

  const toolsChanged = selected.size !== defaults.selected.length || defaults.selected.some((tool) => !selected.has(tool));
  const modelChanged = model?.provider !== defaults.model?.provider || model?.id !== defaults.model?.id;
  const thinkingChanged = thinking !== defaults.thinking;
  const preferencesChanged = modelChanged || thinkingChanged;
  const dirty = !defaults.configured || toolsChanged || preferencesChanged;
  return (
    <>
      <SettingsRow label={t("piDefaultToolsFile")} hint={t("piDefaultToolsHint", { path: defaults.path })} />
      <DefaultModelSetting value={model} onChange={setModel} disabled={save.isPending} />
      <SettingsSelect<(typeof THINKING_LEVELS)[number] | "">
        label={t("piDefaultThinking")}
        value={thinking ?? ""}
        options={[{ label: t("unset"), value: "" }, ...THINKING_LEVELS.map((value) => ({ label: value, value }))]}
        onValueChange={(value) => setThinking(value || null)}
        disabled={save.isPending}
        testID="pi-session-default-thinking"
      />
      <SettingsRow label={t("piDefaultTools")} />
      {defaults.available.map((tool) => (
        <SettingsSwitch
          key={tool}
          testID={`pi-default-tool-${tool}`}
          label={tool}
          value={selected.has(tool)}
          disabled={save.isPending}
          onValueChange={(enabled) => setSelected((current) => {
            const next = new Set(current);
            if (enabled) next.add(tool);
            else next.delete(tool);
            return next;
          })}
        />
      ))}
      <View testID="pi-default-tools-save" style={{ padding: 16 }}>
        <Row justify="flex-end">
          {save.error ? <Txt tone="danger" style={{ flex: 1 }}>{save.error.message}</Txt> : null}
          <Button
            label={save.isPending ? t("saving") : t("save")}
            variant="outline"
            disabled={!dirty || save.isPending || refreshing}
            onPress={() => save.mutate({
              path: defaults.path,
              selected: toolsChanged || (!defaults.configured && !preferencesChanged)
                ? defaults.available.filter((tool) => selected.has(tool))
                : undefined,
              model: modelChanged ? model : undefined,
              thinking: thinkingChanged ? thinking : undefined,
            })}
          />
        </Row>
      </View>
    </>
  );
}
