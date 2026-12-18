/**
 * Il flusso Condividi di una Communication montato dall'origine (DAS-REV-38
 * §14, §16, §18; stesso schema di `ContentShareHost`, HOM-09 §174–§178).
 *
 * Due Modal sopra il dettaglio, che resta montato e visibile (oscurato) dietro:
 * il `BottomSheet` del pannello (screen 06) e un Modal a schermo intero per la
 * vista «Invia su PROLINK» (screen 07, 08). Chiudere il flusso riporta alla
 * stessa comunicazione, con lo stesso scroll: nessuna navigazione (§8).
 * Tutta la logica è in `useCommunicationShareFlow`.
 *
 * La vista a schermo intero si monta solo fuori dal pannello: aprire il
 * pannello non carica le conversazioni (§14), che partono quando serve.
 *
 * DAS-REV-39 §26: lo stesso host serve il pannello della Società proprietaria
 * (`target.admin`); «Crea post» chiude il pannello e apre il composer Post (§27).
 */
import { Modal } from "react-native";

import { BottomSheet } from "../../../../ui";
import type { CommunicationShareTarget } from "../communication-share-types";
import { useCommunicationShareFlow } from "../use-communication-share-flow";
import { CommunicationSharePanel } from "./CommunicationSharePanel";
import { CommunicationShareSheet } from "./CommunicationShareSheet";

type Props = {
  onClosed: () => void;
  target: CommunicationShareTarget;
};

export function CommunicationShareHost({ onClosed, target }: Props) {
  const flow = useCommunicationShareFlow({ onClosed, target });

  return (
    <>
      <BottomSheet onClose={flow.closeAll} onDismiss={flow.flushPending} scrollable showHandle visible={flow.step === "panel"}>
        <CommunicationSharePanel
          busy={flow.linkBusy}
          notice={flow.notice}
          onCopyLink={flow.copyLink}
          onCreatePost={flow.createPost}
          onExternalShare={flow.externalShare}
          onRetryNotice={flow.retryNotice}
          onSendOnProlink={flow.openPicker}
          target={target}
        />
      </BottomSheet>

      <Modal
        animationType="slide"
        onDismiss={flow.flushPending}
        onRequestClose={flow.back}
        visible={flow.step === "picker"}
      >
        {flow.step === "panel" ? null : (
          <CommunicationShareSheet
            active={flow.step === "picker"}
            deliveryCount={flow.deliveryCount}
            hasDelivered={flow.hasDelivered}
            onChangeText={flow.setText}
            onClose={flow.closeAll}
            onLeadingPress={flow.back}
            onRetry={flow.retry}
            onSend={flow.send}
            onToggle={flow.toggle}
            profileId={flow.profileId}
            selected={flow.selected}
            status={flow.status}
            target={target}
            text={flow.text}
            textLocked={flow.textLocked}
          />
        )}
      </Modal>
    </>
  );
}
