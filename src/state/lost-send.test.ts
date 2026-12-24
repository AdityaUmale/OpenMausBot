import { createElement, type Dispatch } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { initialState, StoreProvider, useStore, type Action } from "./store";

const SEND = "/api/bots/bot/messages";
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function mount(request: typeof fetch) {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("window", {});
  let dispatch!: Dispatch<Action>;
  function Capture() { dispatch = useStore().dispatch; return null; }
  renderToStaticMarkup(createElement(StoreProvider, null, createElement(Capture)));
  return (onError: () => void) => dispatch({ type: "send", botId: "bot", threadId: "thread", text: "say ok6", sendId: "send-0123456789abcdef", onError });
}
afterEach(() => { initialState.bots = []; vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("asks again with the same sendId when a send's answer is lost, and never gives a delivered message back", async () => {
  const bodies: string[] = [];
  const requests = vi.fn<typeof fetch>(async (path, init) => {
    if (path !== SEND) return response({});
    bodies.push(String(init?.body));
    if (bodies.length === 1) throw new TypeError("Failed to fetch");
    return response({ threadId: "thread", message: { id: "m1", role: "user", kind: "text", text: "say ok6", at: 1, sendId: "send-0123456789abcdef" } }, 202);
  });
  const onError = vi.fn();
  mount(requests)(onError);
  await flush();
  await vi.advanceTimersByTimeAsync(5_000);
  await flush();
  expect(bodies).toHaveLength(2);
  expect(JSON.parse(bodies[1]!).sendId).toBe(JSON.parse(bodies[0]!).sendId);
  expect(onError).not.toHaveBeenCalled();
});

it("still gives the draft back when the server refuses the send", async () => {
  const requests = vi.fn<typeof fetch>(async (path) => path === SEND ? response({ error: "no" }, 409) : response({}));
  const onError = vi.fn();
  mount(requests)(onError);
  await flush();
  expect(requests.mock.calls.filter(([path]) => path === SEND)).toHaveLength(1);
  expect(onError).toHaveBeenCalledOnce();
});

it("keeps asking a send that failed across a network switch until the network is back", async () => {
  const bodies: string[] = [];
  const requests = vi.fn<typeof fetch>(async (path, init) => {
    if (path !== SEND) return response({});
    bodies.push(String(init?.body));
    if (bodies.length < 3) throw new TypeError("Failed to fetch");
    return response({ threadId: "thread", message: { id: "m1", role: "user", kind: "text", text: "say ok6", at: 1, sendId: "send-0123456789abcdef" } }, 202);
  });
  const onError = vi.fn();
  mount(requests)(onError);
  await flush();
  // Attempt 1 (initial) fails, retry at 1 s fails, retry at 3 s after that — past the old 2-retry window —
  // succeeds once the network is back. The sendId stays the same so the server cannot deliver twice.
  await vi.advanceTimersByTimeAsync(4_000);
  await flush();
  expect(bodies).toHaveLength(3);
  expect(JSON.parse(bodies[2]!).sendId).toBe(JSON.parse(bodies[0]!).sendId);
  expect(onError).not.toHaveBeenCalled();
});

it("returns the draft when the connection drops after the send headers without a receipt", async () => {
  const request = vi.fn<typeof fetch>(async (path) => path === SEND
    ? new Response('{"ok":true,"threadId":', { status: 202 }) : response({}));
  const onError = vi.fn();
  mount(request)(onError);
  await flush();
  expect(onError).toHaveBeenCalledOnce();
  expect(request.mock.calls.filter(([path]) => path === SEND)).toHaveLength(1);
});

it.each([{ queued: true, queueId: "q" }, { handled: true }])("accepts a send receipt without a message %o", async (receipt) => {
  const onError = vi.fn();
  mount(async () => response({ ok: true, threadId: "thread", ...receipt }, 202))(onError);
  await flush();
  expect(onError).not.toHaveBeenCalled();
});

it("keeps a confirmed send when the same sendId gets an unreadable response", async () => {
  initialState.bots = [{
    id: "bot", threadId: "thread", name: "Test", title: "", description: "", notifications: true, unread: false, color: "green",
    modelSelection: { instanceId: "fake", model: "m" }, tasks: [],
    messages: [{ id: "server-copy", role: "user", kind: "text", text: "say ok6", at: 1, sendId: "send-0123456789abcdef" }],
  }];
  const onError = vi.fn();
  const request = vi.fn<typeof fetch>(async () => new Response("", { status: 202 }));
  mount(request)(onError);
  await flush();
  expect(request.mock.calls.some(([path]) => path === SEND)).toBe(true);
  expect(onError).not.toHaveBeenCalled();
});
