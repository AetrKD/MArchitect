// One in-flight request per poller. Resume immediately when the tab becomes visible.
export function pollVisible(load, page = document) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  let busy = false;
  async function tick() {
    clearTimeout(timer);
    if (signal.aborted || page.hidden || busy) return;
    busy = true;
    try {
      await load(signal);
    } finally {
      busy = false;
      if (!signal.aborted && !page.hidden) timer = setTimeout(tick, 2000);
    }
  }
  page.addEventListener("visibilitychange", tick);
  tick();
  return () => {
    controller.abort();
    clearTimeout(timer);
    page.removeEventListener("visibilitychange", tick);
  };
}

export function connectConsole(create, onState, onMessage) {
  let socket, timer;
  let delay = 1000;
  let disposed = false;
  function connect() {
    socket = create();
    socket.onopen = () => {
      if (!disposed) onState("online");
    };
    socket.onmessage = (event) => {
      if (disposed) return;
      delay = 1000;
      onMessage(JSON.parse(event.data));
    };
    socket.onclose = ({ code }) => {
      if (disposed) return;
      if (code === 1008) {
        onState("denied");
        return;
      }
      onState("retrying");
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30000);
    };
  }
  connect();
  return () => {
    disposed = true;
    clearTimeout(timer);
    socket.close();
  };
}
