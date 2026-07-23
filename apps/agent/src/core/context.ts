// D10: a real field, populated late. `tenantId`/`permissions` are hardcoded
// until auth exists (P3); enforcement (query scoping, GRANTs) arrives with
// persistence — nothing here is a security boundary yet.
//
// `conversationId` joins at P2: `build_itinerary` links its write to the
// conversation it came from. It is optional — an itinerary is not required
// to belong to one — so tools that never touch it (the two search tools)
// don't need a real one, e.g. in tests.

export type AgentContext = {
  tenantId: string;
  permissions: string[];
  conversationId?: string;
};

const HARDCODED_TENANT_ID = "default";
const HARDCODED_PERMISSIONS = ["*"];

/**
 * The one place an `AgentContext` is built. It lives in the core, not in the
 * HTTP shell, because at P3 this function body becomes the most
 * security-sensitive code in the service: identity and tenant get derived
 * server-side from an authenticated session, and **nothing the client sends
 * may influence them** (D10, P-4). Keeping it here means P3 replaces one
 * function instead of editing a route handler.
 *
 * `conversationId` is not an exception to that rule: it is already
 * server-owned by the time it arrives — the caller resolved it against this
 * tenant (`getOrCreateConversation`), so an id belonging to someone else was
 * rejected before this point.
 */
export function buildContext(conversationId?: string): AgentContext {
  return {
    tenantId: HARDCODED_TENANT_ID,
    permissions: [...HARDCODED_PERMISSIONS],
    ...(conversationId ? { conversationId } : {}),
  };
}
