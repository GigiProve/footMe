import type { PropsWithChildren } from "react";

import { createElement, forwardRef, isValidElement } from "react";

const createComponent = (name: string) =>
  function MockComponent({
    children,
    ...props
  }: PropsWithChildren<Record<string, unknown>>) {
    return createElement(name, props, children);
  };

const createRefComponent = (name: string) =>
  forwardRef(function MockRefComponent(
    { children, ...props }: PropsWithChildren<Record<string, unknown>>,
    ref,
  ) {
    return createElement(name, { ...props, ref }, children);
  });

export const SafeAreaView = createComponent("SafeAreaView");
export const ActivityIndicator = createComponent("ActivityIndicator");
export const Modal = createComponent("Modal");
export const Image = createComponent("Image");
export const Pressable = createComponent("Pressable");
export const ScrollView = createRefComponent("ScrollView");
export const Text = createComponent("Text");
export const TextInput = Object.assign(createRefComponent("TextInput"), {
  State: {
    currentlyFocusedInput: () => null,
  },
});
export const TouchableWithoutFeedback = createComponent(
  "TouchableWithoutFeedback",
);
export const View = createComponent("View");
export const KeyboardAvoidingView = createComponent("KeyboardAvoidingView");

type MockFlatListProps = {
  data?: readonly unknown[];
  keyExtractor?: (item: unknown, index: number) => string;
  ListEmptyComponent?: unknown;
  ListFooterComponent?: unknown;
  ListHeaderComponent?: unknown;
  renderItem?: (info: { index: number; item: unknown }) => unknown;
} & Record<string, unknown>;

/**
 * Le tre slot di contorno sono rese come le rende VirtualizedList: header e
 * footer sempre, empty solo con `data` vuoto. Senza di loro una schermata
 * che mette intestazione ed empty state dentro la lista — il Centro Squadre,
 * per esempio — risultava vuota nei test pur essendo corretta a schermo.
 */
function renderSlot(slot: unknown) {
  if (!slot) {
    return null;
  }

  if (isValidElement(slot)) {
    return slot;
  }

  return typeof slot === "function"
    ? createElement(slot as () => never)
    : null;
}

export function FlatList({
  data = [],
  keyExtractor,
  ListEmptyComponent,
  ListFooterComponent,
  ListHeaderComponent,
  renderItem,
  ...props
}: MockFlatListProps) {
  return createElement(
    "FlatList",
    props,
    renderSlot(ListHeaderComponent),
    data.length === 0
      ? renderSlot(ListEmptyComponent)
      : data.map((item, index) =>
          createElement(
            "View",
            { key: keyExtractor ? keyExtractor(item, index) : String(index) },
            renderItem ? (renderItem({ index, item }) as never) : null,
          ),
        ),
    renderSlot(ListFooterComponent),
  );
}
export const Alert = {
  alert: () => undefined,
};
const keyboardListeners = new Map<string, Set<(event: any) => void>>();
export const Keyboard = {
  addListener: (eventName: string, callback: (event: any) => void) => {
    const listeners = keyboardListeners.get(eventName) ?? new Set();
    listeners.add(callback);
    keyboardListeners.set(eventName, listeners);

    return {
      remove: () => {
        listeners.delete(callback);
      },
    };
  },
  dismiss: () => undefined,
  __trigger: (eventName: string, payload: any) => {
    keyboardListeners.get(eventName)?.forEach((callback) => callback(payload));
  },
};
export const Linking = {
  addEventListener: () => ({
    remove: () => undefined,
  }),
  canOpenURL: async () => true,
  getInitialURL: async () => null,
  openURL: async () => true,
};
// Lo share sheet di sistema: i test devono poter distinguere una condivisione
// avvenuta da una annullata, perche' solo la prima cambia lo stato dell'invito.
export const Share = {
  dismissedAction: "dismissedAction",
  share: async () => ({ action: "sharedAction" }),
  sharedAction: "sharedAction",
};
export const Dimensions = {
  get: () => ({
    height: 812,
    width: 390,
  }),
};
export class AnimatedValue {
  value: number;

  constructor(value: number) {
    this.value = value;
  }

  setValue(nextValue: number) {
    this.value = nextValue;
  }

