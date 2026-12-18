import { useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, View, type ColorValue } from "react-native";

import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs, useIsFocused, usePathname } from "expo-router";
import { useQuery } from "@tanstack/react-query";

import { usePendingAuthTarget } from "../../src/features/auth/use-pending-auth-target";
import { useSession } from "../../src/features/auth/use-session";
import { messagesTabA11yLabel } from "../../src/features/messaging/inbox-helpers";
import { MESSAGING_QK } from "../../src/features/messaging/messaging-keys";
import { fetchMessagesAttention } from "../../src/features/messaging/messaging-service";
import { useMessagingReconciliation } from "../../src/features/messaging/use-messaging-reconciliation";
import { usePendingSocietyInvite } from "../../src/features/network/use-pending-society-invite";
import { usePendingAdminInvite } from "../../src/features/dashboard/admins/use-pending-admin-invite";
import { usePendingAssistitoInvite } from "../../src/features/relationships/assistiti/use-pending-assistito-invite";
import { usePendingTeamJoin } from "../../src/features/dashboard/join-links/join/use-pending-team-join";
import { usePendingEventLink } from "../../src/features/dashboard/events/detail/use-pending-event-link";
import { AppSidebar } from "../../src/ui/sidebar";
import { colors, radius, sizes, spacing, typography, zIndex } from "../../src/theme/tokens";
import { AppText, Icon, useToastBottomInset, type IconName } from "../../src/ui";

/**
 * Radici delle tab su cui compare il menu laterale flottante. La Home non
 * c'è: il pulsante coprirebbe il wordmark PROLINK, e da HOM-01.1 §4 il suo
 * header non ha più un'icona menu (la sidebar si apre dalle altre tab).
 */
const TAB_ROOTS = ["/cerca", "/dashboard", "/messages", "/profile"];

