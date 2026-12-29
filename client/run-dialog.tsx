import { usePiTranslation } from "./messages";
import { useSettings } from "../orca/client";
import { Icon } from "../orca/ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { modelsRpc, pluginSettings, runStartRpc, workflowGetRpc, type ScopeName } from "../shared/contracts";
import { ASK, askModels, DEFAULT_MODEL, parseWorkflow, workflowInputs, type Workflow } from "../shared/workflow";
import { useRpcMutation, useRpcQuery } from "./queries";
import { Badge, Button, Chips, ErrorBox, Field, Row, Spinner, Stack, Toggle, Txt, UiModal, errorMessage, shortPath, tint, useUi } from "./ui";
import { WorkspaceChip, WorkspaceNotices, WorkspacePicker } from "./workspaces";

const INHERIT = "__inherit";
const OTHER = "__other";

type Where = "here" | "other";

/** The default model, then the models the workflow names, then the first models pi lists. */
function suggestedModels(workflow: Workflow | null, listed: readonly string[]): string[] {
  const out: string[] = [];
  const add = (model: string | undefined) => {
    if (model && model !== ASK && !out.includes(model)) out.push(model);
  };
  add(DEFAULT_MODEL);
  add(workflow?.agent?.model);
  for (const step of workflow?.steps ?? []) add(step.agent?.model);
  for (const model of listed) {
    if (out.length >= 5) break;
    add(model);
  }
  return out.slice(0, 5);
}

function ModelChoice({ label, value, onChange, suggestions, models }: { label: string; value: string; onChange: (value: string) => void; suggestions: readonly string[]; models: readonly string[] }) {
  const { t } = usePiTranslation();
  const chip = !value ? INHERIT : suggestions.includes(value) ? value : OTHER;
  const needle = value.trim().toLowerCase();
  const matches = chip === OTHER && needle ? models.filter((model) => model !== value && model.toLowerCase().includes(needle)).slice(0, 6) : [];
  return (
    <Stack gap={8}>
      <Chips
        label={label}
        options={[{ label: t("inherit2"), value: INHERIT }, ...suggestions.map((model) => ({ label: model, value: model })), { label: t("other"), value: OTHER }]}
        value={chip}
        onChange={(next: string) => {
          if (next === INHERIT) onChange("");
          else if (next === OTHER) onChange(chip === OTHER ? value : " ");
          else onChange(next);
        }}
      />
      {chip === OTHER ? (
        <Field value={value.trimStart()} onChangeText={onChange} placeholder="provider/model-id" mono hint={t("emptyInheritsTheWorkflowDefaultOrThe")} />
      ) : null}
      {matches.length ? (
        <Row gap={4} wrap>
          {matches.map((model) => (
            <Button key={model} small variant="ghost" label={model} onPress={() => onChange(model)} />
          ))}
        </Row>
      ) : null}
    </Stack>
  );
}

/** A labeled block of the dialog: a small heading, then its controls. */
function Block({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Stack gap={10}>
      <Stack gap={2}>
        <Txt size="sm" weight="600">
          {title}
        </Txt>
        {hint ? (
          <Txt size="xs" tone="muted">
            {hint}
          </Txt>
        ) : null}
      </Stack>
      {children}
    </Stack>
  );
}

/** A radio-like card: icon, title, subtitle, and the controls it reveals when chosen. */
function OptionCard({ icon, title, subtitle, selected, onPress, children }: { icon: string; title: string; subtitle?: ReactNode; selected: boolean; onPress: () => void; children?: ReactNode }) {
  const { theme } = useUi();
  return (
    <View
      style={{
        borderWidth: 1,
        borderRadius: 10,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: selected ? tint(theme.colors.accent, 0.08) : theme.colors.surface1,
        overflow: "hidden",
      }}
    >
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={title}
        onPress={onPress}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          padding: 12,
          backgroundColor: !selected && hovered ? theme.colors.surface2 : "transparent",
        })}
      >
        <View
          style={{
            width: 30,
            height: 30,
            borderRadius: 8,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: selected ? tint(theme.colors.accent, 0.35) : theme.colors.surface2,
          }}
        >
          <Icon name={icon} size={15} color={selected ? theme.colors.foreground : theme.colors.foregroundMuted} />
        </View>
        <Stack gap={2} style={{ flex: 1 }}>
          <Txt size="sm" weight="600">
            {title}
          </Txt>
          {typeof subtitle === "string" ? (
            <Txt size="xs" tone="muted" numberOfLines={1}>
              {subtitle}
            </Txt>
          ) : (
            subtitle
          )}
        </Stack>
        <View
          style={{
            width: 16,
            height: 16,
            borderRadius: 8,
            borderWidth: selected ? 5 : 1.5,
            borderColor: selected ? theme.colors.accent : theme.colors.foregroundMuted,
          }}
        />
      </Pressable>
      {selected && children ? <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 10 }}>{children}</View> : null}
    </View>
  );
}

