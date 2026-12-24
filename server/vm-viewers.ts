import { connect, createServer, type Socket } from "node:net";
import { viewerTargetId } from "../shared/desktop-viewer.ts";
import type { RequestAuth } from "./request-auth.ts";

type Fence = { lease: string; active: () => boolean };

/** Keep native noVNC on a separate loopback origin. Both halves of every connection
 * belong to this listener, even while the VM is still accepting the connection. */
function relay(port: number) {
  const sockets = new Set<Socket>();
  let stopped = false;
  const server = createServer(client => {
    if (stopped) return client.destroy();
    const peer = connect(port, "127.0.0.1");
    const close = () => { peer.destroy(); client.destroy(); };
    for (const socket of [client, peer]) {
      sockets.add(socket);
      socket.on("error", close);
      socket.once("close", () => { sockets.delete(socket); close(); });
    }
    client.pipe(peer).pipe(client);
  });
  const address = new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const bound = server.address();
      if (!bound || typeof bound === "string") return reject(new Error("No viewer address"));
      resolve(bound.port);
    });
    server.unref();
  });
  return { port, address, async stop() {
    stopped = true;
    await address;
    const finished = new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    const closed = [...sockets].map(socket => new Promise<void>(resolve => {
      socket.once("close", resolve);
      socket.destroy();
    }));
    await Promise.all([finished, ...closed]);
  } };
}

export class VmViewers {
  private fences = new Map<string, Fence>();
  private native = new Map<string, ReturnType<typeof relay>>();
  private draining = new Set<string>();

  allowed(id: string, lease?: string): boolean {
    if (this.draining.has(id)) return false;
    const fence = this.fences.get(id);
    if (!fence) return true;
    if (fence.active()) return lease === fence.lease;
    this.fences.delete(id);
    return true;
  }

  async address<T extends { target_key: string; viewer_url: string; managed: boolean; network: string; container: string }>(status: T, auth: RequestAuth, lease?: string): Promise<T> {
    if (auth.kind !== "loopback" || !status.viewer_url || status.target_key.startsWith("pool:")) return status;
    const id = viewerTargetId({ key: status.target_key });
    const unavailable = { ...status, viewer_url: "" };
    if (!status.managed || status.network !== "loopback" || status.container !== "running" || !this.allowed(id, lease)) return unavailable;
    const url = new URL(status.viewer_url);
    const port = Number(url.port);
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || port < 1024 || url.pathname !== "/vnc.html") return unavailable;
    let current = this.native.get(id);
    if (current && current.port !== port) {
      if (!await this.drain(id, async () => {})) return unavailable;
      return this.address(status, auth, lease);
    }
    if (!current) {
      current = relay(port);
      this.native.set(id, current);
    }
    try {
      url.port = String(await current.address);
    } catch {
      if (this.native.get(id) === current) this.native.delete(id);
      return unavailable;
    }
    return this.native.get(id) === current && this.allowed(id, lease) ? { ...status, viewer_url: url.href } : unavailable;
  }

  async drain(id: string, closeBrowser: () => Promise<void>, fence?: Fence): Promise<boolean> {
    if (this.draining.has(id)) return false;
    this.draining.add(id);
    try {
      const old = this.native.get(id);
      const [native, browser] = await Promise.allSettled([old?.stop(), Promise.resolve().then(closeBrowser)]);
      if (native.status === "rejected") return false;
      this.native.delete(id);
      if (browser.status === "rejected") return false;
      if (fence) this.fences.set(id, fence);
      return true;
    } finally {
      this.draining.delete(id);
    }
  }
}

export const vmViewers = new VmViewers();
