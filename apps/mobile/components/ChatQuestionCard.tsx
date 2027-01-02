import { memo, useState } from "react";
import { Feather } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";

import {
  PROFILE_CONFIRM_OPTION_INDEX,
  QUESTION_FREE_TEXT_MAX_CHARS,
  type ChatQuestion,
  type QuestionReply,
} from "../agent/chatQuestions";
import type { ProfileSummary } from "../agent/profileSummary";
import { mobileTheme } from "../theme";
import { Button } from "./Button";
import { ChoiceChip } from "./ChoiceChip";
import { ProfileSummaryList } from "./ProfileSummaryList";
import { TextField } from "./TextField";

/** Tamaño mínimo de toque recomendado por las guías de accesibilidad. */
const MIN_TOUCH = 44;

/**
 * Pregunta con botones que Coach hace debajo de su respuesta. Las opciones y
 * la respuesta libre envían un mensaje normal del usuario; el cuadro de texto
 * del chat sigue disponible debajo, y la ✕ cierra la tarjeta sin contestar.
 * En las preguntas de la app sobre la memoria, `status` cuenta en qué quedó.
 */
export const ChatQuestionCard = memo(function ChatQuestionCard({
  question,
  answerable,
  busy,
  testIDPrefix,
  status = null,
  profileSummary = null,
  onAnswer,
  onDismiss,
  onUndo,
}: {
  question: ChatQuestion;
  /** Abierta y la más reciente de la conversación. */
  answerable: boolean;
  /** Coach está respondiendo: los botones esperan. */
  busy: boolean;
  testIDPrefix: string;
  status?: { tone: "info" | "error"; text: string; canUndo: boolean } | null;
  /** Datos actuales, solo en la tarjeta del perfil. `null`: no se han podido leer. */
  profileSummary?: ProfileSummary | null;
  onAnswer(reply: QuestionReply): void;
  onDismiss(): void;
  onUndo?(): void;
}) {
  const [freeTextOpen, setFreeTextOpen] = useState(false);
  const [freeText, setFreeText] = useState("");
  const testID = `${testIDPrefix}-question`;

  const statusLine = status ? (
    <View testID={`${testID}-status`} style={{ gap: 10 }}>
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: status.tone === "error" ? "#FFB0B0" : mobileTheme.color.textSecondary, fontSize: 13, lineHeight: 18 }}
      >
        {status.text}
      </Text>
      {status.canUndo ? (
        <Button
          testID={`${testID}-undo`}
          variant="outline"
          label="Deshacer"
          accessibilityLabel="Deshacer el cambio en la memoria"
          icon={<Feather name="rotate-ccw" size={14} color={mobileTheme.color.textPrimary} />}
          disabled={busy}
          onPress={onUndo}
          style={{ minHeight: MIN_TOUCH, alignSelf: "flex-start", paddingHorizontal: 14 }}
          textStyle={{ fontSize: 13 }}
        />
      ) : null}
    </View>
  ) : null;

  if (question.status === "dismissed") {
    return (
      <View testID={`${testID}-dismissed`} style={{ gap: 4, paddingHorizontal: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Feather name="help-circle" size={13} color={mobileTheme.color.textSecondary} />
          <Text style={{ color: mobileTheme.color.textSecondary, fontSize: 13, flex: 1 }} numberOfLines={1}>
            {`Pregunta cerrada: ${question.prompt}`}
          </Text>
        </View>
        {statusLine}
      </View>
    );
  }

  const enabled = answerable && !busy && question.status === "open";
  const answeredIndex = question.status === "answered" ? question.answer?.option_index ?? null : null;
  const answeredFreeText = question.status === "answered" && question.answer?.option_index === null
    ? question.answer.text
    : null;
  const isProfile = question.profile_summary !== undefined;
  const showsProfile = isProfile && question.status === "open" && answerable;
  const canConfirm = profileSummary !== null && profileSummary.state !== "incomplete";
  const trimmedFreeText = freeText.trim();
  const canSendFreeText = enabled && trimmedFreeText.length > 0;

  return (
    <View
      testID={testID}
      style={{
        borderWidth: 1,
        borderColor: question.status === "open" && answerable
          ? "rgba(203,255,26,0.45)"
          : mobileTheme.color.borderSubtle,
        backgroundColor: mobileTheme.color.cardBg,
        borderRadius: mobileTheme.radius.md,
        padding: mobileTheme.spacing[3],
        gap: 10,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
        <Feather name="help-circle" size={16} color={mobileTheme.color.brandPrimary} style={{ marginTop: 2 }} />
        <Text
          accessibilityRole="header"
          style={{ color: mobileTheme.color.textPrimary, fontSize: 15, fontWeight: "700", flex: 1, lineHeight: 21 }}
        >
          {question.prompt}
        </Text>
        {question.status === "open" ? (
          <Pressable
            testID={`${testID}-dismiss`}
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel="Cerrar la pregunta sin contestar"
            hitSlop={8}
            style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center", marginTop: -6, marginRight: -6 }}
          >
            <Feather name="x" size={16} color={mobileTheme.color.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {showsProfile && profileSummary ? <ProfileSummaryList summary={profileSummary} testID={`${testID}-profile`} /> : null}
      {showsProfile && !canConfirm ? (
        <Text style={{ color: mobileTheme.color.textSecondary, fontSize: 13, lineHeight: 18 }}>
          {profileSummary ? "Quedan preguntas por contestar antes de confirmar." : "No se pueden leer tus datos ahora mismo."}
        </Text>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup">
        {question.options.map((option, index) => {
          const selected = answeredIndex === index;
          const confirms = isProfile && index === PROFILE_CONFIRM_OPTION_INDEX;
          const optionEnabled = enabled && (!confirms || canConfirm);
          return (
            <ChoiceChip
              key={option}
              testID={`${testID}-option-${index}`}
              label={option}
              selected={selected}
              disabled={!optionEnabled}
              accessibilityLabel={selected ? `${option}, respuesta elegida` : option}
              accessibilityState={{ selected, disabled: !optionEnabled }}
              // «Corregir» no dice nada por sí solo: abre el cuadro para escribir qué cambia.
              onPress={() => (isProfile && !confirms ? setFreeTextOpen(true) : onAnswer({ kind: "option", optionIndex: index }))}
              style={{ minHeight: MIN_TOUCH, justifyContent: "center", opacity: !optionEnabled && !selected ? 0.55 : 1 }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                {selected ? <Feather name="check" size={14} color={mobileTheme.color.brandPrimary} /> : null}
                <Text style={{ fontSize: 14, fontWeight: "600", color: selected ? mobileTheme.color.brandPrimary : "#9EA6B3" }}>
                  {option}
                </Text>
              </View>
            </ChoiceChip>
          );
        })}
        {question.allow_free_text && enabled && !freeTextOpen && !isProfile ? (
          <ChoiceChip
            testID={`${testID}-free-text-toggle`}
            label="Otra respuesta"
            selected={false}
            accessibilityLabel="Responder con otras palabras"
            onPress={() => setFreeTextOpen(true)}
            style={{ minHeight: MIN_TOUCH, justifyContent: "center", borderStyle: "dashed" }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Feather name="edit-2" size={13} color="#9EA6B3" />
              <Text style={{ fontSize: 14, fontWeight: "600", color: "#9EA6B3" }}>Otra respuesta</Text>
            </View>
          </ChoiceChip>
        ) : null}
      </View>

      {question.allow_free_text && enabled && freeTextOpen ? (
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <TextField
            testID={`${testID}-free-text-input`}
            value={freeText}
            onChangeText={setFreeText}
            placeholder={isProfile ? "¿Qué hay que cambiar?" : "Escribe tu respuesta"}
            accessibilityLabel={`Tu respuesta a: ${question.prompt}`}
            placeholderTextColor={mobileTheme.color.textSecondary}
            maxLength={QUESTION_FREE_TEXT_MAX_CHARS}
            multiline
            autoFocus
            style={{
              flex: 1,
              minHeight: MIN_TOUCH,
              maxHeight: 100,
              borderRadius: mobileTheme.radius.md,
              borderWidth: 1,
              borderColor: "rgba(203,255,26,0.82)",
              backgroundColor: mobileTheme.color.bgSurface,
              color: mobileTheme.color.textPrimary,
              paddingHorizontal: 12,
              paddingVertical: 10,
              textAlignVertical: "top",
            }}
          />
          <Pressable
            testID={`${testID}-free-text-send`}
            onPress={() => {
              if (!canSendFreeText) return;
              onAnswer({ kind: "free_text", text: trimmedFreeText });
              setFreeText("");
              setFreeTextOpen(false);
            }}
            disabled={!canSendFreeText}
            accessibilityRole="button"
            accessibilityLabel="Enviar respuesta"
            accessibilityState={{ disabled: !canSendFreeText }}
            style={{
              width: MIN_TOUCH,
              height: MIN_TOUCH,
              borderRadius: 12,
              backgroundColor: mobileTheme.color.brandPrimary,
              alignItems: "center",
              justifyContent: "center",
              opacity: canSendFreeText ? 1 : 0.5,
            }}
          >
            <Feather name="send" size={18} color="#06090D" />
          </Pressable>
        </View>
      ) : null}

      {answeredFreeText ? (
        <View testID={`${testID}-free-text-answer`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Feather name="check" size={14} color={mobileTheme.color.brandPrimary} />
          <Text style={{ color: mobileTheme.color.textSecondary, fontSize: 13, flex: 1 }} numberOfLines={2}>
            {`Respondiste: ${answeredFreeText}`}
          </Text>
        </View>
      ) : null}

      {statusLine}
    </View>
  );
});
