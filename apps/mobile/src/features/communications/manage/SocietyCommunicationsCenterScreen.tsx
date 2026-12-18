/**
 * Centro Comunicazioni della Società (DAS-REV-36 §19, DAS-REV-39 §10; screen 01).
 *
 * Una sola lista amministrativa con `TabBar` Tutte | Bozze | Programmate |
 * Inviate (mai bottoni), ricerca combinabile con il filtro, «Crea
 * comunicazione» in fondo. Le righe parlano per stato (§10): la bozza dice
 * «Bozza · Aggiornata alle 15:42» e, senza titolo, «Bozza senza titolo»; la
 * programmata «Programmata · Domani, 09:00» con «N destinatari attuali» solo
 * se il server lo porta, e «Invio non effettuato» se il worker non ha
 * pubblicato; l'inviata il conteggio storico e «Inviata oggi alle 15:00».
 * Nessun unread, ultimo lettore o activity: la Dashboard non è una Inbox
 * (§19, QA-007).
 *
 * Bozze e Programmate esistono solo per chi ha `can_draft` (decisione 2): per
 * gli altri le due tab non compaiono. Filtro e ricerca sono nella chiave della
 * query: la risposta lenta di un'altra vista non sostituisce quella corrente,
 * e la paginazione usa il cursore `(data rilevante, id)` del server (QA-004).
 *
 * Tap: la bozza riapre il composer, la programmata e l'inviata il dettaglio
 * amministrativo (§10). Tornare indietro riporta qui con filtro, ricerca e
 * scroll intatti: la schermata resta montata sotto (QA-008).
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
import { AppText, Button, SearchField, TabBar } from "../../../ui";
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
import { COMMUNICATIONS_COPY, COMPOSE_COPY, LIFECYCLE_COPY } from "../communications-copy";
import { COMMUNICATIONS_QK } from "../communications-keys";
import {
  centerBodyState,
  centerEmptyCopy,
  centerRowLines,
  centerTabs,
  effectiveCenterFilter,
  nextCenterCursorOf,
  uniqueCommunications,
} from "../communications-presentation";
import { COMMUNICATIONS_HREFS } from "../communications-routes";
import { fetchSocietyCommunicationsPage, isAccessDeniedError } from "../communications-service";
import type {
  CenterCursor,
  CenterStatusFilter,
  SocietyCommunicationRow,
  SocietyCommunicationsPage,
} from "../communications-types";

const SEARCH_DEBOUNCE_MS = 300;

const STATUS_ICON = {
  draft: "document-text-outline",
  scheduled: "calendar-outline",
  sent: "paper-plane-outline",
} as const;

function CenterRow({ onPress, row, showDivider }: { onPress: () => void; row: SocietyCommunicationRow; showDivider: boolean }) {
  const lines = centerRowLines(row);

  return (
    <Pressable
      accessibilityLabel={lines.accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, showDivider ? styles.rowDivider : null, pressed ? styles.pressed : null]}
      testID={`society-communication-row-${row.communicationId}`}
    >
      <Ionicons color={colors.accent} name={STATUS_ICON[row.status]} size={22} />
      <View style={styles.rowText}>
        <AppText color="neutral" numberOfLines={2} variant="titleSm">
          {lines.title}
        </AppText>
        {lines.meta ? (
          <AppText color="neutralMuted" variant="meta">
            {lines.meta}
          </AppText>
        ) : null}
        <View style={styles.statusLine}>
          {/* Il fallimento si riconosce da icona e testo, non solo dal colore (§22, §31). */}
          {lines.failed ? <Ionicons color={colors.danger} name="alert-circle" size={14} /> : null}
          <AppText color={lines.failed ? "danger" : "neutralMuted"} style={styles.statusText} variant="meta">
            {lines.status}
          </AppText>
        </View>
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

  const [filter, setFilter] = useState<CenterStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  /** Ultimo `can_draft` noto: tiene stabili le tab mentre la nuova vista si carica. */
  const [canDraftKnown, setCanDraftKnown] = useState<boolean | null>(null);

  /* §10, §22: debounce; la query è nella chiave, una risposta vecchia non vince. */
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const status = effectiveCenterFilter(filter, canDraftKnown);

  const list = useInfiniteQuery<
    SocietyCommunicationsPage,
    Error,
    InfiniteData<SocietyCommunicationsPage, CenterCursor | null>,
    readonly unknown[],
    CenterCursor | null
  >({
    enabled: !!clubId && !!actorId,
    getNextPageParam: (last) => nextCenterCursorOf(last),
    initialPageParam: null,
    queryFn: ({ pageParam }) =>
      fetchSocietyCommunicationsPage({ clubId: clubId as string, cursor: pageParam, query, status }),
    queryKey: COMMUNICATIONS_QK.societyList(actorId, clubId ?? "", status, query),
    retry: (count, error) => !isAccessDeniedError(error) && count < 1,
    staleTime: STALE_MS.operational,
  });

  const firstPage = list.data?.pages[0];

  /* Aggiustato durante il render, non in un effetto. */
  if (firstPage && firstPage.canDraft !== canDraftKnown) {
    setCanDraftKnown(firstPage.canDraft);
  }

  const rows = uniqueCommunications(list.data?.pages.flatMap((page) => page.items) ?? []);
  const revoked = isAccessDeniedError(list.error);
  const canSend = firstPage?.canSend === true;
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

  if (body === "error" && !query && status === "all") {
    return shell(
      connection === "offline" ? (
        <DashboardGlobalOffline body={COMMUNICATIONS_COPY.centerOfflineBody} onRetry={() => void list.refetch()} />
      ) : (
        <DashboardGlobalError
          body={COMMUNICATIONS_COPY.loadError}
          onRetry={() => void list.refetch()}
          title={COMMUNICATIONS_COPY.centerLoadErrorTitle}
        />
      ),
    );
  }

  /* DAS-REV-37 §5: il vuoto vero porta la CTA nel corpo, solo a chi può inviare. */
  if (body === "empty" && status === "all") {
    return shell(
      <DashboardGlobalEmpty
        copy={{
          actionLabel: COMPOSE_COPY.createCommunication,
          body: COMMUNICATIONS_COPY.centerEmptyBody,
          icon: "megaphone-outline",
          title: LIFECYCLE_COPY.emptyAll,
        }}
        onAction={canSend ? startCreate : null}
      />,
    );
  }

  const empty = centerEmptyCopy(status);
  /* Senza `can_draft` la lista è fatta solo di inviate: una barra Tutte | Inviate non direbbe nulla. */
  const tabs = canDraftKnown === true ? centerTabs(true) : [];

  const listHeader = (
    <View>
      {connection === "offline" ? <DashboardOfflineNotice /> : null}
      {body === "loading" ? <DashboardSkeleton /> : null}
      {body === "error" ? (
        <DashboardGlobalError
          body={COMMUNICATIONS_COPY.loadError}
          onRetry={() => void list.refetch()}
          title={COMMUNICATIONS_COPY.centerLoadErrorTitle}
        />
      ) : null}
      {body === "search_empty" ? (
        <View accessibilityLiveRegion="polite" style={styles.emptyBlock} testID="society-communications-search-empty">
          <AppText color="neutral" variant="titleSm">
            {LIFECYCLE_COPY.noResultsTitle}
          </AppText>
          <AppText color="neutralMuted" variant="bodySm">
            {LIFECYCLE_COPY.noResultsBody}
          </AppText>
        </View>
      ) : null}
      {body === "empty" ? (
        <View accessibilityLiveRegion="polite" style={styles.emptyBlock} testID="society-communications-filter-empty">
          <AppText color="neutral" variant="titleSm">
            {empty.title}
          </AppText>
          {empty.body ? (
            <AppText color="neutralMuted" variant="bodySm">
              {empty.body}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {header}

      <View style={styles.controls}>
        <SearchField
          onChangeText={setSearch}
          onClear={() => setSearch("")}
          placeholder={COMMUNICATIONS_COPY.centerSearchPlaceholder}
          style={styles.search}
          testID="society-communications-search"
          value={search}
        />
      </View>
      {tabs.length > 0 ? (
        <TabBar active={status} items={tabs} onChange={setFilter} style={styles.tabs} testID="society-communications-tabs" />
      ) : null}

      <FlatList
        contentContainerStyle={[styles.content, { paddingBottom: spacing[32] }]}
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
            onPress={() =>
              router.push(
                (item.status === "draft"
                  ? COMMUNICATIONS_HREFS.editDraft(clubId, item.communicationId)
                  : COMMUNICATIONS_HREFS.societyDetail(clubId, item.communicationId)) as never,
              )
            }
            row={item}
            showDivider={index > 0}
          />
        )}
        testID="society-communications-list"
      />

      {canSend ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing[12] }]}>
          <Button
            fullWidth
            label={COMPOSE_COPY.createCommunication}
            onPress={startCreate}
            size="md"
            testID="society-communications-create"
            variant="primary"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing[20],
  },
  controls: {
    paddingHorizontal: spacing[20],
  },
  emptyBlock: {
    gap: spacing[4],
    paddingVertical: spacing[24],
  },
  footer: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing[20],
    paddingTop: spacing[12],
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
  search: {
    marginBottom: spacing[8],
    marginTop: spacing[12],
  },
  statusLine: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[4],
  },
  statusText: {
    flexShrink: 1,
  },
  supporting: {
    marginTop: spacing[4],
  },
  tabs: {
    marginBottom: spacing[4],
  },
});
