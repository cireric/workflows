/**
 * wb-conversation-id
 *
 * wb2api (the local WorkBuddy → OpenAI gateway on 127.0.0.1:7863) picks the
 * upstream account for a request using, in order:
 *
 *   metadata.conversation_id → metadata.conversationId → metadata.user_id
 *   → top-level conversation_id → top-level conversationId
 *
 * pi sends none of those, so wb2api falls back to hashing `system + first user`
 * into a `d-` key. That key changes whenever the system prompt changes (e.g. a
 * new pi-memory snapshot), which makes every restart look like a brand-new
 * conversation: different account, cold prefix cache, whole history re-billed.
 *
 * This extension pins an explicit, stable conversation id per pi session so the
 * gateway always resolves the same session key.
 *
 * Only applies to the `wb` provider. Disable with PI_WB_CONV_ID=0.
 */
export default function (pi: any) {
	if (process.env.PI_WB_CONV_ID === "0") return;

	pi.on("before_provider_request", (event: any, ctx: any) => {
		if (ctx?.model?.provider !== "wb") return;

		const payload = event?.payload;
		if (!payload || typeof payload !== "object") return;

		const sid = ctx?.sessionManager?.getSessionId?.();
		if (!sid) return;

		const metadata =
			payload.metadata && typeof payload.metadata === "object" ? payload.metadata : {};
		if (metadata.conversation_id) return; // already set by someone else

		payload.metadata = { ...metadata, conversation_id: `pi-${sid}` };
		return payload;
	});
}
