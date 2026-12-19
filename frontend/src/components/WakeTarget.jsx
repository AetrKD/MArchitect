import { useEffect, useState } from "react";
import { Radio } from "lucide-react";
import api from "../lib/api.js";

const endpoint = "/instances/automation/wake-target";

export default function WakeTarget({ instances, en }) {
  const [target, setTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = instances.find(item => item.id === target?.instance_id);
  useEffect(() => {
    if (saving) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      try {
        const { data } = await api.get(endpoint, { signal: controller.signal });
        if (!controller.signal.aborted) setTarget(data);
      } catch {
        if (!controller.signal.aborted) setTarget(null);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 10000);
      }
    }
    refresh();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [saving, current?.status]);
  async function change(event) {
    setSaving(true);
    setError("");
    try {
      const { data } = await api.put(endpoint, { instance_id: event.target.value || null });
      setTarget(data);
    } catch {
      setError(en ? "Check the published game port and try again." : "게임 포트 공개 범위를 확인하고 다시 선택하세요.");
    } finally { setSaving(false); }
  }
  const messages = {
    listening: en ? "Listening on port " + target?.port : target?.port + " 포트 대기 중",
    active: en ? "Will listen when stopped" : "서버 정지 후 대기",
    unavailable: en ? "Check the game port. It may already be in use." : "포트 설정 또는 다른 서버의 포트 사용 여부를 확인하세요.",
    missing: en ? "Select another server." : "대상 서버가 없어 다시 선택해야 합니다.",
  };
  return <section className="wake-picker">
    <div>
      <h2><Radio size={19}/><label htmlFor="wake-target">{en ? "Wake on join" : "접속 시 켜기"}</label></h2>
      <p>{en ? "Choose one server. Joining wakes it. Refreshing the server list does not." : "한 대만 선택할 수 있습니다. 목록 새로고침에는 반응하지 않으며, 입장을 시도하면 켜집니다."}</p>
      <small role="status">{error || messages[target?.state]}</small>
    </div>
    <select id="wake-target" value={target?.instance_id || ""} onChange={change} disabled={!target || saving}>
      <option value="">{!target ? (en ? "Loading…" : "불러오는 중…") : en ? "Off" : "사용 안 함"}</option>
      {instances.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
  </section>;
}
