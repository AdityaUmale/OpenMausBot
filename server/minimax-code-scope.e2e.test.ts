import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";

const FAKE_MCODE = join(dirname(fileURLToPath(import.meta.url)), "testing/fake-minimax-code-cli.ts");

it("refuses a MiniMax Code turn for a bot with a saved tool selection before any prompt reaches the engine", async () => {
  const fixture = await launchVerificationServer();
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json();
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result as any;
  };
  const cli = (...args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>;
  try {
    // The built-in MiniMax Code engine, its program pointed at the offline stand-in.
    await api("PATCH", "/api/instances/minimaxCode", { cli: FAKE_MCODE });
    const bot = (await cli("new-bot", "--name", "MiniMax scoped")).bot;
    await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "minimaxCode", model: "fixture-model" },
      approvalMode: "full", toolScope: { allow: ["native:*"], deny: [] } });
    const saved = (JSON.parse(readFileSync(join(dataDir, "bots.json"), "utf8")) as any[]).find((entry) => entry.id === bot.id);
    expect(saved.toolScope).toEqual({ allow: ["native:*"], deny: [] });
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Hello from the scoped bot");
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "25")).status).toBe("failed");
    const messages = (await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=50`)).messages;
    expect(messages.at(-1)).toMatchObject({ role: "bot", kind: "activity",
      tool: { ok: false, name: expect.stringMatching(/minimaxCodeAgent: tool selection is not supported/) } });
    expect(existsSync(join(dataDir, "minimax-code-launch.json.prompts.jsonl"))).toBe(false);
  } finally {
    await fixture.close();
  }
}, 90_000);
