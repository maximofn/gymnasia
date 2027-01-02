import { memo, useMemo, useRef, useState } from "react";
import { PanResponder, Platform, Pressable, Text, View, type GestureResponderEvent } from "react-native";
import Svg, { Path } from "react-native-svg";

import { mobileTheme } from "../theme";
import {
  BODY_FIT_VIEW,
  BODY_MAX_ZOOM,
  bodyPointAt,
  bodyRegionAt,
  bodyScale,
  bodyViewBox,
  panBodyView,
  zoomBodyView,
  type BodyRegionId,
  type BodyStageSize,
  type BodyView,
} from "./bodyMap";
import { BODY_DRAWINGS, type BodyDrawing, type BodyFigure, type BodySide } from "./bodyMapShapes";

type Props = {
  selected: BodyRegionId | null;
  initialFigure: BodyFigure;
  onSelect(region: BodyRegionId): void;
};

/** Margen alrededor del dedo para acertar en los músculos finos. */
const TOUCH_TOLERANCE = 18;
const TAP_SLOP = 8;
const BUTTON_ZOOM = 1.5;

const BodyShapes = memo(function BodyShapes({ drawing, selected }: { drawing: BodyDrawing; selected: BodyRegionId | null }) {
  return drawing.shapes.map(({ region, d }, index) => (
    <Path
      key={index}
      d={d}
      fill={region === null ? "#2B323D" : region === selected ? mobileTheme.color.brandPrimary : "#56606F"}
      stroke="#0D1117"
      strokeWidth={2}
    />
  ));
});

