import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePiTranslation } from "../client/messages";
import { PiExecutableSetting } from "../client/settings";
import { Button, Card, ErrorBox, Field, Notice, Row, Spinner, Stack, Toggle, Txt, UiModal } from "../client/ui";
import { runsListRpc } from "../shared/contracts";
import { isActive } from "../shared/runs";
import { useRpcQuery } from "../client/queries";
import { preferencesKey, usePreferences } from "./client";
import { notify } from "./ui.jsx";

function useLabels() {
  const { locale, t } = usePiTranslation();
  return { t, text: (zh, en) => locale.startsWith("zh") ? zh : en };
}

function RunNotifications() {
  const { text } = useLabels();
  const { data } = useRpcQuery(runsListRpc, { limit: 100 });
  const seen = useRef(Date.now());
  useEffect(() => {
    if (!data) return;
    const finished = data.runs.filter(run => run.ownedHere && !isActive(run.status) && run.endedMs > seen.current);
    if (!finished.length) return;
    seen.current = Math.max(...finished.map(run => run.endedMs));
    notify(finished.map(run => run.workflow + " · " + (run.status === "done" ? text("已完成", "Completed") : run.status)).join("\n"));
  }, [data]);
  return null;
}

export function SettingsButton({ cwd, openDefaults }) {
  const { t, text } = useLabels();
  const [open, setOpen] = useState(false);
  const prefs = usePreferences();
  return <>
    {prefs.data?.values.notifyOnFinish && <RunNotifications />}
    <Button small icon="Settings" label={t("settings")} variant="outline" onPress={() => setOpen(true)} />
    <UiModal title={text("插件设置", "Plugin settings")} open={open} onClose={() => setOpen(false)}
      contentContainerStyle={{ padding: 12, gap: 12 }}>
      {prefs.error ? <ErrorBox error={prefs.error} /> : !prefs.data ? <Spinner /> :
        <Options key={JSON.stringify(prefs.data.values)} data={prefs.data} cwd={cwd}
          openDefaults={() => { setOpen(false); openDefaults(); }} />}
    </UiModal>
  </>;
}

function Options({ data, cwd, openDefaults }) {
  const { text, t } = useLabels();
  const client = useQueryClient();
  const [values, setValues] = useState(data.values);
  const change = key => value => setValues(old => ({ ...old, [key]: value }));
  const save = useMutation({
    mutationFn: next => window.orca.plugin.request("local.preferences.save", next),
    onSuccess: async result => {
      const changedDir = data.directory !== result.directory;
      client.setQueryData(preferencesKey, result);
      if (changedDir) {
        await client.resetQueries({ predicate: q => q.queryKey[0] !== preferencesKey[0] });
      } else {
        await client.invalidateQueries({ queryKey: ["pi.overview"] });
      }
      notify(t("saved"));
    },
  });
  const dirty = JSON.stringify(values) !== JSON.stringify(data.values);
  const automatic = text("留空自动检测", "Leave blank for automatic detection");
  return <>
    <Card>
      <PiExecutableSetting />
      {data.binary && <Txt mono selectable size="xs" tone="muted">{data.binary}</Txt>}
      <Button small icon="SlidersHorizontal" label={t("piSessionDefaults")} onPress={openDefaults} />
    </Card>
    <Card>
      <Stack gap={14}>
        <Txt weight="700">{text("目录和工作流", "Directories and workflows")}</Txt>
        <Field mono label={text("Pi 配置目录", "Pi agent directory")} placeholder={automatic}
          hint={text("使用已有目录。切换前请保存未完成的编辑。", "Use an existing directory. Save any edits before switching.")}
          value={values.directory} onChangeText={change("directory")} />
        <Txt size="xs" tone="muted" selectable>{text("当前扩展目录", "Active extensions directory")} · {data.extensions}</Txt>
        <Field mono label={t("workflowRunner")} placeholder={automatic}
          hint="pi-ext-workflows / pi-rust-ext" value={values.runnerPath} onChangeText={change("runnerPath")} />
        <Txt size="xs" tone={data.runner ? "muted" : "warning"} selectable>
          {text("当前程序", "Active runner")} · {data.runner || text("未检测到", "Not found")}
        </Txt>
        <Toggle label={t("runInTheBackgroundByDefault")} value={values.defaultBackground}
          onChange={change("defaultBackground")} hint={t("backgroundRunsKeepGoingWhenThePlugin2")} />
        <Toggle label={text("工作流结束时提示", "Notify when workflows finish")} value={values.notifyOnFinish}
          onChange={change("notifyOnFinish")} hint={text("面板打开时提示本插件启动的任务。", "For this plugin’s runs while the panel is open.")} />
        {save.error && <ErrorBox error={save.error} />}
        <Row justify="flex-end" wrap>
          <Button small label={text("恢复默认值", "Restore defaults")} disabled={save.isPending}
            onPress={() => setValues({ directory: "", runnerPath: "", defaultBackground: true, notifyOnFinish: false })} />
          <Button small variant="primary" label={text("保存偏好", "Save preferences")} busy={save.isPending}
            disabled={!dirty} onPress={() => save.mutate(values)} />
        </Row>
      </Stack>
    </Card>
    {values.directory === data.values.directory && <Trust key={cwd} cwd={cwd} />}
  </>;
}

