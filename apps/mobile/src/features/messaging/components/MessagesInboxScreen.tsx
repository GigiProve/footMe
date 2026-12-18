import { useCallback, useEffect, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";

import { Screen } from "../../../components/ui/screen";
import { useSession } from "../../auth/use-session";
import { useUnreadNotificationsCount } from "../../notifications/use-unread-notifications-count";
import { formatRelativeTime } from "../../../lib/relative-time";
import { colors, radius, sizes, spacing } from "../../../theme/tokens";
import { AppText, Button, EmptyState, HeaderBell, ScreenHeader } from "../../../ui";
import { GROUPS_QK } from "../../dashboard/groups/groups-keys";
import { GROUPS_HREFS } from "../../dashboard/groups/groups-routes";
import { fetchGroupCreateContexts } from "../../dashboard/groups/groups-service";
import { COMMUNICATIONS_COPY, COMPOSE_COPY } from "../../communications/communications-copy";
import { COMMUNICATIONS_QK } from "../../communications/communications-keys";
import { COMMUNICATIONS_HREFS } from "../../communications/communications-routes";
import { fetchCommunicationPublisherSocieties } from "../../communications/communications-service";
import { tabCounterValue } from "../../communications/communications-presentation";
import type { CommunicationFilter } from "../../communications/communications-types";
import { CommunicationsInboxPane } from "../../communications/components/CommunicationsInboxPane";
import { toMembershipPeriodChange } from "../group-chat-presentation";
import { MESSAGING_QK } from "../messaging-keys";
import {
  fetchInboxConversations,
  fetchMessagesAttention,
  markInboxAllRead,
  subscribeToMyGroupPeriods,
  unsubscribeFromConversation,
  type InboxConversation,
} from "../messaging-service";
import {
  buildConversationPreview,
  conversationStatusLabel,
  emptyConversationsLabel,
  filterConversations,
  INBOX_COPY,
  inboxUnreadCount,
  searchConversations,
  type ChatFilter,
} from "../inbox-helpers";
import { ChatFilterChips } from "./ChatFilterChips";
import { ConversationRow } from "./ConversationRow";
import { InboxActionsSheet } from "./InboxActionsSheet";
import { InboxSearchBar } from "./InboxSearchBar";
import { InboxSkeleton } from "./InboxSkeleton";
import { InboxTabBar, type InboxTab } from "./InboxTabBar";
import { NewConversationSheet } from "./NewConversationSheet";

function conversationTimestamp(conversation: InboxConversation): string {
  return conversation.last_message_sent_at
    ? formatRelativeTime(conversation.last_message_sent_at)
    : "";
}

export function MessagesInboxScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { profile } = useSession();
  const profileId = profile?.id ?? "";

  const [activeTab, setActiveTab] = useState<InboxTab>("chat");
  const [chatFilter, setChatFilter] = useState<ChatFilter>("all");
  const [communicationFilter, setCommunicationFilter] =
    useState<CommunicationFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isActionsSheetVisible, setIsActionsSheetVisible] = useState(false);
  const [isLauncherVisible, setIsLauncherVisible] = useState(false);

  // DAS-REV-32 §12: «Crea gruppo» esiste solo con almeno un contesto Società
  // in cui la create è consentita. Finché carica o se fallisce resta nascosto.
  const createContextsQuery = useQuery({
    enabled: !!profileId,
    queryFn: fetchGroupCreateContexts,
    queryKey: GROUPS_QK.contexts(profileId),
  });

  // DAS-REV-37 §5: compose della tab Comunicazioni solo con almeno una
  // Società in cui l'actor può inviare. Finché carica o se fallisce, assente.
  const publishersQuery = useQuery({
    enabled: !!profileId,
    queryFn: fetchCommunicationPublisherSocieties,
    queryKey: COMMUNICATIONS_QK.publishers(profileId),
  });

  const conversationsQuery = useQuery({
    enabled: !!profileId,
    queryFn: () => fetchInboxConversations(),
    queryKey: MESSAGING_QK.inbox(profileId),
  });

  /*
    DAS-REV-36 §18: il counter della tab Comunicazioni è l'aggregato server,
    la stessa query (e la stessa chiave) del badge della bottom navigation:
    non dipende dalla pagina caricata, dal filtro o dalla ricerca. Ignoto
    (caricamento o errore senza dato) = nessun counter, mai uno 0 inventato.
  */
  const attentionQuery = useQuery({
    enabled: !!profileId,
    queryFn: fetchMessagesAttention,
    queryKey: MESSAGING_QK.badge(profileId),
  });

  // HOM-14 §5: il badge della campanella, non i Messaggi (§1: domini separati).
  const unreadCount = useUnreadNotificationsCount();

  useFocusEffect(
    useCallback(() => {
      if (!profileId) {
        return;
      }

      queryClient.invalidateQueries({ queryKey: MESSAGING_QK.inbox(profileId) });
      queryClient.invalidateQueries({ queryKey: MESSAGING_QK.communications(profileId) });
      // DAS-REV-34 §10: l'aggregato del badge si rilegge a ogni focus dell'Inbox.
      queryClient.invalidateQueries({ queryKey: MESSAGING_QK.badge(profileId) });
    }, [profileId, queryClient]),
  );

  /*
    DAS-REV-33 §26: la fine di un periodo del viewer toglie il gruppo
    dall'Inbox senza aspettare il prossimo focus. Solo la lista: la cache
    della chat è di competenza della chat aperta (revoca lì).
  */
  useEffect(() => {
    if (!profileId) {
      return undefined;
    }

    const channel = subscribeToMyGroupPeriods("inbox", profileId, (record) => {
      const change = toMembershipPeriodChange(record);

      // Qualunque periodo che si chiude può togliere una riga: il server filtra.
      if (change?.endedAt && change.profileId === profileId) {
        queryClient.invalidateQueries({ queryKey: MESSAGING_QK.inbox(profileId) });
      }
    });

    return () => {
      void unsubscribeFromConversation(channel);
    };
  }, [profileId, queryClient]);

  const markAllReadMutation = useMutation({
    mutationFn: markInboxAllRead,
    onSuccess: () => {
      // DAS-REV-36: «Segna tutto come letto» non tocca più le Comunicazioni.
      queryClient.invalidateQueries({ queryKey: MESSAGING_QK.inbox(profileId) });
      queryClient.invalidateQueries({ queryKey: MESSAGING_QK.badge(profileId) });
    },
  });

  const conversations = conversationsQuery.data ?? [];
  const chatCount = conversations.filter((item) => inboxUnreadCount(item) > 0).length;
  const comunicazioniCount = tabCounterValue(attentionQuery.data?.communicationUnits);
  /*
    DAS-REV-35 §18: Chat e Comunicazioni sono domini separati. Caricamento ed
    errore qui sono quelli delle Chat; la tab Comunicazioni ha i suoi stati
    (DAS-REV-36 §24) dentro `CommunicationsInboxPane`. Errore senza dati da
    mostrare; con una cache valida resta la lista (refresh fallito = silenzioso).
  */
  const isLoading = conversationsQuery.isLoading;
  const hasLoadError = conversationsQuery.isError && !conversationsQuery.data;

  function handleRetry() {
    void conversationsQuery.refetch();
  }
  const trimmedQuery = searchQuery.trim();
  const isSearching = trimmedQuery.length >= 2;

  function handleOpenConversation(conversation: InboxConversation) {
    router.push({
      params: {
        conversationId: conversation.conversation_id,
        otherName: conversation.display_title,
      },
      pathname: "/messages/[conversationId]",
    });
  }

  const createContexts = createContextsQuery.data ?? [];

  function handleNewMessage() {
    // Nessun selettore destinatari: la chat diretta parte da un profilo.
    router.push("/search/profiles");
  }

  const publishers = publishersQuery.data ?? [];

  function handleCreateCommunication() {
    // Una sola Società: preselezionata. Più Società: selector preliminare (§6).
    const clubId = publishers.length === 1 ? publishers[0].clubId : null;

    router.push(COMMUNICATIONS_HREFS.compose("messages", clubId) as never);
  }

  function handleCreateGroup() {
    // Una sola Società: impostata direttamente. Più Società: il wizard apre il
    // selector «Crea gruppo per».
    const clubId = createContexts.length === 1 ? createContexts[0].clubId : null;

    router.push(GROUPS_HREFS.create("messages", clubId) as never);
  }

  /* DAS-REV-36 §12, QA-013: due dataset distinti, ricerche distinte. */
  const searchPlaceholder =
    activeTab === "chat" ? "Cerca messaggi o gruppi..." : COMMUNICATIONS_COPY.inboxSearchPlaceholder;

  const isChatEmpty = conversations.length === 0;

  return (
    <Screen>
      <View style={styles.container}>
        <ScreenHeader
          action={
            <View style={styles.headerActions}>
              <HeaderBell count={unreadCount} onPress={() => router.push("/notifications")} />
              {/* DAS-REV-36 §12: compose e ⋯ seguono l'azione reale della tab.
                  DAS-REV-37 §5: in Comunicazioni una sola affordance compatta,
                  «Crea comunicazione», solo per chi può inviare; nessun
                  «Segna tutto come letto» (36 §17). */}
              {activeTab === "comunicazioni" && publishers.length > 0 ? (
                <Pressable
                  accessibilityLabel={COMPOSE_COPY.createCommunication}
                  accessibilityRole="button"
                  onPress={handleCreateCommunication}
                  style={styles.actionsButton}
                  testID="inbox-create-communication"
                >
                  <Ionicons color={colors.textNeutralMuted} name="create-outline" size={20} />
                </Pressable>
              ) : null}
              {activeTab === "chat" ? (
              <>
              <Pressable
                accessibilityLabel="Nuova conversazione"
                accessibilityRole="button"
                onPress={() => setIsLauncherVisible(true)}
                style={styles.actionsButton}
                testID="inbox-new-conversation"
              >
                <Ionicons color={colors.textNeutralMuted} name="create-outline" size={20} />
              </Pressable>
              <Pressable
                accessibilityLabel="Gestisci messaggi"
                accessibilityRole="button"
                onPress={() => setIsActionsSheetVisible(true)}
                style={styles.actionsButton}
              >
                <Ionicons color={colors.textNeutralMuted} name="ellipsis-horizontal" size={20} />
              </Pressable>
              </>
              ) : null}
            </View>
          }
          title="Messaggi"
        />

        <InboxTabBar
          activeTab={activeTab}
          chatCount={chatCount}
          comunicazioniCount={comunicazioniCount ?? 0}
          onTabChange={setActiveTab}
        />

        <View style={styles.searchWrapper}>
          <InboxSearchBar onQueryChange={setSearchQuery} placeholder={searchPlaceholder} />
        </View>

        {activeTab === "comunicazioni" ? (
          <CommunicationsInboxPane
            filter={communicationFilter}
            onChangeFilter={setCommunicationFilter}
            profileId={profileId}
            query={trimmedQuery}
          />
        ) : isLoading ? (
          <InboxSkeleton />
        ) : hasLoadError ? (
          // DAS-REV-35 §18: un errore non è «Nessun messaggio»; retry locale, struttura intatta.
          <EmptyState
            action={<Button label={INBOX_COPY.retry} onPress={handleRetry} variant="primary" />}
            icon="cloud-offline-outline"
            title={INBOX_COPY.loadError}
            variant="error"
          />
        ) : isSearching ? (
          <SearchResults
            conversations={conversations}
            onOpenConversation={handleOpenConversation}
            query={searchQuery}
            viewerProfileId={profileId}
          />
        ) : isChatEmpty ? (
          <EmptyState
            action={
              <Button
                label="Esplora profili"
                onPress={() => router.push("/(tabs)/cerca")}
                variant="primary"
              />
            }
            description="Quando ricevi chat o comunicazioni, le trovi qui."
            icon="chatbubbles-outline"
            title="Nessun messaggio"
          />
        ) : (
          <ChatTabContent
            conversations={conversations}
            filter={chatFilter}
            onChangeFilter={setChatFilter}
            onOpenConversation={handleOpenConversation}
            viewerProfileId={profileId}
          />
        )}
      </View>

      <InboxActionsSheet
        onClose={() => setIsActionsSheetVisible(false)}
        onMarkAllRead={() => markAllReadMutation.mutate()}
        visible={isActionsSheetVisible}
      />

      <NewConversationSheet
        canCreateGroup={createContexts.length > 0}
        onClose={() => setIsLauncherVisible(false)}
        onCreateGroup={handleCreateGroup}
        onNewMessage={handleNewMessage}
        visible={isLauncherVisible}
      />
    </Screen>
  );
}

