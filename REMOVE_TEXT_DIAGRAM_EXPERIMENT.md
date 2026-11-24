# הסרה מלאה של ניסוי ציור מתוך טקסט

הניסוי הפיך. קוד המפענח/רכיב/CSS נמצא ב-`src/features/text-diagram-experiment/`. נקודת הרישום היחידה באפליקציה נמצאת ב-`src/ui/App.tsx`.

## כיבוי מהיר
ב-`src/features/text-diagram-experiment/featureFlag.ts` שנה:

```ts
export const ENABLE_TEXT_DIAGRAM_EXPERIMENT = true;
```

ל-`false`. הכניסה והפאנל לא יוצגו וייבוא הפאנל ב-lazy לא יופעל.

## הסרה מלאה
1. מחק את כל `src/features/text-diagram-experiment/`.
2. ב-`src/ui/App.tsx`, הסר `lazy` ו-`Suspense` מייבוא React אם אין להם שימוש אחר; הסר imports ל-`buildSequenceCells`, `ENABLE_TEXT_DIAGRAM_EXPERIMENT`, `ExperimentSegment`.
3. הסר את `LazyTextDiagramPanel`.
4. הסר state בשם `showTextDiagramExperiment`.
5. הסר את `drawExperimentSegments`.
6. הסר את כפתור `ניסוי: ציור מתוך טקסט` באזור הכלים.
7. הסר את בלוק `Suspense` שמציג את `LazyTextDiagramPanel` מתחת לתוכן הראשי של `App`.
8. חפש `text-diagram-experiment` בפרויקט וודא שאין imports פעילים. השאר מסמכי העברה לפי הצורך; הם לא נטענים באפליקציה.

## אימות לאחר הסרה
- `node node_modules/typescript/bin/tsc -b --pretty`
- `node node_modules/vitest/vitest.mjs run`
- `node node_modules/vite/bin/vite.js build --mode otzaria`
- פתח את הדפדפן וודא שאין כניסת ניסוי; בדוק עורך רצף רגיל, ציור קיים ו-Undo.
- אל תאפס אחסון או תשחזר קובצי נתונים; התכונה אינה כותבת אליהם.
