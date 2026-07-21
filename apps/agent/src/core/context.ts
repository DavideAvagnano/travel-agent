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

export const HARDCODED_TENANT_ID = "default";

export const DEFAULT_CONTEXT: AgentContext = {
  tenantId: HARDCODED_TENANT_ID,
  permissions: ["*"],
};
