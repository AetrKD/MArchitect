import test from "node:test";
import assert from "node:assert/strict";
import { pollVisible, connectConsole } from "./src/lib/live.js";

test("hidden tabs pause and visibility changes do not overlap requests", async () => {
  const page = new EventTarget();
  page.hidden = true;
  const signals = [];
  const stop = pollVisible(async signal => { signals.push(signal); }, page);
  assert.equal(signals.length, 0);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(signals.length, 1);
  await Promise.resolve();
  stop();
  assert.equal(signals[0].aborted, true);
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(signals.length, 1);
});

test("console reconnects after loss but stops after access denial", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sockets = [], states = [];
  const stop = connectConsole(() => {
    const socket = { close() {} };
    sockets.push(socket);
    return socket;
  }, state => states.push(state), () => {});
  sockets[0].onclose({code: 1006});
  t.mock.timers.tick(1000);
  sockets[1].onopen();
  sockets[1].onclose({code: 1008});
  t.mock.timers.tick(30000);
  assert.equal(sockets.length, 2);
  assert.deepEqual(states, ["retrying", "online", "denied"]);
  stop();
});

test("leaving the instance cancels a pending reconnect", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const socket = { close() {} };
  const stop = connectConsole(() => { calls++; return socket; }, () => {}, () => {});
  socket.onclose({code: 1006});
  stop();
  t.mock.timers.tick(30000);
  assert.equal(calls, 1);
});
