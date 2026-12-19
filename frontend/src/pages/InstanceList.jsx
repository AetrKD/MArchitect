import WakeTarget from "../components/WakeTarget.jsx";
import { useState } from "react";
import { Plus, Search, SlidersHorizontal, Server } from "lucide-react";
import InstanceCard from "../components/InstanceCard.jsx";
import ServerDashboard from "../components/ServerDashboard.jsx";
import { getMessages, translate, translateTaskTitle } from "../i18n/translations.js";

/** Format one background task into a concise status label. */
function taskStatus(task, copy, language) {
  if (task.status === "queued") return copy.queued;
  if (task.status === "running") return task.indeterminate ? translate(language, "NeoForge 설치 중") : `${copy.inProgress} ${task.progress}%`;
  if (task.status === "completed") return copy.completed;
  return `${copy.failed}: ${translate(language, task.error || "실패했습니다.")}`;
}

/** Render either the system dashboard or the instance list. */
function InstanceList({ instances, isAdmin, language, onCreate, onSelect, onToggleServer, tasks, onDismissTask, onDismissAllTasks, showDashboard = false, loadState }) {
  const { dashboard, instances: instanceText, status } = getMessages(language);
  const title = showDashboard ? dashboard.title : instanceText.title;
  const en = language === "en";
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const matching = instances.filter(item => (!filter || item.status === filter) &&
    [item.name, item.jar_filename].some(value => value?.toLowerCase().includes(query.trim().toLowerCase())));
  const placeholder = en ? "Search servers" : "서버 검색";
  return <main className="dashboard home">
    <header className="page-header">
      <h1>{title}</h1>
      {isAdmin && <button className="create-button" onClick={onCreate}><Plus size={18}/>{en ? "Create server" : "서버 만들기"}</button>}
    </header>
    {showDashboard && <ServerDashboard instances={instances} language={language}/>}
    {isAdmin && !showDashboard && <WakeTarget instances={instances} en={en}/>}
    <section className="fleet">
      <div className="fleet-heading">
        <h2>{en ? "Game servers" : "게임 서버"} <small>{matching.length}</small></h2>
        <div className="tools">
          <label><Search size={16}/><input type="search" placeholder={placeholder} aria-label={placeholder} value={query} onChange={e => setQuery(e.target.value)}/></label>
          <label><SlidersHorizontal size={16}/><select aria-label={en ? "Status" : "상태"} value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">{en ? "All states" : "전체 상태"}</option>
            {["running", "stopped", "starting", "stopping"].map(key => <option key={key} value={key}>{status[key]}</option>)}
          </select></label>
        </div>
      </div>
      {loadState === "failed" && <p role="status" className="form-error">{en ? "Server list could not refresh. Retrying…" : "서버 목록을 갱신하지 못했습니다. 다시 연결하는 중입니다."}</p>}
      <div className="fleet-body">
        {matching.map(instance => <InstanceCard key={instance.id} {...{ instance, language, isAdmin, onSelect, onToggleServer }}/>)}
        {!matching.length && loadState !== "failed" && <div className="blank">
          <Server size={30}/>
          {loadState === "loading" ? (en ? "Loading…" : "불러오는 중…") : instances.length ?
            (en ? "No matching servers" : "검색 결과가 없습니다.") : (en ? "No game servers yet" : "등록된 게임 서버가 없습니다.")}
          {!!instances.length && <button className="cancel-button" onClick={() => { setFilter(""); setQuery(""); }}>{en ? "Clear filters" : "필터 초기화"}</button>}
        </div>}
      </div>
    </section>
    {showDashboard && tasks.length > 0 && <section className="management-section task-section">
      <div className="file-browser-heading"><div><h2>{dashboard.backgroundTasks}</h2><p className="section-description">{dashboard.taskHint}</p></div><button className="cancel-button" type="button" onClick={onDismissAllTasks}>{dashboard.acknowledgeAll}</button></div>
      <ul className="runtime-list task-list">{tasks.slice(0, 8).map((task) => <li key={task.id}><button className="task-item" type="button" onClick={() => onDismissTask(task.id)}><strong>{translateTaskTitle(language, task.title)}</strong><span>{taskStatus(task, dashboard, language)}</span>{task.status === "running" && task.message && <small>{translate(language, task.message)}</small>}{(task.status === "queued" || task.status === "running") && (task.indeterminate ? <progress /> : <progress value={task.progress} max="100" />)}</button></li>)}</ul>
    </section>}
  </main>;
}

export default InstanceList;
