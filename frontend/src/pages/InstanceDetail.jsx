import { File as FileIcon, Folder } from "lucide-react";
import { connectConsole } from "../lib/live.js";
import { useCallback, useEffect, useRef, useState } from "react";
import api, { apiFileUrl, apiWebSocketUrl } from "../lib/api.js";
import ServerListing from "../components/ServerListing.jsx";
import InstanceRules from "../components/InstanceRules.jsx";
const NAV_ITEMS = [
  ["overview", "개요"],
  ["settings", "설정"],
  ["instance-settings", "서버 정보"],
  ["access", "접근 관리"],
  ["logs", "로그"],
  ["world", "월드"],
];

function formatSize(size) {
  // 바이트 단위를 사람이 읽기 쉬운 파일 크기 문자열로 바꿉니다.
  if (size < 1024) return `${size} B`;
  if (size < 1024 ** 2) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 ** 2).toFixed(1)} MB`;
}

function canPreviewText(filename) {
  // 서버가 읽을 수 있는 일반적인 텍스트 확장자에만 보기 버튼을 표시합니다.
  return /\.(txt|log|json|properties|ya?ml|toml|cfg|conf|ini|sh|bat|md|csv|xml|html|js|py)$/i.test(filename);
}

function withoutMemoryJvmArgs(value) {
  // 메모리는 슬라이더에서만 관리하므로 직접 입력한 Xms/Xmx는 제거합니다.
  return value.replace(/(^|\s)-Xm[sx]\S+/g, "$1").replace(/\s+/g, " ").trim();
}

function InstanceDetail({ instance, isAdmin, language, onBack, onToggleServer, onDelete, onNotify, onConfirm }) {
  // 선택한 인스턴스의 설정, 파일 목록과 현재 탭 상태를 관리합니다.
  const [activeTab, setActiveTab] = useState("overview");
  const [jvmArgs, setJvmArgs] = useState("");
  const [javaPath, setJavaPath] = useState("");
  const [javaVersion, setJavaVersion] = useState("");
  const [javaDistribution, setJavaDistribution] = useState("");
  const [memoryMb, setMemoryMb] = useState(2048);
  const [maxMemoryMb, setMaxMemoryMb] = useState(2048);
  const [javaRuntimes, setJavaRuntimes] = useState([]);
  const [launchMode, setLaunchMode] = useState("basic");
  const [customCommand, setCustomCommand] = useState("");
  const [launchTarget, setLaunchTarget] = useState("");
  const [launchKind, setLaunchKind] = useState("jar");
  const [instanceName, setInstanceName] = useState(instance.name);
  const [consoleLines, setConsoleLines] = useState([]);
  const [consoleInput, setConsoleInput] = useState("");
  const consoleSocket = useRef(null);
  const consoleOutput = useRef(null);
  const [properties, setProperties] = useState("");
  const [eula, setEula] = useState("");
  const [whitelist, setWhitelist] = useState([]);
  const [blacklist, setBlacklist] = useState([]);
  const [availableFiles, setAvailableFiles] = useState({ properties: false, eula: false, whitelist: false, blacklist: false });
  const [extensions, setExtensions] = useState({ mods: { exists: false }, plugins: { exists: false }, config: { exists: false } });
  const isRunning = instance.status === "running";
  const isEnglish = language === "en";
  const statusLabel = { running: "실행 중", stopped: "정지됨", starting: "시작 중", stopping: "정지 중" }[instance.status] ?? "정지됨";
  const javaVersions = [...new Set(javaRuntimes.map((runtime) => String(runtime.major_version)))];
  const javaDistributions = [...new Set(javaRuntimes.filter((runtime) => String(runtime.major_version) === javaVersion).map((runtime) => runtime.distribution || "OpenJDK"))];
  // 기본 모드에서 저장될 run.sh의 실제 실행 명령을 미리 보여줍니다.
  const previewCommand = (launchKind === "argfile"
    ? `${javaPath || "<Java 선택>"} -Xms${memoryMb}M -Xmx${memoryMb}M ${jvmArgs} @${launchTarget} nogui`
    : `${javaPath || "<Java 선택>"} -Xms${memoryMb}M -Xmx${memoryMb}M ${jvmArgs} -jar ${launchTarget} nogui`
  ).replace(/\s+/g, " ").trim();

  const loadDetailData = useCallback(async () => {
    // 상세 페이지에 필요한 설정과 파일 목록을 한 번에 불러옵니다.
    try {
      const [runtime, optionsResponse, propertiesResponse, eulaResponse, whitelistResponse, blacklistResponse, extensionsResponse] = await Promise.all([
        api.get(`/instances/${instance.id}/runtime`),
        api.get("/instances/system/runtime-options"),
        api.get(`/instances/${instance.id}/server-properties`),
        api.get(`/instances/${instance.id}/eula`),
        api.get(`/instances/${instance.id}/whitelist`),
        api.get(`/instances/${instance.id}/blacklist`),
        api.get(`/instances/${instance.id}/extensions`),
      ]);
      setJvmArgs(withoutMemoryJvmArgs(runtime.data.jvm_args));
      const selectedRuntime = optionsResponse.data.java_runtimes.find((item) => item.path === runtime.data.java_path) ?? optionsResponse.data.java_runtimes[0];
      setJavaPath(selectedRuntime?.path || runtime.data.java_path || "");
      setJavaVersion(selectedRuntime ? String(selectedRuntime.major_version) : "");
      setJavaDistribution(selectedRuntime?.distribution || "");
      setMemoryMb(runtime.data.memory_mb || 2048);
      setLaunchMode(runtime.data.launch_mode || "basic");
      setCustomCommand(runtime.data.custom_command || "");
      setLaunchTarget(runtime.data.launch_target || instance.jar_filename);
      setLaunchKind(runtime.data.launch_kind || "jar");
      setJavaRuntimes(optionsResponse.data.java_runtimes);
      setMaxMemoryMb(optionsResponse.data.max_memory_mb);
      setProperties(propertiesResponse.data.content);
      setEula(eulaResponse.data.content);
      setWhitelist(whitelistResponse.data.names);
      setBlacklist(blacklistResponse.data.names);
      setAvailableFiles({
        properties: propertiesResponse.data.exists,
        eula: eulaResponse.data.exists,
        whitelist: whitelistResponse.data.exists,
        blacklist: blacklistResponse.data.exists,
      });
      setExtensions(extensionsResponse.data);
    } catch {
      onNotify("게임 서버 정보를 불러오지 못했습니다.", "error");
    }
  }, [instance.id, instance.jar_filename, onNotify]);

  useEffect(() => {
    loadDetailData();
  }, [loadDetailData, activeTab]);

  const [connection, setConnection] = useState("connecting");
  const [commandFailed, setCommandFailed] = useState(false);
  const connectionLabel = {
    connecting: isEnglish ? "Connecting…" : "연결 중…",
    online: isEnglish ? "Connected" : "연결됨",
    retrying: isEnglish ? "Reconnecting…" : "재연결 중…",
    denied: isEnglish ? "Access denied. Sign in again." : "접근이 거부되었습니다. 다시 로그인하세요.",
  }[connection];

  useEffect(() => {
    setConsoleLines([]);
    setConsoleInput("");
    setCommandFailed(false);
    setConnection("connecting");
    return connectConsole(() => {
      const socket = new WebSocket(apiWebSocketUrl('/instances/' + instance.id + '/console'));
      consoleSocket.current = socket;
      return socket;
    }, (state) => {
      setConnection(state);
      // The server replays its log snapshot on each connection.
      if (state === "online") setConsoleLines([]);
    }, (data) => {
      if (data.type === "log") setConsoleLines((lines) => [...lines, data.line].slice(-1000));
      if (data.type === "command") setCommandFailed(!data.accepted);
    });
  }, [instance.id]);

  useEffect(() => {
    // 새 로그가 추가될 때마다 콘솔의 마지막 줄을 보이게 합니다.
    if (consoleOutput.current) consoleOutput.current.scrollTop = consoleOutput.current.scrollHeight;
  }, [consoleLines]);

  function sendConsoleCommand(event) {
    // 열린 WebSocket으로만 콘솔 명령어를 보내고, 전송한 입력값은 비웁니다.
    event.preventDefault();
    if (!consoleInput.trim() || consoleSocket.current?.readyState !== WebSocket.OPEN) return;
    consoleSocket.current.send(consoleInput); setConsoleInput("");
  }

  function selectJavaVersion(version) {
    // 선택한 Java 버전에 맞는 첫 런타임을 찾아 종류와 절대 경로를 함께 갱신합니다.
    const matching = javaRuntimes.find((runtime) => String(runtime.major_version) === version);
    setJavaVersion(version);
    setJavaDistribution(matching?.distribution || "");
    setJavaPath(matching?.path || "");
  }

  function selectJavaDistribution(distribution) {
    // 같은 Java 버전 안에서 배포판을 바꾸면 해당 런타임의 절대 경로를 적용합니다.
    const matching = javaRuntimes.find((runtime) => String(runtime.major_version) === javaVersion && (runtime.distribution || "OpenJDK") === distribution);
    setJavaDistribution(distribution);
    setJavaPath(matching?.path || "");
  }

  async function save(url, body, successMessage) {
    // 설정 파일 또는 목록 변경을 서버에 저장한 뒤 안내 문구를 표시합니다.
    try {
      const response = await api.put(`/instances/${instance.id}/${url}`, body);
      onNotify(successMessage);
      return response.data;
    } catch (requestError) {
      const detail = requestError.response?.data?.detail ?? "저장하지 못했습니다.";
      onNotify(detail, "error");
    }
  }

  async function changeServerState() {
    // 상위 앱에 서버 시작 또는 정지 요청을 전달합니다.
    try {
      if (instance.status !== "running") setConsoleLines([]);
      await onToggleServer(instance.id);
    } catch (requestError) {
      onNotify(requestError.response?.data?.detail ?? "서버 상태를 변경하지 못했습니다.", "error");
    }
  }

  async function forceStopServer() {
    // 정상 종료가 불가능할 때만 서버 프로세스를 강제로 종료합니다.
    if (!await onConfirm({ title: "서버 강제 종료", titleEn: "Force stop server", message: "서버를 강제 종료할까요? 저장되지 않은 데이터가 손상될 수 있습니다.", messageEn: "Force stop the server? Unsaved data may be damaged.", confirmLabel: "강제 종료", confirmLabelEn: "Force stop" })) return;
    await api.post(`/instances/${instance.id}/force-stop`);
    onNotify("서버를 강제 종료했습니다.");
  }

  async function deleteThisInstance() {
    // 확인을 받은 뒤 인스턴스 전체 삭제를 상위 화면에 요청하고 목록으로 돌아갑니다.
    if (!await onConfirm({ title: "서버 삭제", titleEn: "Delete server", message: `"${instance.name}" 게임 서버와 모든 파일을 삭제할까요? 이 작업은 되돌릴 수 없습니다.`, messageEn: `Delete "${instance.name}" and all of its server files? This cannot be undone.`, confirmLabel: "삭제", confirmLabelEn: "Delete" })) return;
    if (await onDelete(instance.id)) onBack();
  }

  const tabs = [
    NAV_ITEMS[0], ["rules", isEnglish ? "Access hours" : "접속 시간"], ...NAV_ITEMS.slice(1),
    ...(extensions.mods.exists ? [["mods", "모드"]] : []),
    ...(extensions.plugins.exists ? [["plugins", "플러그인"]] : []),
    ...(extensions.config.exists ? [["config", "설정 파일"]] : []),
  ];
  const shutdownNote = {
    requested: ["서버 준비 대기 중", "Waiting for server readiness"],
    disconnecting: ["접속 종료 확인 중", "Checking for players"],
    saving: ["월드 저장 요청 중", "Requesting world save"],
    flushing: ["월드 저장 중", "Saving world"],
    checking: ["재접속 확인 중", "Checking for new players"],
    exiting: ["최종 저장 확인 중", "Checking final save"],
    saved: ["저장 완료 · Java 종료 대기 중", "Saved · Waiting for Java to exit"],
    exit_pending: ["종료가 지연되고 있습니다. 콘솔을 확인하세요.", "Shutdown delayed. Check the console."],
    save_error: ["저장 오류가 감지됐습니다.", "Save error detected."],
    console_error: ["콘솔에 명령을 전달하지 못했습니다.", "Console command failed."],
    timeout: ["제한 시간 안에 서버 응답을 확인하지 못했습니다.", "Server response timed out."],
    rejoined: ["재접속이 감지돼 종료를 중단했습니다.", "A player joined during shutdown."],
    unverified: ["이전 종료 시 저장 완료를 확인하지 못했습니다.", "Last save could not be verified."],
  }[instance.shutdown_error || instance.shutdown_phase]?.[isEnglish ? 1 : 0];
  const navLabel = isEnglish ? "Server sections" : "게임 서버 상세 메뉴";

  return (
    <main className={`dashboard detail-page ${activeTab === "overview" ? "console-active" : ""}`}>
      <header className="detail-heading">
          <div className="server-title">
            <h1>{instance.name}</h1>
            <span className={`status ${instance.status}`}>{statusLabel}</span>
            <p>{instance.jar_filename}</p>
          </div>
          <div className="header-actions"><button className={isRunning ? "stop-button" : "start-button"} type="button" title={instance.start_restricted && !isRunning ? (isEnglish ? "Starts are restricted at this time" : "현재는 서버 시작 제한 시간입니다") : undefined} disabled={instance.status === "starting" || instance.status === "stopping" || (instance.start_restricted && !isRunning)} onClick={changeServerState}>{instance.status === "starting" ? "서버 시작 중..." : instance.status === "stopping" ? "서버 종료 중..." : isRunning ? "서버 정지" : "서버 시작"}</button>{isAdmin && (isRunning || instance.status === "starting" || instance.status === "stopping") && <button className="delete-button force-stop-button" type="button" onClick={forceStopServer}>강제 종료</button>}</div>
      </header>
      {shutdownNote && <div className="shutdown-note" role={instance.shutdown_error ? "alert" : "status"}>
        {shutdownNote} {instance.shutdown_error && (isEnglish
          ? "Automation paused. Check the console and backups before retrying manually."
          : "자동 시작과 종료를 보류했습니다. 콘솔과 백업을 확인한 뒤 수동으로 다시 시도하세요.")}
      </div>}
      {isAdmin && <nav className="detail-nav" aria-label={navLabel}>
        {tabs.map(([id, label]) => <button className={activeTab === id ? "active" : ""}
          aria-current={activeTab === id ? "page" : undefined}
          type="button" key={id} onClick={() => setActiveTab(id)}>{label}</button>)}
        <select aria-label={navLabel} value={activeTab} onChange={event => setActiveTab(event.target.value)}>
          {tabs.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </nav>}

      {activeTab === "overview" && <section className="management-section console-section"><div className="console-title"><h2>서버 콘솔</h2>
        <span className={"status " + (connection === "online" ? "running" : "stopped")} role="status">{connectionLabel}</span></div>
        <div className="console-log">{commandFailed && <p className="form-error" role="alert">{isEnglish ? "Command delivery failed. Check server status." : "명령 전송에 실패했습니다. 서버 상태를 확인하세요."}</p>}
        <pre ref={consoleOutput} className="server-console">{consoleLines.join("\n") || "서버 로그를 기다리는 중입니다."}</pre></div>{isAdmin && <form className="console-input" onSubmit={sendConsoleCommand}><input value={consoleInput} onChange={(event) => setConsoleInput(event.target.value)} placeholder="서버 명령어 입력" /><button className="create-button" type="submit" disabled={connection !== "online"}>전송</button></form>}</section>}

      {instance.start_restricted && <p className="form-error" role="status">{isEnglish ? "Outside allowed hours. Change access hours to start this server." : "현재는 접속 가능 시간이 아닙니다."}</p>}
      {activeTab === "rules" && isAdmin && <InstanceRules key={instance.id} instanceId={instance.id} language={language} />}

      {activeTab === "settings" && (<>
        <section className="management-section">
          <h2>실행 설정</h2>
          <div className="command-mode-toggle" role="group" aria-label="실행 방식"><button className={launchMode === "basic" ? "active" : ""} type="button" disabled={!isAdmin} onClick={() => setLaunchMode("basic")}>기본</button><button className={launchMode === "custom" ? "active" : ""} type="button" disabled={!isAdmin} onClick={() => setLaunchMode("custom")}>직접 입력</button></div>
          {launchMode === "custom" ? <><label htmlFor="custom-command">전체 시작 명령어</label><textarea id="custom-command" value={customCommand} onChange={(event) => setCustomCommand(event.target.value)} rows="4" disabled={!isAdmin} placeholder={isEnglish ? "e.g. /java/.../bin/java -Xmx2G -jar paper.jar nogui" : "예: /java/.../bin/java -Xmx2G -jar paper.jar nogui"} /></> : <><label htmlFor="java-version">Java 버전</label><select id="java-version" value={javaVersion} onChange={(event) => selectJavaVersion(event.target.value)} disabled={!isAdmin}>{javaVersions.map((version) => <option key={version} value={version}>Java {version}</option>)}</select><label htmlFor="java-distribution">Java 종류</label><select id="java-distribution" value={javaDistribution} onChange={(event) => selectJavaDistribution(event.target.value)} disabled={!isAdmin}>{javaDistributions.map((distribution) => <option key={distribution} value={distribution}>{distribution}</option>)}</select><label htmlFor="memory">{isEnglish ? `Memory: ${memoryMb} MB (max ${maxMemoryMb} MB)` : `메모리: ${memoryMb} MB (최대 ${maxMemoryMb} MB)`}</label><input id="memory" type="range" min="256" max={maxMemoryMb} step="256" value={Math.min(memoryMb, maxMemoryMb)} onChange={(event) => setMemoryMb(Number(event.target.value))} disabled={!isAdmin} /><label htmlFor="jvm-args">추가 JVM 인수</label><input id="jvm-args" value={jvmArgs} onChange={(event) => setJvmArgs(withoutMemoryJvmArgs(event.target.value))} placeholder={isEnglish ? "e.g. -Dfile.encoding=UTF-8" : "예: -Dfile.encoding=UTF-8"} disabled={!isAdmin} /><label htmlFor="launch-target">실행 파일 경로</label><input id="launch-target" value={launchTarget} onChange={(event) => setLaunchTarget(event.target.value)} placeholder={launchKind === "argfile" ? "libraries/.../unix_args.txt" : "server.jar"} disabled={!isAdmin} /></>}
          {launchMode === "basic" && <><label>최종 시작 명령어</label><code className="command-preview">{previewCommand}</code></>}
          {isAdmin && <button className="create-button" type="button" onClick={() => save("runtime", { java_path: javaPath, memory_mb: memoryMb, jvm_args: jvmArgs, launch_mode: launchMode, custom_command: customCommand, launch_target: launchTarget }, "실행 설정을 저장했습니다.")}>저장</button>}
        </section>
          <ConfigEditor title="server.properties" content={properties} onChange={setProperties} exists={availableFiles.properties} isAdmin={isAdmin} onSave={() => save("server-properties", { content: properties }, "server.properties를 저장했습니다.")} />
          <ConfigEditor title="eula.txt" content={eula} onChange={setEula} exists={availableFiles.eula} isAdmin={isAdmin} rows="4" onSave={() => save("eula", { content: eula }, "eula.txt를 저장했습니다.")} />
      </>)}

      {activeTab === "instance-settings" && <>
        <section className="management-section"><h2>서버 이름</h2><input value={instanceName} onChange={(event) => setInstanceName(event.target.value)} disabled={!isAdmin} />{isAdmin && <button className="create-button" type="button" onClick={() => save("name", { name: instanceName }, "서버 이름을 저장했습니다.")}>저장</button>}</section>
        {isAdmin && <ServerListing key={instance.id} instance={instance} en={isEnglish} onNotify={onNotify} />}
        <section className="management-section danger-zone"><h2>서버 삭제</h2><p className="section-description">이 게임 서버와 월드, 모드, 플러그인을 포함한 모든 파일을 삭제합니다. 삭제 후에는 되돌릴 수 없습니다.</p>{isAdmin && <button className="delete-button" type="button" onClick={deleteThisInstance}>서버 삭제</button>}</section>
      </>}

      {activeTab === "access" && (
        <section className="management-section">
          <NameListEditor title="화이트리스트" names={whitelist} setNames={setWhitelist} exists={availableFiles.whitelist} isAdmin={isAdmin} onSave={() => save("whitelist", { names: whitelist }, "화이트리스트를 저장했습니다.")} />
          <NameListEditor title="블랙리스트" names={blacklist} setNames={setBlacklist} exists={availableFiles.blacklist} isAdmin={isAdmin} onSave={() => save("blacklist", { names: blacklist }, "블랙리스트를 저장했습니다.")} />
        </section>
      )}

      {activeTab === "logs" && <FileBrowser instanceId={instance.id} area="logs" title={isEnglish ? "Log files" : "로그 파일"} isAdmin={isAdmin} onConfirm={onConfirm} />}
      {activeTab === "world" && <FileBrowser instanceId={instance.id} area="world" title={isEnglish ? "World files" : "월드 파일"} isAdmin={isAdmin} onConfirm={onConfirm} clearable directoryUpload beforeUpload={<a className="create-button" href={apiFileUrl(`/instances/${instance.id}/world/download`)}>{isEnglish ? "Download world ZIP" : "월드 ZIP 다운로드"}</a>} />}
      {["mods", "plugins", "config"].includes(activeTab) && <FileBrowser instanceId={instance.id} area={activeTab} title={activeTab === "mods" ? isEnglish ? "Mods" : "모드" : activeTab === "plugins" ? isEnglish ? "Plugins" : "플러그인" : "설정 파일"} isAdmin={isAdmin} onConfirm={onConfirm} clearable />}

    </main>
  );
}

function ConfigEditor({ title, content, onChange, exists, isAdmin, rows = "12", onSave }) {
  // 서버가 생성한 텍스트 설정 파일을 편집하는 공통 화면입니다.
  return <section className="management-section"><h2>{title}</h2>{exists ? <><textarea value={content} onChange={(event) => onChange(event.target.value)} rows={rows} spellCheck="false" disabled={!isAdmin} />{isAdmin && <button className="create-button" type="button" onClick={onSave}>저장</button>}</> : <ConfigUnavailable />}</section>;
}

function NameListEditor({ title, names, setNames, exists, isAdmin, onSave }) {
  // 화이트리스트·블랙리스트 이름 목록을 편집하는 공통 화면입니다.
  const [query, setQuery] = useState(""); const [playerError, setPlayerError] = useState("");
  async function addPlayer() {
    // Mojang 프로필로 플레이어 이름을 검증한 뒤, 중복이 아니면 목록에 추가합니다.
    try {
      const response = await api.get(`/instances/players/${encodeURIComponent(query.trim())}`);
      if (!names.includes(response.data.name)) setNames([...names, response.data.name]);
      setQuery("");
      setPlayerError("");
    } catch (error) {
      setPlayerError(error.response?.data?.detail ?? "플레이어를 확인하지 못했습니다.");
    }
  }
  return <div className="player-manager"><h2>{title}</h2>{exists ? <><div className="console-input"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="플레이어 이름 검색" disabled={!isAdmin} />{isAdmin && <button className="create-button" type="button" onClick={addPlayer}>추가</button>}</div>{playerError && <p className="form-error">{playerError}</p>}<div className="player-cards">{names.filter(Boolean).map((name) => <article className="player-card" key={name}><img src={`https://mc-heads.net/avatar/${encodeURIComponent(name)}/48`} alt="" /><strong>{name}</strong>{isAdmin && <button className="delete-button" type="button" onClick={() => setNames(names.filter((item) => item !== name))}>삭제</button>}</article>)}</div>{isAdmin && <button className="create-button" type="button" onClick={onSave}>저장</button>}</> : <ConfigUnavailable />}</div>;
}

