import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, ImagePlus, X, ZoomIn } from "lucide-react";
import {
  authenticatedReferencePhotoOwner, currentReferencePhotoScope, loadReferencePhoto,
  saveReferencePhoto, deleteReferencePhoto, prepareReferencePhoto,
} from "./lib/exercise-reference-photos.js";
import "./exercise-reference-photo.css";

function OriginalPair({ images, fix, modal = false }) {
  return <div className={modal ? "mayfit-reference-original-pair" : "pose-pair"}>
    {images.map((src, index) => <figure key={index}><b>{index ? "FINAL" : "INÍCIO"}</b><img src={src} alt={index ? "Posição final do exercício" : "Posição inicial do exercício"} onError={fix} /></figure>)}
  </div>;
}

export function ExerciseReferencePhoto({ exercise, images, fallback, compact, standalone = false, onClose, onChange }) {
  const scope = currentReferencePhotoScope();
  const scopeKey = String(scope.profile?.id || "") + ":" + String(scope.selected || "") + ":" + exercise.type;
  const [zoom, setZoom] = useState(standalone);
  const [owner, setOwner] = useState(null);
  const [authStatus, setAuthStatus] = useState("checking");
  const [photo, setPhoto] = useState(null);
  const [view, setView] = useState("original");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef(0);
  const busyRef = useRef(false);
  const closeBtn = useRef(null);
  const trigger = useRef(null);
  const activeScope = useRef(scopeKey);
  activeScope.current = scopeKey;
  const fix = e => { if (fallback && e.currentTarget.src !== fallback) e.currentTarget.src = fallback; };
  const close = () => { if (busyRef.current) return; setZoom(false); onClose?.(); };
  // Scope photo state to the signed-in account and the exercise, including a change of selected student.
  const personal = photo?.scopeKey === scopeKey ? photo.url : null;
  const authorized = owner?.scopeKey === scopeKey ? owner.id : null;

  useEffect(() => {
    let alive = true;
    const before = operation.current;
    activeScope.current = scopeKey;
    setOwner(null);
    setAuthStatus("checking");
    setPhoto(null);
    setError("");
    busyRef.current = false;
    setBusy(false);
    setZoom(standalone);
    (async () => {
      const id = await authenticatedReferencePhotoOwner();
      if (!alive) return;
      if (!id) {
        setAuthStatus("denied");
        return;
      }
      setOwner({ scopeKey, id });
      setAuthStatus("ready");
      try {
        const blob = await loadReferencePhoto(id, exercise.type);
        if (alive && blob && operation.current === before) {
          setPhoto({ scopeKey, url: URL.createObjectURL(blob) });
          if (standalone) setView("personal");
        }
      } catch {
        if (alive && operation.current === before) setError("Não foi possível carregar sua foto anterior. Você ainda pode adicionar uma nova.");
      }
    })().catch(() => {
      if (alive) { setAuthStatus("retry"); setError("Não foi possível conferir sua sessão. Tente selecionar a foto novamente."); }
    });
    return () => { alive = false; if (activeScope.current === scopeKey) activeScope.current = null; };
  }, [scopeKey]);

  useEffect(() => () => { if (photo?.url) URL.revokeObjectURL(photo.url); }, [photo]);

  useEffect(() => {
    if (!zoom) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtn.current?.focus();
    const onKey = e => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      trigger.current?.focus({ preventScroll: true });
    };
  }, [zoom]);

  const upload = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busyRef.current) return;
    const startedScope = scopeKey;
    operation.current++;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const id = await authenticatedReferencePhotoOwner();
      if (!id) {
        if (activeScope.current === startedScope) setAuthStatus("denied");
        throw new Error("Entre diretamente na conta do aluno para salvar a foto.");
      }
      if (activeScope.current !== startedScope) return;
      setOwner({ scopeKey, id });
      setAuthStatus("ready");
      const blob = await prepareReferencePhoto(file);
      if (activeScope.current !== startedScope) return;
      await saveReferencePhoto(id, exercise.type, blob);
      if (activeScope.current !== startedScope) return;
      setPhoto({ scopeKey, url: URL.createObjectURL(blob) });
      setView("personal");
      onChange?.();
    } catch (e) {
      if (activeScope.current === startedScope) setError(e?.message?.includes("Entre diretamente") ? e.message : "Não foi possível salvar a foto. Confira a conexão e tente outra imagem.");
    } finally {
      if (activeScope.current === startedScope) { busyRef.current = false; setBusy(false); }
    }
  };
  const remove = async () => {
    if (!authorized || busyRef.current || !window.confirm("Remover sua foto deste exercício? A referência original será mantida.")) return;
    const startedScope = scopeKey;
    operation.current++;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await deleteReferencePhoto(authorized, exercise.type);
      if (activeScope.current === startedScope) {
        setPhoto(null);
        setView("original");
        onChange?.();
      }
    } catch {
      if (activeScope.current === startedScope) setError("Não foi possível remover a foto. Tente novamente.");
    } finally {
      if (activeScope.current === startedScope) { busyRef.current = false; setBusy(false); }
    }
  };
  const open = () => {
    setView(personal ? "personal" : "original");
    setZoom(true);
  };
  return <>
    {!standalone && <button ref={trigger} type="button" className={compact ? "exercise-photo compact" : "exercise-photo"} data-exercise-reference="true"
      aria-label={exercise.name + (authorized ? " — ampliar ou adicionar foto pessoal" : " — ampliar foto")} onClick={open}>
      {personal
        ? <div className="mayfit-reference-thumb"><img src={personal} alt="Minha foto de referência" /></div>
        : <OriginalPair images={images} fix={fix} />}
      <span>{personal ? "MINHA FOTO" : "EXECUÇÃO CORRETA"}</span>
      {authorized && <i className="mayfit-reference-camera-badge" aria-hidden="true"><Camera size={16} /></i>}
      <em><ZoomIn /> ampliar</em>
    </button>}
    {zoom && createPortal(<div className="mayfit-reference-overlay" onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <section role="dialog" aria-modal="true" aria-label={"Fotos de " + exercise.name} className="mayfit-reference-dialog">
        <header className="mayfit-reference-title"><h2>{exercise.name}</h2><button ref={closeBtn} type="button" onClick={close} disabled={busy} aria-label="Fechar"><X /></button></header>
        <div className="mayfit-reference-content">
        {personal && <div className="mayfit-reference-tabs">
          <button type="button" aria-pressed={view === "personal"} onClick={() => setView("personal")}>Minha foto</button>
          <button type="button" aria-pressed={view === "original"} onClick={() => setView("original")}>Fotos originais</button>
        </div>}
        <div className="mayfit-reference-actions">
          <div className="mayfit-reference-label">{personal ? "Trocar minha foto" : "Adicionar minha foto de referência"}</div>
          <div className="mayfit-reference-buttons">
            <label className="mayfit-native-file"><Camera /><span>Tirar foto</span>
              <input type="file" aria-label="Tirar foto" accept="image/*" capture="environment" disabled={busy || authStatus === "denied"} onChange={upload} />
            </label>
            <label className="mayfit-native-file"><ImagePlus /><span>Galeria</span>
              <input type="file" aria-label="Escolher da galeria" accept="image/*" disabled={busy || authStatus === "denied"} onChange={upload} />
            </label>
          </div>
          {authStatus === "denied" && <p className="mayfit-reference-status" role="alert">
            {scope.profile?.adminPreview ? "Você está no modo Ver aluno do administrador. Para salvar suas próprias fotos, entre diretamente na conta do aluno." : "Entre novamente na conta do aluno para adicionar fotos."}
          </p>}
          {personal && authorized && <button className="mayfit-reference-remove" disabled={busy} type="button" onClick={remove}>Remover minha foto</button>}
          <small>Foto particular, salva apenas na sua conta. As fotos originais continuam disponíveis.</small>
        </div>
        <div className="mayfit-reference-images">
          {personal && view === "personal" ? <img className="mayfit-reference-large" src={personal} alt="Minha foto de referência" /> : (images.length ? <OriginalPair images={images} fix={fix} modal /> : <p className="mayfit-reference-status">Nenhuma foto original disponível para este exercício.</p>)}
        </div>
        {exercise.tip && <p className="mayfit-reference-tip">{exercise.tip}</p>}
        </div>
        <footer className="mayfit-reference-footer">
          {busy ? <p className="mayfit-reference-feedback" role="status">Salvando alterações… aguarde.</p>
            : error ? <p className="mayfit-reference-feedback" role="alert">{error}</p>
            : personal ? <p className="mayfit-reference-feedback mayfit-reference-saved" role="status">✓ Foto salva na sua conta.</p>
            : <p className="mayfit-reference-feedback" role="status">Selecione uma foto para salvar automaticamente.</p>}
          <div className="mayfit-reference-footer-buttons">
            <button type="button" onClick={close} disabled={busy}>← Voltar</button>
            {personal && <button type="button" className="mayfit-reference-done" disabled={busy || !!error} onClick={close}>Salvar e voltar</button>}
          </div>
        </footer>
      </section>
    </div>, document.body)}
  </>;
}
