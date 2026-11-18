import { useEffect, useMemo, useState } from "react";
import type { DiagramCollection, DiagramExplanation, DiagramGeometry } from "../domain/model";
import { assignExplanationToCollection, deleteCollection, deleteExplanation, loadLibrary, moveExplanationInCollection, saveCollection, type LibraryData } from "../storage/libraryStorage";
import { CollectionDialog } from "./CollectionDialog";
import { DiagramPreview } from "./DiagramPreview";

interface Props {
  onBack: () => void;
  onNew: () => void;
  onOpen: (geometry: DiagramGeometry, explanation?: DiagramExplanation) => void;
  onClone: (geometry: DiagramGeometry) => void;
  onAddExplanation: (geometry: DiagramGeometry) => void;
}

function sourceText(explanation: DiagramExplanation): string {
  return explanation.source;
}

export function LibraryScreen({ onBack, onNew, onOpen, onClone, onAddExplanation }: Props) {
  const [data, setData] = useState<LibraryData>({ geometries: [], explanations: [], notes: [], collections: [], customTags: [] });
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"title" | "source">("title");
  const [pendingDelete, setPendingDelete] = useState<DiagramExplanation>();
  const [collectionFilter, setCollectionFilter] = useState("");
  const [collectionIndex, setCollectionIndex] = useState(0);
  const [showCollectionDialog, setShowCollectionDialog] = useState(false);
  const [editingCollection, setEditingCollection] = useState<DiagramCollection>();
  const [showCollectionManager, setShowCollectionManager] = useState(false);
  const [pendingCollectionDelete, setPendingCollectionDelete] = useState<string>();
  const [status, setStatus] = useState("טוען את הספרייה…");

  const refresh = () => loadLibrary().then((next) => { setData(next); setStatus(""); }).catch((error: unknown) => setStatus(error instanceof Error ? error.message : "טעינת הספרייה נכשלה."));
  useEffect(() => { void refresh(); }, []);

  const entries = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("he");
    return data.geometries.map((geometry) => ({
      geometry,
      allExplanations: data.explanations.filter((explanation) => explanation.geometryId === geometry.id),
      explanations: data.explanations.filter((explanation) => explanation.geometryId === geometry.id && (!collectionFilter || explanation.collectionId === collectionFilter)),
    })).filter((entry) => {
      if (collectionFilter && entry.explanations.length === 0) return false;
      if (!needle) return true;
      entry.explanations = entry.explanations.filter((explanation) => {
        const note = data.notes.find((item) => item.explanationId === explanation.id)?.content ?? "";
        return [explanation.title, explanation.source,
          explanation.tags.join(" "), explanation.content, note].join(" ").toLocaleLowerCase("he").includes(needle);
      });
      return entry.explanations.length > 0;
    }).sort((left, right) => {
      if (sortBy === "source") {
        const leftSource = (left.explanations[0]?.source ?? "").toLocaleLowerCase("he");
        const rightSource = (right.explanations[0]?.source ?? "").toLocaleLowerCase("he");
        const sourceOrder = leftSource.localeCompare(rightSource, "he");
        if (sourceOrder) return sourceOrder;
      }
      return (left.explanations[0]?.title ?? "").localeCompare(right.explanations[0]?.title ?? "", "he");
    });
  }, [data, query, sortBy, collectionFilter]);

  const selectedCollection = data.collections.find((collection) => collection.id === collectionFilter);
  const collectionItems = useMemo(() => data.explanations
    .filter((explanation) => explanation.collectionId === collectionFilter)
    .sort((left, right) => (left.collectionOrder ?? 0) - (right.collectionOrder ?? 0))
    .flatMap((explanation) => {
      const geometry = data.geometries.find((item) => item.id === explanation.geometryId);
      return geometry ? [{ explanation, geometry }] : [];
    }), [collectionFilter, data]);
  const activeCollectionIndex = Math.min(collectionIndex, Math.max(0, collectionItems.length - 1));
  const activeCollectionItem = collectionItems[activeCollectionIndex];

  const saveCollectionFromDialog = async (values: { title: string; source?: string; description?: string }) => {
    const saved = await saveCollection(values, editingCollection?.id);
    setCollectionFilter(saved.id);
    setCollectionIndex(0);
    setShowCollectionDialog(false);
    setEditingCollection(undefined);
    await refresh();
  };

  const removeCollection = async (collectionId: string) => {
    try {
      await deleteCollection(collectionId);
      if (collectionFilter === collectionId) setCollectionFilter("");
      setStatus("האוסף נמחק; הציורים וההסברים נשארו בספרייה");
      await refresh();
    } catch (error) { setStatus(error instanceof Error ? error.message : "מחיקת האוסף נכשלה."); }
    finally { setPendingCollectionDelete(undefined); }
  };

  const changeMembership = async (explanationId: string, value: string) => {
    try { await assignExplanationToCollection(explanationId, value || undefined); await refresh(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "עדכון השיוך לאוסף נכשל."); }
  };

  const moveInCollection = async (explanationId: string, direction: -1 | 1) => {
    try { await moveExplanationInCollection(explanationId, direction); await refresh(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "שינוי סדר האוסף נכשל."); }
  };

  const remove = async (explanation: DiagramExplanation) => {
    try { await deleteExplanation(explanation.id); setStatus("ההסבר נמחק"); await refresh(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "מחיקת ההסבר נכשלה."); }
    finally { setPendingDelete(undefined); }
  };

  return (
    <main className="app-shell library-shell" dir="rtl">
      <header className="topbar library-topbar"><div className="brand-mark" aria-hidden="true">ע</div><div className="brand-copy"><p className="eyebrow">מחברת עירובין</p><h1>ספריית ציורים</h1></div><div className="library-top-actions"><button className="secondary-button" onClick={onBack}>חזרה ללוח</button><button className="primary-button" onClick={onNew}>ציור חדש</button></div></header>
      <section className="library-workbench">
        <div className="library-heading"><div><h2>הציורים וההסברים שלך</h2><p>כל צורה מופיעה פעם אחת; אפשר לצרף לה כמה הסברים.</p></div><div className="library-controls"><label>אוסף / סוגיה<select value={collectionFilter} onChange={(event) => { setCollectionFilter(event.target.value); setCollectionIndex(0); }}><option value="">כל הספרייה</option>{data.collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.title}</option>)}</select></label><label>חיפוש<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="שם, מקור, תגית או תוכן" /></label><label>מיון<select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}><option value="title">לפי שם</option><option value="source">לפי מקור</option></select></label></div></div>
        <div className="collection-actions"><button className="primary-button" onClick={() => { setEditingCollection(undefined); setShowCollectionDialog(true); }}>אוסף חדש</button><button className="secondary-button" onClick={() => setShowCollectionManager((value) => !value)}>{showCollectionManager ? "סגירת ניהול אוספים" : `ניהול אוספים (${data.collections.length})`}</button></div>
        {showCollectionManager && <section className="collection-manager" aria-label="ניהול אוספים"><h3>האוספים שלך</h3>{data.collections.length === 0 && <p>עדיין לא יצרת אוספים.</p>}{data.collections.map((collection) => <div className="collection-manager-row" key={collection.id}><div><strong>{collection.title}</strong><span>{collection.description || collection.source || "ללא תיאור"}</span></div><button className="text-button" onClick={() => { setEditingCollection(collection); setShowCollectionDialog(true); }}>עריכה</button>{pendingCollectionDelete === collection.id ? <><button className="text-button danger-text" onClick={() => void removeCollection(collection.id)}>אישור מחיקה</button><button className="text-button" onClick={() => setPendingCollectionDelete(undefined)}>ביטול</button></> : <button className="text-button danger-text" onClick={() => setPendingCollectionDelete(collection.id)}>מחיקה</button>}</div>)}</section>}
        {status && <p className="library-status" role="status">{status}</p>}
        {selectedCollection && <section className="collection-viewer"><div className="collection-viewer-heading"><div><p className="eyebrow">אוסף סוגיה</p><h2>{selectedCollection.title}</h2><p>{selectedCollection.source}{selectedCollection.source && selectedCollection.description ? " · " : ""}{selectedCollection.description}</p></div><span>{collectionItems.length} ציורים</span></div>
          {activeCollectionItem ? <><div className="collection-active-item"><DiagramPreview geometry={activeCollectionItem.geometry} className="collection-preview-large" /><div><p className="eyebrow">ציור {activeCollectionIndex + 1} מתוך {collectionItems.length}</p><h3>{activeCollectionItem.explanation.title}</h3><p>{sourceText(activeCollectionItem.explanation)}</p>{activeCollectionItem.explanation.content && <p className="explanation-excerpt">{activeCollectionItem.explanation.content}</p>}<button className="secondary-button" onClick={() => onOpen(activeCollectionItem.geometry, activeCollectionItem.explanation)}>פתח וערוך בלוח</button></div></div>
          <div className="collection-navigation"><button className="secondary-button" disabled={activeCollectionIndex <= 0} onClick={() => setCollectionIndex(activeCollectionIndex - 1)}>הציור הקודם</button><button className="secondary-button" disabled={activeCollectionIndex >= collectionItems.length - 1} onClick={() => setCollectionIndex(activeCollectionIndex + 1)}>הציור הבא</button></div>
          <ol className="collection-order-list">{collectionItems.map(({ explanation, geometry }, index) => <li key={explanation.id} className={index === activeCollectionIndex ? "active" : ""}><button className="collection-order-open" onClick={() => setCollectionIndex(index)}><DiagramPreview geometry={geometry} /><span>{index + 1}. {explanation.title}</span></button><div><button className="text-button" disabled={index === 0} aria-label={`העבר את ${explanation.title} למעלה`} onClick={() => void moveInCollection(explanation.id, -1)}>↑</button><button className="text-button" disabled={index === collectionItems.length - 1} aria-label={`העבר את ${explanation.title} למטה`} onClick={() => void moveInCollection(explanation.id, 1)}>↓</button></div></li>)}</ol></> : <div className="collection-empty">האוסף עדיין ריק. בחר הסברים מספריית הציורים כדי לצרף אותם.</div>}
        </section>}
        {!status && entries.length === 0 && <div className="library-empty"><strong>{query ? "לא נמצאו תוצאות" : collectionFilter ? "עדיין לא צורפו ציורים לאוסף הזה" : "הספרייה עדיין ריקה"}</strong><p>{query ? "נסה מילת חיפוש אחרת." : collectionFilter ? "הצג את כל הספרייה ושייך הסברים לאוסף." : "שמור ציור מהלוח כדי להוסיף אותו לכאן."}</p>{collectionFilter ? <button className="primary-button" onClick={() => setCollectionFilter("")}>הצג את כל הספרייה</button> : <button className="primary-button" onClick={onNew}>{query ? "ציור חדש" : "התחלת ציור"}</button>}</div>}
        <div className="library-list">
          {entries.map(({ geometry, explanations, allExplanations }) => (
            <article className="library-card" key={geometry.id}>
              <div className="library-card-heading"><div><DiagramPreview geometry={geometry} /><h3>{allExplanations[0]?.title ?? "ציור ללא שם"}</h3><p>{geometry.cells.length} משבצות · {allExplanations.length} {allExplanations.length === 1 ? "הסבר" : "הסברים"}</p></div><div className="library-card-actions"><button className="secondary-button" onClick={() => onClone(geometry)}>שכפל כווריאציה</button><button className="secondary-button" onClick={() => onAddExplanation(geometry)}>הוסף הסבר</button></div></div>
              <div className="explanation-list">
                {explanations.map((explanation) => (
                  <div className="explanation-row" key={explanation.id}>
                    <div><strong>{explanation.title}</strong><p>{sourceText(explanation) || "ללא מקור"}{explanation.tags.length ? ` · ${explanation.tags.join(", ")}` : ""}</p>{explanation.content && <p className="explanation-excerpt">{explanation.content}</p>}</div>
                    <div className="explanation-actions"><label className="collection-assignment">אוסף<select aria-label={`אוסף עבור ${explanation.title}`} value={explanation.collectionId ?? ""} onChange={(event) => void changeMembership(explanation.id, event.target.value)}><option value="">ללא אוסף</option>{data.collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.title}</option>)}</select></label>{pendingDelete?.id === explanation.id ? <><span className="delete-confirm-text">למחוק את ההסבר וההערה האישית?</span><button className="text-button danger-text" onClick={() => void remove(explanation)}>אישור מחיקה</button><button className="text-button" onClick={() => setPendingDelete(undefined)}>ביטול</button></> : <><button className="text-button" onClick={() => onOpen(geometry, explanation)}>פתח וערוך</button><button className="text-button danger-text" onClick={() => setPendingDelete(explanation)}>מחק</button></>}</div>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>
      <footer className="app-footer"><span>הציורים נשמרים מקומית בדפדפן</span><span className="app-footer-right">הערות אישיות נשארות פרטיות</span></footer>
      {showCollectionDialog && <CollectionDialog key={editingCollection?.id ?? "new-collection"} collection={editingCollection} onCancel={() => { setShowCollectionDialog(false); setEditingCollection(undefined); }} onSave={saveCollectionFromDialog} />}
    </main>
  );
}
