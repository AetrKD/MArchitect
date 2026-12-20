import { authorize } from "../lib/discord.js";
import { useEffect, useState } from "react";
import { getMessages } from "../i18n/translations.js";

function Login({ checking, authError, language, theme, onLanguageChange, onThemeToggle }) {
  const [remember, setRemember] = useState(true);
  const [failed, setFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { sidebar } = getMessages(language);
  const isEnglish = language === "en";

  useEffect(() => {
    const resume = () => setIsSubmitting(false);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);

  const errors = {
    409: isEnglish ? "Discord returned to another browser or cookies are blocked. Start again in your phone’s default browser with cookies enabled." : "다른 브라우저로 돌아왔거나 쿠키가 차단됐습니다. 휴대폰 기본 브라우저에서 쿠키를 허용하고 다시 로그인하세요.",
    403: isEnglish ? "Check your registered address and approved Discord ID." : "등록된 접속 주소와 허용된 Discord ID를 확인하세요.",
    400: isEnglish ? "Your sign-in expired. Please try again." : "인증 요청이 만료됐습니다. 다시 로그인하세요.",
    cancelled: isEnglish ? "Sign-in cancelled." : "로그인이 취소됐습니다.",
  };

  async function signIn() {
    setFailed(false);
    setIsSubmitting(true);
    try {
      await authorize(remember);
    } catch {
      setFailed(true);
      setIsSubmitting(false);
    }
  }

  return <main className="login-page">
    <section className="login-card">
      <div className="login-preferences">
        <img src="/favicon.svg" width="36" alt=""/>
        <label htmlFor="login-language">{sidebar.language}</label>
        <select id="login-language" value={language} onChange={(event) => onLanguageChange(event.target.value)}><option value="ko">한국어</option><option value="en">English</option></select>
        <button type="button" onClick={onThemeToggle}>{theme === "dark" ? `☀ ${sidebar.lightMode}` : `◐ ${sidebar.darkMode}`}</button>
      </div>
      <h1>{isEnglish ? "Sign in to MArchitect" : "MArchitect 로그인"}</h1>
      <p className="login-description">{isEnglish ? "Use your approved Discord account." : "등록된 Discord 계정으로 로그인하세요."}</p>
      {!checking && <label className="remember-device">
        <input type="checkbox" checked={remember} disabled={isSubmitting} onChange={event => setRemember(event.target.checked)} />
        {isEnglish ? "Keep me signed in for 30 days" : "이 기기에서 30일간 로그인 유지"}
      </label>}
      {(failed || authError) && <p className="login-error" role="alert">
        {failed ? (isEnglish ? "Could not start sign-in. Check the address and connection." : "로그인을 시작하지 못했습니다. 접속 주소와 네트워크를 확인하세요.")
          : errors[authError] ?? (isEnglish ? "Could not verify your session. Please try again." : "로그인 상태를 확인하지 못했습니다. 다시 시도하세요.")}
      </p>}
      <button className="login-button" disabled={checking || isSubmitting} onClick={signIn}>
        {checking || isSubmitting ? (isEnglish ? "Signing in…" : "로그인 중…") : (isEnglish ? "Sign in with Discord" : "Discord로 로그인")}
      </button>
    </section>
  </main>;
}

export default Login;
