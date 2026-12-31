import { memo } from "react";
import { Text, View } from "react-native";

import type { ProfileSummary } from "../agent/profileSummary";
import { mobileTheme } from "../theme";

/** Los datos que se usan para un plan, con lo que falta y su consecuencia. */
export const ProfileSummaryList = memo(function ProfileSummaryList({
  summary,
  testID,
}: {
  summary: ProfileSummary;
  testID: string;
}) {
  return (
    <View testID={testID} style={{ gap: 6 }}>
      {summary.items.map((item) => (
        <Text key={item.id} testID={`${testID}-${item.id}`} style={{ color: mobileTheme.color.textSecondary, fontSize: 13, lineHeight: 19 }}>
          <Text style={{ fontWeight: "700" }}>{`${item.label}: `}</Text>
          <Text style={item.status === "known" ? { color: mobileTheme.color.textPrimary } : { fontStyle: "italic" }}>{item.text}</Text>
          {item.changed ? <Text style={{ color: mobileTheme.color.brandPrimary, fontWeight: "700" }}>{" · Ha cambiado"}</Text> : null}
        </Text>
      ))}
    </View>
  );
});
