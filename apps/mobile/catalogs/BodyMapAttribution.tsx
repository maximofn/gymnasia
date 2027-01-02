import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { mobileTheme } from "../theme";
import { BODY_MAP_LICENSE } from "./bodyMapShapes";

/** La licencia MIT del dibujo exige que su aviso acompañe a cada copia de la app. */
export function BodyMapAttribution() {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        testID="body-map-attribution"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        hitSlop={8}
      >
        <Text style={{ color: mobileTheme.color.textSecondary, fontSize: 12 }}>
          Dibujo del cuerpo: react-native-body-highlighter, de Hicham ELABBASSI.{" "}
          <Text style={{ textDecorationLine: "underline" }}>{open ? "Ocultar licencia" : "Ver licencia"}</Text>
        </Text>
      </Pressable>
      {open ? <Text style={{ color: mobileTheme.color.textSecondary, fontSize: 11 }}>{BODY_MAP_LICENSE}</Text> : null}
    </View>
  );
}
