/**
 * What is new in each version, newest first. It opens once in the program after an update (D-170).
 *
 * For every new version add an entry here, in plain Hebrew, with only what the user sees and can use.
 * Bug fixes and inner changes do not belong here. A version with nothing visible gets an empty
 * `items` list, and then nothing opens. The build stops when the version in `public/manifest.json`
 * has no entry.
 */
export interface ReleaseNoteItem { title: string; text: string }
export interface ReleaseNotes { version: string; items: ReleaseNoteItem[] }

export const RELEASE_NOTES: readonly ReleaseNotes[] = [
  {
    version: "0.1.22",
    items: [
      { title: "קורה", text: "כלי חדש בלשונית „בית”: לחיצה או גרירה מציירות קורה." },
      { title: "לחי", text: "כלי חדש בלשונית „בית”: לוחצים ליד עומד, והלחי נצמד אליו לבד, גם באלכסון." },
      { title: "תיקון צורה חופשית אחרי הציור", text: "בוחרים את הצורה וגוררים: עיגול מזיז פינה, עיגול קטן מוסיף פינה, וריבוע משנה את הגודל. לחיצה ימנית על הצורה פותחת אפשרויות נוספות." },
      { title: "ציור מדויק של צורה חופשית", text: "הנקודות נצמדות למשבצות ולפינות אחרות, ולצד הסמן מופיעים האורך והזווית. Backspace מוחק את הנקודה האחרונה." },
      { title: "חץ", text: "בלשונית „ציור חופשי”: גוררים מהזנב אל הראש." },
      { title: "קו מקווקו", text: "בלשונית „ציור חופשי” אפשר לבחור בין קו רצוף לקו מקווקו." },
    ],
  },
];

function isNewer(version: string, than: string): boolean {
  const a = version.split(".").map(Number); const b = than.split(".").map(Number);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return difference > 0;
  }
  return false;
}

/** The notes to show: every version since the one last seen, or only the newest when none was seen. */
export function unseenReleaseNotes(seen: string | undefined, all: readonly ReleaseNotes[] = RELEASE_NOTES): ReleaseNotes[] {
  const fresh = seen && /^\d+(\.\d+)*$/.test(seen) ? all.filter((notes) => isNewer(notes.version, seen)) : all.slice(0, 1);
  return fresh.filter((notes) => notes.items.length > 0);
}
