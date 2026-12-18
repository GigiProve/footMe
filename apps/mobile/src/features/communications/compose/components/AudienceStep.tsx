/**
 * Step 2 — Destinatari (DAS-REV-37 §13-§16; screen 02, 03, 08).
 *
 * Ordine: Tutta la Società (solo con scope Society-wide), Squadre, Persone
 * specifiche con ricerca e righe paginate. Il check sta nella riga; nessuna
 * collezione di chip dei selezionati (§14). Una persona già compresa da una
 * Squadra selezionata mostra «Già inclusa» e nessuna seconda casella: la
 * deduplica la fa il server per person_id.
 *
 * «Tutta la Società» è esclusiva: con la modalità attiva le sezioni
 * granulari spariscono e resta una sintesi (§14). I conteggi delle righe
 * squadra sono informativi; il totale sticky è quello del server (§15).
 */
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors, radius, sizes, spacing } from "../../../../theme/tokens";
import { AppText, Avatar, Button, SearchField } from "../../../../ui";
import { COMPOSE_COPY } from "../../communications-copy";
import { peopleLabel } from "../../communications-presentation";
import type { ComposePerson, ComposeTeam } from "../../communications-types";
import { ComposeNotice } from "./ComposeChrome";

type Props = {
  canWholeSociety: boolean;
  fetchingNext: boolean;
  notice: string | null;
  /** «Rimuovi» (DAS-REV-39 §14): squadre o persone non più disponibili di una bozza ripresa, mai tolte in silenzio. */
  noticeAction?: { label: string; onPress: () => void } | null;
  onEndReached: () => void;
  onRetryPeople: () => void;
  onRetryTeams: () => void;
  onSearchChange: (value: string) => void;
  onTogglePerson: (profileId: string) => void;
  onToggleTeam: (teamId: string) => void;
  onToggleWholeSociety: (on: boolean) => void;
  people: readonly ComposePerson[];
  peopleError: boolean;
  peopleLoading: boolean;
  query: string;
  search: string;
  selectedPersonIds: readonly string[];
  selectedTeamIds: readonly string[];
  summaryLine: string | null;
  teams: readonly ComposeTeam[];
  teamsError: boolean;
  teamsLoading: boolean;
  wholeSociety: boolean;
};

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <View style={[styles.box, checked ? styles.boxChecked : null]}>
      {checked ? <Ionicons color={colors.inkInvert} name="checkmark" size={14} /> : null}
    </View>
  );
}

function TeamRow({ checked, onPress, team }: { checked: boolean; onPress: () => void; team: ComposeTeam }) {
  const count = peopleLabel(team.peopleCount);

  return (
    <Pressable
      accessibilityLabel={`${checked ? "" : "Seleziona "}${team.teamName}, ${count}`}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
      testID={`compose-team-${team.teamId}`}
    >
      <AppText color="neutral" numberOfLines={2} style={styles.rowTitle} variant="bodyLg">
        {team.teamName}
      </AppText>
      <AppText color="neutralMuted" variant="meta">
        {count}
      </AppText>
      <CheckBox checked={checked} />
    </Pressable>
  );
}

