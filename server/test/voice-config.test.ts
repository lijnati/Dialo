import { describe, expect, it } from "vitest";
import { lintVoiceConfig, loadVoiceFiles } from "../../scripts/voice-lint";

const { configText, promptText } = loadVoiceFiles();
const mutate = (f: (c: any) => void) => {
  const c = JSON.parse(configText);
  f(c);
  return JSON.stringify(c, null, 2);
};

describe("voice agent config lint", () => {
  it("the committed config and prompt pass", () => {
    expect(lintVoiceConfig(configText, promptText)).toEqual([]);
  });

  it("fails if caller_id gets a description the LLM could act on", () => {
    const bad = mutate((c) => (c.tools[1].properties.caller_id.description = "The caller's phone number"));
    expect(lintVoiceConfig(bad, promptText).join("\n")).toMatch(/caller_id must not have "description"/);
  });

  it("fails if caller_id is unbound or bound to an LLM-writable variable", () => {
    const unbound = mutate((c) => delete c.tools[0].properties.caller_id.dynamic_variable);
    expect(lintVoiceConfig(unbound, promptText).join("\n")).toMatch(/caller_id must be bound/);
    const demo = mutate((c) => (c.metadata.identity_variable = "dialo_demo_caller_id"));
    expect(lintVoiceConfig(demo, promptText).join("\n")).toMatch(/identity_variable must be/);
  });

  it("fails if a secret is inlined", () => {
    const secret = "9f2c1a7e5b3d8c4f6a0e1d2c3b4a5968";
    const inlined = mutate((c) => (c.metadata.secret_refs["x-dialo-secret"] = secret));
    const errs = lintVoiceConfig(inlined, promptText).join("\n");
    expect(errs).toMatch(/long hex string/);
    expect(errs).toMatch(/must be a secret name/);
    expect(lintVoiceConfig(configText, promptText + "\nkey: sk_abcdefghijklmnopqrstuvwxyz").join("\n")).toMatch(
      /ElevenLabs API key/
    );
    expect(lintVoiceConfig(configText, promptText, ["live-secret-value"]).length).toBe(0);
    expect(lintVoiceConfig(configText, promptText + " live-secret-value", ["live-secret-value"]).join()).toMatch(
      /live secret value/
    );
  });

  it("fails on a wallet, phone or secret parameter, and on non-https URLs", () => {
    const wallet = mutate((c) => (c.tools[1].properties.wallet = { type: "string", description: "Recipient wallet" }));
    expect(lintVoiceConfig(wallet, promptText).join("\n")).toMatch(/"wallet" is not allowed/);
    const http = mutate((c) => (c.metadata.server_url = "http://example.com"));
    expect(lintVoiceConfig(http, promptText).join("\n")).toMatch(/must be https/);
  });

  it("fails if the prompt loses its safety rules", () => {
    expect(lintVoiceConfig(configText, promptText.replace(/verbatim/gi, "roughly")).join()).toMatch(/verbatim/);
    expect(lintVoiceConfig(configText, promptText.replace(/Never repeat the PIN/g, "Say the PIN")).join()).toMatch(
      /never repeat the PIN/
    );
  });
});
