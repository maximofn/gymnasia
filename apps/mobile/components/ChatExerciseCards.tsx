import { memo } from "react";
import { Image, Text, View } from "react-native";

import type { ChatExerciseCard } from "../agent/exerciseCards";
import { mobileTheme } from "../theme";

const THUMBNAIL_WIDTH = 96;
// Las imágenes del catálogo son 16:9.
const THUMBNAIL_HEIGHT = 54;

/**
 * Fichas con imagen de los ejercicios del catálogo que Coach propone. Imitan
 * la fila del buscador de ejercicios para que el usuario reconozca la misma
 * ficha que verá al guardar la rutina.
 */
export const ChatExerciseCards = memo(function ChatExerciseCards({
  cards,
  testIDPrefix,
}: {
  cards: ChatExerciseCard[];
  testIDPrefix: string;
}) {
  if (cards.length === 0) return null;
  return (
    <View testID={`${testIDPrefix}-exercise-cards`} style={{ gap: 6 }}>
      {cards.map((card) => (
        <View
          key={`${card.source_id}:${card.item_id}`}
          testID={`${testIDPrefix}-exercise-card-${card.item_id}`}
          accessible
          accessibilityLabel={[card.name, card.muscle_group, card.equipment].filter(Boolean).join(", ")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            borderWidth: 1,
            borderColor: mobileTheme.color.borderSubtle,
            backgroundColor: mobileTheme.color.cardBg,
            borderRadius: mobileTheme.radius.md,
            overflow: "hidden",
          }}
        >
          <Image
            source={{ uri: card.image_uri }}
            style={{ width: THUMBNAIL_WIDTH, height: THUMBNAIL_HEIGHT, backgroundColor: "#091219" }}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
          <View style={{ flex: 1, paddingHorizontal: mobileTheme.spacing[3], paddingVertical: 6, gap: 2 }}>
            <Text numberOfLines={2} style={{ color: mobileTheme.color.textPrimary, fontSize: 14, fontWeight: "700" }}>
              {card.name}
            </Text>
            {card.muscle_group || card.equipment ? (
              <Text numberOfLines={1} style={{ color: mobileTheme.color.textSecondary, fontSize: mobileTheme.typography.caption }}>
                {[card.muscle_group, card.equipment].filter(Boolean).join(" · ")}
              </Text>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
});
