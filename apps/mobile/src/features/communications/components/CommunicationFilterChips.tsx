/**
 * Filtri della Inbox Comunicazioni (DAS-REV-36 §15): Tutte | Non lette.
 * Nessuna categoria, nessun dropdown dietro Tutte (§5, QA-005). Stessa forma
 * dei filtri Chat (`ChatFilterChips`): chip pill del design system.
 */
import { StyleSheet, View } from "react-native";

import { spacing } from "../../../theme/tokens";
import { Button } from "../../../ui";
import { COMMUNICATIONS_COPY } from "../communications-copy";
import type { CommunicationFilter } from "../communications-types";

const FILTERS: { label: string; value: CommunicationFilter }[] = [
  { label: COMMUNICATIONS_COPY.filterAll, value: "all" },
  { label: COMMUNICATIONS_COPY.filterUnread, value: "unread" },
];

type Props = {
  onChange: (value: CommunicationFilter) => void;
  value: CommunicationFilter;
};

export function CommunicationFilterChips({ onChange, value }: Props) {
  return (
    <View accessibilityRole="radiogroup" style={styles.row}>
      {FILTERS.map((filter) => (
        <Button
          accessibilityLabel={`Filtro ${filter.label}`}
          key={filter.value}
          label={filter.label}
          onPress={() => onChange(filter.value)}
          selected={value === filter.value}
          size="sm"
          testID={`communications-filter-${filter.value}`}
          variant="chipAction"
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: spacing[8],
    paddingVertical: spacing[4],
  },
});