function Trust({ cwd }) {
  const { t, text } = useLabels();
  const client = useQueryClient();
  const [pending, setPending] = useState(null);
  const info = useQuery({ queryKey: ["local.trust", cwd], queryFn: () => window.orca.plugin.request("local.trust", cwd) });
  const save = useMutation({
    mutationFn: input => window.orca.plugin.request("local.trust.change", input),
    onSuccess: async () => {
      setPending(null);
      await client.invalidateQueries();
      notify(t("saved"));
    },
  });
  if (info.error) return <ErrorBox error={info.error} />;
  if (!info.data) return <Spinner />;
  const { file, target, trusted, decision, saved, entries } = info.data;
  const label = value => value === null ? text("移除记录", "Remove decision") : value ? text("信任", "Trust") : text("不信任", "Do not trust");
  const ask = (target, previous, decision) => {
    save.reset();
    setPending({ file, target, previous, decision });
  };
  return <Card>
    <Stack gap={12}>
      <Txt weight="700">{text("目录信任", "Directory trust")}</Txt>
      {target ? <>
        <Txt mono selectable size="sm">{target}</Txt>
        <Txt tone={trusted ? "success" : "muted"} size="sm">
          {trusted ? text("允许加载项目资源", "Project resources allowed") : text("项目资源受限", "Project resources restricted")}
          {" · "}{decision !== null ? label(decision) : saved === null ? text("默认规则", "Default policy") : text("继承上级", "Inherited")}
        </Txt>
      </> : <Txt size="sm">{text("在顶部选择工作区后，可设置目录信任。", "Select a workspace to manage its trust.")}</Txt>}
      {pending ? <Notice title={label(pending.decision)}>
        <Stack>
          <Txt mono selectable size="sm">{pending.target}</Txt>
          <Txt size="sm">{pending.decision === null
            ? text("删除这条决定后将按上级目录和默认规则判断。", "Removing this decision restores inherited and default rules.")
            : text("此决定也影响子目录。信任后 Pi 可加载项目扩展、技能和配置。", "Applies to descendants too. Trust allows Pi to load project extensions, skills and settings.")}</Txt>
          <Row wrap>
            <Button small label={t("cancel")} disabled={save.isPending} onPress={() => setPending(null)} />
            <Button small variant="primary" label={text("确认更改", "Confirm change")} busy={save.isPending} onPress={() => save.mutate(pending)} />
          </Row>
          {save.error && <ErrorBox error={save.error} />}
        </Stack>
      </Notice> : <>
        {target && <Row wrap>
          {[true, false].map(value => <Button small key={String(value)} label={label(value)}
            disabled={decision === value} onPress={() => ask(target, decision, value)} />)}
        </Row>}
        {entries.length > 0 && <Txt size="sm" tone="muted">{text("已保存的决定", "Saved decisions")}</Txt>}
        {entries.map(([dir, value]) => <Stack key={dir}>
          <Txt mono selectable size="xs">{dir}</Txt>
          <Row justify="space-between">
            <Txt size="xs">{label(value)}</Txt>
            <Button small variant="outline" label={label(null)} onPress={() => ask(dir, value, null)} />
          </Row>
        </Stack>)}
      </>}
    </Stack>
  </Card>;
}
