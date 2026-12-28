import { memo } from "react";
import { Feather } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";

import type {
  AppliedMemorySuggestionView,
  MemoryFieldView,
  MemorySuggestionAction,
  MemorySuggestionView,
} from "../agent/memorySuggestionPresentation";
import { mobileTheme } from "../theme";
import { Button } from "./Button";

const secondaryText = { color: mobileTheme.color.textSecondary, fontSize: 12, lineHeight: 18 } as const;
const cardStyle = {
  borderWidth: 1,
  borderColor: mobileTheme.color.borderSubtle,
  backgroundColor: mobileTheme.color.bgSurface,
  borderRadius: mobileTheme.radius.md,
  padding: 12,
  gap: 10,
} as const;
/** Tamaño mínimo de toque recomendado por las guías de accesibilidad. */
const buttonStyle = { minHeight: 44, flexGrow: 1, paddingHorizontal: 12 } as const;

function FieldList({ title, fields, empty }: { title: string; fields: readonly MemoryFieldView[]; empty?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ ...secondaryText, fontWeight: "700" }}>{title}</Text>
      {fields.length === 0 && empty ? <Text style={secondaryText}>{empty}</Text> : null}
      {fields.map((field, index) => (
        <View key={`${field.key}-${index}`} style={{ borderLeftWidth: 2, borderLeftColor: mobileTheme.color.borderSubtle, paddingLeft: 8 }}>
          <Text style={{ color: mobileTheme.color.textPrimary, fontSize: 13, lineHeight: 19 }}>
            <Text style={{ fontWeight: "700" }}>{field.key}: </Text>
            {field.value || "sin valor"}
          </Text>
          {field.description ? <Text style={secondaryText}>{field.description}</Text> : null}
          <Text style={secondaryText}>{field.detail}</Text>
        </View>
      ))}
    </View>
  );
}

/** Sugerencias que esperan respuesta y las aceptadas que aún se pueden deshacer. */
export const MemorySuggestionList = memo(function MemorySuggestionList({
  pending,
  applied,
  busy,
  onResolve,
  onUndo,
}: {
  pending: readonly MemorySuggestionView[];
  applied: readonly AppliedMemorySuggestionView[];
  busy: boolean;
  onResolve(id: string, action: MemorySuggestionAction): void;
  onUndo(entryId: string): void;
}) {
  if (pending.length === 0 && applied.length === 0) return null;
  return (
    <View
      testID="memory-suggestions"
      style={{ borderWidth: 1, borderColor: mobileTheme.color.borderSubtle, borderRadius: mobileTheme.radius.lg, backgroundColor: mobileTheme.color.bgApp, padding: 12, gap: 12 }}
    >
      {pending.length > 0 ? (
        <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" style={{ color: mobileTheme.color.textPrimary, fontWeight: "700", fontSize: 14 }}>
            {`Sugerencias de Coach (${pending.length})`}
          </Text>
          <Text style={secondaryText}>Salen de lo que has escrito en el chat. Nada cambia hasta que respondas.</Text>
        </View>
      ) : null}
      {pending.map((suggestion, index) => (
        <View key={suggestion.id} testID={`memory-suggestion-${index}`} style={cardStyle}>
          <Text style={{ color: mobileTheme.color.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: "700" }}>{suggestion.question}</Text>
          {suggestion.before.length > 0 ? <FieldList title="Ahora" fields={suggestion.before} /> : null}
          <FieldList title={suggestion.type === "mark_past" ? "Si ya no es así" : "Quedaría así"} fields={suggestion.after} />
          <Text style={secondaryText}>{`Escribiste: «${suggestion.quote}»`}</Text>
          <Text style={secondaryText}>{suggestion.source}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {suggestion.options.map((option) => (
              <Button
                key={option.action}
                testID={`memory-suggestion-${index}-${option.action}`}
                variant="outline"
                label={option.label}
                disabled={busy}
                onPress={() => onResolve(suggestion.id, option.action)}
                style={buttonStyle}
                textStyle={{ fontSize: 13 }}
              />
            ))}
          </View>
        </View>
      ))}
      {applied.length > 0 ? (
        <Text accessibilityRole="header" style={{ color: mobileTheme.color.textPrimary, fontWeight: "700", fontSize: 14 }}>
          Aplicadas hace poco
        </Text>
      ) : null}
      {applied.map((change, index) => (
        <View key={change.entryId} testID={`memory-applied-${index}`} style={cardStyle}>
          {change.before.length > 0 ? <FieldList title="Antes" fields={change.before} /> : null}
          <FieldList title="Después" fields={change.after} empty="Se quitó por estar repetido." />
          <Button
            testID={`memory-applied-${index}-undo`}
            variant="outline"
            label="Deshacer"
            icon={<Feather name="rotate-ccw" size={14} color={mobileTheme.color.textPrimary} />}
            disabled={busy}
            onPress={() => onUndo(change.entryId)}
            style={buttonStyle}
            textStyle={{ fontSize: 13 }}
          />
        </View>
      ))}
    </View>
  );
});

/**
 * Resultado de la última respuesta. Va fuera de la zona que se desplaza: al
 * resolver una sugerencia la lista se encoge y dentro quedaría fuera de la vista.
 */
export function MemorySuggestionNoticeBar({ notice, onDismiss }: {
  notice: { tone: "info" | "error"; text: string } | null;
  onDismiss(): void;
}) {
  if (!notice) return null;
  const failed = notice.tone === "error";
  return (
    <View
      testID="memory-suggestions-notice"
      style={{ ...cardStyle, flexDirection: "row", alignItems: "center", marginHorizontal: mobileTheme.spacing[4], marginBottom: 8 }}
    >
      <Feather name={failed ? "alert-circle" : "check-circle"} size={18} color={failed ? "#FFB0B0" : mobileTheme.color.brandPrimary} />
      <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: failed ? "#FFB0B0" : mobileTheme.color.textPrimary, fontSize: 13, lineHeight: 18 }}>
        {notice.text}
      </Text>
      <Pressable testID="memory-suggestions-notice-close" accessibilityRole="button" accessibilityLabel="Cerrar aviso" hitSlop={13} onPress={onDismiss}>
        <Feather name="x" size={18} color={mobileTheme.color.textSecondary} />
      </Pressable>
    </View>
  );
}
