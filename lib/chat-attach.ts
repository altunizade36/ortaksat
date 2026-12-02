import { useRef, useState } from "react";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";

import { MESSAGE_FILE_MAX_BYTES, uploadMessageAttachment, uploadMessageFile } from "@/lib/live-service";
import { showToast } from "@/lib/toast";

/**
 * Sohbet ekleri — ÜÇ arayüzün ortak akışı: galeriden ÇOKLU fotoğraf (en çok 5), kamera, PDF belge.
 * Her ek ayrı mesaj olarak sırayla yüklenip gönderilir; yazılan metin ilk ekin açıklaması olur.
 */
export type ChatAttachSource = "library" | "camera" | "document";
type Picked = { uri: string; type: "image" | "file"; mime: string; name?: string; size?: number };
export type SendAttachment = (attachment: { url: string; type: "image" | "file"; name?: string }, caption: string) => boolean;

async function pick(source: ChatAttachSource): Promise<Picked[] | null> {
  if (source === "document") {
    const res = await DocumentPicker.getDocumentAsync({ type: ["application/pdf"], multiple: false, copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.length) return [];
    return res.assets.map((a) => ({ uri: a.uri, type: "file" as const, mime: a.mimeType || "application/pdf", name: a.name, size: a.size ?? undefined }));
  }
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { showToast("Fotoğraf çekmek için kamera izni gerekli. Ayarlardan izin verebilirsin."); return null; }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.85 });
    if (res.canceled || !res.assets?.length) return [];
    return res.assets.map((a) => ({ uri: a.uri, type: "image" as const, mime: a.mimeType || "image/jpeg" }));
  }
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) { showToast("Görsel göndermek için galeri izni gerekli. Ayarlardan izin verebilirsin."); return null; }
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85, allowsMultipleSelection: true, selectionLimit: 5 });
  if (res.canceled || !res.assets?.length) return [];
  return res.assets.slice(0, 5).map((a) => ({ uri: a.uri, type: "image" as const, mime: a.mimeType || "image/jpeg" }));
}

export function useChatAttachments(userId: string) {
  const [progress, setProgress] = useState<string | null>(null);
  const busy = useRef(false);
  /** true = en az bir ek gönderildi (çağıran yazı kutusunu temizler). */
  async function attach(source: ChatAttachSource, caption: string, send: SendAttachment): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    let sentAny = false;
    try {
      const items = await pick(source);
      if (!items?.length) return false;
      let failed = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        setProgress(items.length > 1 ? `Yükleniyor ${i + 1}/${items.length}…` : "Yükleniyor…");
        if (it.type === "file" && it.size && it.size > MESSAGE_FILE_MAX_BYTES) { showToast("Belge en fazla 10 MB olabilir."); failed++; continue; }
        let url: string | null = null;
        try {
          url = it.type === "file" ? await uploadMessageFile(it.uri, userId, it.mime) : await uploadMessageAttachment(it.uri, userId);
        } catch { url = null; }
        if (!url) { failed++; continue; }
        const ok = send({ url, type: it.type, name: it.type === "file" ? (it.name || "Belge.pdf") : undefined }, sentAny ? "" : caption);
        if (ok) sentAny = true; else failed++;
      }
      if (failed) showToast(failed === items.length ? "Ek gönderilemedi. Bağlantını kontrol edip tekrar dene." : `${failed} ek gönderilemedi.`);
      return sentAny;
    } catch {
      showToast("Ek gönderilemedi. Tekrar dene.");
      return sentAny;
    } finally {
      busy.current = false;
      setProgress(null);
    }
  }
  return { attach, progress, busy: progress !== null };
}
