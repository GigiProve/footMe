/**
 * Tab Messaggi → Comunicazioni (DAS-REV-36 §15, §22, §24; screen 01, 05, 06, 07).
 *
 * Dataset proprio, separato dalle Chat (§12): lista paginata dal server
 * (keyset), filtro Tutte / Non lette e ricerca applicati dal server sul solo
 * insieme ricevuto e disponibile. La chiave contiene filtro e query: una
 * risposta della query precedente non può sovrascrivere quella nuova (§22).
 * Header, tab, ricerca e filtri restano in ogni stato; solo il corpo cambia.
 *
 * Il filtro vive nella schermata Messaggi (sopravvive al dettaglio e al cambio
 * tab); il ritorno dal dettaglio rilegge la lista al focus, così una riga letta
 * esce da Non lette senza forzare Tutte (§15, QA-019).
 */
import { useEffect, useRef } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";

import { colors, spacing } from "../../../theme/tokens";
import { AppText, Button } from "../../../ui";
import { InboxSkeleton } from "../../messaging/components/InboxSkeleton";
import { trackCommunicationsInboxOpened, trackCommunicationsSearchUsed } from "../communications-analytics";
import { COMMUNICATIONS_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import { inboxBodyState, nextCursorOf, uniqueCommunications } from "../communications-presentation";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import { fetchMyCommunicationsPage, isAccessDeniedError } from "../communications-service";
import type {
  CommunicationCursor,
  CommunicationFilter,
  CommunicationsPage,
  MyCommunicationRow,
} from "../communications-types";
import { CommunicationFilterChips } from "./CommunicationFilterChips";
import { CommunicationRow } from "./CommunicationRow";

type Props = {
  filter: CommunicationFilter;
  onChangeFilter: (filter: CommunicationFilter) => void;
  profileId: string;
  /** Già con debounce (InboxSearchBar). */
  query: string;
};

export function CommunicationsInboxPane({ filter, onChangeFilter, profileId, query }: Props) {
  const router = useRouter();
  const trimmed = query.trim();

  const list = useInfiniteQuery<
    CommunicationsPage<MyCommunicationRow>,
    Error,
    InfiniteData<CommunicationsPage<MyCommunicationRow>, CommunicationCursor | null>,
    readonly unknown[],
    CommunicationCursor | null
  >({
    enabled: !!profileId,
    getNextPageParam: (last) => nextCursorOf(last),
    initialPageParam: null,
    queryFn: ({ pageParam }) => fetchMyCommunicationsPage({ cursor: pageParam, filter, query: trimmed }),
    queryKey: COMMUNICATIONS_QK.myList(profileId, filter, trimmed),
    retry: (count, error) => !isAccessDeniedError(error) && count < 2,
  });

  const rows = uniqueCommunications(list.data?.pages.flatMap((page) => page.items) ?? []);
  const body = inboxBodyState({
    filter,
    hasData: !!list.data,
    isError: list.isError,
    isLoading: list.isLoading,
    query: trimmed,
    rowCount: rows.length,
  });

  useEffect(() => {
    trackCommunicationsInboxOpened();
  }, []);

  /* §26: ricerca usata, senza la query in chiaro; una volta per query. */
  const trackedQuery = useRef<string | null>(null);
  const firstPageLoaded = !!list.data;
  useEffect(() => {
    if (trimmed && firstPageLoaded && trackedQuery.current !== trimmed) {
      trackedQuery.current = trimmed;
      trackCommunicationsSearchUsed(filter, rows.length > 0);
    }
  }, [filter, firstPageLoaded, rows.length, trimmed]);

  function openDetail(row: MyCommunicationRow) {
    router.push(COMMUNICATIONS_HREFS.myDetail(row.communicationId) as never);
  }

  return (
    <View style={styles.root}>
      <CommunicationFilterChips onChange={onChangeFilter} value={filter} />

      {body === "loading" ? <InboxSkeleton /> : null}

      {body === "error" ? (
        <View accessibilityLiveRegion="polite" style={styles.state} testID="communications-error">
          <AppText color="neutral" style={styles.centered} variant="bodyLg">
            {COMMUNICATIONS_COPY.loadError}
          </AppText>
          <Button
            label={COMMUNICATIONS_COPY.retry}
            onPress={() => void list.refetch()}
            style={styles.retry}
            testID="communications-retry"
            variant="primary"
          />
        </View>
      ) : null}

      {body === "empty" ? (
        <View style={styles.state} testID="communications-empty">
          <AppText color="neutral" style={styles.centered} variant="titleMd">
            {COMMUNICATIONS_COPY.emptyTitle}
          </AppText>
          <AppText color="neutralMuted" style={styles.centered} variant="bodySm">
            {COMMUNICATIONS_COPY.emptyBody}
          </AppText>
        </View>
      ) : null}

      {body === "unread_empty" || body === "search_empty" ? (
        <View style={styles.state} testID={`communications-${body}`}>
          <AppText color="neutral" style={styles.centered} variant="titleMd">
            {body === "unread_empty" ? COMMUNICATIONS_COPY.unreadEmptyTitle : COMMUNICATIONS_COPY.searchEmptyTitle}
          </AppText>
        </View>
      ) : null}

      {body === "list" ? (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.communicationId}
          keyboardShouldPersistTaps="handled"
          onEndReached={() => {
            if (list.hasNextPage && !list.isFetchingNextPage) {
              void list.fetchNextPage({ cancelRefetch: false });
            }
          }}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              onRefresh={() => void list.refetch()}
              refreshing={list.isRefetching && !list.isFetchingNextPage}
              tintColor={colors.accent}
            />
          }
          renderItem={({ index, item }) => (
            <CommunicationRow onPress={() => openDetail(item)} row={item} showDivider={index > 0} />
          )}
          style={styles.list}
          testID="communications-list"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  centered: {
    textAlign: "center",
  },
  list: {
    flex: 1,
  },
  retry: {
    alignSelf: "stretch",
    marginTop: spacing[16],
  },
  root: {
    flex: 1,
    gap: spacing[8],
  },
  state: {
    alignItems: "center",
    gap: spacing[8],
    paddingHorizontal: spacing[24],
    paddingTop: spacing[48],
  },
});
