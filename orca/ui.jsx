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

export function SettingsRow({ label, hint, error, children }) {
  const c = window.__theme.colors;
  return <div style={{ color: c.foreground, padding: 12, overflowWrap: "anywhere", display: "grid", gap: 6, gridTemplateColumns: "minmax(0,1fr)" }}>
    <strong>{label}</strong>
    {hint && <span style={{ color: c.foregroundMuted }}>{hint}</span>}
    {children}
    {error && <span style={{ color: c.statusDanger }}>{error}</span>}
  </div>;
}
export function SettingsSwitch({ value, onValueChange, disabled, ...row }) {
  return <SettingsRow {...row}><input type="checkbox" checked={value} aria-label={row.label}
    disabled={disabled} onChange={e => onValueChange(e.target.checked)} /></SettingsRow>;
}
export function SettingsSelect({ options, value, onValueChange, disabled, ...row }) {
  return <SettingsRow {...row}><select value={value} aria-label={row.label} disabled={disabled}
    onChange={e => onValueChange(e.target.value)}>
    {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select></SettingsRow>;
}
export function SettingsAction({ actionLabel, onPress, ...row }) {
  return <SettingsRow {...row}><button onClick={onPress}>{actionLabel}</button></SettingsRow>;
}