function ChatTabContent({
  conversations,
  filter,
  onChangeFilter,
  onOpenConversation,
  viewerProfileId,
}: {
  conversations: InboxConversation[];
  filter: ChatFilter;
  onChangeFilter: (filter: ChatFilter) => void;
  onOpenConversation: (conversation: InboxConversation) => void;
  viewerProfileId: string;
}) {
  const filtered = filterConversations(conversations, filter);

  return (
    <View style={styles.tabContent}>
      <ChatFilterChips onChange={onChangeFilter} value={filter} />
      {filtered.length === 0 ? (
        <AppText color="neutralMuted" style={styles.emptyCaption} variant="bodySm">
          {emptyConversationsLabel(filter)}
        </AppText>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.conversation_id}
          renderItem={({ item }) => (
            <ConversationRow
              avatarUrl={item.avatar_url}
              groupAvatarPath={item.group_avatar_path}
              isGroup={item.conversation_type === "group"}
              isMuted={item.is_muted === true}
              lastMessage={buildConversationPreview(item, viewerProfileId)}
              name={item.display_title}
              onPress={() => onOpenConversation(item)}
              statusLabel={conversationStatusLabel(item)}
              timestamp={conversationTimestamp(item)}
              unreadCount={inboxUnreadCount(item)}
            />
          )}
          style={styles.listContainer}
        />
      )}
    </View>
  );
}

