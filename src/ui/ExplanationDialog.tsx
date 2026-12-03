import { useEffect, useState, type FormEvent } from "react";
import type { DiagramExplanation, DiagramGeometry } from "../domain/model";
import type { ExplanationInput } from "../storage/libraryStorage";
import type { BoardDrawingSummary, BoardSaveMode, PartDetails } from "../storage/boardSave";
import { automaticPartTitle, isMultiCard } from "../domain/multiDrawing";
import { DiagramPreview } from "./DiagramPreview";
import { isOtzariaHost, resolveOtzariaReference, type OtzariaReferenceSuggestion } from "../otzaria/api";

export interface ExplanationDefaults {
  explanation?: DiagramExplanation;
  personalNote?: string;
  title?: string;
  content?: string;
  /** The separate drawings on the board (for saving as a multi-drawing card). */
  drawings?: BoardDrawingSummary[];
  /** The save mode the dialog starts with. */
  saveMode?: BoardSaveMode;
  /** Titles of the multi-drawing cards this card is a drawing of (then it is always one card, D-101). */
  partOf?: string[];
}

export interface BoardSaveChoice { mode: BoardSaveMode; partDetails: PartDetails[] }

interface Props {
  defaults?: ExplanationDefaults;
  tags: string[];
  duplicate?: DiagramGeometry;
  onCancel: () => void;
  onSave: (input: ExplanationInput, board?: BoardSaveChoice) => Promise<void>;
  onAttachDuplicate: (input: ExplanationInput) => Promise<void>;
  onAddTag: (title: string) => Promise<string>;
  onOpenDuplicate: () => void;
  onBackToEditing: () => void;
}

