import { GHL_ENDPOINTS } from "./endpoints";
import { getGhlConfig, ghlHeaders, type GhlConfig } from "./env";

/**
 * Outbound conversation messages via GHL's Conversations API.
 *
 * Reuses the SAME config/auth as the live job client (GHL_API_BASE, the Bearer
 * GHL_API_TOKEN, the Version header, GHL_LOCATION_ID) — no new auth setup.
 *
 * This is a WRITE, so it is HARD-gated by GHL_ALLOW_WRITES exactly like the job
 * client's writes: if the flag isn't "true", it throws BEFORE any network call
 * and sends nothing. Callers should also check the gate to decide whether to
 * attempt a send at all (belt-and-suspenders).
 *
 * Endpoint + body confirmed against GHL's own OpenAPI spec (SendMessageBodyDto,
 * apps/conversations.json in GoHighLevel/highlevel-api-docs):
 *   POST {GHL_API_BASE}/conversations/messages
 *   { "type": "WhatsApp", "contactId": "<id>", "message": "<text>" }
 * where `type`'s enum includes "WhatsApp" (exact casing), the text field is
 * `message`, and `contactId` is a first-class body field — GHL routes the
 * message into the open conversation for that contact, so no conversationId is
 * needed. Free within the 24-hour service window opened by the inbound message.
 */

/** Slice of GHL's send-message response we care about (rest ignored). */
export interface SendMessageResult {
  messageId?: string;
  conversationId?: string;
}

export async function sendWhatsAppMessage(
  contactId: string,
  message: string,
  cfg: GhlConfig = getGhlConfig(),
): Promise<SendMessageResult> {
  if (!contactId?.trim()) {
    throw new Error("[ghl] sendWhatsAppMessage: contactId is required");
  }
  if (!message?.trim()) {
    throw new Error("[ghl] sendWhatsAppMessage: message is empty");
  }
  if (!cfg.token || !cfg.locationId) {
    throw new Error("[ghl] sendWhatsAppMessage: missing GHL_API_TOKEN / GHL_LOCATION_ID");
  }

  // ⚠️ HARD gate — mirrors the job client's write(): refuse before any network
  // call if live writes are disabled, so nothing can be sent by accident.
  if (!cfg.allowWrites) {
    throw new Error(
      `[ghl] live writes disabled (GHL_ALLOW_WRITES !== "true"). ` +
        `Refused POST ${GHL_ENDPOINTS.sendMessage()}. No message was sent.`,
    );
  }

  const url = `${cfg.apiBase}${GHL_ENDPOINTS.sendMessage()}`;
  const res = await fetch(url, {
    method: "POST",
    headers: ghlHeaders(cfg),
    body: JSON.stringify({ type: "WhatsApp", contactId, message }),
    cache: "no-store",
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(
      `[ghl] POST ${url} → ${res.status} ${res.statusText} ${errBody}`,
    );
  }

  const data = (await res.json().catch(() => ({}))) as SendMessageResult;
  return { messageId: data.messageId, conversationId: data.conversationId };
}
