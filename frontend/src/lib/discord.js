import api from "./api.js";

export async function authorize(remember) {
  const { data } = await api.post("/auth/discord/start", null, { params: { remember }, timeout: 12000 });
  window.location.assign(data.url);
}

export async function restore() {
  const { data } = await api.post("/auth/session", null, { timeout: 12000 });
  return data;
}

export const isCallback = location.pathname === "/discord/callback";

async function initialize() {
  if (!isCallback) return restore();
  const params = new URLSearchParams(location.search);
  history.replaceState({}, "", "/");
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state || (params.has("iss") && params.get("iss") !== "https://discord.com")) {
    return { error: "cancelled" };
  }
  const { data } = await api.post("/auth/discord/finish", { state, code }, { timeout: 30000 });
  // Notify the original mobile tab even if it became visible before the exchange finished.
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("marchitect-signin");
    channel.postMessage("signed-in");
    channel.close();
  }
  return data;
}

// Consume the OAuth callback once, including under React StrictMode.
export const initialSession = initialize().catch(error => ({
  error: error.response?.status ?? "network",
}));
