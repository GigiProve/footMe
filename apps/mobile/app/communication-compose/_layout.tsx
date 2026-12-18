import { Stack } from "expo-router";

import { DashboardIdentityProvider } from "../../src/features/dashboard/identity/DashboardIdentityProvider";

/**
 * Composer Comunicazioni (DAS-REV-37 §4-§5): flusso focalizzato senza bottom
 * navigation, fuori dalle tab come `app/group-compose/`. Il provider di
 * identità è ripetuto perché un flusso fuori dalle tab non eredita quello
 * della Dashboard. Una sola schermata: i tre step sono stato interno.
 */
export default function CommunicationComposeLayout() {
  return (
    <DashboardIdentityProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
      </Stack>
    </DashboardIdentityProvider>
  );
}
