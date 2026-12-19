import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import api from "../lib/api.js";

const week = [0, 1, 2, 3, 4, 5, 6];
function newWindow() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12))).join("-");
  return { id, days: week, time: "09:00", end_time: "21:00" };
}

export default function InstanceRules({ instanceId, language }) {
  const en = language === "en";
  const [config, setConfig] = useState(null);
  const [stored, setStored] = useState(null);
  const [applied, setApplied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const endpoint = "/instances/" + instanceId + "/rules";
  const days = en ? ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"] : ["월","화","수","목","금","토","일"];
  useEffect(() => {
    let active = true;
    setConfig(null);
    setError("");
    api.get(endpoint).then(({ data }) => { if (active) { setStored(data); setConfig(data); } })
      .catch(() => { if (active) setError(en ? "Could not load settings." : "설정을 불러오지 못했습니다."); });
    return () => { active = false; };
  }, [endpoint, en]);
  useEffect(() => {
    if (!applied) return;
    const timer = setTimeout(() => setApplied(false), 2500);
    return () => clearTimeout(timer);
  }, [applied]);
  if (!config) return <p role="status">{error || (en ? "Loading…" : "불러오는 중…")}</p>;
  const { limited, windows, idle_minutes: idle } = config;
  function edit(id, changes) {
    setApplied(false);
    setConfig({ ...config, windows: windows.map(w => w.id === id ? { ...w, ...changes } : w) });
  }
  async function save(next, toggle) {
    setApplied(false);
    setSaving(true);
    setError("");
    try {
      const { data } = await api.put(endpoint, next);
      setStored(data);
      setConfig(toggle === "windows" ? { ...data, idle_minutes: idle } : toggle ? { ...config, [toggle]: data[toggle] } : data);
      setApplied(true);
    } catch {
      setError(en ? "Check the days, time ranges and idle minutes." : "요일, 시간대와 빈 서버 종료 시간을 확인하세요.");
    } finally { setSaving(false); }
  }
  return <form className="access-form" onSubmit={event => { event.preventDefault(); save(config); }}>
    <fieldset disabled={saving} onChange={() => setApplied(false)}>
      <section className="management-section">
        <div className="access-heading">
          <h2>{en ? "Access hours" : "접속 시간 제한"}</h2>
          <button className="access-switch" type="button" role="switch" aria-checked={limited} aria-label={en ? "Limit access" : "접속 시간 제한"}
            onClick={() => save(limited ? { ...stored, limited: false } : { ...stored, limited: true, windows }, limited ? "limited" : "windows")}>{limited ? "ON" : "OFF"}</button>
        </div>
        <p>{en ? "The switch applies immediately. Outside allowed hours the server shuts down, even with players online. Warnings are sent 10 and 5 minutes before closing." : "스위치는 즉시 적용됩니다. 허용 시간 밖이면 접속자가 있어도 서버가 종료됩니다. 종료 10분 전과 5분 전에 게임 채팅으로 안내합니다."}</p>
        <p>{en ? "Uses server time. Earlier end times continue into the next day. Use 00:00 to 00:00 for all day." : "서버 시간 기준입니다. 종료가 시작보다 이르면 다음 날까지 이어집니다. 하루 종일 허용하려면 00:00부터 00:00까지로 설정하세요."}</p>
        {!windows.length && <p className="access-note">{en ? "No hours set. Turning on the limit blocks all access." : "허용 시간이 비어 있습니다. 이 상태에서 제한을 켜면 모든 접속이 차단됩니다."}</p>}
        {windows.map((w, i) => <div className="access-window" key={w.id}>
          <div className="access-days">{days.map((day, index) => <button key={day} type="button" aria-pressed={w.days.includes(index)}
            onClick={() => edit(w.id, { days: w.days.includes(index) ? w.days.filter(d => d !== index) : [...w.days, index] })}>{day}</button>)}</div>
          <div className="access-time">
            <input aria-label={en ? "From" : "시작 시각"} type="time" required value={w.time} onChange={event => edit(w.id, { time: event.target.value })}/>
            <span>–</span>
            <input aria-label={en ? "Until" : "종료 시각"} type="time" required value={w.end_time} onChange={event => edit(w.id, { end_time: event.target.value })}/>
            <button className="cancel-button" aria-label={(en ? "Remove interval " : "시간대 삭제 ") + (i + 1)} type="button" onClick={() => setConfig({ ...config, windows: windows.filter(item => item.id !== w.id) })}><Trash2 size={16}/></button>
          </div>
        </div>)}
        <button type="button" className="cancel-button" onClick={() => setConfig({ ...config, windows: [...windows, newWindow()] })}><Plus size={16}/>{en ? "Add allowed hours" : "허용 시간 추가"}</button>
      </section>
      <section className="management-section">
        <div className="access-heading">
          <h2>{en ? "Stop when empty" : "빈 서버 종료"}</h2>
          <button className="access-switch" type="button" role="switch" aria-label={en ? "Stop when empty" : "빈 서버 종료"} aria-checked={idle !== null} onClick={() => save({ ...stored, idle_minutes: idle === null ? 15 : null }, "idle_minutes")}>{idle !== null ? "ON" : "OFF"}</button>
        </div>
        <p>{en ? "A player joining or a failed status check resets the timer. Enable server status and use an accurate player count." : "접속자가 생기거나 인원 조회에 실패하면 타이머가 초기화됩니다. 서버 상태 조회가 켜져 있고 실제 인원이 표시되어야 합니다."}</p>
        {idle !== null && <label>{en ? "Minutes without players" : "접속자 0명 유지 시간(분)"} <input type="number" min="1" max="1440" required value={idle} onChange={event => setConfig({ ...config, idle_minutes: event.target.value === "" ? "" : Number(event.target.value) })}/></label>}
      </section>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="access-actions"><span role="status">{applied && (en ? "Saved" : "적용 완료")}</span>
      <button type="submit" className="create-button">{saving ? (en ? "Saving…" : "저장 중…") : (en ? "Apply changes" : "변경 사항 적용")}</button>
      </div>
    </fieldset>
  </form>;
}
