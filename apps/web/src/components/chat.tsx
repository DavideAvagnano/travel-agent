"use client";

import { useRef, useState } from "react";
import type { UIMessage } from "@ai-sdk/react";
import { isToolOrDynamicToolUIPart, getToolOrDynamicToolName } from "ai";
import {
  ArrowUpIcon,
  MessageCircleDashedIcon,
  RotateCwIcon,
} from "lucide-react";
import { useTravelChat } from "@/hooks/use-travel-chat";
import { Markdown } from "@/components/markdown";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  CardAction,
} from "@/components/ui/card";
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
} from "@/components/ui/message-scroller";
import { Message as MessageRow, MessageContent } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";

// Human labels for the tools the agent can call — the tool `description`s
// (in apps/agent/src/core/tools) are written for the model, not a reader.
const TOOL_LABELS: Record<string, { pending: string; done: string }> = {
  search_flights: { pending: "Searching flights…", done: "Searched flights" },
  search_hotels: { pending: "Searching hotels…", done: "Searched hotels" },
  build_itinerary: {
    pending: "Building the itinerary…",
    done: "Itinerary built",
  },
};

function toolLabel(name: string, state: string): string {
  if (state === "output-error") return `${name} failed`;
  const done = state === "output-available";
  const labels = TOOL_LABELS[name];
  if (labels) return done ? labels.done : labels.pending;
  return done ? `${name} done` : `Using ${name}…`;
}

/** Split a plain-text message into paragraphs, mirroring how shadcn's chat
 * examples render user text — one <p> per blank-line-separated block, each
 * preserving its own line breaks. */
function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Render one message part: a text bubble (user = plain paragraphs,
 * assistant = markdown) or a tool activity marker. Unknown parts render
 * nothing. */
function renderPart(
  part: UIMessage["parts"][number],
  key: number,
  isUser: boolean,
) {
  if (part.type === "text") {
    return isUser ? (
      <Bubble key={key} variant="muted">
        <BubbleContent className="space-y-2">
          {paragraphs(part.text).map((p, j) => (
            <p key={j} className="whitespace-pre-wrap">
              {p}
            </p>
          ))}
        </BubbleContent>
      </Bubble>
    ) : (
      <Bubble key={key} variant="ghost">
        <BubbleContent>
          <Markdown>{part.text}</Markdown>
        </BubbleContent>
      </Bubble>
    );
  }
  if (isToolOrDynamicToolUIPart(part)) {
    const name = getToolOrDynamicToolName(part);
    const done =
      part.state === "output-available" || part.state === "output-error";
    return (
      <Marker key={key} variant="separator" role={done ? undefined : "status"}>
        {!done && (
          <MarkerIcon>
            <Spinner />
          </MarkerIcon>
        )}
        <MarkerContent>{toolLabel(name, part.state)}</MarkerContent>
      </Marker>
    );
  }
  return null;
}

/** The chat surface: header (with reset), the transcript, and the composer.
 * Mounted once per conversation by the page, which owns restore and reset. */
export function Chat({
  initialMessages,
  initialConversationId,
  onReset,
}: {
  initialMessages: UIMessage[];
  initialConversationId: string | undefined;
  onReset: () => void;
}) {
  const { messages, sendMessage, status, error } = useTravelChat(
    initialMessages,
    initialConversationId,
  );
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";

  // Only messages that arrive after mount get the entrance animation; the
  // restored transcript is already "there" and shouldn't re-animate on load.
  const initialIds = useRef(new Set(initialMessages.map((m) => m.id)));
  const isNew = (id: string) => !initialIds.current.has(id);

  function submit() {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    void sendMessage({ text });
  }

  return (
    <main className="mx-auto flex h-dvh max-w-2xl items-center justify-center p-4 sm:p-6">
      <MessageScrollerProvider autoScroll defaultScrollPosition="last-anchor">
        <Card className="mx-auto h-full w-full max-w-xl gap-0">
          <CardHeader className="gap-1 border-b">
            <CardTitle>travel-agent</CardTitle>
            <CardDescription>AI travel concierge</CardDescription>
            <CardAction>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label="Reset conversation"
                      onClick={onReset}
                      disabled={messages.length === 0 || busy}
                    />
                  }
                >
                  <RotateCwIcon />
                </TooltipTrigger>
                <TooltipContent>
                  <p>Reset</p>
                </TooltipContent>
              </Tooltip>
            </CardAction>
          </CardHeader>

          <CardContent className="flex-1 overflow-hidden p-0">
            {messages.length === 0 ? (
              <Empty className="h-full">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <MessageCircleDashedIcon />
                  </EmptyMedia>
                  <EmptyTitle>Where to?</EmptyTitle>
                  <EmptyDescription>
                    Ask me anything about a trip — try &ldquo;plan me 3 days in
                    Rome under €600&rdquo;.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <MessageScroller>
                <MessageScrollerViewport>
                  <MessageScrollerContent
                    className="p-(--card-spacing)"
                    aria-busy={busy}
                  >
                    {messages.map((m) => {
                      const isUser = m.role === "user";
                      return (
                        <MessageScrollerItem
                          key={m.id}
                          messageId={m.id}
                          scrollAnchor={isUser}
                        >
                          <MessageRow
                            align={isUser ? "end" : "start"}
                            className={
                              isUser && isNew(m.id)
                                ? "animate-in fade-in-0 slide-in-from-bottom-2 duration-300 motion-reduce:animate-none"
                                : undefined
                            }
                          >
                            <MessageContent>
                              {m.parts.map((part, i) =>
                                renderPart(part, i, isUser),
                              )}
                            </MessageContent>
                          </MessageRow>
                        </MessageScrollerItem>
                      );
                    })}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            )}
          </CardContent>

          <CardFooter className="flex-col gap-2">
            {error && (
              <p className="w-full text-sm text-destructive">
                {error.message || "something went wrong — please try again"}
              </p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
              className="w-full"
            >
              <InputGroup>
                <InputGroupTextarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                  placeholder="Plan me 3 days in Rome…"
                  disabled={busy}
                  rows={1}
                  className="max-h-32"
                />
                <InputGroupAddon align="block-end">
                  <InputGroupButton
                    type="submit"
                    variant="default"
                    size="icon-sm"
                    aria-label="Send"
                    disabled={!input.trim() || busy}
                    className="ml-auto"
                  >
                    <ArrowUpIcon />
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </form>
          </CardFooter>
        </Card>
      </MessageScrollerProvider>
    </main>
  );
}
