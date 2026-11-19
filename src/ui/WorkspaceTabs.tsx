export function WorkspaceTabs({ active, onBoard, onLibrary }: { active: "board" | "library"; onBoard: () => void; onLibrary: () => void }) {
  return <div className="workspace-tabs" role="tablist" aria-label="מרחב עבודה">
    <button type="button" role="tab" aria-selected={active === "board"} className={`workspace-tab ${active === "board" ? "active" : ""}`} onClick={onBoard}>לוח</button>
    <button type="button" role="tab" aria-selected={active === "library"} className={`workspace-tab ${active === "library" ? "active" : ""}`} onClick={onLibrary}>ספרייה</button>
  </div>;
}
