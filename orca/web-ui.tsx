// React Native Web controls for Orca panels.
import * as Lucide from "lucide-react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createElement, useEffect, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FlatList as RNFlatList, Pressable, ScrollView as RNScrollView, Text, TextInput as RNTextInput, View } from "react-native";

export const ScrollView = RNScrollView;
export const FlatList = RNFlatList;
export const TextInput = RNTextInput;

const missing = new Set<string>();
export function Icon({ name, icon, size = 16, color = "#888" }: any) {
  const key = name ?? (typeof icon === "string" ? icon : null);
  if (key) {
    const Comp = (Lucide as any)[key];
    if (!Comp || typeof Comp !== "object") {
      if (!missing.has(key)) {
        missing.add(key);
        console.error(`UNKNOWN LUCIDE ICON: ${key}`);
      }
      return <Text style={{ color: "red", fontSize: size }}>?</Text>;
    }
    return createElement(Comp, { size, color, strokeWidth: 2 });
  }
  if (icon && typeof icon === "object" && "svg" in icon) {
    return createElement("img", { src: `data:image/svg+xml;utf8,${encodeURIComponent(icon.svg)}`, width: size, height: size, alt: "" });
  }
  if (typeof icon === "function") return createElement(icon, { size, color });
  return null;
}

export function Modal({ title, open, onOpenChange, children }: { title: string; open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode }) {
  const mount = useRef<{ root: Root; element: HTMLElement } | null>(null);
  useEffect(() => {
    const element = document.body.appendChild(document.createElement("div"));
    mount.current = { root: createRoot(element), element };
    return () => {
      const current = mount.current;
      mount.current = null;
      setTimeout(() => {
        current?.root.unmount();
        current?.element.remove();
      });
    };
  }, []);
  useEffect(() => {
    mount.current?.root.render(
      open ? (
        <QueryClientProvider client={(window as any).__queries}>
          <Sheet title={title} onClose={() => onOpenChange(false)}>
            {children}
          </Sheet>
        </QueryClientProvider>
      ) : null,
    );
  });
  return null;
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = (window as any).__theme.colors;
  return (
    <View style={{ position: "fixed" as any, inset: 0, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", zIndex: 100 } as any}>
      <View style={{ width: (window as any).__compact ? "100%" : 560, maxHeight: "90%", backgroundColor: t.surface0, borderRadius: 12, borderWidth: 1, borderColor: t.border, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", padding: 16, borderBottomWidth: 1, borderColor: t.border }}>
          <Text style={{ color: t.foreground, fontSize: 16, fontWeight: "600" }}>{title}</Text>
          <Pressable onPress={onClose}>
            <Text style={{ color: t.foregroundMuted }}>✕</Text>
          </Pressable>
        </View>
        {children}
      </View>
    </View>
  );
}
Modal.Content = function Content({ children, contentContainerStyle }: any) {
  return <RNScrollView contentContainerStyle={[{ padding: 24, gap: 16 }, contentContainerStyle]}>{children}</RNScrollView>;
};

export function StreamedText({ text, style }: any) {
  return <Text style={style}>{text}</Text>;
}
export function Markdown({ children }: { children: string }) {
  const t = (window as any).__theme.colors;
  return <Text style={{ color: t.foreground, fontSize: 14, lineHeight: 21, whiteSpace: "pre-wrap" } as any}>{children}</Text>;
}
export const SettingsSection = ({ title, children }: any) => {
  const t = (window as any).__theme.colors;
  return (
    <View style={{ gap: 8, marginBottom: 24 }}>
      <Text style={{ color: t.foregroundMuted, fontSize: 12, fontWeight: "600" }}>{title}</Text>
      {children}
    </View>
  );
};
export const SettingsGroup = SettingsSection;
export const SettingsCard = ({ children }: any) => {
  const t = (window as any).__theme.colors;
  return <View style={{ backgroundColor: t.surface1, borderRadius: 10, borderWidth: 1, borderColor: t.border }}>{children}</View>;
};
