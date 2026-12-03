import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { DiagramCollection, DiagramExplanation, DiagramGeometry, DiagramLink } from "../domain/model";
import { containersOf, isMultiCard } from "../domain/multiDrawing";
import { assignExplanationToCollection, createDiagramLink, deleteCollection, deleteDiagramLink, deleteExplanation, dissolveMultiCard, loadLibrary, mergeIntoMultiCard, moveExplanationInCollection, saveCollection, updateExplanationDetails, type ExplanationDetailsInput, type LibraryData } from "../storage/libraryStorage";
import { CollectionDialog } from "./CollectionDialog";
import { DiagramPreview } from "./DiagramPreview";
import { DiagramExportActions } from "./DiagramExportActions";
import { BatchExportDialog } from "./BatchExportDialog";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { ToolbarIconButton } from "./ToolbarIconButton";
import { FeedbackButton } from "./FeedbackButton";
import { buildVectorScene } from "../domain/vectorScene";
import { renderVectorSceneToSvg } from "../domain/vectorSvg";
import type { DiagramTableRow } from "../domain/tableExport";
import { isOtzariaHost, openOtzariaReference } from "../otzaria/api";

interface Props {
  onBack: () => void;
  onRecent: () => void;
  onNew: () => void;
  onOpen: (geometry: DiagramGeometry, explanation?: DiagramExplanation) => void;
  onBackup?: () => void;
  mode?: "page" | "drawer";
}

function sourceText(explanation: DiagramExplanation): string {
  return explanation.source;
}

const EXPLANATION_PREVIEW_LENGTH = 180;

