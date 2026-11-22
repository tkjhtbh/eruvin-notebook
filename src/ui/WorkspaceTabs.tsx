export function WorkspaceTabs({ active, onBoard, onLibrary, onRecent }: { active: "board" | "library"; onBoard: () => void; onLibrary: () => void; onRecent?: () => void }) {
  return <div className="workspace-tabs" role="tablist" aria-label="מרחב עבודה">
    <button type="button" role="tab" aria-selected={active === "board"} className={`workspace-tab ${active === "board" ? "active" : ""}`} onClick={onBoard}>לוח</button>
    <button type="button" role="tab" aria-selected={active === "library"} className={`workspace-tab ${active === "library" ? "active" : ""}`} onClick={onLibrary}>ספריה</button>
    {onRecent && <button type="button" role="tab" aria-selected="false" className="workspace-tab" onClick={onRecent}>ציורים קודמים</button>}
  </div>;
}
