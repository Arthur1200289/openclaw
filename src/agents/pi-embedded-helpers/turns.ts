import type { AgentMessage } from "@mariozechner/pi-agent-core";

type AnthropicContentBlock = {
  type: "text" | "toolUse" | "toolResult";
  text?: string;
  id?: string;
  name?: string;
  toolUseId?: string;
};

type AnthropicAssistantMessage = Extract<AgentMessage, { role: "assistant" }>;
type AnthropicUserMessage = Extract<AgentMessage, { role: "user" }>;

type ToolPairStripResult = {
  assistantMessage: AnthropicAssistantMessage;
  userMessage: AnthropicUserMessage;
};

function withFallbackAssistantContent(
  message: AnthropicAssistantMessage,
  content: AnthropicContentBlock[],
): AnthropicAssistantMessage {
  if (content.length > 0) {
    return {
      ...message,
      content,
    };
  }

  return {
    ...message,
    content: [{ type: "text", text: "[tool calls omitted]" }],
  };
}

function stripDanglingAnthropicToolPairs(params: {
  assistant: AnthropicAssistantMessage;
  user: AnthropicUserMessage;
}): ToolPairStripResult {
  if (!Array.isArray(params.assistant.content) || !Array.isArray(params.user.content)) {
    return {
      assistantMessage: params.assistant,
      userMessage: params.user,
    };
  }

  const assistantContent = params.assistant.content as AnthropicContentBlock[];
  const userContent = params.user.content as AnthropicContentBlock[];

  const toolResultIds = new Set<string>();
  for (const block of userContent) {
    if (!block || block.type !== "toolResult" || typeof block.toolUseId !== "string") {
      continue;
    }
    const toolUseId = block.toolUseId.trim();
    if (toolUseId) {
      toolResultIds.add(toolUseId);
    }
  }

  const retainedToolUseIds = new Set<string>();
  const nextAssistantContent: AnthropicContentBlock[] = [];
  for (const block of assistantContent) {
    if (!block) {
      continue;
    }
    if (block.type !== "toolUse") {
      nextAssistantContent.push(block);
      continue;
    }

    const toolUseId = typeof block.id === "string" ? block.id.trim() : "";
    if (!toolUseId || !toolResultIds.has(toolUseId)) {
      continue;
    }

    retainedToolUseIds.add(toolUseId);
    nextAssistantContent.push(block);
  }

  const nextUserContent = userContent.filter((block) => {
    if (!block) {
      return false;
    }
    if (block.type !== "toolResult") {
      return true;
    }
    if (typeof block.toolUseId !== "string") {
      return true;
    }
    const toolUseId = block.toolUseId.trim();
    if (!toolUseId) {
      return true;
    }
    return retainedToolUseIds.has(toolUseId);
  });

  return {
    assistantMessage: withFallbackAssistantContent(params.assistant, nextAssistantContent),
    userMessage: {
      ...params.user,
      content: nextUserContent,
    },
  };
}

/**
 * Strips dangling Anthropic tool_use blocks and their orphaned tool_result blocks
 * when the pair appears in an assistant turn followed by a user turn.
 */
function stripDanglingAnthropicToolUses(messages: AgentMessage[]): AgentMessage[] {
  const result: AgentMessage[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg || typeof msg !== "object") {
      result.push(msg);
      continue;
    }

    const msgRole = (msg as { role?: unknown }).role as string | undefined;
    if (msgRole !== "assistant") {
      result.push(msg);
      continue;
    }

    const nextMsg = messages[i + 1];
    const nextMsgRole =
      nextMsg && typeof nextMsg === "object"
        ? ((nextMsg as { role?: unknown }).role as string | undefined)
        : undefined;

    if (nextMsgRole !== "user") {
      result.push(msg);
      continue;
    }

    const { assistantMessage, userMessage } = stripDanglingAnthropicToolPairs({
      assistant: msg as AnthropicAssistantMessage,
      user: nextMsg as AnthropicUserMessage,
    });

    result.push(assistantMessage as AgentMessage);
    result.push(userMessage as AgentMessage);
    i += 1;
  }

  return result;
}

function validateTurnsWithConsecutiveMerge<TRole extends "assistant" | "user">(params: {
  messages: AgentMessage[];
  role: TRole;
  merge: (
    previous: Extract<AgentMessage, { role: TRole }>,
    current: Extract<AgentMessage, { role: TRole }>,
  ) => Extract<AgentMessage, { role: TRole }>;
}): AgentMessage[] {
  const { messages, role, merge } = params;
  if (!Array.isArray(messages) || messages.length === 0) {
    return messages;
  }

  const result: AgentMessage[] = [];
  let lastRole: string | undefined;

  for (const msg of messages) {
    if (!msg || typeof msg !== "object") {
      result.push(msg);
      continue;
    }

    const msgRole = (msg as { role?: unknown }).role as string | undefined;
    if (!msgRole) {
      result.push(msg);
      continue;
    }

    if (msgRole === lastRole && lastRole === role) {
      const lastMsg = result[result.length - 1];
      const currentMsg = msg as Extract<AgentMessage, { role: TRole }>;

      if (lastMsg && typeof lastMsg === "object") {
        const lastTyped = lastMsg as Extract<AgentMessage, { role: TRole }>;
        result[result.length - 1] = merge(lastTyped, currentMsg);
        continue;
      }
    }

    result.push(msg);
    lastRole = msgRole;
  }

  return result;
}

function mergeConsecutiveAssistantTurns(
  previous: Extract<AgentMessage, { role: "assistant" }>,
  current: Extract<AgentMessage, { role: "assistant" }>,
): Extract<AgentMessage, { role: "assistant" }> {
  const mergedContent = [
    ...(Array.isArray(previous.content) ? previous.content : []),
    ...(Array.isArray(current.content) ? current.content : []),
  ];
  return {
    ...previous,
    content: mergedContent,
    ...(current.usage && { usage: current.usage }),
    ...(current.stopReason && { stopReason: current.stopReason }),
    ...(current.errorMessage && {
      errorMessage: current.errorMessage,
    }),
  };
}

/**
 * Validates and fixes conversation turn sequences for Gemini API.
 * Gemini requires strict alternating user→assistant→tool→user pattern.
 * Merges consecutive assistant messages together.
 */
export function validateGeminiTurns(messages: AgentMessage[]): AgentMessage[] {
  return validateTurnsWithConsecutiveMerge({
    messages,
    role: "assistant",
    merge: mergeConsecutiveAssistantTurns,
  });
}

export function mergeConsecutiveUserTurns(
  previous: Extract<AgentMessage, { role: "user" }>,
  current: Extract<AgentMessage, { role: "user" }>,
): Extract<AgentMessage, { role: "user" }> {
  const mergedContent = [
    ...(Array.isArray(previous.content) ? previous.content : []),
    ...(Array.isArray(current.content) ? current.content : []),
  ];

  return {
    ...current,
    content: mergedContent,
    timestamp: current.timestamp ?? previous.timestamp,
  };
}

/**
 * Validates and fixes conversation turn sequences for Anthropic API.
 * Anthropic requires strict alternating user→assistant pattern.
 * Merges consecutive user messages together.
 * Also strips dangling tool_use blocks that lack corresponding tool_result blocks.
 */
export function validateAnthropicTurns(messages: AgentMessage[]): AgentMessage[] {
  // First, strip dangling tool_use blocks from assistant messages
  const stripped = stripDanglingAnthropicToolUses(messages);

  return validateTurnsWithConsecutiveMerge({
    messages: stripped,
    role: "user",
    merge: mergeConsecutiveUserTurns,
  });
}
