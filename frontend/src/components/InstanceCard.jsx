import { useState } from "react";
import { Play, Square, ChevronRight, LoaderCircle } from "lucide-react";
import { apiFileUrl } from "../lib/api.js";
import { getMessages } from "../i18n/translations.js";
import { formatBytes } from "../lib/formatBytes.js";

function Block({ id }) {
  const hue = [150, 260, 204, 26, 340][Array.from(String(id)).reduce((a,c) => a + c.charCodeAt(0), 0) % 5];
  return <svg viewBox="0 0 32 34" width="33" height="35" aria-hidden="true" style={{color: 'hsl(' + hue + ' 66% 63%)'}}>
    <path fill="currentColor" d="M16 0 31 8v17L16 34 1 25V8Z"/>
    <path fill="white" opacity=".35" d="M16 0 31 8 16 17 1 8ZM8 12l5 3v5l-5-3Z"/>
    <path fill="#111631" opacity=".35" d="M16 17 31 8v17l-15 9ZM1 19l6 3v6l-6-3Z"/>
    <path fill="currentColor" d="m20 19 5-3v5l-5 3ZM9 8l5-3 5 3-5 3Z"/>
  </svg>;
}

export default function InstanceCard({ instance, language, onSelect, onToggleServer }) {
  const [pending, setPending] = useState(false);
  const { common, status, instances } = getMessages(language);
  const running = instance.status === "running";
  const busy = pending || ["starting", "stopping"].includes(instance.status);
  const restricted = instance.start_restricted && !running;
  const label = instance.shutdown_error ? (language === "en" ? "Check save" : "저장 확인 필요") : status[instance.status] ?? status.stopped;
  const action = restricted ? (language === "en" ? "Restricted" : "이용 제한") : running ? common.stop : common.start;
  const usage = instance.resource_metrics;
  async function toggle() {
    setPending(true);
    try { await onToggleServer(instance.id); }
    finally { setPending(false); }
  }
  return <article className="server-row">
    <button className="server-link" onClick={() => onSelect(instance.id)}>
      <span className="server-icon">{instance.server_icon_updated_at ? <img src={apiFileUrl("/instances/" + instance.id + "/server-icon") + "&v=" + encodeURIComponent(instance.server_icon_updated_at)} alt=""/> : <Block id={instance.id}/>}</span>
      <span className="server-name"><strong>{instance.name}</strong><small>{instance.jar_filename ?? instances.noJar}</small></span>
      <span className={"status " + (instance.shutdown_error ? "stopping" : instance.status)}>{label}</span>
      <span className="usage-pair">
        <span className="usage"><small>CPU</small>{usage ? usage.cpu_percent + "%" : "—"}</span>
        <span className="usage"><small>{language === "en" ? "Memory" : "메모리"}</small>{formatBytes(usage?.memory_used)}</span>
      </span>
      <ChevronRight size={17}/>
    </button>
    <button className={running ? "stop-button" : "start-button"} disabled={busy || restricted} onClick={toggle} aria-label={instance.name + " " + action}>
      {busy ? <LoaderCircle className="spin"/> : running ? <Square/> : <Play/>}{busy && !pending ? label : action}
    </button>
  </article>;
}
