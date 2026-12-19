import { useEffect, useState } from "react";
import { HardDrive, ArrowDown, ArrowUp, Activity, Server } from "lucide-react";
import { pollVisible } from "../lib/live.js";
import api from "../lib/api.js";
import { getMessages } from "../i18n/translations.js";

import { formatBytes } from "../lib/formatBytes.js";

function Traffic({ samples }) {
  const max = Math.max(1, ...samples.flat());
  return <svg className="traffic" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">
    <path stroke="var(--border)" strokeDasharray="3 4" d="M0 10H300M0 32H300M0 54H300"/>
    {[0, 1].map(i => {
      const points = samples.map((s, n) => [samples.length === 1 ? 298 : 2 + n * 296 / (samples.length - 1), 56 - s[i] / max * 50]);
      const end = points.at(-1);
      return end && <g key={i} color={i ? "var(--mint)" : "var(--accent)"}>
        <polyline points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
        <circle cx={end[0]} cy={end[1]} r="2" fill="currentColor"/>
      </g>;
    })}
  </svg>;
}

export default function ServerDashboard({ instances, language }) {
  const [metrics, setMetrics] = useState(null);
  const [samples, setSamples] = useState([]);
  const [failed, setFailed] = useState(false);
  const { dashboard: text } = getMessages(language);
  const en = language === "en";
  useEffect(() => pollVisible(async signal => {
    try {
      const { data } = await api.get("/system/metrics", { signal });
      if (signal.aborted) return;
      setFailed(false);
      setMetrics(data);
      setSamples(list => [...list, [data.network_download_bps, data.network_upload_bps]].slice(-30));
    } catch {
      if (!signal.aborted) setFailed(true);
    }
  }), []);
  const percent = metrics?.disk_total ? Math.round(metrics.disk_used / metrics.disk_total * 100) : 0;
  return <>
    <section className="overview" aria-label={text.dashboard}>
      <article className="scenery">
        <h2><Server/>{en ? "Running servers" : "실행 중인 서버"}</h2>
        <strong>{instances.filter(s => s.status === "running").length} <small>/ {instances.length}</small></strong>
      </article>
      <article className="storage">
        <h2><HardDrive/>{text.disk}</h2>
        <div><strong>{formatBytes(metrics?.disk_used)}</strong> <small>/ {formatBytes(metrics?.disk_total)}</small></div>
        <div className="meter"><i style={{width: percent + "%"}}/></div>
        <small>{metrics ? percent + "% " + (en ? "used" : "사용 중") : "—"}</small>
      </article>
      <article className="network">
        <h2><Activity/>{text.traffic}</h2>
        <div><ArrowDown aria-label={en ? "Download" : "다운로드"}/>{formatBytes(metrics?.network_download_bps)}/s
          <ArrowUp aria-label={en ? "Upload" : "업로드"}/>{formatBytes(metrics?.network_upload_bps)}/s</div>
        <Traffic samples={samples}/>
      </article>
    </section>
    {failed && <p role="status" className="form-error">{en ? "Metrics may be out of date. Retrying…" : "사용량 갱신에 실패했습니다. 다시 연결하는 중입니다."}</p>}
  </>;
}
