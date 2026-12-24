import { describe, expect, it } from "vitest";
import { voiceCommand } from "../../src/lib/useVoicePaging.js";

describe("voice paging commands", () => {
  it("understands next, previous, top and bottom however the browser punctuates them", () => {
    expect(voiceCommand("Next.")).toBe("next");
    expect(voiceCommand(" next page ")).toBe("next");
    expect(voiceCommand("Previous")).toBe("previous");
    expect(voiceCommand("go back")).toBe("previous");
    expect(voiceCommand("Go to top")).toBe("top");
    expect(voiceCommand("bottom")).toBe("bottom");
  });

  it("ignores ordinary talk so a conversation doesn't scroll the list", () => {
    expect(voiceCommand("I'll check the next one")).toBeNull();
    expect(voiceCommand("")).toBeNull();
    expect(voiceCommand(undefined)).toBeNull();
  });
});