function PersonRow({
  checked,
  onPress,
  person,
}: {
  checked: boolean;
  onPress: () => void;
  person: ComposePerson;
}) {
  const context = [person.roleLabel, person.teamLabel].filter(Boolean).join(" · ");
  const covered = person.coveredByTeamName;
  const a11y = covered
    ? `${person.fullName}, già incluso tramite ${covered}${checked ? ", selezionato anche singolarmente" : ""}`
    : `${person.fullName}${context ? `, ${context}` : ""}${checked ? ", selezionato" : ""}`;

  const content = (
    <>
      <Avatar name={person.fullName} size="sm" uri={person.avatarUrl ?? undefined} />
      <View style={styles.personText}>
        <AppText color="neutral" numberOfLines={2} variant="bodyLg">
          {person.fullName}
        </AppText>
        {context ? (
          <AppText color="neutralMuted" numberOfLines={2} variant="meta">
            {context}
          </AppText>
        ) : null}
      </View>
    </>
  );

  /* §14: inclusa da una squadra → nessuna seconda casella. */
  if (covered) {
    return (
      <View accessible accessibilityLabel={a11y} style={styles.row} testID={`compose-person-${person.profileId}`}>
        {content}
        <AppText color="neutralMuted" testID={`compose-person-included-${person.profileId}`} variant="meta">
          {COMPOSE_COPY.alreadyIncluded}
        </AppText>
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={a11y}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
      testID={`compose-person-${person.profileId}`}
    >
      {content}
      <CheckBox checked={checked} />
    </Pressable>
  );
}

export function AudienceStep(props: Props) {
  const {
    canWholeSociety,
    fetchingNext,
    notice,
    noticeAction = null,
    onEndReached,
    onRetryPeople,
    onRetryTeams,
    onSearchChange,
    onTogglePerson,
    onToggleTeam,
    onToggleWholeSociety,
    people,
    peopleError,
    peopleLoading,
    query,
    search,
    selectedPersonIds,
    selectedTeamIds,
    summaryLine,
    teams,
    teamsError,
    teamsLoading,
    wholeSociety,
  } = props;

  const header = (
    <View style={styles.header}>
      {notice ? (
        <ComposeNotice
          action={noticeAction ? { ...noticeAction, testID: "compose-audience-notice-action" } : null}
          testID="compose-audience-notice"
          text={notice}
        />
      ) : null}

      {canWholeSociety ? (
        /* Screen 02: casella a sinistra, titolo nero e helper grigio (Foundation). */
        <Pressable
          accessibilityLabel={`${COMPOSE_COPY.wholeSociety}, ${COMPOSE_COPY.wholeSocietyHelper}`}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: wholeSociety }}
          onPress={() => onToggleWholeSociety(!wholeSociety)}
          style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
          testID="compose-whole-society"
        >
          <CheckBox checked={wholeSociety} />
          <View style={styles.personText}>
            <AppText color="neutral" variant="bodyLg">
              {COMPOSE_COPY.wholeSociety}
            </AppText>
            <AppText color="neutralMuted" variant="meta">
              {COMPOSE_COPY.wholeSocietyHelper}
            </AppText>
          </View>
        </Pressable>
      ) : null}

      {wholeSociety ? (
        <AppText color="neutralMuted" testID="compose-whole-society-summary" variant="bodySm">
          {COMPOSE_COPY.wholeSocietySummary}
        </AppText>
      ) : (
        <>
          <View style={styles.section}>
            <AppText accessibilityRole="header" color="neutral" variant="titleSm">
              {COMPOSE_COPY.teamsTitle}
            </AppText>
            {teamsError ? (
              <View style={styles.inlineState}>
                <AppText color="neutralMuted" variant="bodySm">
                  {COMPOSE_COPY.teamsLoadError}
                </AppText>
                <Button label={COMPOSE_COPY.retry} onPress={onRetryTeams} size="sm" variant="neutralOutline" />
              </View>
            ) : teamsLoading ? (
              <ActivityIndicator color={colors.accent} style={styles.spinner} />
            ) : (
              teams.map((team, index) => (
                <View key={team.teamId} style={index > 0 ? styles.divider : null}>
                  <TeamRow
                    checked={selectedTeamIds.includes(team.teamId)}
                    onPress={() => onToggleTeam(team.teamId)}
                    team={team}
                  />
                </View>
              ))
            )}
            {summaryLine ? (
              <View style={styles.summary}>
                <AppText color="neutralMuted" testID="compose-audience-summary" variant="meta">
                  {summaryLine}
                </AppText>
              </View>
            ) : null}
          </View>

          <View style={styles.section}>
            <AppText accessibilityRole="header" color="neutral" variant="titleSm">
              {COMPOSE_COPY.peopleTitle}
            </AppText>
            <SearchField
              onChangeText={onSearchChange}
              onClear={() => onSearchChange("")}
              placeholder={COMPOSE_COPY.searchPerson}
              testID="compose-people-search"
              value={search}
            />
          </View>
        </>
      )}
    </View>
  );

  const empty = wholeSociety ? null : peopleError ? (
    <View style={styles.inlineState}>
      <AppText color="neutralMuted" variant="bodySm">
        {COMPOSE_COPY.peopleLoadError}
      </AppText>
      <Button label={COMPOSE_COPY.retry} onPress={onRetryPeople} size="sm" variant="neutralOutline" />
    </View>
  ) : peopleLoading ? (
    <ActivityIndicator color={colors.accent} style={styles.spinner} />
  ) : (
    <AppText color="neutralMuted" style={styles.emptyText} testID="compose-people-empty" variant="bodySm">
      {query ? COMPOSE_COPY.noPeopleFound : teams.length === 0 ? COMPOSE_COPY.noRecipients : COMPOSE_COPY.noPeopleFound}
    </AppText>
  );

  const footer =
    !wholeSociety && summaryLine ? (
      <View style={styles.helper}>
        <Ionicons color={colors.textNeutralMuted} name="information-circle-outline" size={18} />
        <AppText color="neutralMuted" style={styles.helperText} variant="meta">
          {COMPOSE_COPY.duplicatesHelper}
        </AppText>
      </View>
    ) : fetchingNext ? (
      <ActivityIndicator color={colors.accent} style={styles.spinner} />
    ) : null;

  return (
    <FlatList
      ItemSeparatorComponent={() => <View style={styles.divider} />}
      ListEmptyComponent={empty}
      ListFooterComponent={footer}
      ListHeaderComponent={header}
      contentContainerStyle={styles.content}
      data={wholeSociety ? [] : people}
      keyExtractor={(person) => person.profileId}
      keyboardShouldPersistTaps="handled"
      onEndReached={onEndReached}
      onEndReachedThreshold={0.4}
      renderItem={({ item }) => (
        <PersonRow
          checked={selectedPersonIds.includes(item.profileId)}
          onPress={() => onTogglePerson(item.profileId)}
          person={item}
        />
      )}
      testID="compose-audience-list"
    />
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: "center",
    backgroundColor: colors.inputBackground,
    borderColor: colors.border,
    borderRadius: radius[4],
    borderWidth: 1,
    height: 22,
    justifyContent: "center",
    width: 22,
  },
  boxChecked: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  content: {
    paddingBottom: spacing[32],
    paddingHorizontal: spacing[20],
  },
  divider: {
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  emptyText: {
    paddingVertical: spacing[16],
  },
  header: {
    gap: spacing[16],
    paddingBottom: spacing[4],
  },
  helper: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing[8],
    paddingTop: spacing[12],
  },
  helperText: {
    flex: 1,
  },
  inlineState: {
    alignItems: "flex-start",
    gap: spacing[8],
    paddingVertical: spacing[8],
  },
  personText: {
    flex: 1,
    gap: spacing[4],
  },
  pressed: {
    opacity: 0.7,
  },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    minHeight: sizes.touchTarget,
    paddingVertical: spacing[8],
  },
  rowTitle: {
    flex: 1,
  },
  section: {
    gap: spacing[4],
  },
  spinner: {
    paddingVertical: spacing[16],
  },
  summary: {
    paddingTop: spacing[4],
  },
});
