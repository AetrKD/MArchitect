import { initialSession, isCallback, restore } from "./lib/discord.js";
import DiscordUsers from "./pages/DiscordUsers.jsx";
import { pollVisible } from "./lib/live.js";
import { useCallback, useEffect, useRef, useState } from "react";
import api, { setAuthToken } from "./lib/api.js";
import AdminRuntime from "./pages/AdminRuntime.jsx";
import InstanceCreate from "./pages/InstanceCreate.jsx";
import InstanceDetail from "./pages/InstanceDetail.jsx";
import InstanceList from "./pages/InstanceList.jsx";
import Login from "./pages/Login.jsx";
import ServerSettings from "./pages/ServerSettings.jsx";
import ServiceClock from "./components/ServiceClock.jsx";
import AppSidebar from "./components/AppSidebar.jsx";
import ToastNotifications from "./components/ToastNotifications.jsx";
import ConfirmDialog from "./components/ConfirmDialog.jsx";
import { translate, translateTaskTitle } from "./i18n/translations.js";
import "./App.css";
import "./console.css";

function App() {
  // 로그인 역할, 화면 경로, 인스턴스·작업 데이터와 전역 알림을 관리합니다.
  const [loadState, setLoadState] = useState("loading");
  const [instances, setInstances] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [dismissedTaskIds, setDismissedTaskIds] = useState(() => new Set());
  const [toasts, setToasts] = useState([]);
  const [confirmation, setConfirmation] = useState(null);
  const [checking, setChecking] = useState(true);
  const [authError, setAuthError] = useState(false);
  const [role, setRole] = useState(null);
  const [path, setPath] = useState(window.location.pathname);
  const [language, setLanguage] = useState(() => window.localStorage.getItem("marchitect-language") || "ko");
  const [theme, setTheme] = useState(() => window.localStorage.getItem("marchitect-theme") || "dark");
  const taskStates = useRef(new Map());
  const selectedInstanceId = path.match(/^\/instances\/([^/]+)$/)?.[1];
  const selectedInstance = instances.find((instance) => String(instance.id) === selectedInstanceId);

  const notify = useCallback((message, type = "success") => {
    // 새 알림을 추가하고 4초 뒤 같은 알림만 자동으로 제거합니다.
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((current) => [...current.slice(-3), { id, message, type }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 4000);
  }, []);

  const requestConfirmation = useCallback((options) => new Promise((resolve) => setConfirmation({ ...options, resolve })), []);

  function resolveConfirmation(accepted) {
    confirmation?.resolve(accepted);
    setConfirmation(null);
  }

  function dismissTask(taskId) {
    setDismissedTaskIds((current) => new Set([...current, taskId]));
  }

  function dismissAllTasks() {
    setDismissedTaskIds((current) => new Set([...current, ...tasks.map((task) => task.id)]));
  }

  useEffect(() => {
    // 선택한 언어와 테마를 브라우저에 저장하고 문서 전체에 테마를 적용합니다.
    window.localStorage.setItem("marchitect-language", language);
    window.localStorage.setItem("marchitect-theme", theme);
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = language;
  }, [language, theme]);

  useEffect(() => {
    // 아직 번역 키로 바꾸지 않은 기존 화면 문구도 언어 파일로 일관되게 치환합니다.
    const translateNode = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const translated = translate(language, node.nodeValue);
        if (translated !== node.nodeValue) node.nodeValue = translated;
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || ["SCRIPT", "STYLE"].includes(node.tagName)) return;
      ["placeholder", "aria-label", "title"].forEach((attribute) => {
        if (node.hasAttribute(attribute)) node.setAttribute(attribute, translate(language, node.getAttribute(attribute)));
      });
      node.childNodes.forEach(translateNode);
    };
    translateNode(document.body);
    const observer = new MutationObserver((mutations) => mutations.forEach((mutation) => {
      if (mutation.type === "characterData") translateNode(mutation.target);
      mutation.addedNodes.forEach(translateNode);
    }));
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [language]);

  useEffect(() => {
    // 브라우저의 뒤로·앞으로 이동 후 주소를 React 상태에 반영합니다.
    function handlePopState() {
      setPath(window.location.pathname);
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    // 로그인 중에만 인스턴스 상태와 리소스 정보를 2초마다 갱신합니다.
    if (!role) {
      setLoadState("loading");
      setInstances([]);
      return undefined;
    }
    async function loadInstances(signal) {
      // 목록과 상태를 최신 서버 응답으로 교체합니다.
      try {
        const response = await api.get("/instances", { signal });
        if (signal.aborted) return;
        setLoadState("ready");
        setInstances(response.data);
      } catch (error) {
        if (signal.aborted) return;
        setLoadState("failed");
        console.error("게임 서버 목록을 불러오지 못했습니다.", error);
      }
    }
    return pollVisible(loadInstances);
  }, [role]);

  useEffect(() => {
    // 백그라운드 작업 진행 상태를 갱신하고 상태 변화는 토스트로 알립니다.
    if (!role) {
      setTasks([]);
      return undefined;
    }
    async function loadTasks(signal) {
      // 새 작업, 완료, 실패, 진행 구간 변화를 확인합니다.
      try {
        const response = await api.get("/tasks", { signal });
        if (signal.aborted) return;
        setTasks(response.data);
        const nextStates = new Map();
        response.data.forEach((task) => {
          const previous = taskStates.current.get(task.id);
          nextStates.set(task.id, { status: task.status, progress: task.progress });
          if (!previous && task.status === "running") notify(language === "en" ? `${translateTaskTitle(language, task.title)}: started.` : `${task.title}: 작업을 시작했습니다.`, "info");
          if (previous && previous.status !== "completed" && task.status === "completed") notify(language === "en" ? `${translateTaskTitle(language, task.title)}: completed.` : `${task.title}: 완료되었습니다.`);
          if (previous && previous.status !== "failed" && task.status === "failed") notify(`${translateTaskTitle(language, task.title)}: ${translate(language, task.error || "실패했습니다.")}`, "error");
        });
        taskStates.current = nextStates;
      } catch (error) {
        if (signal.aborted) return;
        console.error("작업 상태를 불러오지 못했습니다.", error);
      }
    }
    return pollVisible(loadTasks);
  }, [role, notify, language]);

  function navigate(nextPath) {
    // 별도 라우터 없이 주소와 화면 상태를 함께 이동합니다.
    window.history.pushState({}, "", nextPath);
    window.scrollTo(0, 0);
    setPath(nextPath);
  }

  useEffect(() => {
    let active = true;
    initialSession.then((session) => {
      if (!active) return;
      setChecking(false);
      if (session?.error) {
        setAuthError(session.error);
      } else if (session?.token) {
        setAuthToken(session.token);
        setRole(session.role);
        if (isCallback || location.pathname === "/") navigate("/dashboard");
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (role || checking) return;
    let active = true;
    async function resume() {
      if (document.hidden) return;
      try {
        const session = await restore();
        if (!active || !session?.token) return;
        setAuthError(false);
        setAuthToken(session.token);
        setRole(session.role);
        navigate("/dashboard");
      } catch { /* Keep sign-in available when returning from an offline device. */ }
    }
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("marchitect-signin") : null;
    if (channel) channel.onmessage = resume;
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      active = false;
      channel?.close();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [role, checking]);

  async function logout() {
    try {
      await api.post("/auth/logout", null, { timeout: 12000 });
      window.location.replace("/");
    } catch {
      notify(language === "en" ? "Logout failed. Check your connection and retry." : "로그아웃에 실패했습니다. 연결을 확인하고 다시 시도하세요.", "error");
    }
  }

  useEffect(() => {
    const expired = () => { window.location.reload(); };
    window.addEventListener("marchitect-session-expired", expired);
    return () => window.removeEventListener("marchitect-session-expired", expired);
  }, []);

  function withAppChrome(page) {
    // 로그인한 역할에 맞는 사이드바와 전역 토스트를 모든 화면에 함께 표시합니다.
    const content = <div className="admin-shell"><AppSidebar path={path} role={role} language={language} theme={theme} onLanguageChange={setLanguage} onThemeToggle={() => setTheme((current) => current === "dark" ? "light" : "dark")} onNavigate={navigate} onLogout={logout} /><div className="admin-page"><ServiceClock language={language} />{page}</div></div>;
    return <>{content}<ToastNotifications toasts={toasts} /><ConfirmDialog confirmation={confirmation} language={language} onResolve={resolveConfirmation} /></>;
  }

  async function createInstance({ name, sourceType, file, minecraftVersion, loaderVersion, neoforgeVersion }) {
    // 업로드 또는 공식 카탈로그 방식으로 게임 서버 만들기을 요청합니다.
    let response;
    if (sourceType === "upload") {
      const formData = new FormData();
      formData.append("name", name);
      formData.append("jar_file", file);
      response = await api.post("/instances", formData);
      setInstances((current) => [...current, response.data]);
      navigate(`/instances/${response.data.id}`);
      return;
    }
    response = await api.post("/instances/download", { name, source_type: sourceType, minecraft_version: minecraftVersion || null, loader_version: loaderVersion || null, neoforge_version: sourceType === "neoforge" ? loaderVersion || neoforgeVersion || null : null });
    setTasks((current) => [response.data, ...current]);
    navigate("/instances");
  }

  async function toggleServer(id) {
    // 로그인한 사용자가 선택한 인스턴스의 현재 상태에 따라 시작 또는 정지를 요청합니다.
    const instance = instances.find((current) => current.id === id);
    const action = instance?.status === "running" ? "stop" : "start";
    try {
      const response = await api.post(`/instances/${id}/${action}`);
      setInstances((current) => current.map((item) => item.id === id ? response.data : item));
    } catch (error) {
      notify(error.response?.data?.detail || "서버 상태를 변경하지 못했습니다.", "error");
    }
  }

  async function deleteInstance(id) {
    // 관리자가 인스턴스 삭제를 요청하고 성공 시 목록에서도 제거합니다.
    if (role !== "admin") return false;
    try {
      await api.delete(`/instances/${id}`);
      setInstances((current) => current.filter((instance) => instance.id !== id));
      return true;
    } catch (error) {
      notify(error.response?.data?.detail ?? "게임 서버를 삭제하지 못했습니다.", "error");
      return false;
    }
  }

  if (!role) return <Login checking={checking} authError={authError} language={language} theme={theme} onLanguageChange={setLanguage} onThemeToggle={() => setTheme((current) => current === "dark" ? "light" : "dark")} />;
  if (path === "/instances/new" && role === "admin") return withAppChrome(<InstanceCreate onCreate={createInstance} onCancel={() => navigate("/instances")} onLogout={logout} />);
  if (path === "/admin" && role === "admin") return withAppChrome(<AdminRuntime language={language} onLogout={logout} onNotify={notify} onConfirm={requestConfirmation} />);
  if (path === "/server-settings" && role === "admin") return withAppChrome(<ServerSettings language={language} onLogout={logout} onNotify={notify} />);
  if (path === "/users" && role === "admin") return withAppChrome(<DiscordUsers language={language} onConfirm={requestConfirmation}/>);
  if (selectedInstance) return withAppChrome(<InstanceDetail instance={selectedInstance} isAdmin={role === "admin"} language={language} onBack={() => navigate("/instances")} onToggleServer={toggleServer} onDelete={deleteInstance} onNotify={notify} onConfirm={requestConfirmation} />);
  return withAppChrome(<InstanceList instances={instances} isAdmin={role === "admin"} language={language} onCreate={() => navigate("/instances/new")} loadState={loadState} key={path} onSelect={(id) => navigate(`/instances/${id}`)} onToggleServer={toggleServer} onLogout={logout} tasks={tasks.filter((task) => !dismissedTaskIds.has(task.id))} onDismissTask={dismissTask} onDismissAllTasks={dismissAllTasks} showDashboard={path === "/dashboard"} />);
}

export default App;
