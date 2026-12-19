import { useEffect, useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import api from "../lib/api.js";

const fallback = "A Minecraft Server";
const palette = ["000000","0000aa","00aa00","00aaaa","aa0000","aa00aa","ffaa00","aaaaaa",
  "555555","5555ff","55ff55","55ffff","ff5555","ff55ff","ffff55","ffffff"];

function preview(text) {
  let style = {};
  return text.split(/(§[0-9a-fk-or])/i).map((part, index) => {
    if (index % 2 === 0) return <span key={index} style={style}>{part}</span>;
    const code = part[1].toLowerCase();
    if (code === "r") style = {};
    else if (code === "l") style = { ...style, fontWeight: 700 };
    else if (code === "o") style = { ...style, fontStyle: "italic" };
    else if (code === "n" || code === "m") style = { ...style, textDecoration: code === "n" ? "underline" : "line-through" };
    else if (palette[parseInt(code, 16)]) style = { color: "#" + palette[parseInt(code, 16)] };
    return null;
  });
}

async function resize(file) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error();
  const image = await createImageBitmap(file);
  try {
    const size = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d");
    context.imageSmoothingEnabled = size > 64;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 64, 64);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error();
    return { blob, icon: canvas.toDataURL() };
  } finally {
    image.close();
  }
}

export default function ServerListing({ instance, en, onNotify }) {
  const url = "/instances/" + instance.id + "/listing";
  const input = useRef(null);
  const [saved, setSaved] = useState(null);
  const [text, setText] = useState("");
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    api.get(url, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setSaved(data);
      setText(data.motd ?? "");
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [url, retry]);

  if (error) return <section className="management-section"><p role="alert">{en ? "Could not load the server listing." : "서버 목록 정보를 불러오지 못했습니다."}</p>
    <button className="cancel-button" onClick={() => setRetry(n => n + 1)}>{en ? "Retry" : "다시 시도"}</button></section>;
  if (!saved) return <p role="status">{en ? "Loading…" : "불러오는 중…"}</p>;

  const icon = image ? image.icon : saved.icon;
  const changed = text !== (saved.motd ?? "");
  const invalid = changed && (text.split("\n").length > 2 || text.length > 256);
  async function select(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try { setImage(await resize(file)); }
    catch { onNotify(en ? "Choose a PNG, JPG or WebP up to 10 MB." : "10MB 이하의 PNG, JPG, WebP 이미지를 선택하세요.", "error"); }
    finally { setBusy(false); }
  }

  async function save() {
    setBusy(true);
    const body = new FormData();
    if (changed) body.set("motd", text.trim() ? text : fallback);
    if (image?.blob) body.set("icon_file", image.blob, "server-icon.png");
    else if (image) body.set("remove_icon", "true");
    try {
      const { data } = await api.put(url, body);
      setSaved(data);
      setText(data.motd ?? "");
      setImage(null);
      onNotify(en ? "Server listing saved." : "서버 목록 정보를 저장했습니다.");
    } catch {
      onNotify(en ? "Could not save the server listing." : "서버 목록 정보를 저장하지 못했습니다.", "error");
    } finally { setBusy(false); }
  }

  return <section className="management-section listing-editor">
    <h2>{en ? "Multiplayer listing" : "멀티플레이 서버 목록"}</h2>
    <p>{en ? "Refresh the list while on standby. A running server uses changes on its next start." : "접속 대기 중에는 목록을 새로고침하면 반영됩니다. 실행 중인 서버는 다음 시작부터 적용됩니다."}</p>
    <div className="listing-preview" aria-label={en ? "Preview" : "미리보기"}>
      {icon ? <img src={icon} alt="" /> : <span className="listing-empty">◆</span>}
      <div><strong>{instance.name}</strong><div>{preview(text.trim() ? text : fallback)}</div></div>
    </div>
    <div className="listing-tools">
      <input hidden type="file" ref={input} accept="image/png,image/jpeg,image/webp" onChange={select}/>
      <button className="cancel-button" disabled={busy} onClick={() => input.current.click()}><ImagePlus size={16}/>{en ? "Choose image" : "이미지 선택"}</button>
      {icon && <button className="cancel-button" disabled={busy} onClick={() => setImage(saved.icon ? { icon: null } : null)}><Trash2 size={16}/>{en ? "Remove" : "이미지 제거"}</button>}
      <small>{en ? "PNG, JPG or WebP · Center crop to 64 × 64" : "PNG, JPG, WebP · 중앙 기준 64 × 64 자동 변환"}</small>
    </div>
    <label htmlFor="listing-text">{en ? "Description (MOTD)" : "서버 설명 (MOTD)"}</label>
    <textarea id="listing-text" rows={2} value={text} disabled={busy} onChange={event => setText(event.target.value)} placeholder={fallback} aria-invalid={invalid}/>
    <small>{en ? "Up to two lines · §a green, §l bold, §r reset" : "최대 두 줄 · §a 초록색, §l 굵게, §r 서식 초기화"} · {text.length}/256</small>
    {invalid && <p role="alert">{en ? "Use up to two lines and 256 characters." : "두 줄, 256자 이내로 입력하세요."}</p>}
    <div className="listing-tools">
      <button className="create-button" disabled={busy || invalid || (!changed && !image)} onClick={save}>{en ? "Save listing" : "설명 및 이미지 저장"}</button>
      {(changed || image) && <button className="cancel-button" disabled={busy} onClick={() => { setText(saved.motd ?? ""); setImage(null); }}>{en ? "Cancel" : "변경 취소"}</button>}
    </div>
  </section>;
}