export function LibraryScreen({ onBack, onRecent, onNew, onOpen, onBackup, mode = "page" }: Props) {
  const [data, setData] = useState<LibraryData>({ geometries: [], explanations: [], notes: [], collections: [], customTags: [], links: [] });
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"title" | "source">("title");
  const [pendingDelete, setPendingDelete] = useState<DiagramExplanation>();
  const [viewing, setViewing] = useState<{ geometry: DiagramGeometry; explanation: DiagramExplanation }>();
  const [expandedExplanations, setExpandedExplanations] = useState<Set<string>>(() => new Set());
  const [selectedForExport, setSelectedForExport] = useState<Set<string>>(() => new Set());
  const [showBatchExport, setShowBatchExport] = useState(false);
  const [collectionFilter, setCollectionFilter] = useState("");
  const [collectionIndex, setCollectionIndex] = useState(0);
  const [showCollectionDialog, setShowCollectionDialog] = useState(false);
  const [editingCollection, setEditingCollection] = useState<DiagramCollection>();
  const [showCollectionManager, setShowCollectionManager] = useState(false);
  const [pendingCollectionDelete, setPendingCollectionDelete] = useState<string>();
  const [status, setStatus] = useState("טוען את הספריה…");
  const [showMerge, setShowMerge] = useState(false);

  const refresh = () => loadLibrary().then((next) => { setData(next); setStatus(""); }).catch((error: unknown) => setStatus(error instanceof Error ? error.message : "טעינת הספריה נכשלה."));
  useEffect(() => { void refresh(); }, []);

  const updateViewingDetails = useCallback(async (input: ExplanationDetailsInput) => {
    if (!viewing) throw new Error("לא נבחר ציור לעריכה.");
    const updated = await updateExplanationDetails(viewing.explanation.id, input);
    const next = await loadLibrary();
    setData(next);
    setViewing((current) => current?.explanation.id === updated.id ? { ...current, explanation: updated } : current);
    return updated;
  }, [viewing?.explanation.id]);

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
  // Keep checkbox selection cheap; the SVG rendering is deferred until the user opens export.
  const exportRows = useMemo<DiagramTableRow[]>(() => !showBatchExport ? [] : data.explanations
    .filter((explanation) => selectedForExport.has(explanation.id))
    .flatMap((explanation) => {
      const geometry = data.geometries.find((item) => item.id === explanation.geometryId);
      if (!geometry) return [];
      const cells = geometry.cells;
      return [{
        title: explanation.title,
        source: explanation.source,
        explanation: explanation.content,
        svg: renderVectorSceneToSvg(buildVectorScene({ cells }, { overlayCells: geometry.overlayCells, annotations: geometry.annotations }), {
          cells,
          overlayCells: geometry.overlayCells,
          annotations: geometry.annotations,
          title: explanation.title,
          geometryId: geometry.id,
          geometryVersion: geometry.geometryVersion,
        }),
          outlineSvg: renderVectorSceneToSvg(buildVectorScene({ cells }, { overlayCells: geometry.overlayCells, annotations: geometry.annotations }), {
            cells,
            overlayCells: geometry.overlayCells,
            annotations: geometry.annotations,
            title: explanation.title,
            geometryId: geometry.id,
            geometryVersion: geometry.geometryVersion,
            diagramMode: "lines",
          }),
      }];
    }), [data, selectedForExport, showBatchExport]);

  const toggleExplanation = (id: string) => setExpandedExplanations((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const toggleExportSelection = (id: string) => setSelectedForExport((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const selectAllForExport = () => setSelectedForExport(new Set(data.explanations.map((explanation) => explanation.id)));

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
      setStatus("האוסף נמחק; הציורים וההסברים נשארו בספריה");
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

  /** Shows a card in the view window (D-098: the parts of a multi-drawing card and "חלק מ:" open this way). */
  const viewCard = (id: string) => {
    const explanation = data.explanations.find((item) => item.id === id);
    const geometry = explanation && data.geometries.find((item) => item.id === explanation.geometryId);
    if (explanation && geometry) setViewing({ explanation, geometry });
  };

  const mergeSelected = async (title: string) => {
    const created = await mergeIntoMultiCard([...selectedForExport], { title });
    setShowMerge(false);
    setSelectedForExport(new Set());
    await refresh();
    setStatus(`נוצר כרטיס מרובה ציורים „${created.title}” עם ${drawingCount(created.parts?.length ?? 0)}.`);
  };

  const dissolve = async (explanation: DiagramExplanation) => {
    if (!window.confirm(`לפרק את „${explanation.title}”? רק הכרטיס הכולל יימחק. הציורים שבו (${drawingCount(explanation.parts?.length ?? 0)}) יישארו בספריה ככרטיסים רגילים.`)) return;
    try { await dissolveMultiCard(explanation.id); setViewing(undefined); setStatus("הכרטיס המרובה פורק. הציורים נשארו בספריה."); await refresh(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "הפירוק נכשל."); }
  };

  const remove = async (explanation: DiagramExplanation) => {
    try { await deleteExplanation(explanation.id); setStatus(isMultiCard(explanation) ? "הכרטיס המרובה נמחק. הציורים שבו נשארו בספריה." : "ההסבר נמחק"); await refresh(); }
    catch (error) { setStatus(error instanceof Error ? error.message : "מחיקת ההסבר נכשלה."); }
    finally { setPendingDelete(undefined); }
  };

  const addLink = async (toExplanationId: string, condition: string) => {
    if (!viewing) return;
    await createDiagramLink(viewing.explanation.id, toExplanationId, condition);
    await refresh();
  };

  const removeLink = async (linkId: string) => {
    await deleteDiagramLink(linkId);
    await refresh();
  };

  return (
    <main className={`app-shell library-shell ${mode === "drawer" ? "library-drawer" : ""}`} dir="rtl">
      <header className="topbar library-topbar"><div className="brand-mark" aria-hidden="true">ע</div><div className="brand-copy"><h1>מחברת עירובין</h1></div><WorkspaceTabs active="library" onBoard={onBack} onLibrary={() => undefined} onRecent={onRecent} /><span className="library-top-spacer" />{mode === "page" && <ToolbarIconButton icon="new" label="ציור חדש" onClick={onNew} />}{mode === "page" && onBackup && <ToolbarIconButton icon="backup" label="גיבוי והעברה" onClick={onBackup} />}<FeedbackButton variant="toolbar" label="הערה על הספריה" context={{ location: "הספריה", targetLabel: selectedCollection?.title ?? "כל הספריה", details: `חיפוש: ${query || "ללא"}; מיון: ${sortBy}` }} /></header>
      <section className="library-workbench">
        <div className="library-heading"><div><h2>הציורים וההסברים שלך</h2><p>כל צורה מופיעה פעם אחת; אפשר לצרף לה כמה הסברים.</p></div><div className="library-controls"><label>אוסף / סוגיה<select value={collectionFilter} onChange={(event) => { setCollectionFilter(event.target.value); setCollectionIndex(0); }}><option value="">כל הספריה</option>{data.collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.title}</option>)}</select></label><label>חיפוש<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="שם, מקור, תגית או תוכן" /></label><label>מיון<select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}><option value="title">לפי שם</option><option value="source">לפי מקור</option></select></label></div></div>
        <div className="collection-actions"><button className="primary-button" onClick={() => { setEditingCollection(undefined); setShowCollectionDialog(true); }}>אוסף חדש</button><button className="secondary-button" onClick={() => setShowCollectionManager((value) => !value)}>{showCollectionManager ? "סגירת ניהול אוספים" : `ניהול אוספים (${data.collections.length})`}</button><button className="secondary-button" onClick={selectAllForExport} disabled={data.explanations.length === 0}>בחר את כל הספריה</button><button className="text-button" onClick={() => setSelectedForExport(new Set())} disabled={selectedForExport.size === 0}>בטל בחירה</button><button className="primary-button" onClick={() => setShowBatchExport(true)} disabled={selectedForExport.size === 0}>ייצוא נבחרים ({selectedForExport.size})</button><button className="secondary-button" onClick={() => setShowMerge(true)} disabled={selectedForExport.size < 2} title="הכרטיסים שנבחרו יהפכו לציורים של כרטיס אחד">מזג לכרטיס מרובה ציורים ({selectedForExport.size})</button></div>
        {showCollectionManager && <section className="collection-manager" aria-label="ניהול אוספים"><h3>האוספים שלך</h3>{data.collections.length === 0 && <p>עדיין לא יצרת אוספים.</p>}{data.collections.map((collection) => <div className="collection-manager-row" key={collection.id}><div><strong>{collection.title}</strong><span>{collection.description || collection.source || "ללא תיאור"}</span></div><button className="text-button" onClick={() => { setEditingCollection(collection); setShowCollectionDialog(true); }}>עריכה</button>{pendingCollectionDelete === collection.id ? <><button className="text-button danger-text" onClick={() => void removeCollection(collection.id)}>אישור מחיקה</button><button className="text-button" onClick={() => setPendingCollectionDelete(undefined)}>ביטול</button></> : <button className="text-button danger-text" onClick={() => setPendingCollectionDelete(collection.id)}>מחיקה</button>}</div>)}</section>}
        {status && <p className="library-status" role="status">{status}</p>}
        {selectedCollection && <section className="collection-viewer"><div className="collection-viewer-heading"><div><p className="eyebrow">אוסף סוגיה</p><h2>{selectedCollection.title}</h2><p>{selectedCollection.source}{selectedCollection.source && selectedCollection.description ? " · " : ""}{selectedCollection.description}</p></div><span>{collectionItems.length} ציורים</span></div>
          {activeCollectionItem ? <><div className="collection-active-item"><DiagramPreview geometry={activeCollectionItem.geometry} className="collection-preview-large" /><div><p className="eyebrow">ציור {activeCollectionIndex + 1} מתוך {collectionItems.length}</p><h3>{activeCollectionItem.explanation.title}</h3><p><SourceCitation explanation={activeCollectionItem.explanation} /></p>{activeCollectionItem.explanation.content && <ExplanationExcerpt content={activeCollectionItem.explanation.content} expanded={expandedExplanations.has(activeCollectionItem.explanation.id)} onToggle={() => toggleExplanation(activeCollectionItem.explanation.id)} /> }<button className="secondary-button" onClick={() => setViewing(activeCollectionItem)}>צפה <EyeIcon /></button></div></div>
          <div className="collection-navigation"><button className="secondary-button" disabled={activeCollectionIndex <= 0} onClick={() => setCollectionIndex(activeCollectionIndex - 1)}>הציור הקודם</button><button className="secondary-button" disabled={activeCollectionIndex >= collectionItems.length - 1} onClick={() => setCollectionIndex(activeCollectionIndex + 1)}>הציור הבא</button></div>
          <ol className="collection-order-list">{collectionItems.map(({ explanation, geometry }, index) => <li key={explanation.id} className={index === activeCollectionIndex ? "active" : ""}><button className="collection-order-open" onClick={() => setCollectionIndex(index)}><DiagramPreview geometry={geometry} /><span>{index + 1}. {explanation.title}</span></button><div><button className="text-button" disabled={index === 0} aria-label={`העבר את ${explanation.title} למעלה`} onClick={() => void moveInCollection(explanation.id, -1)}>↑</button><button className="text-button" disabled={index === collectionItems.length - 1} aria-label={`העבר את ${explanation.title} למטה`} onClick={() => void moveInCollection(explanation.id, 1)}>↓</button></div></li>)}</ol></> : <div className="collection-empty">האוסף עדיין ריק. בחר הסברים מספריית הציורים כדי לצרף אותם.</div>}
        </section>}
        {!status && entries.length === 0 && <div className="library-empty"><strong>{query ? "לא נמצאו תוצאות" : collectionFilter ? "עדיין לא צורפו ציורים לאוסף הזה" : "הספריה עדיין ריקה"}</strong><p>{query ? "נסה מילת חיפוש אחרת." : collectionFilter ? "הצג את כל הספריה ושייך הסברים לאוסף." : "שמור ציור מהלוח כדי להוסיף אותו לכאן."}</p>{collectionFilter ? <button className="primary-button" onClick={() => setCollectionFilter("")}>הצג את כל הספריה</button> : <button className="primary-button" onClick={onNew}>{query ? "ציור חדש" : "התחלת ציור"}</button>}</div>}
        <div className="library-list">
          {entries.map(({ geometry, explanations, allExplanations }) => (
            <article className="library-card" key={geometry.id}>
              <div className="library-card-heading"><div><DiagramPreview geometry={geometry} /></div><FeedbackButton label="הערה על כרטיס הציור" context={{ location: "כרטיס ציור בספריה", targetId: geometry.id, targetLabel: allExplanations.map((item) => item.title).join(", ") || "ציור ללא הסבר" }} /></div>
              <div className="explanation-list">
                {explanations.map((explanation) => (
                  <div className="explanation-row" key={explanation.id}>
                    <div className="explanation-details"><label className="export-selection"><input type="checkbox" aria-label={`בחר לייצוא: ${explanation.title}`} checked={selectedForExport.has(explanation.id)} onChange={() => toggleExportSelection(explanation.id)} /></label><div><strong>{explanation.title}</strong><CardBadges explanation={explanation} explanations={data.explanations} onView={viewCard} /><p><SourceCitation explanation={explanation} /></p>{explanation.content && <ExplanationExcerpt content={explanation.content} expanded={expandedExplanations.has(explanation.id)} onToggle={() => toggleExplanation(explanation.id)} />}</div></div>
                    <div className="explanation-actions"><label className="collection-assignment">אוסף<select aria-label={`אוסף עבור ${explanation.title}`} value={explanation.collectionId ?? ""} onChange={(event) => void changeMembership(explanation.id, event.target.value)}><option value="">ללא אוסף</option>{data.collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.title}</option>)}</select></label>{pendingDelete?.id === explanation.id ? <><span className="delete-confirm-text">{deleteQuestion(explanation, data.explanations)}</span><button className="text-button danger-text" onClick={() => void remove(explanation)}>אישור מחיקה</button><button className="text-button" onClick={() => setPendingDelete(undefined)}>ביטול</button></> : <><button type="button" className="icon-button view-icon-button" aria-label={`צפה: ${explanation.title}`} title="צפה" onClick={() => setViewing({ geometry, explanation })}><EyeIcon /></button><button type="button" className="icon-button delete-icon-button" aria-label={`מחק: ${explanation.title}`} title="מחק" onClick={() => setPendingDelete(explanation)}><TrashIcon /></button></>}</div>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>
      {showCollectionDialog && <CollectionDialog key={editingCollection?.id ?? "new-collection"} collection={editingCollection} onCancel={() => { setShowCollectionDialog(false); setEditingCollection(undefined); }} onSave={saveCollectionFromDialog} />}
      {showBatchExport && exportRows.length > 0 && <BatchExportDialog rows={exportRows} onClose={() => setShowBatchExport(false)} />}
      {showMerge && <MergeDialog titles={data.explanations.filter((item) => selectedForExport.has(item.id)).map((item) => item.title)} onCancel={() => setShowMerge(false)} onMerge={mergeSelected} />}
      {viewing && <DiagramViewDialog key={viewing.explanation.id} geometry={viewing.geometry} explanation={viewing.explanation} personalNote={data.notes.find((note) => note.explanationId === viewing.explanation.id)?.content} links={data.links} explanations={data.explanations} geometries={data.geometries} onClose={() => setViewing(undefined)} onEdit={() => onOpen(viewing.geometry, viewing.explanation)} onUpdateDetails={updateViewingDetails} onAddLink={addLink} onRemoveLink={removeLink} onViewLinked={(explanation, geometry) => setViewing({ explanation, geometry })} onViewCard={viewCard} onDissolve={() => void dissolve(viewing.explanation)} />}
    </main>
  );
}

function ExplanationExcerpt({ content, expanded, onToggle }: { content: string; expanded: boolean; onToggle: () => void }) {
  const canExpand = content.length > EXPLANATION_PREVIEW_LENGTH;
  const excerpt = content.slice(0, EXPLANATION_PREVIEW_LENGTH).trimEnd();
  return <div className="explanation-excerpt-wrap">
    <p className="explanation-excerpt">{expanded || !canExpand ? content : `${excerpt}…`}</p>
    {canExpand && <button type="button" className="text-button explanation-expand" aria-expanded={expanded} onClick={onToggle}>{expanded ? "הצג פחות" : "הצג עוד"}</button>}
  </div>;
}

function EyeIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>; }

function SourceCitation({ explanation }: { explanation: DiagramExplanation }) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const reference = explanation.sourceReference;
  if (!reference || !isOtzariaHost()) return <>{sourceText(explanation) || "ללא מקור"}</>;
  return <span className="source-citation-wrap"><button type="button" className="source-citation-link" disabled={opening} title={`פתח באוצריא: ${reference.title} · ${reference.reference}`} onClick={() => {
    setOpening(true); setError("");
    void openOtzariaReference(reference).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "פתיחת המקור נכשלה.")).finally(() => setOpening(false));
  }}>{opening ? "פותח מקור…" : sourceText(explanation) || `${reference.reference} — ${reference.title}`}</button>{error && <span className="source-citation-error" role="status">{error}</span>}</span>;
}
function TrashIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3" /></svg>; }

function DiagramViewDialog({ geometry, explanation, personalNote, links, explanations, geometries, onClose, onEdit, onUpdateDetails, onAddLink, onRemoveLink, onViewLinked, onViewCard, onDissolve }: { geometry: DiagramGeometry; explanation: DiagramExplanation; personalNote?: string; links: DiagramLink[]; explanations: DiagramExplanation[]; geometries: DiagramGeometry[]; onClose: () => void; onEdit: () => void; onUpdateDetails: (input: ExplanationDetailsInput) => Promise<DiagramExplanation>; onAddLink: (toId: string, condition: string) => Promise<void>; onRemoveLink: (id: string) => Promise<void>; onViewLinked: (explanation: DiagramExplanation, geometry: DiagramGeometry) => void; onViewCard: (id: string) => void; onDissolve: () => void }) {
  const [targetId, setTargetId] = useState("");
  const [condition, setCondition] = useState("");
  const [linkError, setLinkError] = useState("");
  const [savingLink, setSavingLink] = useState(false);
  const [comparisonExplanationId, setComparisonExplanationId] = useState<string>();
  const [editingDetails, setEditingDetails] = useState(false);
  const [details, setDetails] = useState<ExplanationDetailsInput>({ title: explanation.title, source: explanation.source, tags: explanation.tags, content: explanation.content, personalNote: personalNote ?? "" });
  const [detailsStatus, setDetailsStatus] = useState("");
  const savedDetailsRef = useRef(JSON.stringify(details));
  const related = links.filter((link) => link.fromExplanationId === explanation.id || link.toExplanationId === explanation.id);
  const comparisonExplanation = explanations.find((item) => item.id === comparisonExplanationId);
  const comparisonGeometry = comparisonExplanation && geometries.find((item) => item.id === comparisonExplanation.geometryId);
  const detailsSignature = JSON.stringify(details);
  const saveDetails = useCallback(async () => {
    const signature = JSON.stringify(details);
    if (signature === savedDetailsRef.current) return;
    setDetailsStatus("שומר שינויים…");
    try { await onUpdateDetails(details); savedDetailsRef.current = signature; setDetailsStatus("השינויים נשמרו אוטומטית."); }
    catch (error) { setDetailsStatus(error instanceof Error ? error.message : "שמירת הפרטים נכשלה."); throw error; }
  }, [details, onUpdateDetails]);
  useEffect(() => {
    if (!editingDetails || detailsSignature === savedDetailsRef.current) return;
    const timer = window.setTimeout(() => { void saveDetails().catch(() => undefined); }, 500);
    return () => window.clearTimeout(timer);
  }, [detailsSignature, editingDetails, saveDetails]);
  const closeDialog = async () => { try { await saveDetails(); onClose(); } catch { /* Keep the dialog open when pending edits could not be saved. */ } };
  const submitLink = async (event: FormEvent) => {
    event.preventDefault();
    setSavingLink(true); setLinkError("");
    try { await onAddLink(targetId, condition); setTargetId(""); setCondition(""); }
    catch (error) { setLinkError(error instanceof Error ? error.message : "שמירת הקישור נכשלה."); }
    finally { setSavingLink(false); }
  };
  const removeLink = async (id: string) => {
    setLinkError("");
    try { await onRemoveLink(id); }
    catch (error) { setLinkError(error instanceof Error ? error.message : "מחיקת הקישור נכשלה."); }
  };
  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog diagram-view-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="diagram-view-title">
    <div className="dialog-heading"><div><p className="eyebrow">פרטי הציור</p><h2 id="diagram-view-title">{details.title || explanation.title}</h2></div><div className="dialog-heading-actions"><FeedbackButton variant="dialog" label="הערה על תצוגת הציור" context={{ location: "חלון תצוגת ציור בספריה", targetId: geometry.id, targetLabel: explanation.title, details: `מקור: ${explanation.source || "לא צוין"}` }} /><button type="button" className="icon-button" aria-label="סגור תצוגה" onClick={() => void closeDialog()}>×</button></div></div>
    <DiagramPreview geometry={geometry} className="diagram-view-preview" showNumbers />
    <CardBadges explanation={explanation} explanations={explanations} onView={onViewCard} />
    {isMultiCard(explanation) && <section className="multi-parts" aria-label="הציורים בכרטיס"><h3>הציורים בכרטיס ({explanation.parts?.length ?? 0})</h3><ol>{(explanation.parts ?? []).map((part) => {
      const card = explanations.find((item) => item.id === part.explanationId);
      const cardGeometry = card && geometries.find((item) => item.id === card.geometryId);
      return card ? <li key={part.explanationId}><button type="button" className="multi-part-open" onClick={() => onViewCard(card.id)}>{cardGeometry && <DiagramPreview geometry={cardGeometry} />}<span><strong>{card.title}</strong>{card.content && <small>{card.content.slice(0, 120)}</small>}</span></button></li> : null;
    })}</ol></section>}
    {editingDetails ? <div className="diagram-details-editor">
      <label>שם<input value={details.title} onChange={(event) => setDetails((current) => ({ ...current, title: event.target.value }))} /></label>
      <label>מקור<input value={details.source} onChange={(event) => setDetails((current) => ({ ...current, source: event.target.value }))} /></label>
      <label>תגיות, מופרדות בפסיקים<input value={details.tags.join(", ")} onChange={(event) => setDetails((current) => ({ ...current, tags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) }))} /></label>
      <label>הסבר<textarea rows={5} value={details.content} onChange={(event) => setDetails((current) => ({ ...current, content: event.target.value }))} /></label>
      <label>הערה אישית — פרטית<textarea rows={3} value={details.personalNote} onChange={(event) => setDetails((current) => ({ ...current, personalNote: event.target.value }))} /></label>
      <p className="library-status" role="status" aria-live="polite">{detailsStatus || "השינויים נשמרים אוטומטית."}</p>
    </div> : <>
      <p><strong>מקור: </strong><SourceCitation explanation={{ ...explanation, title: details.title, source: details.source, ...(details.source === explanation.source ? {} : { sourceReference: undefined }) }} /></p>
      {details.tags.length > 0 && <p><strong>תגיות: </strong>{details.tags.join(", ")}</p>}
      {details.content && <div className="diagram-view-text"><strong>הסבר</strong><p>{details.content}</p></div>}
      {details.personalNote && <div className="diagram-view-text private-view-note"><strong>הערה אישית — פרטית</strong><p>{details.personalNote}</p></div>}
    </>}
    <section className="diagram-links"><h3>ציורים מקושרים</h3>{related.length === 0 && <p>עדיין אין קישורים לציור הזה.</p>}
      {related.map((link) => {
        const outgoing = link.fromExplanationId === explanation.id;
        const other = explanations.find((item) => item.id === (outgoing ? link.toExplanationId : link.fromExplanationId));
        const otherGeometry = other && geometries.find((item) => item.id === other.geometryId);
        return <div className="diagram-link-row" key={link.id}><div><strong>{outgoing ? "מוביל אל" : "מגיע מ־"} {other?.title ?? "ציור חסר"}</strong><p>{link.condition}</p></div>{other && otherGeometry && <><button type="button" className="icon-button view-icon-button" aria-label={`צפה: ${other.title}`} onClick={() => onViewLinked(other, otherGeometry)}><EyeIcon /></button><button type="button" className="text-button" onClick={() => setComparisonExplanationId(other.id)}>השווה לצד הציור</button></>}<button type="button" className="text-button danger-text" onClick={() => void removeLink(link.id)}>הסר קישור</button></div>;
      })}
      <form className="diagram-link-form" onSubmit={(event) => void submitLink(event)}><label>קשר אל<select required value={targetId} onChange={(event) => setTargetId(event.target.value)}><option value="">בחר</option>{explanations.filter((item) => item.id !== explanation.id).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label><label>מה הקשר? (למשל: אם כך, אז כך)<textarea required rows={2} value={condition} onChange={(event) => setCondition(event.target.value)} /></label>{linkError && <p className="form-error" role="alert">{linkError}</p>}<button type="submit" className="secondary-button" disabled={savingLink || !targetId || !condition.trim()}>{savingLink ? "שומר…" : "צור קישור"}</button></form>
    </section>
    {comparisonExplanation && comparisonGeometry && <section className="diagram-comparison" aria-label="השוואת ציורים">
      <div className="diagram-comparison-heading"><h3>השוואת ציורים</h3><button type="button" className="text-button" onClick={() => setComparisonExplanationId(undefined)}>סגירה</button></div>
      <div className="diagram-comparison-grid"><figure><figcaption>{explanation.title}</figcaption><DiagramPreview geometry={geometry} showNumbers /></figure><figure><figcaption>{comparisonExplanation.title}</figcaption><DiagramPreview geometry={comparisonGeometry} showNumbers /></figure></div>
    </section>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={() => void closeDialog()}>סגור</button><button type="button" className="secondary-button" onClick={() => setEditingDetails((value) => !value)}>{editingDetails ? "הצג פרטים" : "ערוך פרטים"}</button><DiagramExportActions cells={geometry.cells} overlayCells={geometry.overlayCells} annotations={geometry.annotations} title={explanation.title} source={explanation.source} geometryId={geometry.id} geometryVersion={geometry.geometryVersion} /><ToolbarIconButton icon="edit" label="ערוך ציור בלוח" onClick={() => { void saveDetails().then(onEdit).catch(() => undefined); }} />{isMultiCard(explanation) && <button type="button" className="text-button danger-text" onClick={onDissolve}>פרק את הכרטיס המרובה</button>}</div>
  </section></div>;
}

/** "כרטיס מרובה ציורים · N ציורים" and "חלק מ: <כותרת>" (D-098). Never the planning words. */
function CardBadges({ explanation, explanations, onView }: { explanation: DiagramExplanation; explanations: DiagramExplanation[]; onView: (id: string) => void }) {
  const containers = containersOf(explanation.id, explanations);
  if (!isMultiCard(explanation) && containers.length === 0) return null;
  return <span className="card-badges">
    {isMultiCard(explanation) && <span className="card-badge multi-badge">כרטיס מרובה ציורים · {drawingCount(explanation.parts?.length ?? 0)}</span>}
    {containers.map((container) => <button type="button" key={container.id} className="card-badge part-badge" title="פתח את הכרטיס מרובה הציורים" onClick={() => onView(container.id)}>חלק מ: {container.title}</button>)}
  </span>;
}

const drawingCount = (count: number) => count === 1 ? "ציור אחד" : `${count} ציורים`;

function deleteQuestion(explanation: DiagramExplanation, explanations: DiagramExplanation[]): string {
  if (isMultiCard(explanation)) return `למחוק את הכרטיס המרובה? הציורים שבו (${drawingCount(explanation.parts?.length ?? 0)}) יישארו בספריה.`;
  const containers = containersOf(explanation.id, explanations);
  if (containers.length) return `למחוק את הציור? הוא יוסר גם מ: ${containers.map((item) => `„${item.title}”`).join(", ")}.`;
  return "למחוק את ההסבר וההערה האישית?";
}

function MergeDialog({ titles, onCancel, onMerge }: { titles: string[]; onCancel: () => void; onMerge: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) { setError("צריך לתת שם לכרטיס."); return; }
    setSaving(true); setError("");
    try { await onMerge(title); } catch (reason) { setError(reason instanceof Error ? reason.message : "המיזוג נכשל."); } finally { setSaving(false); }
  };
  return <div className="modal-overlay" role="presentation"><form className="explanation-dialog merge-dialog" dir="rtl" onSubmit={(event) => void submit(event)} aria-labelledby="merge-title">
    <div className="dialog-heading"><div><p className="eyebrow">מיזוג</p><h2 id="merge-title">כרטיס מרובה ציורים חדש</h2></div><button type="button" className="icon-button" onClick={onCancel} aria-label="סגירה">×</button></div>
    <label>שם הכרטיס<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} /></label>
    <p>הכרטיסים שנבחרו יהפכו לציורים של הכרטיס החדש. הם לא מועתקים ולא נמחקים, ועריכה שלהם תופיע בשני המקומות. כרטיס מרובה ציורים שנבחר מצרף את הציורים שלו.</p>
    <ul className="merge-list">{titles.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onCancel}>ביטול</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "ממזג…" : "מזג"}</button></div>
  </form></div>;
}
