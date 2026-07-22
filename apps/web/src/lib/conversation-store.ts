// Client-side persistence of the *pointer* to the current conversation — its
// id, not its history (the history lives server-side, P-3). localStorage is
// the only thing that survives a reload before auth exists (P3); once a user
// session does, the conversation can hang off it instead. Browser-only: call
// these from effects or event handlers, never during server render.

const CONVERSATION_ID_KEY = "travel-agent:conversationId";

export function getStoredConversationId(): string | undefined {
  return localStorage.getItem(CONVERSATION_ID_KEY) ?? undefined;
}

export function setStoredConversationId(id: string): void {
  localStorage.setItem(CONVERSATION_ID_KEY, id);
}

export function clearStoredConversationId(): void {
  localStorage.removeItem(CONVERSATION_ID_KEY);
}
