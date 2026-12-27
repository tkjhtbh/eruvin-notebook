import { useEffect, useState } from "react";
import { RELEASE_NOTES, unseenReleaseNotes, type ReleaseNotes } from "../domain/releaseNotes";
import { loadSeenVersion, saveSeenVersion } from "../storage/seenVersion";

/** Opens only on the first start after an update and tells what is new (D-170). When storage fails it stays closed: it must never get in the way. */
export function WhatsNewDialog() {
  const [notes, setNotes] = useState<ReleaseNotes[]>([]);
  useEffect(() => {
    let active = true;
    void loadSeenVersion().then((seen) => {
      if (!active) return;
      setNotes(unseenReleaseNotes(seen));
      // Marked as seen when it opens, so leaving the program without closing it does not bring it back.
      if (seen !== RELEASE_NOTES[0]!.version) return saveSeenVersion(RELEASE_NOTES[0]!.version);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const close = () => setNotes([]);
  if (!notes.length) return null;
  return <div className="modal-overlay" role="presentation" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
    <section className="explanation-dialog whats-new-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="whats-new-title">
      <div className="dialog-heading"><div><p className="eyebrow">המחברת עודכנה</p><h2 id="whats-new-title">מה חדש</h2></div><button type="button" className="icon-button" onClick={close} aria-label="סגירה">×</button></div>
      {notes.map((release) => <div key={release.version}>
        {notes.length > 1 && <h3>גרסה {release.version}</h3>}
        <ul>{release.items.map((item) => <li key={item.title}><strong>{item.title}</strong><span>{item.text}</span></li>)}</ul>
      </div>)}
      <div className="dialog-actions"><button type="button" className="primary-button" autoFocus onClick={close}>הבנתי, תודה</button></div>
    </section>
  </div>;
}