export function ExplanationDialog({ defaults, tags, duplicate, onCancel, onSave, onAttachDuplicate, onAddTag, onOpenDuplicate, onBackToEditing }: Props) {
  const existing = defaults?.explanation;
  const [title, setTitle] = useState(existing?.title ?? defaults?.title ?? "");
  const [source, setSource] = useState(existing?.source ?? "");
  const [sourceReference, setSourceReference] = useState(existing?.sourceReference);
  const [sourceSuggestions, setSourceSuggestions] = useState<OtzariaReferenceSuggestion[]>([]);
  const [sourceSearchStatus, setSourceSearchStatus] = useState("");
  const [availableTags, setAvailableTags] = useState(() => [...new Set([...tags, ...(existing?.tags ?? [])])]);
  const [selectedTags, setSelectedTags] = useState<string[]>(existing?.tags ?? []);
  const [newTag, setNewTag] = useState("");
  const [content, setContent] = useState(existing?.content ?? defaults?.content ?? "");
  const [personalNote, setPersonalNote] = useState(defaults?.personalNote ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const drawings = defaults?.drawings ?? [];
  const [mode, setMode] = useState<BoardSaveMode>(defaults?.saveMode ?? "single");
  const [partDetails, setPartDetails] = useState<PartDetails[]>(() => drawings.map((drawing) => ({ title: drawing.title, content: drawing.content })));
  const partOf = defaults?.partOf ?? [];
  const showBoardChoice = partOf.length === 0 && (drawings.length >= 2 || isMultiCard(existing));
  const multi = mode === "multi";

  useEffect(() => {
    if (!isOtzariaHost() || sourceReference || source.trim().length < 3) {
      setSourceSuggestions([]);
      setSourceSearchStatus("");
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setSourceSearchStatus("מחפש מראה מקום בספריית אוצריא…");
      void resolveOtzariaReference(source).then((results) => {
        if (!active) return;
        setSourceSuggestions(results);
        setSourceSearchStatus(results.length ? "בחר את הספר והמקום המתאימים:" : "לא נמצאה התאמה. אפשר לשמור את המקור כטקסט.");
      }).catch(() => {
        if (!active) return;
        setSourceSuggestions([]);
        setSourceSearchStatus("איתור המקורות אינו זמין כרגע; אפשר להמשיך עם מקור טקסטואלי.");
      });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [source, sourceReference]);

  const readInput = (): ExplanationInput | undefined => {
    if (!title.trim()) { setError(multi ? "צריך לתת שם לכרטיס." : "צריך לתת שם להסבר."); return undefined; }
    return {
      title,
      source,
      ...(sourceReference ? { sourceReference } : {}),
      tags: selectedTags, content, personalNote,
    };
  };

  const createTag = async () => {
    try {
      const tag = await onAddTag(newTag);
      setAvailableTags((current) => [...new Set([...current, tag])]);
      setSelectedTags((current) => [...new Set([...current, tag])]);
      setNewTag(""); setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "הוספת התגית נכשלה."); }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const input = readInput();
    if (!input) return;
    setSaving(true); setError("");
    try { await onSave(input, showBoardChoice ? { mode, partDetails } : undefined); } catch (reason) { setError(reason instanceof Error ? reason.message : "שמירת ההסבר נכשלה."); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" role="presentation">
      <form className="explanation-dialog" dir="rtl" onSubmit={submit}>
        <div className="dialog-heading"><div><p className="eyebrow">שמירה בספריה</p><h2>{multi && showBoardChoice ? (isMultiCard(existing) ? "עריכת כרטיס מרובה ציורים" : "כרטיס מרובה ציורים חדש") : existing ? "עריכת הסבר" : "הסבר חדש"}</h2></div><button type="button" className="icon-button" onClick={onCancel} aria-label="סגירה">×</button></div>
        <label>{multi && showBoardChoice ? "שם הכרטיס" : "שם ההסבר"}<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="למשל: מבוי שנפרץ לרחבה" /></label>
        <div className="form-grid">
          <div className="form-wide source-reference-field"><label htmlFor="explanation-source">מקור</label><input id="explanation-source" autoComplete="off" value={source} onChange={(event) => { setSource(event.target.value); setSourceReference(undefined); }} placeholder="למשל: עירובין נג. — ההצעות יגיעו מאוצריא" />
            {sourceSearchStatus && <p className="source-reference-status" role="status">{sourceSearchStatus}</p>}
            {sourceSuggestions.length > 0 && <div className="source-reference-suggestions" role="listbox" aria-label="מקורות שנמצאו באוצריא">{sourceSuggestions.map((suggestion) => <button type="button" role="option" aria-selected="false" key={`${suggestion.bookUid ?? suggestion.bookId}-${suggestion.reference}-${suggestion.index ?? ""}`} onClick={() => { const display = `${suggestion.reference} — ${suggestion.title}`; setSource(display); setSourceReference(suggestion); setSourceSuggestions([]); setSourceSearchStatus(`המקור יקושר אל ${suggestion.bookPath ? `${suggestion.bookPath} · ` : ""}${suggestion.title}.`); }}><strong>{suggestion.reference}</strong><span>{suggestion.title}{suggestion.bookPath ? ` · ${suggestion.bookPath}` : ""}</span></button>)}</div>}
            {sourceReference && <div className="source-reference-selected"><span>המקור מקושר: {sourceReference.title}{sourceReference.bookPath ? ` · ${sourceReference.bookPath}` : ""}</span><button type="button" className="text-button" onClick={() => { setSourceReference(undefined); setSourceSearchStatus("הקישור הוסר; הטקסט נשאר כמקור חופשי."); }}>הסר קישור</button></div>}
            {!isOtzariaHost() && <p className="source-reference-status">הצעות אוצריא זמינות כשהמחברת פועלת כתוסף בתוך אוצריא.</p>}
          </div>
          <fieldset className="form-wide tag-picker"><legend>תגיות</legend><div className="tag-options">{availableTags.map((tag) => <label className="tag-option" key={tag}><input type="checkbox" checked={selectedTags.includes(tag)} onChange={(event) => setSelectedTags((current) => event.target.checked ? [...current, tag] : current.filter((item) => item !== tag))} />{tag}</label>)}</div><div className="new-tag-row"><input value={newTag} onChange={(event) => setNewTag(event.target.value)} placeholder="תגית חדשה" /><button type="button" className="secondary-button" onClick={() => void createTag()} disabled={!newTag.trim()}>הוסף תגית</button></div></fieldset>
          <label className="form-wide">הסבר<textarea rows={5} value={content} onChange={(event) => setContent(event.target.value)} placeholder="כתוב כאן את מהלך הסוגיה והפירוש לתרשים" /></label>
          {partOf.length > 0 && drawings.length >= 2 && <p className="form-wide source-reference-status">הציור הזה הוא חלק מ: {partOf.join(", ")}. לכן כל מה שעל הלוח נשמר בכרטיס הזה, וכל הציורים שבו יופיעו יחד גם בכרטיס המרובה.</p>}
          {showBoardChoice && <fieldset className="form-wide board-drawings-field">
            <legend>הציורים שעל הלוח ({drawings.length})</legend>
            <label className="board-save-switch"><input type="checkbox" checked={!multi} onChange={(event) => setMode(event.target.checked ? "single" : "multi")} />כרטיס אחד לכל הלוח</label>
            <p className="source-reference-status">{multi ? "יישמר ככרטיס מרובה ציורים: לכל ציור יש כרטיס משלו, והכרטיס הזה מציג את כולם יחד. עריכה של ציור בכל מקום משנה את שניהם." : isMultiCard(existing) ? "כל הלוח יישמר ככרטיס רגיל אחד. כרטיסי הציורים יישארו בספריה ככרטיסים רגילים." : "כל הלוח יישמר ככרטיס רגיל אחד, כמו קודם."}</p>
            {multi && <ol className="board-drawings-list">{drawings.map((drawing, index) => <li key={drawing.preview.id}>
              <DiagramPreview geometry={drawing.preview} />
              <div>
                <label>שם ציור {index + 1}<input value={partDetails[index]?.title ?? ""} placeholder={automaticPartTitle(title, index)} onChange={(event) => setPartDetails((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item))} /></label>
                <label>הסבר לציור {index + 1}<textarea rows={2} value={partDetails[index]?.content ?? ""} onChange={(event) => setPartDetails((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, content: event.target.value } : item))} /></label>
                {!drawing.explanationId && <span className="board-drawing-new">ציור חדש</span>}
              </div>
            </li>)}</ol>}
          </fieldset>}
          <label className="form-wide private-note-field">הערה אישית — נשארת פרטית<textarea rows={3} value={personalNote} onChange={(event) => setPersonalNote(event.target.value)} /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {duplicate && <div className="duplicate-notice" role="alert"><strong>הציור הזה כבר קיים בספריה.</strong><span>אפשר לצרף אליו את ההסבר החדש, לפתוח אותו, או לחזור לעריכה.</span><div><button type="button" className="primary-button" disabled={saving} onClick={async () => { const input = readInput(); if (!input) return; setSaving(true); try { await onAttachDuplicate(input); } catch (reason) { setError(reason instanceof Error ? reason.message : "הצירוף נכשל."); } finally { setSaving(false); } }}>צירוף ההסבר לקיים</button><button type="button" className="secondary-button" onClick={onOpenDuplicate}>פתח את הציור הקיים</button><button type="button" className="secondary-button" onClick={onBackToEditing}>חזרה לעריכה</button></div></div>}
        {!duplicate && <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onCancel}>ביטול</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "שומר…" : "שמור בספריה"}</button></div>}
      </form>
    </div>
  );
}
