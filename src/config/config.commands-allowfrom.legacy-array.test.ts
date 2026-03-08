import { describe, expect, it } from "vitest";
import { validateConfigObjectRaw } from "./validation.js";

describe("commands.allowFrom legacy array support", () => {
  it("accepts an array and normalizes it to the global allowFrom map", () => {
    const result = validateConfigObjectRaw({
      commands: {
        allowFrom: ["user:123", 456],
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.config.commands?.allowFrom).toEqual({
      "*": ["user:123", 456],
    });
  });

  it("continues to accept the map form", () => {
    const result = validateConfigObjectRaw({
      commands: {
        allowFrom: {
          discord: ["user:1"],
        },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.config.commands?.allowFrom).toEqual({
      discord: ["user:1"],
    });
  });
});
