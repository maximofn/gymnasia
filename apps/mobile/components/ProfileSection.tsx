import { memo, useState } from "react";
import { Text, View } from "react-native";

import type { ProfilePurpose } from "../agent/profileDatum";
import type { ProfileSummary } from "../agent/profileSummary";
import { mobileTheme } from "../theme";
import { Button } from "./Button";
import { ProfileSummaryList } from "./ProfileSummaryList";

const TITLES: Record<ProfilePurpose, string> = { training: "Para tus rutinas", diet: "Para tus dietas" };
const KEPT: Record<ProfilePurpose, string> = {
  training: "Se borrarán de la memoria estas respuestas. Tus rutinas y el resto de la memoria no cambian.",
  diet: "Se borrarán de la memoria estas respuestas. Tus ajustes de dieta, tus mediciones y el resto de la memoria no cambian.",
};

function stateText(summary: ProfileSummary): string {
  switch (summary.state) {
    case "incomplete": return "Faltan respuestas. Coach te las pedirá cuando le pidas un plan.";
    case "unconfirmed": return "Listo para que lo confirmes.";
    case "changed": return "Algo ha cambiado desde que lo confirmaste. Revísalo antes del próximo plan.";
    case "confirmed": return `Confirmado el ${new Date(summary.confirmedAt ?? 0).toLocaleDateString("es-ES")}.`;
  }
}

/** «Tu perfil» en Ajustes → Memoria. */
export const ProfileSection = memo(function ProfileSection({ summaries, busy, notice, onConfirm, onReview, onForget }: {
  summaries: Readonly<Record<ProfilePurpose, ProfileSummary>> | null;
  busy: boolean;
  notice: { purpose: ProfilePurpose; tone: "info" | "error"; text: string } | null;
  onConfirm(purpose: ProfilePurpose): void;
  onReview(purpose: ProfilePurpose): void;
  onForget(purpose: ProfilePurpose): void;
}) {
  const [open, setOpen] = useState<ProfilePurpose | null>(null);
  const [forgetting, setForgetting] = useState<ProfilePurpose | null>(null);
  if (!summaries) return null;
  const button = { minHeight: 44, paddingHorizontal: 14 };
  return (
    <View
      testID="profile-section"
      style={{ borderWidth: 1, borderColor: mobileTheme.color.borderSubtle, borderRadius: mobileTheme.radius.lg, backgroundColor: mobileTheme.color.bgApp, padding: 12, gap: 12 }}
    >
      <Text accessibilityRole="header" style={{ color: mobileTheme.color.textPrimary, fontWeight: "700", fontSize: 14 }}>Tu perfil</Text>
      <Text style={{ color: mobileTheme.color.textSecondary, fontSize: 12, lineHeight: 18 }}>
        Los datos que Coach usa para prepararte un plan. Puedes cambiarlos con él, en los recuerdos de abajo o, los corporales, en Ajustes → Dieta.
      </Text>
      {(Object.keys(TITLES) as ProfilePurpose[]).map((purpose) => {
        const summary = summaries[purpose];
        const testID = `profile-${purpose}`;
        const expanded = open === purpose;
        const canConfirm = summary.state === "unconfirmed" || summary.state === "changed";
        return (
          <View key={purpose} testID={testID} style={{ gap: 8, borderTopWidth: 1, borderTopColor: mobileTheme.color.borderSubtle, paddingTop: 10 }}>
            <Text style={{ color: mobileTheme.color.textPrimary, fontWeight: "700", fontSize: 14 }}>{TITLES[purpose]}</Text>
            <Text testID={`${testID}-state`} style={{ color: mobileTheme.color.textSecondary, fontSize: 13, lineHeight: 18 }}>{stateText(summary)}</Text>
            {expanded ? <ProfileSummaryList summary={summary} testID={`${testID}-data`} /> : null}
            {notice?.purpose === purpose ? (
              <Text testID={`${testID}-notice`} accessibilityLiveRegion="polite" style={{ color: notice.tone === "error" ? "#FFB0B0" : mobileTheme.color.textSecondary, fontSize: 13, lineHeight: 18 }}>
                {notice.text}
              </Text>
            ) : null}
            {forgetting === purpose ? (
              <View style={{ gap: 8 }}>
                <Text style={{ color: mobileTheme.color.textPrimary, fontSize: 13, lineHeight: 18 }}>{KEPT[purpose]}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Button testID={`${testID}-forget-confirm`} variant="outline" label="Sí, borrar" disabled={busy} style={button} onPress={() => { setForgetting(null); onForget(purpose); }} />
                  <Button testID={`${testID}-forget-cancel`} variant="outline" label="Cancelar" disabled={busy} style={button} onPress={() => setForgetting(null)} />
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Button testID={`${testID}-toggle`} variant="outline" label={expanded ? "Ocultar datos" : "Ver datos"} style={button} onPress={() => setOpen(expanded ? null : purpose)} />
                {/* Solo se confirma lo que se está viendo. */}
                {expanded && canConfirm ? <Button testID={`${testID}-confirm`} label="Confirmar" disabled={busy} style={button} onPress={() => onConfirm(purpose)} /> : null}
                <Button testID={`${testID}-review`} variant="outline" label="Revisar con Coach" disabled={busy} style={button} onPress={() => onReview(purpose)} />
                <Button testID={`${testID}-forget`} variant="outline" label="Borrar" disabled={busy} style={button} onPress={() => setForgetting(purpose)} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
});
