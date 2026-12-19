import { useState } from "react";
import { authorize } from "../lib/discord.js";

export default function DiscordSetup({ en }) {
  const [client, setClient] = useState("");
  const [admin, setAdmin] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const secure = location.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  async function link(event) {
    event.preventDefault();
    setBusy(true);
    try { await authorize({ client_id: client.trim(), admin_id: admin.trim() }); }
    catch { setError(true); setBusy(false); }
  }
  return <section className="management-section discord-setup">
    <h2>{en ? "Connect Discord" : "Discord 로그인 연결"}</h2>
    {!secure ? <p role="alert">{en ? "Open this page at your permanent HTTPS address or localhost." : "실제 사용할 HTTPS 주소 또는 localhost에서 연결하세요."}</p> : <>
      <p><a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer">{en ? "Create a Discord application" : "Discord 개발자 포털에서 앱 만들기"}</a>
        {en ? " · In OAuth2 → Redirects, save this exact URL. No client secret is needed." : " · OAuth2 → Redirects에 아래 주소를 그대로 등록하고 저장하세요. Client Secret은 필요 없습니다."}</p>
      <code className="command-preview">{location.origin}/discord/callback</code>
      {location.protocol !== "https:" && <p role="alert">{en ? "Local testing only. Other devices cannot sign in with a localhost callback." : "로컬 테스트용 주소입니다. 다른 기기에서도 로그인하려면 고정 HTTPS 주소에서 연결하세요."}</p>}
      <form className="instance-form" onSubmit={link}>
        <label htmlFor="discord-client">{en ? "Application ID (Client ID)" : "애플리케이션 ID (Client ID)"}</label>
        <input required id="discord-client" inputMode="numeric" pattern="[1-9][0-9]{16,19}" value={client} onChange={e => setClient(e.target.value)}/>
        <label htmlFor="discord-admin">{en ? "Your Discord user ID" : "관리자 본인의 Discord 사용자 ID"}</label>
        <input required id="discord-admin" inputMode="numeric" pattern="[1-9][0-9]{16,19}" value={admin} onChange={e => setAdmin(e.target.value)}/>
        <p>{en ? "Enable Developer Mode under Advanced in Discord, then copy your user ID from your profile." : "Discord 사용자 설정 → 고급 → 개발자 모드를 켠 뒤 본인 프로필에서 사용자 ID를 복사하세요."}</p>
        <p>{en ? "Once verified, all codes and sessions are revoked. Only the linked admin and users you add can sign in at this address." : "본인 인증 성공 즉시 모든 접근 코드와 기존 세션이 폐기됩니다. 이후 이 주소에서 연결한 관리자와 직접 등록한 사용자만 로그인할 수 있습니다."}</p>
        {error && <p role="alert">{en ? "Could not start authentication." : "연결을 시작하지 못했습니다."}</p>}
        <button className="create-button" disabled={busy}>{en ? "Verify and switch to Discord" : "본인 인증 후 Discord로 전환"}</button>
      </form>
    </>}
  </section>;
}