export function RunDialog({
  open,
  onClose,
  workflow: target,
  cwd,
  definitionCwd,
  onStarted,
}: {
  open: boolean;
  onClose: () => void;
  workflow: { name: string; source: ScopeName } | null;
  cwd?: string;
  /** Where the saved project workflow lives, when that is not `cwd` (a worktree running its main checkout's workflow). */
  definitionCwd?: string;
  onStarted?: (runId: string) => void;
}) {
  const { t } = usePiTranslation();
  const { theme, compact } = useUi();
  const visible = open && target !== null;
  const sourceDir = definitionCwd ?? cwd;
  const definition = useRpcQuery(
    workflowGetRpc,
    { name: target?.name ?? "", source: target?.source, cwd: sourceDir },
    { enabled: visible },
  );
  const modelList = useRpcQuery(modelsRpc, {}, { enabled: visible, staleTime: 300_000 });
  const settings = useSettings(pluginSettings);

  const parsed = useMemo(() => (definition.data ? parseWorkflow(definition.data.workflow) : null), [definition.data]);
  const workflow = parsed?.ok ? parsed.workflow : null;
  const inputs = useMemo(() => (workflow ? workflowInputs(workflow) : []), [workflow]);
  const asks = useMemo(() => (workflow ? askModels(workflow) : []), [workflow]);
  const listed = useMemo(() => (modelList.data?.models ?? []).map((model) => `${model.provider}/${model.id}`), [modelList.data]);
  const suggestions = useMemo(() => suggestedModels(workflow, listed), [workflow, listed]);

  const [where, setWhere] = useState<Where>(cwd ? "here" : "other");
  const [otherDir, setOtherDir] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [background, setBackground] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [error, setError] = useState<{ title: string; cause: unknown } | null>(null);

  // A fresh form each time the dialog opens for a workflow.
  useEffect(() => {
    if (!visible) return;
    setWhere(cwd ? "here" : "other");
    setOtherDir("");
    setValues({});
    setModels({});
    setBackground(null);
    setPhase(null);
    setError(null);
  }, [visible, target?.name, target?.source, cwd]);

  const defaultBackground = settings.status === "ready" ? settings.values.defaultBackground : true;
  const runInBackground = background ?? (Boolean(workflow?.background) || defaultBackground);
  const runDir = where === "here" ? (cwd ?? "") : otherDir;

  const start = useRpcMutation(runStartRpc, { invalidates: ["runs.list"], success: (result) => `Started ${result.id}`, toastErrors: false });

  const missing = inputs.filter((name) => !(values[name] ?? "").trim());
  const placeReady = runDir.trim().length > 0;
  const busy = phase !== null;
  const ready = Boolean(workflow) && placeReady && missing.length === 0 && !busy;

  async function submit() {
    if (!target || !workflow || !ready) return;
    setError(null);
    const chosen: Record<string, string | null> = {};
    for (const ask of asks) {
      const value = (models[String(ask.target)] ?? "").trim();
      chosen[String(ask.target)] = value.length ? value : null;
    }
    const trimmed: Record<string, string> = {};
    for (const name of inputs) trimmed[name] = (values[name] ?? "").trim();
    const failure = "The run did not start";
    try {
      const dir = runDir.trim();
      setPhase("Starting run…");
      const result = await start.mutateAsync({
        name: target.name,
        source: target.source,
        definitionCwd: sourceDir,
        cwd: dir,
        inputs: trimmed,
        models: chosen,
        background: runInBackground,
        origin: "user",
      });
      setPhase(null);
      onStarted?.(result.id);
      onClose();
    } catch (cause) {
      setPhase(null);
      setError({ title: failure, cause });
    }
  }

  const twoColumns = !compact && inputs.length + asks.length > 0;

  return (
    <UiModal
      title={target ? `Run ${target.name}` : t("runWorkflow")}
      open={visible}
      onClose={() => {
        if (!busy) onClose();
      }}
      contentContainerStyle={{ gap: 22 }}
    >
      {definition.isLoading ? <Spinner label={t("readingTheWorkflow")} /> : null}
      {definition.error ? <ErrorBox title={t("cannotReadTheWorkflow")} error={definition.error} /> : null}
      {parsed && !parsed.ok ? <ErrorBox title={t("theWorkflowIsNotValid")} error={parsed.error} /> : null}
      {workflow ? (
        <>
          <Stack gap={8}>
            <Row gap={6} wrap>
              <Badge label={target?.source === "project" ? t("project") : t("global2")} icon={target?.source === "project" ? "FolderGit2" : "Globe"} />
              <Badge label={workflow.mode ?? t("fixed2")} tone={workflow.mode === "dynamic" ? "accent" : "muted"} />
              <Badge label={`${workflow.steps.length} step${workflow.steps.length === 1 ? "" : "s"}`} icon="ListOrdered" />
              {workflow.context && workflow.context !== "handoff" ? <Badge label={t("workflowContext", { context: workflow.context })} /> : null}
            </Row>
            {workflow.description ? (
              <Txt size="sm" tone="muted" numberOfLines={3}>
                {workflow.description}
              </Txt>
            ) : null}
          </Stack>

          <Block title={t("where")} hint={t("stepAgentsWorkInThisDirectoryAnd")}>
            {cwd ? (
              <OptionCard icon="MapPin" title={t("thisWorkspace")} subtitle={<WorkspaceChip dir={cwd} open={false} />} selected={where === "here"} onPress={() => setWhere("here")} />
            ) : null}
            <OptionCard
              icon="FolderSearch"
              title={t("anotherWorkspace")}
              subtitle={where === "other" && otherDir ? <WorkspaceChip dir={otherDir} open={false} /> : t("pickAWorkspaceOrADirectory")}
              selected={where === "other"}
              onPress={() => setWhere("other")}
            >
              <WorkspacePicker value={otherDir} onChange={setOtherDir} maxHeight={260} />
            </OptionCard>
            {runDir ? <WorkspaceNotices cwd={runDir} what="project skills, settings, and extensions" /> : null}
          </Block>

          <View style={{ flexDirection: twoColumns ? "row" : "column", gap: 22, alignItems: "flex-start" }}>
            {asks.length > 0 ? (
              <View style={{ flex: twoColumns ? 1 : undefined, alignSelf: "stretch" }}>
                <Block title={t("models")} hint={t("theWorkflowAsksForTheseWhenIt")}>
                  {asks.map((ask) => (
                    <ModelChoice
                      key={ask.target}
                      label={ask.label}
                      value={models[String(ask.target)] ?? ""}
                      onChange={(value) => setModels((current) => ({ ...current, [String(ask.target)]: value }))}
                      suggestions={suggestions}
                      models={listed}
                    />
                  ))}
                </Block>
              </View>
            ) : null}
            {inputs.length > 0 ? (
              <View style={{ flex: twoColumns ? 1 : undefined, alignSelf: "stretch" }}>
                <Block title={t("inputs")} hint={t("valuesForThePlaceholdersOfThePrompts", { placeholders: "{{placeholders}}" })}>
                  {inputs.map((name) => (
                    <Field
                      key={name}
                      label={name === "goal" ? t("goalWhatMustTheWorkflowReach") : name}
                      value={values[name] ?? ""}
                      onChangeText={(text) => setValues((current) => ({ ...current, [name]: text }))}
                      placeholder={`{{${name}}}`}
                      multiline
                      minHeight={64}
                    />
                  ))}
                </Block>
              </View>
            ) : null}
          </View>

          <Block title={t("options")}>
            <Toggle
              label={t("runInTheBackground")}
              hint={t("backgroundRunsKeepGoingWhenThePlugin2")}
              value={runInBackground}
              onChange={setBackground}
            />
          </Block>

          {error ? <ErrorBox title={error.title} error={errorMessage(error.cause)} /> : null}

          <View style={{ borderTopWidth: 1, borderColor: theme.colors.border, paddingTop: 14, flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "center", gap: 10 }}>
            <View style={{ flex: compact ? undefined : 1 }}>
              {phase ? (
                <Row gap={6}>
                  <Icon name="LoaderCircle" size={14} color={theme.colors.foregroundMuted} />
                  <Txt size="sm" tone="muted">
                    {phase}
                  </Txt>
                </Row>
              ) : missing.length ? (
                <Txt size="xs" tone="muted">
                  {t("missingArguments", { arguments: missing.join(", ") })}
                </Txt>
              ) : !placeReady ? (
                <Txt size="xs" tone="muted">
                  {t("chooseWhereToRun")}
                </Txt>
              ) : (
                <Txt size="xs" tone="muted" numberOfLines={1}>
                  {`Runs in ${shortPath(runDir)}`}
                </Txt>
              )}
            </View>
            <Row gap={8} justify="flex-end">
              <Button label={t("cancel")} variant="ghost" disabled={busy} onPress={onClose} />
              <Button label={t("run")} icon="Play" variant="primary" busy={busy} disabled={!ready} onPress={() => void submit()} />
            </Row>
          </View>
        </>
      ) : null}
    </UiModal>
  );
}