function SearchResults({
  conversations,
  onOpenConversation,
  query,
  viewerProfileId,
}: {
  conversations: InboxConversation[];
  onOpenConversation: (conversation: InboxConversation) => void;
  query: string;
  viewerProfileId: string;
}) {
  const chatResults = searchConversations(conversations, query);

  return (
    <ScrollView contentContainerStyle={styles.searchResultsContent} style={styles.tabContent}>
      <View style={styles.sectionHeader}>
        <AppText color="neutralMuted" variant="overline">
          Risultati chat
        </AppText>
      </View>
      {chatResults.length === 0 ? (
        <AppText color="neutralMuted" style={styles.emptyCaption} variant="bodySm">
          Nessun risultato
        </AppText>
      ) : (
        <View style={styles.listContainer}>
          {chatResults.map((conversation) => (
            <ConversationRow
              avatarUrl={conversation.avatar_url}
              groupAvatarPath={conversation.group_avatar_path}
              isGroup={conversation.conversation_type === "group"}
              isMuted={conversation.is_muted === true}
              key={conversation.conversation_id}
              lastMessage={buildConversationPreview(conversation, viewerProfileId)}
              name={conversation.display_title}
              onPress={() => onOpenConversation(conversation)}
              statusLabel={conversationStatusLabel(conversation)}
              timestamp={conversationTimestamp(conversation)}
              unreadCount={inboxUnreadCount(conversation)}
            />
          ))}
        </View>
      )}

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // DAS-REV-35 §21: target minimo 44×44 per i pulsanti icon-only.
  actionsButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: sizes.touchTarget,
    minWidth: sizes.touchTarget,
  },
  container: {
    flex: 1,
    gap: spacing[12],
  },
  emptyCaption: {
    paddingVertical: spacing[16],
    textAlign: "center",
  },
  headerActions: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing[8],
  },
  listContainer: {
    backgroundColor: colors.surface,
    borderRadius: radius[8],
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  sectionHeader: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius[4],
    paddingHorizontal: spacing[8],
    paddingVertical: spacing[6],
  },
  searchResultsContent: {
    gap: spacing[8],
    paddingBottom: spacing[24],
  },
  searchWrapper: {
    paddingBottom: spacing[4],
  },
  tabContent: {
    flex: 1,
    gap: spacing[8],
  },
});
