/**
 * Picker di sistema per gli allegati del composer (DAS-REV-37 §11).
 *
 * Lo stesso `expo-document-picker` della chat, filtrato sui MIME dei limiti
 * centrali: un formato che il core non regge non è nemmeno selezionabile.
 * Nessun upload qui; un file scelto e poi rifiutato non appare mai come
 * caricato. File separato dal servizio perché importa un modulo nativo.
 */
import * as DocumentPicker from "expo-document-picker";

import { CommunicationAttachmentError, type PickedCommunicationFile } from "../communications-service";
import type { CommunicationLimits } from "../communications-types";

export async function pickCommunicationFile(limits: CommunicationLimits): Promise<PickedCommunicationFile | null> {
  let result: DocumentPicker.DocumentPickerResult;

  try {
    result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: limits.attachmentMimeTypes,
    });
  } catch {
    throw new CommunicationAttachmentError("picker_failed");
  }

  const asset = result.canceled ? null : result.assets?.[0];

  if (!asset) {
    return null;
  }

  return {
    fileName: asset.name,
    mimeType: asset.mimeType ?? null,
    sizeBytes: typeof asset.size === "number" ? asset.size : null,
    uri: asset.uri,
  };
}
