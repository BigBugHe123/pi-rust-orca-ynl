import { usePiTranslation, type PiMessageKey } from "./messages";
import { Icon, ScrollView } from "../orca/ui";
import { useEffect, useState, type ComponentType } from "react";
import { Pressable, View } from "react-native";
import { overviewRpc, runsListRpc } from "../shared/contracts";
import { isActive } from "../shared/runs";
import { ContextTab } from "./context";
import { ExtensionsTab } from "./extensions";
import { lastCwd, rememberCwd, type ManagerTab } from "./host";
import { McpTab } from "./mcp";
import { OverviewTab } from "./overview";
import { ModelSettings } from "./models";
import { PluginsTab } from "./plugins";
import { useRpcQuery } from "./queries";
import { RunView } from "./run-view";
import { RunsList } from "./runs";
import { SessionsTab, type SessionButton } from "./sessions";
import { SessionDefaultsSettings } from "./settings";
import { SkillsTab } from "./skills";
import { Badge, BrandMark, FitWidth, Row, Stack, TabBar, Txt, UiProvider, shortPath, useUi } from "./ui";
import { WorkflowsTab } from "./workflows";
import { kindIcon, useWorkspaceIndex, WorkspacePickerModal } from "./workspaces";

const TABS: readonly { id: ManagerTab; labelKey: PiMessageKey; icon: string }[] = [
  { id: "overview", labelKey: "overview", icon: "LayoutDashboard" },
  { id: "models", labelKey: "modelSettings", icon: "Sparkles" },
  { id: "defaults", labelKey: "piSessionDefaults", icon: "SlidersHorizontal" },
  { id: "extensions", labelKey: "extensions", icon: "Puzzle" },
  { id: "mcp", labelKey: "mcp", icon: "Plug" },
  { id: "plugins", labelKey: "claudePlugins", icon: "Store" },
  { id: "skills", labelKey: "skills", icon: "Sparkles" },
  { id: "context", labelKey: "context", icon: "ScrollText" },
  { id: "workflows", labelKey: "workflows", icon: "Workflow" },
  { id: "runs", labelKey: "runs", icon: "Activity" },
  { id: "sessions", labelKey: "sessions", icon: "History" },
];

function isTab(value: string | undefined): value is ManagerTab {
  return TABS.some((tab) => tab.id === value);
}

/** Counts of active runs and runs that wait for approval, for badges. */
export function useRunCounts(cwd?: string): { active: number; approvals: number } {
  const runs = useRpcQuery(runsListRpc, { cwd, limit: 100 }, { refetchInterval: 4000 });
  const live = (runs.data?.runs ?? []).filter((run) => isActive(run.status) && !run.stale);
  return { active: live.length, approvals: live.filter((run) => run.approval).length };
}

function runsBadge(counts: { active: number; approvals: number }) {
  return counts.approvals ? { badge: counts.approvals, badgeTone: "warning" as const } : counts.active ? { badge: counts.active, badgeTone: "accent" as const } : {};
}

type ManagerExtras = { Activity?: SessionButton; SettingsButton?: ComponentType<{ cwd: string; openDefaults: () => void }> };

export function ManagerScreen({ theme, layout, params, SettingsButton, Activity }: { theme: import("./ui").PluginTheme; layout: { compact: boolean }; params: Record<string, string> } & ManagerExtras) {
  return (
    <UiProvider theme={theme} compact={layout.compact}>
      <FitWidth style={{ flex: 1 }}>
        <Manager params={params} SettingsButton={SettingsButton} Activity={Activity} />
      </FitWidth>
    </UiProvider>
  );
}

function WorkspaceSwitcher({ cwd, onPress }: { cwd: string; onPress: () => void }) {
  const { t } = usePiTranslation();
  const { theme, compact } = useUi();
  const { workspace, project } = useWorkspaceIndex().find(cwd);
  const title = !cwd ? t("noProject") : workspace ? workspace.projectName : (project?.name ?? shortPath(cwd));
  const detail = !cwd ? t("globalSettingsAndWorkflows") : workspace ? workspace.label : cwd;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("workspaceSwitcherLabel", { title, detail })}
      onPress={onPress}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 7,
        paddingHorizontal: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: hovered ? theme.colors.surface2 : theme.colors.surface1,
        maxWidth: compact ? undefined : 380,
        alignSelf: compact ? "stretch" : "auto",
      })}
    >
      <Icon name={cwd ? kindIcon(workspace?.kind ?? null) : "Globe"} size={16} color={theme.colors.foregroundMuted} />
      <Stack gap={0} style={{ flexShrink: 1, flexGrow: compact ? 1 : 0 }}>
        <Row gap={6}>
          <Txt size="sm" weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
            {title}
          </Txt>
          {workspace?.kind === "worktree" ? <Badge label={t("worktree")} /> : workspace?.isMain ? <Badge label="main" /> : null}
        </Row>
        <Txt size="xs" tone="muted" numberOfLines={1} mono={!workspace && Boolean(cwd)}>
          {detail}
        </Txt>
      </Stack>
      <Icon name="ChevronsUpDown" size={14} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}