function ConfigUnavailable() {
  // 서버를 한 번도 시작하지 않아 설정 파일이 없을 때 안내합니다.
  return <p className="empty-message">게임 서버를 먼저 시작해 설정 파일을 생성하세요.</p>;
}

function FileBrowser({ instanceId, area, title, isAdmin, onConfirm, beforeUpload, clearable = false, directoryUpload = false }) {
  // 월드·모드·플러그인·로그 폴더를 같은 방식으로 탐색하고 관리합니다.
  const [currentPath, setCurrentPath] = useState("");
  const [entries, setEntries] = useState([]);
  const [exists, setExists] = useState(true);
  const [browserError, setBrowserError] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [textPreview, setTextPreview] = useState(null);
  const uploadInput = useRef(null);
  const directoryInput = useRef(null);

  const loadEntries = useCallback(async (path = currentPath) => {
    // 현재 경로의 직접 하위 파일·폴더 목록을 서버에서 새로 읽습니다.
    try {
      const response = await api.get(`/instances/${instanceId}/storage/${area}`, { params: { path } });
      setExists(response.data.exists);
      setEntries(response.data.entries);
      setBrowserError("");
    } catch (error) {
      setBrowserError(error.response?.data?.detail ?? "폴더 내용을 불러오지 못했습니다.");
    }
  }, [area, currentPath, instanceId]);

  useEffect(() => { setCurrentPath(""); }, [area, instanceId]);
  useEffect(() => { loadEntries(); }, [currentPath, loadEntries]);

  function goUp() {
    // 현재 폴더의 한 단계 위 경로로 이동합니다.
    setCurrentPath((path) => path.split("/").slice(0, -1).join("/"));
  }

  function downloadUrl(path) {
    // 경로의 각 부분을 인코딩해 파일 다운로드 주소를 만듭니다.
    return apiFileUrl(`/instances/${instanceId}/storage/${area}/${path.split("/").map(encodeURIComponent).join("/")}`);
  }

  async function previewText(entry) {
    // 텍스트로 안전하게 표시할 수 있는 파일의 내용을 미리 보기 창으로 불러옵니다.
    try {
      const encodedPath = entry.path.split("/").map(encodeURIComponent).join("/");
      const response = await api.get(`/instances/${instanceId}/storage/${area}/text/${encodedPath}`);
      setTextPreview(response.data);
    } catch (error) {
      setBrowserError(error.response?.data?.detail ?? "텍스트 파일을 읽지 못했습니다.");
    }
  }

  async function deleteEntry(entry) {
    // 확인을 받은 뒤 선택 파일 또는 폴더를 삭제하고 현재 목록을 갱신합니다.
    if (!await onConfirm({ title: "파일 삭제", titleEn: "Delete item", message: `${entry.type === "directory" ? "폴더와 내부 파일을 모두" : "파일을"} 삭제할까요?`, messageEn: entry.type === "directory" ? "Delete this folder and all files inside it?" : "Delete this file?", confirmLabel: "삭제", confirmLabelEn: "Delete" })) return;
    try {
      await api.delete(`/instances/${instanceId}/storage/${area}/${entry.path.split("/").map(encodeURIComponent).join("/")}`);
      await loadEntries();
    } catch (error) {
      setBrowserError(error.response?.data?.detail ?? "삭제하지 못했습니다.");
    }
  }

  async function clearDirectory() {
    // 관리 대상 최상위 폴더의 모든 내용을 삭제하고 목록을 처음 경로로 되돌립니다.
    if (!await onConfirm({ title: "폴더 비우기", titleEn: "Clear folder", message: `${title} 폴더 안의 모든 파일과 하위 폴더를 삭제할까요? 이 작업은 되돌릴 수 없습니다.`, messageEn: `Delete every file and subfolder in ${title}? This cannot be undone.`, confirmLabel: "전체 삭제", confirmLabelEn: "Clear all" })) return;
    try {
      await api.delete(`/instances/${instanceId}/storage/${area}`);
      setCurrentPath("");
      await loadEntries("");
    } catch (error) {
      setBrowserError(error.response?.data?.detail ?? "폴더를 비우지 못했습니다.");
    }
  }

  async function uploadFiles(event) {
    // 선택한 여러 파일을 현재 열어 둔 폴더에 업로드합니다. 같은 이름은 서버에서 덮어씁니다.
    const files = [...(event.target.files ?? [])];
    if (!files.length) return;
    const formData = new FormData();
    files.forEach((file) => formData.append("files", file));
    setIsUploading(true); setBrowserError("");
    try {
      await api.post(`/instances/${instanceId}/storage/${area}/upload`, formData, { params: { path: currentPath } });
      await loadEntries();
    } catch (error) {
      setBrowserError(error.response?.data?.detail ?? "파일을 업로드하지 못했습니다.");
    } finally {
      setIsUploading(false);
      event.target.value = "";
    }
  }

  async function uploadWorldDirectory(event) {
    // 브라우저가 제공한 상대 경로를 이용해 선택한 world 폴더 구조를 그대로 업로드합니다.
    const files = [...(event.target.files ?? [])];
    if (!files.length) return;
    event.target.value = "";
    if (!await onConfirm({
      title: "월드 폴더 업로드", titleEn: "Upload world folder",
      message: "같은 이름의 파일을 덮어쓰고 나머지는 유지합니다. 기존 월드를 서버에 별도로 보관하므로 디스크 여유 공간이 필요합니다.",
      messageEn: "Matching files will be overwritten and other files kept. A copy of the old world will remain on disk. Make sure there is enough space.",
      confirmLabel: "업로드", confirmLabelEn: "Upload",
    })) return;
    const formData = new FormData();
    // Browser folder uploads provide this relative path for every child file.
    files.forEach((file) => formData.append("files", file, file.webkitRelativePath || file.name));
    setIsUploading(true); setBrowserError("");
    try {
      await api.post(`/instances/${instanceId}/storage/world/upload-directory`, formData, { params: { path: "" } });
      setCurrentPath("");
      await loadEntries("");
    } catch (error) {
      setBrowserError(error.response?.data?.detail ?? "월드 폴더를 업로드하지 못했습니다.");
    } finally {
      setIsUploading(false);
      event.target.value = "";
    }
  }

  return <section className="management-section file-browser"><div className="file-browser-heading"><div><h2>{title}</h2><p className="file-path">/{currentPath}</p></div><div className="file-browser-buttons">{beforeUpload}{isAdmin && <>{clearable && <button className="delete-button" type="button" disabled={!exists || isUploading} onClick={clearDirectory}>전체 삭제</button>}<input ref={uploadInput} className="visually-hidden" type="file" multiple onChange={uploadFiles} />{directoryUpload && <><input ref={directoryInput} className="visually-hidden" type="file" multiple webkitdirectory="" onChange={uploadWorldDirectory} /><button className="cancel-button" type="button" disabled={!exists || isUploading} onClick={() => directoryInput.current?.click()}>월드 폴더 업로드</button></>}<button className="create-button" type="button" disabled={!exists || isUploading} onClick={() => uploadInput.current?.click()}>{isUploading ? "업로드 중..." : "파일 업로드"}</button></>}</div></div>{browserError && <p className="form-error">{browserError}</p>}{!exists ? <p className="empty-message">아직 폴더가 없습니다. 게임 서버를 실행하고 필요한 기능이 활성화되어 있는지 확인하세요.</p> : <>{currentPath && <div className="file-browser-actions"><button className="cancel-button" type="button" onClick={goUp}>← 상위 폴더</button></div>}{entries.length === 0 ? <p className="empty-message">이 폴더는 비어 있습니다.</p> : <ul className="file-list">{entries.map((entry) => <li key={entry.path} className={entry.type === "directory" ? "directory-entry" : ""}>{entry.type === "directory" ? <button className="directory-button" type="button" onClick={() => setCurrentPath(entry.path)}><Folder size={17}/>{entry.name}</button> : <><span className="file-name"><FileIcon size={17}/>{entry.name}</span><span className="file-size">{formatSize(entry.size)}</span>{canPreviewText(entry.name) && <button className="text-preview-button" type="button" onClick={() => previewText(entry)}>보기</button>}<a href={downloadUrl(entry.path)}>다운로드</a></>}{isAdmin && <button className="delete-button" type="button" onClick={() => deleteEntry(entry)}>삭제</button>}</li>)}</ul>}</>}{textPreview && <div className="text-preview-backdrop" role="presentation" onMouseDown={() => setTextPreview(null)}><article className="text-preview-modal" role="dialog" aria-modal="true" aria-label={`${textPreview.name} 내용`} onMouseDown={(event) => event.stopPropagation()}><div><h3>{textPreview.name}</h3><button className="cancel-button" type="button" onClick={() => setTextPreview(null)}>닫기</button></div><pre>{textPreview.content}</pre></article></div>}</section>;
}

export default InstanceDetail;
