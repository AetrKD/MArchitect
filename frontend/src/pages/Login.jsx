import { authorize } from "../lib/discord.js";
import { useState } from "react";
import { getMessages } from "../i18n/translations.js";

function Login({ checking, authError, language, theme, onLanguageChange, onThemeToggle }) {
  const [failed, setFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { sidebar } = getMessages(language);
  const isEnglish = language === "en";

  async function signIn() {
    setFailed(false);
    setIsSubmitting(true);
    try {
      await authorize();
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
      {failed ? <p className="login-error" role="alert">{isEnglish ? "Check the registered address and try again." : "Discord에 등록한 주소인지 확인하고 다시 시도하세요."}</p>
        : authError && <p className="login-error" role="alert">{isEnglish ? "Check that your Discord ID is approved and try again." : "허용된 Discord ID인지 확인하고 다시 시도하세요."}</p>}
      <button className="login-button" disabled={checking || isSubmitting} onClick={signIn}>
        {checking || isSubmitting ? (isEnglish ? "Signing in…" : "로그인 중…") : (isEnglish ? "Sign in with Discord" : "Discord로 로그인")}
      </button>
    </section>
  </main>;
}

export default Login;
