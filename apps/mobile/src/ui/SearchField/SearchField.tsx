import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, sizes, spacing, typography } from "../../styles";
import { AppText } from "../AppText/AppText";

/**
 * Campo di ricerca in testa a Cerca, Annunci e Messaggi (§1d, §1e, §1f):
 * 44px, fondo canvas dentro una testata bianca, bordo hairline, raggio 12.
 *
 * Con `onPress` diventa una superficie di navigazione (porta alla ricerca
 * vera); con `onChangeText` è un campo editabile.
 */
type SearchFieldProps = {
  autoFocus?: boolean;
  onChangeText?: (value: string) => void;
  /**
   * Azzera il campo. Quando è passato, con un valore non vuoto compare la X
   * del master: è un target proprio da 44pt, non un'icona dentro il testo.
   */
  onClear?: () => void;
  onPress?: () => void;
  onSubmitEditing?: () => void;
  placeholder: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  value?: string;
};

export function SearchField({
  autoFocus,
  onChangeText,
  onClear,
  onPress,
  onSubmitEditing,
  placeholder,
  style,
  testID,
  value,
}: SearchFieldProps) {
  const icon = (
    <Ionicons color={colors.textMuted} name="search-outline" size={18} />
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityLabel={placeholder}
        accessibilityRole="search"
        onPress={onPress}
        style={({ pressed }) => [
          styles.field,
          pressed ? styles.pressed : null,
          style,
        ]}
        testID={testID}
      >
        {icon}
        <AppText color="muted" numberOfLines={1} style={styles.placeholder}>
          {value || placeholder}
        </AppText>
      </Pressable>
    );
  }

  return (
    <View style={[styles.field, style]}>
      {icon}
      <TextInput
        accessibilityLabel={placeholder}
        autoCorrect={false}
        autoFocus={autoFocus}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmitEditing}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        style={styles.input}
        testID={testID}
        value={value}
      />

      {onClear && (value ?? "").length > 0 ? (
        <Pressable
          accessibilityLabel="Cancella la ricerca"
          accessibilityRole="button"
          // DAS-REV-35 §21: icona 18 + 2·13 = 44.
          hitSlop={13}
          onPress={onClear}
          testID={testID ? `${testID}-clear` : undefined}
        >
          <Ionicons color={colors.textMuted} name="close" size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    alignItems: "center",
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.border,
    borderRadius: radius[12],
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing[10],
    height: sizes.searchFieldHeight,
    paddingHorizontal: spacing[14],
  },
  input: {
    color: colors.textPrimary,
    flex: 1,
    fontSize: typography.fontSize[14.5],
    padding: 0,
  },
  placeholder: {
    flex: 1,
    fontSize: typography.fontSize[14.5],
  },
  pressed: {
    opacity: 0.75,
  },
});

export type { SearchFieldProps };
