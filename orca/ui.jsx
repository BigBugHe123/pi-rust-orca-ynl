export {
  Icon, Modal, ScrollView, FlatList, TextInput, StreamedText, Markdown, SettingsSection, SettingsCard,
} from "./web-ui";

let timer;
export function notify(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { toast.hidden = true; }, 4500);
}

export const useToast = () => ({ show: notify, error: notify });

export async function copyText(text) {
  const field = document.createElement("textarea");
  field.value = text;
  document.body.append(field);
  try {
    field.select();
    if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
  } finally {
    field.remove();
  }
}

export function SettingsRow({ label, hint, error, children, testID }) {
  const c = window.__theme.colors;
  return <div data-testid={testID} style={{ color: c.foreground, padding: 12, overflowWrap: "anywhere", display: "grid", gap: 6, gridTemplateColumns: "minmax(0,1fr)" }}>
    <strong>{label}</strong>
    {hint && <span style={{ color: c.foregroundMuted, lineHeight: 1.5 }}>{hint}</span>}
    {children}
    {error && <span style={{ color: c.statusDanger }}>{error}</span>}
  </div>;
}
export function SettingsSwitch({ value, onValueChange, disabled, ...row }) {
  return <SettingsRow {...row}><input type="checkbox" checked={value} aria-label={row.label}
    disabled={disabled} onChange={e => onValueChange(e.target.checked)} /></SettingsRow>;
}
export function SettingsToolGrid({ label, tools, selected, disabled, onToggle }) {
  const c = window.__theme.colors;
  return <SettingsRow label={label}>
    <div role="group" aria-label={label} style={{
      display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(clamp(25% - 6px, 124px, 100%), 1fr))",
    }}>
      {tools.map(tool => <label key={tool} style={{
        display: "flex", alignItems: "center", gap: 8, padding: "0 10px", minHeight: 34,
        borderRadius: 8, border: "1px solid " + c.border, background: selected.has(tool) ? c.surface2 : c.surface1,
        cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
      }}>
        <input type="checkbox" data-testid={`pi-default-tool-${tool}`} checked={selected.has(tool)}
          style={{ margin: 0, accentColor: c.accent, cursor: "inherit" }} disabled={disabled}
          onChange={e => onToggle(tool, e.target.checked)} />
        {tool}
      </label>)}
    </div>
  </SettingsRow>;
}
export function SettingsSelect({ options, value, onValueChange, disabled, ...row }) {
  const c = window.__theme.colors;
  return <SettingsRow {...row}><select value={value} aria-label={row.label} disabled={disabled}
    style={{ font: "inherit", height: 34, padding: "0 8px", borderRadius: 8,
      background: c.surface0, color: c.foreground, border: "1px solid " + c.border }}
    onChange={e => onValueChange(e.target.value)}>
    {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select></SettingsRow>;
}
export function SettingsAction({ actionLabel, onPress, ...row }) {
  return <SettingsRow {...row}><button onClick={onPress}>{actionLabel}</button></SettingsRow>;
}
