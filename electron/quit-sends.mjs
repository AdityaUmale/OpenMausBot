/** Ask before the first destructive shutdown step. Only the current workspace can request a warning. */
export function installQuitWarning({ ipcMain, page, dialog, t, app }) {
  let pendingFrame = null;
  let asking = false;
  ipcMain.on("desktop:unresolved-sends", (event, unresolved) => {
    if (event.sender !== page() || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) return;
    pendingFrame = unresolved === true ? event.senderFrame : null;
  });
  return () => {
    // Both native updates and elevated package installs release the lock before restarting.
    if (!app.hasSingleInstanceLock()) return false;
    if (asking) return true;
    if (!pendingFrame || page()?.mainFrame !== pendingFrame) return false;
    asking = true;
    try {
      return dialog.showMessageBoxSync({
        type: "warning",
        buttons: [t("native.quit.stay"), t("native.role.quit")],
        defaultId: 0, cancelId: 0, noLink: true,
        message: t("native.quit.unsent"),
      }) !== 1;
    } finally {
      asking = false;
    }
  };
}