export default function TabsLayout() {
  const { isLoading, needsOnboarding, profile, session } = useSession();
  const [isSidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();
  const profileId = profile?.id ?? "";

  // La Home ha un header proprio con "PROLINK" in alto a sinistra: il pulsante
  // flottante si sovrapporrebbe esattamente al nome. Sulle altre tab resta
  // com'era.
  //
  // Dalle schermate **annidate** dentro una tab il menu sparisce: hanno un
  // back nello stesso angolo (DAS-REV-08 §4, Centro Squadre), e due bersagli
  // sovrapposti non sono una navigazione.
  const showFloatingMenu = TAB_ROOTS.includes(pathname);

  // HOM-15 §227: finché le tab sono a schermo la snackbar sta sopra la bottom nav, che
  // ha altezza fissa (`tabBarStyle.height`) e copre già la safe area. Una schermata
  // spinta sopra le tab (dettaglio, modale) la nasconde: lì l'offset torna a 0.
  const isFocused = useIsFocused();
  useToastBottomInset(isFocused ? sizes.tabBarHeight : 0);

  /*
    DAS-REV-34 §10, §29: il badge Messaggi è un aggregato del server (conversazioni
    con almeno un non letto + comunicazioni non lette), non la somma delle righe
    caricate dalla pagina o dalle tab aperte. Si rilegge a focus dell'Inbox, a
    ritorno in foreground, a lettura di una chat e a ogni cambio di mute.
    DAS-REV-36 §18: la stessa query alimenta il counter della tab Comunicazioni
    (`communicationUnits`), così badge e counter non possono divergere.
  */
  const badgeQuery = useQuery({
    enabled: !!profileId,
    queryFn: fetchMessagesAttention,
    queryKey: MESSAGING_QK.badge(profileId),
  });

  // Realtime dello stato personale (mute da un altro dispositivo) e riconciliazione a foreground.
  useMessagingReconciliation(profileId);

  // Un invito aperto prima del login riparte da qui: le tab sono il punto in
  // cui confluiscono sia chi accede sia chi finisce l'onboarding.
  const isReadyForInvites = Boolean(session) && !needsOnboarding && !isLoading;

  usePendingAssistitoInvite(isReadyForInvites);
  // DAS-REV-11 §19: lo stesso gancio per l'invito di collegamento societario.
  // Il contesto deve sopravvivere a login, registrazione e onboarding, e le
  // tab sono l'unico punto che entrambi i percorsi attraversano.
  usePendingSocietyInvite(isReadyForInvites);
  // DAS-REV-13 §14: stesso gancio per l'invito amministrativo. «Dopo il
  // successo riprendi lo stesso invito»: il token torna qui e la landing lo
  // risolve di nuovo sul server, perché averlo non prova nulla.
  usePendingAdminInvite(isReadyForInvites);
  // DAS-REV-20 §20: stesso gancio per il link di squadra. «Conserva un
  // riferimento sicuro al link attraverso landing, login, signup,
  // onboarding e conferma»: il token torna qui e il percorso del
  // destinatario risolve di nuovo la configurazione canonica dal backend,
  // perché possedere il token non prova nulla.
  usePendingTeamJoin(isReadyForInvites);
  // DAS-REV-29 §12: lo stesso gancio per il link di un evento. Torna al
  // dettaglio dopo login, signup e onboarding; il dettaglio rivalida
  // disponibilità, profilo e stato personale, e non iscrive nessuno.
  usePendingEventLink(isReadyForInvites);
  // HOM-15 §297: lo stesso gancio per il target che la guardia di sessione ha
  // ricordato prima di rimandare al login (o all'onboarding).
  usePendingAuthTarget(isReadyForInvites);

  const unreadThreadsCount = profileId ? (badgeQuery.data?.total ?? 0) : 0;

  // HOM-15 §293: login e onboarding li impone la guardia comune del layout
  // radice (`SessionGuard`), che ricorda anche il target (§297). Qui solo
  // niente tab finché la sessione non è pronta.
  if (isLoading || !session || needsOnboarding) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarStyle: {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingTop: spacing[10],
            paddingBottom: spacing[6],
            height: sizes.tabBarHeight,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={buildTabOptions("Home", "home")}
        />
        <Tabs.Screen
          name="cerca"
          options={buildTabOptions("Cerca", "search")}
        />
        <Tabs.Screen
          name="dashboard"
          options={buildTabOptions("Dashboard", "dashboard")}
        />
        <Tabs.Screen
          name="messages"
          options={{
            ...buildTabOptions("Messaggi", "messages"),
            // §29: il badge annuncia conversazioni da leggere, non messaggi.
            tabBarAccessibilityLabel: messagesTabA11yLabel(unreadThreadsCount),
            tabBarBadge: unreadThreadsCount > 0 ? unreadThreadsCount : undefined,
            tabBarBadgeStyle: styles.messagesBadge,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={buildTabOptions("Profilo", "profile")}
        />
        <Tabs.Screen name="network" options={{ href: null }} />
        <Tabs.Screen name="announcements" options={{ href: null }} />
      </Tabs>

      {showFloatingMenu ? (
        <SafeAreaView pointerEvents="box-none" style={styles.menuArea}>
          <Pressable
            accessibilityLabel="Apri menu laterale"
            accessibilityRole="button"
            onPress={() => setSidebarOpen(true)}
            style={({ pressed }) => [
              styles.menuButton,
              pressed ? styles.menuButtonPressed : null,
            ]}
          >
            <Ionicons color={colors.textPrimary} name="menu-outline" size={22} />
          </Pressable>
        </SafeAreaView>
      ) : null}

      <AppSidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />
    </View>
  );
}

/**
 * Bottom nav del design (§1b): icona 23px, etichetta 10,5/700 e — solo sulla
 * tab attiva — un indicatore 16×3 sotto l'etichetta. È lo stesso segno usato
 * dalle tab interne (testo + barra), così la navigazione ha un solo linguaggio.
 */
function buildTabOptions(title: string, iconName: IconName) {
  return {
    title,
    tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
      <Icon active={focused} color={color} name={iconName} size="nav" />
    ),
    tabBarLabel: ({ color, focused }: { color: ColorValue; focused: boolean }) => (
      <View style={styles.tabLabelBlock}>
        <AppText
          maxFontSizeMultiplier={sizes.chromeMaxFontScale}
          style={[styles.tabLabel, { color }]}
          variant="navLabel"
        >
          {title}
        </AppText>
        {focused ? <View style={styles.tabIndicator} /> : null}
      </View>
    ),
  };
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  menuArea: {
    left: 0,
    paddingHorizontal: spacing[20],
    paddingTop: spacing[16],
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: zIndex.sticky,
  },
  menuButton: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: radius.full,
    borderWidth: 1,
    height: sizes.touchTarget,
    justifyContent: "center",
    width: sizes.touchTarget,
  },
  menuButtonPressed: {
    backgroundColor: colors.surfaceMuted,
  },
  messagesBadge: {
    backgroundColor: colors.accent,
    fontSize: typography.fontSize[10.5],
    color: colors.inkInvert,
  },
  tabLabelBlock: {
    alignItems: "center",
    gap: spacing[4],
  },
  tabLabel: {
    textAlign: "center",
  },
  tabIndicator: {
    backgroundColor: colors.accent,
    borderRadius: 2,
    height: sizes.navIndicatorHeight,
    width: sizes.navIndicatorWidth,
  },
});