function Segmented<T extends string>({ options, value, onChange }: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange(value: T): void;
}) {
  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: mobileTheme.color.bgSurface, borderRadius: mobileTheme.radius.pill, padding: 4 }}>
      {options.map((option) => (
        <Pressable
          key={option.value}
          testID={`body-option-${option.value}`}
          accessibilityRole="button"
          accessibilityState={{ selected: option.value === value }}
          onPress={() => onChange(option.value)}
          hitSlop={{ top: 6, bottom: 6 }}
          style={{ flex: 1, minHeight: 36, alignItems: "center", justifyContent: "center", borderRadius: mobileTheme.radius.pill, backgroundColor: option.value === value ? mobileTheme.color.borderSubtle : "transparent" }}
        >
          <Text style={{ color: option.value === value ? mobileTheme.color.textPrimary : mobileTheme.color.textSecondary, fontSize: 14, fontWeight: "600" }}>
            {option.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function BodyMusclePicker({ selected, initialFigure, onSelect }: Props) {
  const [figure, setFigure] = useState<BodyFigure>(initialFigure);
  const [side, setSide] = useState<BodySide>("front");
  const [size, setSize] = useState<BodyStageSize | null>(null);
  const [view, setView] = useState<BodyView>(BODY_FIT_VIEW);
  const drawing = BODY_DRAWINGS[figure][side];

  const current = useRef({ view, size, drawing, onSelect });
  current.current = { view: current.current.view, size, drawing, onSelect };
  const moveTo = (next: BodyView) => {
    current.current.view = next;
    setView(next);
  };

  const responder = useMemo(() => {
    // Origen del área en la página: los dedos se leen siempre en coordenadas de página.
    let origin = { x: 0, y: 0 };
    let start = { x: 0, y: 0 };
    let last: { x: number; y: number; distance: number; fingers: number } | null = null;
    let moved = false;
    const read = (event: GestureResponderEvent) => {
      const touches = event.nativeEvent.touches;
      const a = touches?.[0] ?? event.nativeEvent;
      const b = touches?.[1];
      return b
        ? { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, distance: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) || 1, fingers: 2 }
        : { x: a.pageX, y: a.pageY, distance: 0, fingers: 1 };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        const { pageX, pageY, locationX, locationY } = event.nativeEvent;
        origin = { x: pageX - locationX, y: pageY - locationY };
        last = read(event);
        start = { x: pageX, y: pageY };
        moved = last.fingers > 1;
      },
      onPanResponderMove: (event) => {
        const { view: from, size: stage, drawing: { box } } = current.current;
        if (!stage) return;
        const now = read(event);
        const before = last;
        last = now;
        // Al apoyar o levantar un dedo cambia el punto de referencia: no es un movimiento.
        if (!before || before.fingers !== now.fingers) {
          moved = true;
          return;
        }
        if (Math.hypot(now.x - start.x, now.y - start.y) > TAP_SLOP) moved = true;
        if (!moved) return;
        let next = panBodyView(from, now.x - before.x, now.y - before.y, box, stage);
        if (now.fingers === 2) {
          next = zoomBodyView(next, next.zoom * (now.distance / before.distance), { x: now.x - origin.x, y: now.y - origin.y }, box, stage);
        }
        moveTo(next);
      },
      onPanResponderRelease: () => {
        const { view: at, size: stage, drawing: shown, onSelect: select } = current.current;
        if (moved || !stage) return;
        const point = bodyPointAt({ x: start.x - origin.x, y: start.y - origin.y }, at, shown.box, stage);
        const region = bodyRegionAt(point, shown, TOUCH_TOLERANCE / bodyScale(shown.box, stage, at.zoom));
        if (region) select(region);
      },
    });
  }, []);

  const zoomBy = (factor: number, focus?: { x: number; y: number }) => {
    if (!size) return;
    const from = current.current.view;
    moveTo(zoomBodyView(from, from.zoom * factor, focus ?? { x: size.width / 2, y: size.height / 2 }, drawing.box, size));
  };
  const webProps = Platform.OS === "web" ? {
    onWheel: (event: { nativeEvent: { deltaY: number; offsetX: number; offsetY: number } }) => {
      const { deltaY, offsetX, offsetY } = event.nativeEvent;
      zoomBy(Math.exp(-deltaY * 0.002), { x: offsetX, y: offsetY });
    },
  } : {};
  const webStyle = Platform.OS === "web" ? { touchAction: "none", userSelect: "none", cursor: "pointer" } as object : null;

  return (
    <View style={{ flex: 1, paddingHorizontal: 14, gap: 10 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Segmented
          options={[{ value: "front", label: "Delante" }, { value: "back", label: "Detrás" }]}
          value={side}
          onChange={(value) => { setSide(value); moveTo(BODY_FIT_VIEW); }}
        />
        <Segmented
          options={[{ value: "male", label: "Hombre" }, { value: "female", label: "Mujer" }]}
          value={figure}
          onChange={(value) => { setFigure(value); moveTo(BODY_FIT_VIEW); }}
        />
      </View>
      <View style={{ flex: 1, borderRadius: mobileTheme.radius.lg, overflow: "hidden" }}>
        <View
          testID="body-stage"
          accessible
          accessibilityRole="image"
          accessibilityLabel="Cuerpo humano. Toca un músculo para ver sus ejercicios. También puedes elegirlo por su nombre en Lista."
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            if (width > 0 && height > 0) setSize({ width, height });
          }}
          style={[{ flex: 1 }, webStyle]}
          {...responder.panHandlers}
          {...webProps}
        >
          {size ? (
            <View pointerEvents="none" style={{ width: size.width, height: size.height }}>
              <Svg width={size.width} height={size.height} viewBox={bodyViewBox(view, drawing.box, size)}>
                <BodyShapes drawing={drawing} selected={selected} />
              </Svg>
            </View>
          ) : null}
        </View>
        {view.zoom === 1 && !selected ? (
          <Text pointerEvents="none" style={{ position: "absolute", left: 0, top: 6, width: 96, color: mobileTheme.color.textSecondary, fontSize: 13 }}>
            Toca un músculo. Pellizca para ampliar.
          </Text>
        ) : null}
        <View style={{ position: "absolute", right: 0, bottom: 8, gap: 8 }}>
          {([["+", "Ampliar", BUTTON_ZOOM, view.zoom >= BODY_MAX_ZOOM], ["−", "Reducir", 1 / BUTTON_ZOOM, view.zoom <= 1]] as const).map(([symbol, label, factor, disabled]) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => zoomBy(factor)}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: mobileTheme.color.bgSurface, borderWidth: 1, borderColor: mobileTheme.color.borderSubtle, opacity: disabled ? 0.4 : 1 }}
            >
              <Text style={{ color: mobileTheme.color.textPrimary, fontSize: 22, lineHeight: 26 }}>{symbol}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}
