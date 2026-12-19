import { useEffect, useState } from "react";
import { LayoutDashboard, Server, Settings, Users, Coffee, Menu, X, Sun, Moon, LogOut, Languages } from "lucide-react";
import { getMessages } from "../i18n/translations.js";

export default function AppSidebar({ path, role, language, theme, onLanguageChange, onThemeToggle, onNavigate, onLogout }) {
  const [open, setOpen] = useState(false);
  const { sidebar, common } = getMessages(language);
  const en = language === "en";
  const links = [
    ["/dashboard", en ? "Dashboard" : "대시보드", LayoutDashboard],
    ["/instances", sidebar.instances, Server],
    ...(role === "admin" ? [["/server-settings", sidebar.serverSettings, Settings], ["/users", sidebar.users, Users], ["/admin", sidebar.java, Coffee]] : [])
  ];
  useEffect(() => {
    const close = event => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  return <>
    <div className="mobile-brand"><img src="/favicon.svg" alt="" />MArchitect</div>
    {open && <button className="nav-shade" aria-label={sidebar.menuToggle} onClick={() => setOpen(false)} />}
    <aside className={open ? "admin-sidebar is-open" : "admin-sidebar"}>
      <button className="sidebar-mobile-toggle" aria-label={sidebar.menuToggle} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X/> : <Menu/>}</button>
      <div className="nav-body">
        <div className="sidebar-brand"><img src="/favicon.svg" alt=""/>MArchitect</div>
        <nav aria-label={en ? "Main navigation" : "주 메뉴"}>
          {links.map(([target, label, Icon], i) => {
            const active = path === target || path.startsWith(target + "/");
            return <div key={target}>
              {i === 0 && <p>{en ? "Workspace" : "워크스페이스"}</p>}
              {i === 2 && <p>{en ? "Management" : "관리"}</p>}
              <button className={active ? "active" : ""} aria-current={active ? "page" : undefined} onClick={() => { onNavigate(target); setOpen(false); }}><Icon size={18}/>{label}</button>
            </div>;
          })}
        </nav>
        <div className="sidebar-preferences">
          <label><Languages size={18}/><select aria-label={sidebar.language} value={language} onChange={event => onLanguageChange(event.target.value)}><option value="ko">한국어</option><option value="en">English</option></select></label>
          <button onClick={onThemeToggle}>{theme === "dark" ? <Sun size={18}/> : <Moon size={18}/>}{theme === "dark" ? sidebar.lightMode : sidebar.darkMode}</button>
          <button onClick={onLogout}><LogOut size={18}/>{common.logOut}</button>
        </div>
      </div>
    </aside>
  </>;
}
