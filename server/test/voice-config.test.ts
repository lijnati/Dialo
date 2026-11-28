import { describe, expect, it } from "vitest";
import { lintVoiceConfig, loadVoiceFiles, materializeTools } from "../../scripts/voice-lint";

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

  it("defines an inbound and an outbound agent with the two platform bindings", () => {
    const c = JSON.parse(configText);
    expect(c.agents.inbound.identity_variable).toBe("system__caller_id");
    expect(c.agents.outbound.identity_variable).toBe("system__called_number");
    for (const k of ["inbound", "outbound"]) {
      for (const t of materializeTools(c, k)) {
        expect(t.properties.caller_id).toEqual({ type: "string", dynamic_variable: c.agents[k].identity_variable });
      }
    }
  });

  it("fails if caller_id gets a description the LLM could act on (LLM-filled)", () => {
    const bad = mutate((c) => (c.tools[1].properties.caller_id.description = "The caller's phone number"));
    expect(lintVoiceConfig(bad, promptText).join(" | ")).toMatch(/caller_id must not have "description"/);
    const unbound = mutate((c) => (c.tools[0].properties.caller_id = { type: "string", description: "your number" }));
    expect(lintVoiceConfig(unbound, promptText).join(" | ")).toMatch(/caller_id must be bound/);
  });

  it("fails if an agent's identity is a client-settable variable (web widget / custom dynamic variable)", () => {
    const client = mutate((c) => (c.agents.outbound.identity_variable = "dialo_demo_caller_id"));
    const errs = lintVoiceConfig(client, promptText).join(" | ");
    expect(errs).toMatch(/agent outbound: identity_variable must be system__called_number/);
    expect(errs).toMatch(/custom variables can be set by a client/);
    const direct = mutate((c) => (c.tools[2].properties.caller_id = { type: "string", dynamic_variable: "user_phone" }));
    expect(lintVoiceConfig(direct, promptText).join(" | ")).toMatch(/caller_id must be bound to the agent identity/);
  });

  it("fails if the bindings are swapped between directions", () => {
    const swapped = mutate((c) => {
      c.agents.inbound.identity_variable = "system__called_number";
      c.agents.outbound.identity_variable = "system__caller_id";
    });
    const errs = lintVoiceConfig(swapped, promptText).join(" | ");
    expect(errs).toMatch(/agent inbound: identity_variable must be system__caller_id/);
    expect(errs).toMatch(/agent outbound: identity_variable must be system__called_number/);
  });

  it("fails if an agent is public or the outbound agent would answer inbound calls", () => {
    const pub = mutate((c) => (c.agent.auth.enable_auth = false));
    expect(lintVoiceConfig(pub, promptText).join(" | ")).toMatch(/enable_auth must be true/);
    const answer = mutate((c) => (c.agents.outbound.assign_phone_number = true));
    expect(lintVoiceConfig(answer, promptText).join(" | ")).toMatch(/must not answer inbound calls/);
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
