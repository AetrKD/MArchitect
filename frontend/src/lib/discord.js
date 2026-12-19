import api from "./api.js";

const flowKey = "marchitect-discord-flow";
export async function authorize(settings) {
  const { data } = await api.post(settings ? "/auth/discord/link" : "/auth/discord/start", settings || {});
  sessionStorage.setItem(flowKey, JSON.stringify({ state: data.state, proof: data.proof }));
  window.location.assign(data.url);
}

async function complete() {
  const params = new URLSearchParams(location.search);
  history.replaceState({}, "", "/");
  const saved = JSON.parse(sessionStorage.getItem(flowKey) || "null");
  sessionStorage.removeItem(flowKey);
  if (!saved || !params.get("code") || saved.state !== params.get("state") ||
      (params.has("iss") && params.get("iss") !== "https://discord.com")) throw new Error("Invalid callback");
  const { data } = await api.post("/auth/discord/finish", { ...saved, code: params.get("code") });
  return data;
}

// Run once, even when React development mode mounts the app twice.
export const callback = location.pathname === "/discord/callback"
  ? complete().catch(() => null) : null;
