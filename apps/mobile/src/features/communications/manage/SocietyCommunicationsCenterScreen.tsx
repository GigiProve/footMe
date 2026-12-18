/**
 * Centro Comunicazioni della Società (DAS-REV-36 §19; screen 03).
 *
 * Proiezione amministrativa: titolo, audience storica, destinatari, data di
 * invio e chevron verso il dettaglio amministrativo. Nessun unread, ultimo
 * lettore o activity: la Dashboard non è una Inbox (§19, QA-050). Stessa
 * forma del Centro Gruppi (testata, ricerca, stati Dashboard).
 *
 * «Crea comunicazione» (DAS-REV-37 §5) apre il composer condiviso con la
 * Società contestuale, nella stessa posizione della CTA del Centro Gruppi.
 * Compare solo se il server dice che l'actor può inviare (`can_send`): senza
 * capability è assente, mai disabilitata.
 *
 * Vive nello Stack della tab Dashboard: bottom navigation con Dashboard
 * selezionata (§12).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, spacing } from "../../../theme/tokens";
import { AppText, Button, SearchField } from "../../../ui";
import { useSession } from "../../auth/use-session";
import { STALE_MS } from "../../dashboard/cache/freshness-policy";
import {
  DashboardGlobalEmpty,
  DashboardGlobalError,
  DashboardGlobalOffline,
  DashboardOfflineNotice,
  DashboardSkeleton,
} from "../../dashboard/components/DashboardStates";
import { useDashboardIdentity } from "../../dashboard/identity/use-dashboard-identity";
import { PositionsCenterHeader } from "../../dashboard/positions/components/PositionsCenterHeader";
import { useDashboardConnection } from "../../dashboard/state/use-dashboard-connection";
import { trackSocietyCommunicationsCenterOpened } from "../communications-analytics";
import { COMMUNICATIONS_COPY, COMPOSE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import {
  centerBodyState,
  formatSentLabel,
  nextCursorOf,
  societyRowMeta,
  uniqueCommunications,
} from "../communications-presentation";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import { fetchSocietyCommunicationsPage, isAccessDeniedError } from "../communications-service";
import type { CommunicationCursor, SocietyCommunicationRow, SocietyCommunicationsPage } from "../communications-types";

const SEARCH_DEBOUNCE_MS = 300;

function CenterRow({ onPress, row, showDivider }: { onPress: () => void; row: SocietyCommunicationRow; showDivider: boolean }) {
  const meta = societyRowMeta(row.audienceLabel, row.recipientCount);
  const sent = formatSentLabel(row.publishedAt);

  return (
    <Pressable
      accessibilityLabel={`${row.title}. ${meta}. ${sent}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, showDivider ? styles.rowDivider : null, pressed ? styles.pressed : null]}
      testID={`society-communication-row-${row.communicationId}`}
    >
      <View style={styles.rowText}>
        <AppText color="neutral" variant="titleSm">
          {row.title}
        </AppText>
        <AppText color="neutralMuted" variant="meta">
          {meta}
        </AppText>
        <AppText color="neutralMuted" variant="meta">
          {sent}
        </AppText>
      </View>
      <Ionicons color={colors.textNeutralMuted} name="chevron-forward" size={18} />
    </Pressable>
  );
}

export function SocietyCommunicationsCenterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { profile } = useSession();
  const actorId = profile?.id ?? "";
  const { current, isLoading: identityLoading } = useDashboardIdentity();
  const clubId = current?.kind === "society" ? current.id : null;
  const { connection, reportFailure, reportSuccess } = useDashboardConnection();

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");

  /* §22: debounce; la query è nella chiave, una risposta vecchia non vince. */
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const list = useInfiniteQuery<
    SocietyCommunicationsPage,
    Error,
    InfiniteData<SocietyCommunicationsPage, CommunicationCursor | null>,
    readonly unknown[],
    CommunicationCursor | null
  >({
    enabled: !!clubId && !!actorId,
    getNextPageParam: (last) => nextCursorOf(last),
    initialPageParam: null,
    queryFn: ({ pageParam }) =>
      fetchSocietyCommunicationsPage({ clubId: clubId as string, cursor: pageParam, query }),
    queryKey: COMMUNICATIONS_QK.societyList(actorId, clubId ?? "", query),
    retry: (count, error) => !isAccessDeniedError(error) && count < 1,
    staleTime: STALE_MS.operational,
  });

  const rows = uniqueCommunications(list.data?.pages.flatMap((page) => page.items) ?? []);
  const revoked = isAccessDeniedError(list.error);
  const canSend = list.data?.pages[0]?.canSend === true;
  const startCreate = () => {
    if (clubId) router.push(COMMUNICATIONS_HREFS.compose("dashboard", clubId) as never);
  };

  useEffect(() => {
    trackSocietyCommunicationsCenterOpened();
  }, []);

  useEffect(() => {
    if (list.isSuccess) reportSuccess();
  }, [list.isSuccess, reportSuccess]);

  useEffect(() => {
    if (list.error && !revoked) reportFailure(list.error);
  }, [list.error, reportFailure, revoked]);

  /* §10: una revoca rimuove TUTTI i dati amministrativi di questa Società
     (lista e dettagli), non solo la query corrente (QA-047). */
  useEffect(() => {
    if (revoked && actorId && clubId) {
      queryClient.removeQueries({ queryKey: COMMUNICATIONS_QK.society(actorId, clubId) });
    }
  }, [actorId, clubId, queryClient, revoked]);

  const focusedOnce = useRef(false);
  /* useCallback necessario: useFocusEffect riesegue a ogni nuova identità. */
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      if (actorId && clubId) {
        void queryClient.invalidateQueries({ queryKey: COMMUNICATIONS_QK.society(actorId, clubId) });
      }
    }, [actorId, clubId, queryClient]),
  );

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace("/(tabs)/dashboard" as never);
  };

  const header = (
    <View style={styles.navWrap}>
      <PositionsCenterHeader
        isVerified={current?.isVerified ?? false}
        logoUrl={current?.avatarUrl ?? null}
        name={current?.name ?? ""}
        onBack={goBack}
        title={COMMUNICATIONS_COPY.centerTitle}
      />
      <AppText color="neutralMuted" style={styles.supporting} variant="bodySm">
        {COMMUNICATIONS_COPY.centerSupporting}
      </AppText>
    </View>
  );

  const shell = (content: React.ReactNode) => (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {header}
      {content}
    </View>
  );

  const backToDashboard = () => router.replace("/(tabs)/dashboard" as never);

  if (!clubId && identityLoading) {
    return shell(<DashboardSkeleton />);
  }

  if (!clubId) {
    return shell(
      <DashboardGlobalEmpty
        copy={{
          actionLabel: COMMUNICATIONS_COPY.backToDashboard,
          body: COMMUNICATIONS_COPY.centerNoSociety,
          icon: "business-outline",
          title: COMMUNICATIONS_COPY.centerNotAuthorizedTitle,
        }}
        onAction={backToDashboard}
      />,
    );
  }

  /* §24: permesso negato non è una lista vuota. */
  if (revoked) {
    return shell(
      <DashboardGlobalEmpty
        copy={{
          actionLabel: COMMUNICATIONS_COPY.backToDashboard,
          body: COMMUNICATIONS_COPY.centerNotAuthorizedBody,
          icon: "lock-closed-outline",
          title: COMMUNICATIONS_COPY.centerNotAuthorizedTitle,
        }}
        onAction={backToDashboard}
      />,
    );
  }

  const body = centerBodyState({ hasData: !!list.data, isError: list.isError, query, rowCount: rows.length });

  if (body === "error" && !query) {
    return shell(
      connection === "offline" ? (
        <DashboardGlobalOffline body={COMMUNICATIONS_COPY.centerOfflineBody} onRetry={() => void list.refetch()} />
      ) : (
        <DashboardGlobalError
          body={COMMUNICATIONS_COPY.loadError}
          onRetry={() => void list.refetch()}
          title={COMMUNICATIONS_COPY.loadError}
        />
      ),
    );
  }

  /* DAS-REV-37 §5: il vuoto vero porta la CTA nel corpo, solo a chi può inviare. */
  if (body === "empty") {
    return shell(
      <DashboardGlobalEmpty
        copy={{
          actionLabel: COMPOSE_COPY.createCommunication,
          body: COMMUNICATIONS_COPY.centerEmptyBody,
          icon: "megaphone-outline",
          title: COMMUNICATIONS_COPY.centerEmptyTitle,
        }}
        onAction={canSend ? startCreate : null}
      />,
    );
  }

  const listHeader = (
    <View>
      {connection === "offline" ? <DashboardOfflineNotice /> : null}
      {canSend ? (
        <Button
          fullWidth
          label={`+ ${COMPOSE_COPY.createCommunication}`}
          onPress={startCreate}
          size="md"
          style={styles.headerCta}
          testID="society-communications-create"
          variant="primary"
        />
      ) : null}
      <SearchField
        onChangeText={setSearch}
        onClear={() => setSearch("")}
        placeholder={COMMUNICATIONS_COPY.centerSearchPlaceholder}
        style={styles.search}
        testID="society-communications-search"
        value={search}
      />
      {body === "loading" ? <DashboardSkeleton /> : null}
      {body === "error" ? (
        <DashboardGlobalError
          body={COMMUNICATIONS_COPY.loadError}
          onRetry={() => void list.refetch()}
          title={COMMUNICATIONS_COPY.loadError}
        />
      ) : null}
      {body === "search_empty" ? (
        <View style={styles.searchEmpty} testID="society-communications-search-empty">
          <AppText color="neutral" variant="titleSm">
            {COMMUNICATIONS_COPY.centerSearchEmptyTitle}
          </AppText>
          <AppText color="neutralMuted" variant="bodySm">
            {COMMUNICATIONS_COPY.centerSearchEmptyBody}
          </AppText>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {header}
      <FlatList
        contentContainerStyle={[styles.content, { paddingBottom: spacing[32] + insets.bottom }]}
        data={body === "list" ? rows : []}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(row) => row.communicationId}
        ListHeaderComponent={listHeader}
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
            tintColor={colors.textNeutralMuted}
          />
        }
        renderItem={({ index, item }) => (
          <CenterRow
            onPress={() => router.push(COMMUNICATIONS_HREFS.societyDetail(clubId, item.communicationId) as never)}
            row={item}
            showDivider={index > 0}
          />
        )}
        testID="society-communications-list"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing[20],
  },
  navWrap: {
    paddingHorizontal: spacing[20],
    paddingTop: spacing[8],
  },
  pressed: {
    opacity: 0.7,
  },
  root: {
    backgroundColor: colors.surface,
    flex: 1,
  },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[12],
    minHeight: 64,
    paddingVertical: spacing[14],
  },
  rowDivider: {
    borderTopColor: colors.divider,
    borderTopWidth: 1,
  },
  rowText: {
    flex: 1,
    gap: spacing[4],
  },
  headerCta: {
    marginBottom: spacing[4],
    marginTop: spacing[8],
  },
  search: {
    marginBottom: spacing[8],
    marginTop: spacing[12],
  },
  searchEmpty: {
    gap: spacing[4],
    paddingVertical: spacing[24],
  },
  supporting: {
    marginTop: spacing[4],
  },
});
