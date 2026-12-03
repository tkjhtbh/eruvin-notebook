import { useState } from "react";
import type { BoardConflict, BoardDecision } from "../storage/boardSave";

/** What the user can answer for a question; "remove" and "detach" are done on the board by the app. */
export type ConflictAnswer = BoardDecision | "remove" | "detach";

interface Choice { value: ConflictAnswer; label: string }

const q = (title: string) => `„${title || "ציור ללא שם"}”`;

/** The question and its answers, in plain words. The first answer is the safe one and is chosen by default. */
function describe(conflict: BoardConflict): { question: string; choices: Choice[] } {
  const alsoIn = conflict.alsoIn?.length ? ` הוא יוסר גם מ${conflict.alsoIn.map(q).join(", ")}.` : "";
  const deleteLabel = `מחק את הכרטיס ${q(conflict.title)} מהספריה. השם, ההסבר וההערות שלו יימחקו.${alsoIn}`;
  switch (conflict.kind) {
    case "erased":
      return { question: `הציור ${q(conflict.title)} נמחק מהלוח. מה לעשות בכרטיס שלו?`, choices: [
        { value: "keep", label: `השאר את הכרטיס ${q(conflict.title)} בספריה, ככרטיס נפרד.` },
        { value: "delete", label: deleteLabel },
      ] };
    case "joined":
      return { question: `הציור ${q(conflict.title)} חובר לציור ${q(conflict.intoTitle ?? "")}. מה לעשות בכרטיס ${q(conflict.title)}?`, choices: [
        { value: "keep", label: `השאר אותו בספריה, ככרטיס נפרד.` },
        { value: "delete", label: deleteLabel },
      ] };
    case "split":
      return { question: `הציור ${q(conflict.title)} נחתך ל-${conflict.pieces ?? 2} חלקים. איך לשמור אותם?`, choices: [
        { value: "together", label: `כל החלקים יחד, בכרטיס אחד ${q(conflict.title)}.` },
        { value: "apart", label: `כל חלק בכרטיס משלו. החלק הגדול נשאר ${q(conflict.title)}.` },
      ] };
    case "partDeleted":
      return { question: `הכרטיס ${q(conflict.title)} נמחק מהספריה, אבל הציור שלו עדיין על הלוח. מה לעשות בציור?`, choices: [
        { value: "newCard", label: "השאר את הציור על הלוח, ושמור אותו ככרטיס חדש." },
        { value: "remove", label: "הסר את הציור גם מהלוח." },
      ] };
    case "cardDeleted":
      return { question: `הכרטיס ${q(conflict.title)} של הלוח הזה נמחק מהספריה. מה לעשות?`, choices: [
        { value: "newCard", label: "שמור את הלוח שוב בספריה, ככרטיס חדש." },
        { value: "detach", label: "השאר את הלוח כמו שהוא, בלי לשמור אותו בספריה." },
      ] };
  }
}

/**
 * Asks what to do when a change on the board goes against a card (D-102).
 * Nothing is saved until the user answers; "בטל את השינוי" puts the board
 * back as it was at the last save.
 */
export function BoardConflictDialog({ conflicts, canUndo, onAnswer, onUndo }: {
  conflicts: BoardConflict[];
  canUndo: boolean;
  onAnswer: (answers: Record<string, ConflictAnswer>) => void;
  onUndo: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, ConflictAnswer>>(() => Object.fromEntries(conflicts.map((conflict) => [conflict.key, describe(conflict).choices[0]!.value])));
  const boardChange = conflicts.some((conflict) => conflict.kind === "erased" || conflict.kind === "joined" || conflict.kind === "split");
  return <div className="modal-overlay" role="presentation">
    <form className="explanation-dialog board-conflict-dialog" dir="rtl" aria-labelledby="board-conflict-title" onSubmit={(event) => { event.preventDefault(); onAnswer(answers); }}>
      <div className="dialog-heading"><div><h2 id="board-conflict-title">{conflicts.length > 1 ? "יש כמה שאלות לפני השמירה" : "שאלה לפני השמירה"}</h2></div></div>
      {conflicts.map((conflict) => {
        const { question, choices } = describe(conflict);
        return <fieldset key={conflict.key} className="board-conflict">
          <legend>{question}</legend>
          {choices.map((choice) => <label key={choice.value} className="board-conflict-choice">
            <input type="radio" name={`conflict-${conflict.key}`} checked={answers[conflict.key] === choice.value} onChange={() => setAnswers((current) => ({ ...current, [conflict.key]: choice.value }))} />
            <span>{choice.label}</span>
          </label>)}
        </fieldset>;
      })}
      <div className="dialog-actions">
        {boardChange && canUndo && <button type="button" className="secondary-button" onClick={onUndo}>בטל את השינוי בלוח</button>}
        <button type="submit" className="primary-button" autoFocus>אישור</button>
      </div>
    </form>
  </div>;
}
