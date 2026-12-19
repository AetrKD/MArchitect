import { useEffect, useState } from "react";
import api from "../lib/api.js";

const endpoint = "/auth/discord/users";
export default function DiscordUsers({ language, onConfirm }) {
  const en = language === "en";
  const [members, setMembers] = useState(null);
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    api.get(endpoint).then(({data}) => setMembers(data)).catch(() => setError(true));
  }, []);
  async function change(remove) {
    if (remove && !await onConfirm({ title: "접속 권한 해제", titleEn: "Revoke access",
      message: remove + " 사용자의 접속 권한과 로그인 세션을 해제할까요?",
      messageEn: "Revoke access and end all sessions for " + remove + "?",
      confirmLabel: "해제", confirmLabelEn: "Revoke" })) return;
    setBusy(true); setError(false);
    try {
      if (remove) await api.delete(endpoint + "/" + remove);
      else await api.post(endpoint, { id: id.trim() });
      const {data} = await api.get(endpoint);
      setMembers(data);
      setId("");
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <main className="dashboard">
    <header className="section-intro"><h1>{en ? "User management" : "사용자 관리"}</h1>
      <p>{en ? "Only the administrator and listed Discord accounts can sign in." : "관리자와 아래에 등록한 Discord 계정만 로그인할 수 있습니다."}</p></header>
    <section className="management-section">
      <h2>{en ? "Allowed Discord users" : "Discord 로그인 허용 목록"}</h2>
      {members && <p>{en ? "Admin" : "관리자"} · {members.admin_id}</p>}
      <form className="instance-form" onSubmit={event => { event.preventDefault(); change(); }}>
        <label htmlFor="member">{en ? "Discord user ID" : "Discord 사용자 ID"}</label>
        <div className="console-input"><input id="member" required pattern="[1-9][0-9]{16,19}" inputMode="numeric" value={id} onChange={e => setId(e.target.value)}/>
          <button className="create-button" disabled={busy || !members}>{en ? "Add" : "추가"}</button></div>
      </form>
      {error && <p role="alert">{en ? "Check the user ID and try again." : "사용자 ID와 연결 상태를 확인하세요."}</p>}
      {members?.users.length === 0 && <p>{en ? "Only the administrator has access." : "현재는 관리자만 접속할 수 있습니다."}</p>}
      <ul className="runtime-list">{members?.users.map(user => <li key={user}><strong>{user}</strong>
        <button type="button" className="delete-button" disabled={busy} onClick={() => change(user)}>{en ? "Revoke" : "해제"}</button></li>)}</ul>
    </section>
  </main>;
}
