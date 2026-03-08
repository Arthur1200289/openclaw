import { describe, expect, it } from "vitest";
import { resolveProviderCapabilities } from "./provider-capabilities.js";

describe("resolveProviderCapabilities", () => {
  it("returns native anthropic defaults for ordinary providers", () => {
    expect(resolveProviderCapabilities("anthropic")).toEqual({
      anthropicToolSchemaMode: "native",
      anthropicToolChoiceMode: "native",
      preserveAnthropicThinkingSignatures: true,
    });
  });

  it("normalizes kimi aliases to the same capability set", () => {
    expect(resolveProviderCapabilities("kimi-coding")).toEqual(
      resolveProviderCapabilities("kimi-code"),
    );
    // kimi-coding uses native Anthropic tool schema/choice format; only
    // thinking signature preservation differs from the default.
    expect(resolveProviderCapabilities("kimi-code")).toEqual({
      anthropicToolSchemaMode: "native",
      anthropicToolChoiceMode: "native",
      preserveAnthropicThinkingSignatures: false,
    });
  });
});
