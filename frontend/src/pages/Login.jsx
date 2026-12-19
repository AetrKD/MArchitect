import { authorize } from "../lib/discord.js";
import { useState } from "react";
import { getMessages } from "../i18n/translations.js";

/** Use the configured login method and expose preferences before sign-in. */
function Login({ discord, authError, language, theme, onLanguageChange, onThemeToggle, onLogin }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { sidebar } = getMessages(language);
  const isEnglish = language === "en";

  async function handleSubmit(event) {
    event.preventDefault();
    setIsSubmitting(true);
    setError("");
    if (await onLogin(code)) return;
    setError(isEnglish ? "Invalid access code." : "유효하지 않은 접근 코드입니다.");
    setIsSubmitting(false);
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
      {authError && <p className="login-error" role="alert">{isEnglish ? "Login failed. Check the allowed Discord ID and try again." : "로그인에 실패했습니다. 허용된 Discord ID인지 확인하고 다시 시도하세요."}</p>}
      {discord === null ? (authError ? <button className="login-button" onClick={() => location.reload()}>{isEnglish ? "Retry" : "다시 시도"}</button> : <p role="status">{isEnglish ? "Checking…" : "확인 중…"}</p>) : discord ? <>
        <p className="login-description">{isEnglish ? "Use your approved Discord account." : "등록된 Discord 계정으로 로그인하세요."}</p>
        {error && <p className="login-error" role="alert">{error}</p>}
        <button className="login-button" disabled={isSubmitting} onClick={async () => {
          setIsSubmitting(true);
          try { await authorize(); }
          catch { setError(isEnglish ? "Use the address registered with Discord." : "Discord에 등록한 주소에서 다시 시도하세요."); setIsSubmitting(false); }
        }}>{isEnglish ? "Sign in with Discord" : "Discord로 로그인"}</button>
      </> : <>
      <p className="login-description">{isEnglish ? "Enter your access code to sign in." : "접근 코드를 입력해 로그인하세요."}</p>
      <form onSubmit={handleSubmit}>
        <label className="code-label" htmlFor="access-code">{isEnglish ? "Access code" : "접근 코드"}</label>
        <input type="password" id="access-code" className="code-input" value={code} onChange={(event) => { setCode(event.target.value); setError(""); }} placeholder={isEnglish ? "Enter access code" : "접근 코드 입력"} autoComplete="off" autoFocus />
        {error && <p className="login-error">{error}</p>}
        <button className="login-button" type="submit" disabled={isSubmitting}>{isSubmitting ? (isEnglish ? "Checking..." : "확인 중...") : (isEnglish ? "Sign in" : "로그인")}</button>
      </form>
      </>}
    </section>
  </main>;
}

export default Login;
