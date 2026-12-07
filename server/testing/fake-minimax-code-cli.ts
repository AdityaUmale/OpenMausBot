#!/usr/bin/env node
// MiniMax Code stand-in for the isolated server: fake-acp-cli.ts with the session options mcode 0.8.2 offers, writing
// what it was sent under the server's home folder, so an e2e test can point the built-in engine's program here.
import { homedir } from "node:os";
import { join } from "node:path";

process.env.FAKE_ACP_MODELS ??= "fixture-model";
process.env.FAKE_ACP_EXTRA_CONFIG_IDS ??= "permissionMode";
process.env.FAKE_ACP_DUMP ??= join(homedir(), "minimax-code-launch.json");
process.env.FAKE_ACP_DUMP_PROMPT ??= "1";
await import("./fake-acp-cli.ts");
