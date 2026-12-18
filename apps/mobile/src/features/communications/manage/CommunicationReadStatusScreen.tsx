/**
 * Stato lettura (DAS-REV-38 §8, §10, §11, §24, §27, §28; screen 02, 03, 12).
 *
 * Vista focalizzata figlia del dettaglio amministrativo: freccia indietro,
 * nessuna bottom navigation, nessuna KPI card, percentuale, grafico o
 * indicatore di wizard. Sotto il titolo la summary compatta («19 lette · 7
 * non lette» / «26 destinatari») è quella GLOBALE del server: non cambia con
 * ricerca o filtro e non si ricava mai dalle righe caricate (§11).
 *
 * Lista nominativa paginata dal server (`fetchCommunicationReadStatus`, keyset)
 * in una FlatList; filtro Tutti | Lette | Non lette e ricerca «Cerca persona»
 * vivono nella chiave della query e si conservano a vicenda (§10). Righe,
 * sezioni e stati vuoti sono derivati in `read-status-model.ts`.
 *
 * Aprire questa pagina non scrive read_at (§7, QA-015). Nessun realtime
 * (decisione di prodotto): si rilegge al ritorno sulla pagina, quando l'app
 * torna attiva e con il pull-to-refresh. Se l'accesso amministrativo manca
 * (QA-029) si rimuovono i dati amministrativi della Società dalla cache e si
 * ferma ogni nuova richiesta o pagina: nessun ripiego sulla copia personale.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, radius, sizes, spacing } from "../../../theme/tokens";
import { AppText, Avatar, Button, SearchField, Skeleton } from "../../../ui";
import { useSession } from "../../auth/use-session";
import { useRefetchOnActive } from "../../blocking/use-refetch-on-active";
import { trackCommunicationReadFilterUsed, trackCommunicationReadStatusOpened } from "../communications-analytics";
import { COMMUNICATIONS_COPY, READ_SHARE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import { fetchCommunicationReadStatus, isAccessDeniedError } from "../communications-service";
import type { ReadStatusFilter, ReadStatusPage, ReadStatusRow } from "../communications-types";
import {
  READ_STATUS_FILTERS,
  buildReadStatusItems,
  filteredOf,
  personContext,
  readAtLines,
  readStatusBodyState,
  readStatusProfileHref,
  rowAccessibilityLabel,
  summaryOf,
  uniqueReadRows,
  type ReadStatusListItem,
} from "./read-status-model";

const SEARCH_DEBOUNCE_MS = 300;
const SKELETON_ROWS = [0, 1, 2, 3, 4];

type Props = {
  communicationId: string;
};

function StatusCell({ row }: { row: ReadStatusRow }) {
  const lines = row.readAt ? readAtLines(row.readAt) : [READ_SHARE_COPY.unread];

  return (
    <View style={styles.status}>
      {lines.map((line) => (
        <AppText color="neutralMuted" key={line} style={styles.statusText} variant="meta">
          {line}
        </AppText>
      ))}
    </View>
  );
}

function PersonRow({
  onOpen,
  row,
  showDivider,
}: {
  onOpen: (row: ReadStatusRow) => void;
  row: ReadStatusRow;
  showDivider: boolean;
}) {
  const context = personContext(row);
  const content = (
    <>
      <Avatar name={row.fullName} size="sm" uri={row.avatarUrl ?? undefined} />
      <View style={styles.personText}>
        <AppText color="neutral" numberOfLines={2} variant="bodyLg">
          {row.fullName}
        </AppText>
        {context ? (
          <AppText color="neutralMuted" numberOfLines={2} variant="meta">
            {context}
          </AppText>
        ) : null}
      </View>
      <StatusCell row={row} />
    </>
  );
  const rowStyle = [styles.row, showDivider ? styles.rowDivider : null];

  /* §10: profilo non apribile → riga non interattiva. Il PNG (screen 02) non
     ha chevron nemmeno sulle righe apribili: il tap resta, annunciato dall'hint. */
  if (!row.profileOpenable) {
    return (
      <View accessible accessibilityLabel={rowAccessibilityLabel(row)} style={rowStyle} testID={`read-status-row-${row.profileId}`}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={rowAccessibilityLabel(row)}
      accessibilityHint="Apre il profilo"
      accessibilityRole="button"
      onPress={() => onOpen(row)}
      style={({ pressed }) => [rowStyle, pressed ? styles.pressed : null]}
      testID={`read-status-row-${row.profileId}`}
    >
      {content}
    </Pressable>
  );
}

