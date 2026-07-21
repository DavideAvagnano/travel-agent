// D10: a real field, populated late. `tenantId`/`permissions` are hardcoded
// until auth exists (P3); enforcement (query scoping, GRANTs) arrives with
// persistence — nothing here is a security boundary yet.

export type AgentContext = {
  tenantId: string;
  permissions: string[];
};

export const DEFAULT_CONTEXT: AgentContext = {
  tenantId: "default",
  permissions: ["*"],
};
