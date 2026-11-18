import { useEffect, useMemo, useState } from "react";
import { numberToHebrewPage } from "../domain/hebrewPage";
import type { DiagramExplanation, DiagramGeometry } from "../domain/model";
import { deleteExplanation, loadLibrary, type LibraryData } from "../storage/libraryStorage";

interface Props {
  onBack: () => void;
  onNew: () => void;
  onOpen: (geometry: DiagramGeometry, explanation?: DiagramExplanation) => void;
  onClone: (geometry: DiagramGeometry) => void;
  onAddExplanation: (geometry: DiagramGeometry) => void;
}

function sourceText(explanation: DiagramExplanation): string {
  const { tractate, chapter, daf, side, topic } = explanation.source;
  const parts = [tractate, chapter, daf ? `דף ${numberToHebrewPage(daf)}${side === "a" ? " ע״א" : side === "b" ? " ע״ב" : ""}` : undefined, topic].filter(Boolean);
  return parts.join(" · ");
}

export function LibraryScreen({ onBack, onNew, onOpen, onClone, onAddExplanation }: Props) {
  const [data, setData] = useState<LibraryData>({ geometries: [], explanations: [], notes: [] });
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"title" | "daf">("title");
  const [pendingDelete, setPendingDelete] = useState<DiagramExplanation>();
  const [status, setStatus] = useState("טוען את הספרייה…");

  const refresh = () => loadLibrary().then((next) => { setData(next); setStatus(""); }).catch((error: unknown) => setStatus(error instanceof Error ? error.message : "טעינת הספרייה נכשלה."));
  useEffect(() => { void refresh(); }, []);

  const entries = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("he");
    return data.geometries.map((geometry) => ({
      geometry,
      allExplanations: data.explanations.filter((explanation) => explanation.geometryId === geometry.id),
      explanations: data.explanations.filter((explanation) => explanation.geometryId === geometry.id),
    })).filter((entry) => {
      if (!needle) return true;
      entry.explanations = entry.allExplanations.filter((explanation) => {
        const note = data.notes.find((item) => item.explanationId === explanation.id)?.content ?? "";
        return [explanation.title, explanation.source.tractate, explanation.source.chapter,
          explanation.source.daf ? numberToHebrewPage(explanation.source.daf) : "", explanation.source.topic,
          explanation.tags.join(" "), explanation.content, note].join(" ").toLocaleLowerCase("he").includes(needle);
      });
      return entry.explanations.length > 0;
    }).sort((left, right) => {
      if (sortBy === "daf") {
        const leftDaf = Math.min(...left.explanations.map((explanation) => explanation.source.daf ?? Number.MAX_SAFE_INTEGER));
        const rightDaf = Math.min(...right.explanations.map((explanation) => explanation.source.daf ?? Number.MAX_SAFE_INTEGER));
        if (leftDaf !== rightDaf) return leftDaf - rightDaf;
      }
      return (left.explanations[0]?.title ?? "").localeCompare(right.explanations[0]?.title ?? "", "he");
    });
  }, [data, query, sortBy]);

  const remove = async (explanation: DiagramExplanation) => {
    try { await deleteExplanation(explanation.id); setStatus("ההסבר נמחק"); await refresh(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "מחיקת ההסבר נכשלה."); }
    finally { setPendingDelete(undefined); }
  };

  return (
    <main className="app-shell library-shell" dir="rtl">
      <header className="topbar library-topbar"><div className="brand-mark" aria-hidden="true">ע</div><div className="brand-copy"><p className="eyebrow">מחברת עירובין</p><h1>ספריית ציורים</h1></div><div className="library-top-actions"><button className="secondary-button" onClick={onBack}>חזרה ללוח</button><button className="primary-button" onClick={onNew}>ציור חדש</button></div></header>
      <section className="library-workbench">
        <div className="library-heading"><div><h2>הציורים וההסברים שלך</h2><p>כל צורה מופיעה פעם אחת; אפשר לצרף לה כמה הסברים.</p></div><div className="library-controls"><label>חיפוש<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="שם, מקור, תגית או תוכן" /></label><label>מיון<select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}><option value="title">לפי שם</option><option value="daf">לפי דף</option></select></label></div></div>
        {status && <p className="library-status" role="status">{status}</p>}
        {!status && entries.length === 0 && <div className="library-empty"><strong>{query ? "לא נמצאו תוצאות" : "הספרייה עדיין ריקה"}</strong><p>{query ? "נסה מילת חיפוש אחרת." : "שמור ציור מהלוח כדי להוסיף אותו לכאן."}</p><button className="primary-button" onClick={onNew}>{query ? "ציור חדש" : "התחלת ציור"}</button></div>}
        <div className="library-list">
          {entries.map(({ geometry, explanations, allExplanations }) => (
            <article className="library-card" key={geometry.id}>
              <div className="library-card-heading"><div><h3>{allExplanations[0]?.title ?? "ציור ללא שם"}</h3><p>{geometry.cells.length} משבצות · {allExplanations.length} {allExplanations.length === 1 ? "הסבר" : "הסברים"}</p></div><div className="library-card-actions"><button className="secondary-button" onClick={() => onClone(geometry)}>שכפל כווריאציה</button><button className="secondary-button" onClick={() => onAddExplanation(geometry)}>הוסף הסבר</button></div></div>
              <div className="explanation-list">
                {explanations.map((explanation) => (
                  <div className="explanation-row" key={explanation.id}>
                    <div><strong>{explanation.title}</strong><p>{sourceText(explanation) || "ללא מקור"}{explanation.tags.length ? ` · ${explanation.tags.join(", ")}` : ""}</p>{explanation.content && <p className="explanation-excerpt">{explanation.content}</p>}</div>
                    <div className="explanation-actions">{pendingDelete?.id === explanation.id ? <><span className="delete-confirm-text">למחוק את ההסבר וההערה האישית?</span><button className="text-button danger-text" onClick={() => void remove(explanation)}>אישור מחיקה</button><button className="text-button" onClick={() => setPendingDelete(undefined)}>ביטול</button></> : <><button className="text-button" onClick={() => onOpen(geometry, explanation)}>פתח וערוך</button><button className="text-button danger-text" onClick={() => setPendingDelete(explanation)}>מחק</button></>}</div>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>
      <footer className="app-footer"><span>הציורים נשמרים מקומית בדפדפן</span><span className="app-footer-right">הערות אישיות נשארות פרטיות</span></footer>
    </main>
  );
}