function LoadingRows() {
  return (
    <View accessibilityLabel="Caricamento stato lettura" style={styles.skeleton} testID="read-status-loading">
      {SKELETON_ROWS.map((index) => (
        <View key={index} style={styles.skeletonRow}>
          <Skeleton.Circle style={styles.skeletonAvatar} />
          <View style={styles.skeletonText}>
            <Skeleton.Row style={styles.skeletonName} />
            <Skeleton.Row style={styles.skeletonMeta} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function CommunicationReadStatusScreen({ communicationId }: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ clubId?: string }>();
  const clubId = typeof params.clubId === "string" ? params.clubId : "";
  const { profile } = useSession();
  const actorId = profile?.id ?? "";

  const [filter, setFilter] = useState<ReadStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [revoked, setRevoked] = useState(false);

  /* §11: debounce; la query è nella chiave, una risposta vecchia non vince. */
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [search]);

  const list = useInfiniteQuery<
    ReadStatusPage,
    Error,
    InfiniteData<ReadStatusPage, string | null>,
    readonly unknown[],
    string | null
  >({
    enabled: !!actorId && !!clubId && !!communicationId && !revoked,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    initialPageParam: null,
    /* Il vecchio risultato resta visibile (attenuato) mentre arriva il nuovo,
       ma solo per lo stesso account, Società e avviso: mai un altro ambito. */
    placeholderData: (previous, previousQuery) => {
      const key = previousQuery?.queryKey;

      return key && key[1] === actorId && key[2] === clubId && key[4] === communicationId ? previous : undefined;
    },
    queryFn: ({ pageParam }) =>
      fetchCommunicationReadStatus({ clubId, communicationId, cursor: pageParam, filter, query }),
    queryKey: COMMUNICATIONS_QK.societyReads(actorId, clubId, communicationId, filter, query),
    retry: (count, error) => !isAccessDeniedError(error) && count < 1,
  });

  const { refetch } = list;
  const accessLost = isAccessDeniedError(list.error);
  const denied = !clubId || revoked || accessLost;

  /* §10, §27, QA-029: la revoca è a senso unico per questa schermata (stato
     derivato, aggiornato in render): spegne `enabled`, quindi nessuna nuova
     richiesta, pagina o rilettura dopo la perdita dell'accesso. */
  if (accessLost && !revoked) {
    setRevoked(true);
  }

  /* …e via nomi e count protetti da TUTTA la famiglia amministrativa della Società. */
  useEffect(() => {
    if (accessLost && actorId && clubId) {
      queryClient.removeQueries({ queryKey: COMMUNICATIONS_QK.society(actorId, clubId) });
    }
  }, [accessLost, actorId, clubId, queryClient]);

  /* §24: le letture altrui non arrivano in realtime: si rilegge al ritorno e
     in foreground. refetch() ignora `enabled`, quindi si ferma con la revoca. */
  const focusedOnce = useRef(false);
  /* useCallback necessario: useFocusEffect riesegue a ogni nuova identità. */
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      if (!revoked) {
        void refetch();
      }
    }, [refetch, revoked]),
  );
  useRefetchOnActive(() => {
    if (!revoked) {
      void refetch();
    }
  });

  const tracked = useRef(false);
  const hasData = !!list.data;
  useEffect(() => {
    if (hasData && !tracked.current) {
      tracked.current = true;
      trackCommunicationReadStatusOpened();
    }
  }, [hasData]);

  const pages = list.data?.pages;
  const summary = summaryOf(pages);
  const filtered = filteredOf(pages);
  const rows = uniqueReadRows(pages?.flatMap((page) => page.items) ?? []);
  const items = buildReadStatusItems({ filter, filtered, rows });
  const body = readStatusBodyState({
    denied,
    filter,
    hasData,
    isError: list.isError,
    query,
    rowCount: rows.length,
  });
  const refreshFailed = list.isRefetchError && !list.isFetchNextPageError;

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    /* §8: back ritorna al dettaglio amministrativo della stessa comunicazione. */
    router.replace(
      (clubId ? COMMUNICATIONS_HREFS.societyDetail(clubId, communicationId) : COMMUNICATIONS_HREFS.center()) as never,
    );
  };

  const changeFilter = (next: ReadStatusFilter) => {
    if (next === filter) return;
    setFilter(next);
    trackCommunicationReadFilterUsed(next, !!query);
  };

  const openProfile = (row: ReadStatusRow) => {
    router.push(readStatusProfileHref(row.profileId) as never);
  };

  const showControls = body !== "denied" && body !== "initial_error";

  const retry = (
    <Button
      label={READ_SHARE_COPY.retry}
      onPress={() => void refetch()}
      style={styles.stateAction}
      testID="read-status-retry"
      variant="primary"
    />
  );

  const renderItem = ({ item }: { item: ReadStatusListItem }) =>
    item.kind === "section" ? (
      <AppText
        accessibilityRole="header"
        color="neutral"
        style={styles.sectionTitle}
        testID={`read-status-section-${item.section}`}
        variant="titleSm"
      >
        {item.section === "read" ? READ_SHARE_COPY.sectionRead(item.count) : READ_SHARE_COPY.sectionUnread(item.count)}
      </AppText>
    ) : (
      <PersonRow onOpen={openProfile} row={item.row} showDivider={item.showDivider} />
    );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable
          accessibilityLabel={READ_SHARE_COPY.back}
          accessibilityRole="button"
          hitSlop={8}
          onPress={goBack}
          style={styles.back}
          testID="read-status-back"
        >
          <Ionicons color={colors.textNeutral} name="arrow-back" size={22} />
        </Pressable>
      </View>

      {body === "denied" ? (
        <View style={styles.state} testID="read-status-unavailable">
          <AppText color="neutral" style={styles.centered} variant="titleMd">
            {COMMUNICATIONS_COPY.centerNotAuthorizedTitle}
          </AppText>
          <AppText color="neutralMuted" style={styles.centered} variant="bodySm">
            {COMMUNICATIONS_COPY.centerNotAuthorizedBody}
          </AppText>
          <Button
            label={COMMUNICATIONS_COPY.backToDashboard}
            onPress={() => router.replace("/(tabs)/dashboard" as never)}
            style={styles.stateAction}
            variant="secondary"
          />
        </View>
      ) : (
        <>
          <View style={styles.titleBlock}>
            <AppText accessibilityRole="header" color="neutral" variant="screenTitle">
              {READ_SHARE_COPY.readStatusTitle}
            </AppText>
            {summary ? (
              <View testID="read-status-summary">
                <AppText color="neutral" variant="titleSm">
                  {READ_SHARE_COPY.summaryLine(summary.readCount, summary.unreadCount)}
                </AppText>
                <AppText color="neutralMuted" variant="meta">
                  {READ_SHARE_COPY.recipientsLine(summary.recipientCount)}
                </AppText>
              </View>
            ) : null}
          </View>

          {body === "initial_error" ? (
            <View accessibilityLiveRegion="polite" style={styles.state} testID="read-status-error">
              <View style={styles.errorBadge}>
                <Ionicons color={colors.textNeutralMuted} name="alert-outline" size={20} />
              </View>
              <AppText color="neutralMuted" style={styles.centered} variant="bodyLg">
                {READ_SHARE_COPY.loadError}
              </AppText>
              {retry}
            </View>
          ) : null}

          {showControls ? (
            <View style={styles.controls}>
              <SearchField
                onChangeText={setSearch}
                onClear={() => setSearch("")}
                placeholder={READ_SHARE_COPY.searchPerson}
                testID="read-status-search"
                value={search}
              />
              <View accessibilityRole="radiogroup" style={styles.filters}>
                {READ_STATUS_FILTERS.map((option) => (
                  <Button
                    accessibilityLabel={`Filtro ${option.label}`}
                    key={option.value}
                    label={option.label}
                    onPress={() => changeFilter(option.value)}
                    selected={filter === option.value}
                    size="sm"
                    style={styles.filter}
                    testID={`read-status-filter-${option.value}`}
                    variant="chipAction"
                  />
                ))}
              </View>
              {refreshFailed ? (
                <View accessibilityLiveRegion="polite" style={styles.notice} testID="read-status-refresh-error">
                  <Ionicons color={colors.textNeutralMuted} name="information-circle-outline" size={18} />
                  <AppText color="neutralMuted" style={styles.noticeText} variant="meta">
                    {READ_SHARE_COPY.refreshError}
                  </AppText>
                </View>
              ) : null}
            </View>
          ) : null}

          {body === "loading" ? <LoadingRows /> : null}

          {body === "query_error" ? (
            <View accessibilityLiveRegion="polite" style={styles.state} testID="read-status-query-error">
              <AppText color="neutralMuted" style={styles.centered} variant="bodyLg">
                {READ_SHARE_COPY.loadError}
              </AppText>
              {retry}
            </View>
          ) : null}

          {body === "no_results" ? (
            <View style={styles.state} testID="read-status-no-results">
              <AppText color="neutral" style={styles.centered} variant="titleMd">
                {READ_SHARE_COPY.noResultsTitle}
              </AppText>
              <AppText color="neutralMuted" style={styles.centered} variant="bodySm">
                {READ_SHARE_COPY.noResultsBody}
              </AppText>
            </View>
          ) : null}

          {body === "empty_read" || body === "empty_unread" ? (
            <View style={styles.state} testID={`read-status-${body}`}>
              <AppText color="neutralMuted" style={styles.centered} variant="bodyLg">
                {body === "empty_read" ? READ_SHARE_COPY.emptyRead : READ_SHARE_COPY.emptyUnread}
              </AppText>
            </View>
          ) : null}

          {body === "list" ? (
            <FlatList
              ListFooterComponent={
                list.isFetchingNextPage ? (
                  <ActivityIndicator color={colors.accent} style={styles.spinner} />
                ) : list.isFetchNextPageError ? (
                  <View style={styles.footerError} testID="read-status-next-error">
                    <AppText color="neutralMuted" style={styles.centered} variant="meta">
                      {READ_SHARE_COPY.loadError}
                    </AppText>
                    <Button
                      label={READ_SHARE_COPY.retry}
                      onPress={() => void list.fetchNextPage()}
                      size="sm"
                      variant="neutralOutline"
                    />
                  </View>
                ) : null
              }
              ListHeaderComponent={
                query ? (
                  <AppText color="neutralMuted" style={styles.results} testID="read-status-results" variant="meta">
                    {READ_SHARE_COPY.results(filtered?.total ?? rows.length)}
                  </AppText>
                ) : null
              }
              contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + spacing[32] }]}
              data={items}
              keyExtractor={(item) => item.key}
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              onEndReached={() => {
                if (list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError) {
                  void list.fetchNextPage({ cancelRefetch: false });
                }
              }}
              onEndReachedThreshold={0.4}
              refreshControl={
                <RefreshControl
                  onRefresh={() => void refetch()}
                  refreshing={list.isRefetching && !list.isFetchingNextPage}
                  tintColor={colors.textNeutralMuted}
                />
              }
              renderItem={renderItem}
              style={[styles.list, list.isPlaceholderData ? styles.stale : null]}
              testID="read-status-list"
            />
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  back: {
    alignItems: "center",
    height: sizes.touchTarget,
    justifyContent: "center",
    width: sizes.touchTarget,
  },
  bar: {
    paddingHorizontal: spacing[8],
  },
  centered: {
    textAlign: "center",
  },
  controls: {
    gap: spacing[12],
    paddingBottom: spacing[8],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[16],
  },
  errorBadge: {
    alignItems: "center",
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  filter: {
    flex: 1,
  },
  filters: {
    flexDirection: "row",
    gap: spacing[8],
  },
  footerError: {
    alignItems: "center",
    gap: spacing[8],
    paddingVertical: spacing[16],
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: spacing[20],
  },
  notice: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: spacing[8],
  },
  noticeText: {
    flex: 1,
  },
  personText: {
    flex: 1,
    gap: spacing[4],
  },
  pressed: {
    opacity: 0.7,
  },
  results: {
    paddingTop: spacing[16],
    paddingBottom: spacing[4],
  },
  root: {
    backgroundColor: colors.surface,
    flex: 1,
  },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    minHeight: sizes.touchTarget + spacing[8],
    paddingVertical: spacing[8],
  },
  rowDivider: {
    borderTopColor: colors.divider,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: {
    paddingBottom: spacing[4],
    paddingTop: spacing[16],
  },
  skeleton: {
    gap: spacing[12],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[20],
  },
  skeletonAvatar: {
    height: 32,
    width: 32,
  },
  skeletonMeta: {
    height: 12,
    width: "40%",
  },
  skeletonName: {
    width: "60%",
  },
  skeletonRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
  },
  skeletonText: {
    flex: 1,
  },
  spinner: {
    paddingVertical: spacing[16],
  },
  stale: {
    opacity: 0.5,
  },
  state: {
    alignItems: "center",
    gap: spacing[8],
    paddingHorizontal: spacing[24],
    paddingTop: spacing[48],
  },
  stateAction: {
    alignSelf: "stretch",
    marginTop: spacing[16],
  },
  status: {
    alignItems: "flex-end",
    flexShrink: 0,
    maxWidth: "34%",
  },
  statusText: {
    textAlign: "right",
  },
  titleBlock: {
    gap: spacing[8],
    paddingHorizontal: spacing[20],
    paddingTop: spacing[8],
  },
});
