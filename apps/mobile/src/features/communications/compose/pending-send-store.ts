/**
 * Invio con esito da verificare, conservato sul dispositivo (DAS-REV-37 §9,
 * §21). Se l'app viene chiusa o il composer abbandonato dopo un timeout,
 * alla riapertura del composer si recupera l'esito con la stessa chiave
 * prima di permettere un nuovo invio indistinto.
 *
 * Solo la chiave dell'operazione e la Società: niente titolo, corpo o
 * destinatari (§24). Una chiave per account: un altro account non la vede,
 * e il server risponde comunque solo all'actor che ha inviato.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

export type PendingSend = { clubId: string; operationKey: string };

const keyOf = (actorId: string) => `communications.pending-send.v1:${actorId}`;

export async function savePendingSend(actorId: string, pending: PendingSend): Promise<void> {
  try {
    await AsyncStorage.setItem(keyOf(actorId), JSON.stringify(pending));
  } catch {
    // Senza storage resta la protezione in memoria della sessione.
  }
}

export async function loadPendingSend(actorId: string): Promise<PendingSend | null> {
  try {
    const raw = await AsyncStorage.getItem(keyOf(actorId));
    const parsed = raw ? (JSON.parse(raw) as Partial<PendingSend>) : null;

    return parsed?.operationKey && parsed.clubId ? { clubId: parsed.clubId, operationKey: parsed.operationKey } : null;
  } catch {
    return null;
  }
}

export async function clearPendingSend(actorId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(keyOf(actorId));
  } catch {
    // Nulla da fare: al prossimo recupero il server risponde comunque.
  }
}
