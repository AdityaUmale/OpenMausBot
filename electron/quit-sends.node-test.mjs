import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { installQuitWarning } from "./quit-sends.mjs";

test("only the current workspace frame can request a warning, with Stay as the safe default", () => {
  const ipcMain = new EventEmitter();
  const app = { hasSingleInstanceLock: () => true };
  const sender = { mainFrame: {} };
  const report = (value, frame = sender.mainFrame) => ipcMain.emit("desktop:unresolved-sends", { sender, senderFrame: frame }, value);
  let choice = 0;
  const dialog = { showMessageBoxSync(options) {
    assert.equal(options.defaultId, 0);
    assert.equal(options.cancelId, 0);
    assert.deepEqual(options.buttons, ["native.quit.stay", "native.role.quit"]);
    return choice;
  } };
  const stay = installQuitWarning({ ipcMain, page: () => sender, dialog, t: key => key, app });
  report(true, {});
  assert.equal(stay(), false);
  report(true);
  assert.equal(stay(), true);
  choice = 1;
  assert.equal(stay(), false);
  choice = 0;
  report(false);
  assert.equal(stay(), false);
  report(true);
  sender.mainFrame = {};
  assert.equal(stay(), false);
  report(true);
  app.hasSingleInstanceLock = () => false;
  assert.equal(stay(), false);
});