type EditorRequest = { edit: { name: string; scope: "global" | "project" } | null; newScope: "global" | "project" | null };

/** The editor the screen params ask for: `edit` opens a workflow, `new` a new one. */
function editorRequest(params: Record<string, string>): EditorRequest | null {
  const scope = params.scope === "project" ? ("project" as const) : ("global" as const);
  if (params.edit) return { edit: { name: params.edit, scope }, newScope: null };
  return params.new ? { edit: null, newScope: scope } : null;
}

function Manager({ params, SettingsButton, Activity }: { params: Record<string, string> } & ManagerExtras) {
  const { t } = usePiTranslation();
  const { theme, compact } = useUi();
  const [tab, setTab] = useState<ManagerTab>(isTab(params.tab) ? params.tab : params.run ? "runs" : "overview");
  const [cwd, setCwdState] = useState(params.cwd ?? lastCwd());
  const [run, setRun] = useState<string | null>(params.run ?? null);
  const [picking, setPicking] = useState(false);
  // Opened once: switching tabs drops it, so coming back shows the list.
  const [opening, setOpening] = useState<EditorRequest | null>(() => editorRequest(params));
  const setCwd = (dir: string) => {
    setCwdState(dir);
    rememberCwd(dir);
  };
  useEffect(() => {
    if (isTab(params.tab)) setTab(params.tab);
    if (params.run) {
      setRun(params.run);
      setTab("runs");
    }
    if (params.cwd) setCwd(params.cwd);
    const request = editorRequest(params);
    if (request) {
      setOpening(request);
      setTab("workflows");
    }
  }, [params.tab, params.run, params.cwd, params.edit, params.new, params.scope]);
  const overview = useRpcQuery(overviewRpc, { cwd: cwd || undefined }, { staleTime: 30_000 });
  const counts = useRunCounts();
  const openRun = (id: string) => {
    setRun(id);
    setTab("runs");
  };
  const tabs = TABS.map(({ id, icon, labelKey }) => ({ id, icon, label: t(labelKey), ...(id === "runs" ? runsBadge(counts) : {}) }));
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: compact ? 14 : 28, paddingTop: compact ? 14 : 24, paddingBottom: 48, gap: 20, maxWidth: 1180, width: "100%", alignSelf: "center" }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "center", justifyContent: "space-between", gap: 14 }}>
          <Row gap={12}>
            <BrandMark size={compact ? 26 : 30} />
            <Stack gap={0} style={SettingsButton ? { flex: 1 } : undefined}>
              <Row gap={8} wrap>
                <Txt size="xl" weight="700">
                  Pi Rust
                </Txt>
                {overview.data?.pi.version ? <Badge label={`v${overview.data.pi.version}`} /> : null}
              </Row>
              <Txt size="xs" tone="muted" numberOfLines={1}>
                {overview.data ? `pi · ${overview.data.agentDir}` : t("agentHarnessExtensionsAndWorkflows")}
              </Txt>
            </Stack>
            {SettingsButton && <SettingsButton cwd={cwd} openDefaults={() => setTab("defaults")} />}
          </Row>
          <WorkspaceSwitcher cwd={cwd} onPress={() => setPicking(true)} />
        </View>
        <TabBar
          tabs={tabs}
          value={tab}
          onChange={(next) => {
            setTab(next);
            setOpening(null);
            if (next !== "runs") setRun(null);
          }}
        />
        <Stack gap={16}>
          {tab === "overview" ? <OverviewTab cwd={cwd} onNavigate={setTab} /> : null}
          {tab === "models" ? <ModelSettings /> : null}
          {tab === "defaults" ? <SessionDefaultsSettings /> : null}
          {tab === "extensions" ? <ExtensionsTab cwd={cwd} onNavigate={setTab} /> : null}
          {tab === "mcp" ? <McpTab cwd={cwd} /> : null}
          {tab === "plugins" ? <PluginsTab cwd={cwd} /> : null}
          {tab === "skills" ? <SkillsTab cwd={cwd} onOpenPlugins={() => setTab("plugins")} /> : null}
          {tab === "context" ? <ContextTab cwd={cwd} /> : null}
          {tab === "workflows" ? <WorkflowsTab cwd={cwd} onOpenRun={openRun} initialEdit={opening?.edit ?? null} initialNew={opening?.newScope ?? null} /> : null}
          {tab === "runs" ? run ? <RunView id={run} onBack={() => setRun(null)} /> : <RunsList cwd={cwd || undefined} scopeToggle onOpen={setRun} /> : null}
          {tab === "sessions" ? <SessionsTab cwd={cwd} Activity={Activity} /> : null}
        </Stack>
      </ScrollView>
      <WorkspacePickerModal open={picking} value={cwd} allowNone title={t("chooseAWorkspace")} onChange={setCwd} onClose={() => setPicking(false)} />
    </View>
  );
}