  interpolate({
    inputRange,
    outputRange,
  }: {
    inputRange: number[];
    outputRange: number[];
  }) {
    return {
      __getValue: () => {
        const currentValue = this.value;
        const firstInput = inputRange[0];
        const lastInput = inputRange[inputRange.length - 1];

        if (currentValue <= firstInput) {
          return outputRange[0];
        }

        if (currentValue >= lastInput) {
          return outputRange[outputRange.length - 1];
        }

        for (let index = 0; index < inputRange.length - 1; index += 1) {
          const startInput = inputRange[index];
          const endInput = inputRange[index + 1];

          if (currentValue < startInput || currentValue > endInput) {
            continue;
          }

          const startOutput = outputRange[index];
          const endOutput = outputRange[index + 1];
          const progress =
            (currentValue - startInput) / (endInput - startInput);

          return startOutput + (endOutput - startOutput) * progress;
        }

        return outputRange[outputRange.length - 1];
      },
    };
  }
}

function resolveAnimatedStyleValue(value: any): any {
  if (Array.isArray(value)) {
    return value.map((entry) => resolveAnimatedStyleValue(entry));
  }

  if (value && typeof value === "object") {
    if (typeof value.__getValue === "function") {
      return value.__getValue();
    }

    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        resolveAnimatedStyleValue(entry),
      ]),
    );
  }

  return value;
}

export const Animated = {
  Value: AnimatedValue,
  ScrollView: createRefComponent("AnimatedScrollView"),
  View: createComponent("AnimatedView"),
  event: (
    mappings: { nativeEvent?: { contentOffset?: { y?: AnimatedValue } } }[],
  ) => {
    return (event: { nativeEvent?: { contentOffset?: { y?: number } } }) => {
      const animatedValue = mappings[0]?.nativeEvent?.contentOffset?.y;
      const nextY = event.nativeEvent?.contentOffset?.y;

      if (animatedValue instanceof AnimatedValue && typeof nextY === "number") {
        animatedValue.setValue(nextY);
      }
    };
  },
  timing: (value: AnimatedValue, config: { toValue: number }) => ({
    start: (callback?: (result: { finished: boolean }) => void) => {
      value.setValue(config.toValue);
      callback?.({ finished: true });
    },
  }),
  // Serve a ToastProvider, che compone opacità e traslazione: senza questo
  // qualunque test che faccia comparire un toast solleva.
  parallel: (
    animations: {
      start: (callback?: (result: { finished: boolean }) => void) => void;
    }[],
  ) => ({
    start: (callback?: (result: { finished: boolean }) => void) => {
      animations.forEach((animation) => animation.start());
      callback?.({ finished: true });
    },
  }),
};
export const PanResponder = {
  create: () => ({
    panHandlers: {},
  }),
};
export const StyleSheet = {
  create: <T,>(styles: T) => styles,
  flatten: (styles: any) =>
    Array.isArray(styles)
      ? styles.reduce(
          (accumulator, style) => ({
            ...accumulator,
            ...resolveAnimatedStyleValue(style),
          }),
          {},
        )
      : resolveAnimatedStyleValue(styles),
  absoluteFill: {
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
};
export const Platform = {
  OS: "ios",
  select: (options: Record<string, unknown>) =>
    options.ios ?? options.default ?? options.native,
};
export const findNodeHandle = () => 1;
// Dimensioni di un iPhone standard con font al 100%: i componenti che adattano il
// layout a Dynamic Type (ArticleFeedPreview, HOM-03) leggono `fontScale` da qui.
// Un test che ne vuole un altro rimpiazza l'hook con `vi.mock("react-native")`.
export const useWindowDimensions = () => ({
  fontScale: 1,
  height: 812,
  scale: 3,
  width: 390,
});

/**
 * `useReduceMotion` interroga AccessibilityInfo al mount: senza questo doppio
 * ogni schermata che usa il progress o un toggle esplode in test.
 */
export const AccessibilityInfo = {
  addEventListener: () => ({ remove: () => {} }),
  // HOM-04 §111: il foglio azioni annuncia «Azioni contenuto» all'apertura.
  announceForAccessibility: () => {},
  isReduceMotionEnabled: () => Promise.resolve(false),
};

/** I wizard (DAS-REV-32, DAS-REV-37) intercettano il back Android tra gli step. */
export const BackHandler = {
  addEventListener: () => ({ remove: () => {} }),
};

export const LayoutAnimation = {
  Presets: { easeInEaseOut: {} },
  configureNext: () => {},
};

export const UIManager = {
  setLayoutAnimationEnabledExperimental: undefined,
};
