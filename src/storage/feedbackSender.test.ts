import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listFeedbackNotes, saveFeedbackNote } from "./feedbackStorage";
import { buildFeedbackPayload, getCooldownUntil, flushPendingFeedback, sendFeedbackNote, setAutoSendEnabled, setRequestTimeoutForTests, setReplyEmail, startFeedbackAutoSend, type FetchLike } from "./feedbackSender";

const context = { location: "הלוח", targetLabel: "ציור א" };
const okFetch = (): FetchLike => vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: "true" }) }));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  (window as unknown as { indexedDB: IDBFactory }).indexedDB = globalThis.indexedDB;
  window.localStorage.clear();
});

describe("automatic feedback sending (D-137)", () => {
  it("keeps notes pending while offline and sends nothing", async () => {
    await saveFeedbackNote(context, "באג בכלי המחיקה");
    const fetchImpl = okFetch();
    const result = await flushPendingFeedback({ online: false, fetchImpl });
    expect(result.skipped).toBe("offline");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await listFeedbackNotes())[0].sentAt).toBeUndefined();
  });

  it("sends pending notes once online and marks them sent, only once", async () => {
    await saveFeedbackNote(context, "בקשה: כפתור חדש");
    const fetchImpl = okFetch();
    expect((await flushPendingFeedback({ online: true, fetchImpl })).sent).toBe(1);
    expect((await listFeedbackNotes())[0].sentAt).toBeTruthy();
    expect((await flushPendingFeedback({ online: true, fetchImpl })).sent).toBe(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps the note pending when the server fails or the network throws", async () => {
    await saveFeedbackNote(context, "הערה");
    const bad: FetchLike = async () => ({ ok: false, status: 500, json: async () => ({}) });
    expect((await flushPendingFeedback({ online: true, fetchImpl: bad })).failed).toBe(1);
    const throwing: FetchLike = async () => { throw new TypeError("network"); };
    expect((await flushPendingFeedback({ online: true, fetchImpl: throwing })).failed).toBe(1);
    const unconfirmed: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({ success: "false" }) });
    expect((await flushPendingFeedback({ online: true, fetchImpl: unconfirmed })).failed).toBe(1);
    expect((await listFeedbackNotes())[0].sentAt).toBeUndefined();
    expect((await flushPendingFeedback({ online: true, fetchImpl: okFetch() })).sent).toBe(1);
  });

  it("an edited note becomes pending again and is resent", async () => {
    const note = await saveFeedbackNote(context, "גרסה 1");
    await flushPendingFeedback({ online: true, fetchImpl: okFetch() });
    const sent = (await listFeedbackNotes())[0];
    expect(sent.sentAt).toBeTruthy();
    await saveFeedbackNote(context, "גרסה 2", sent);
    expect((await listFeedbackNotes())[0].sentAt).toBeUndefined();
    expect((await flushPendingFeedback({ online: true, fetchImpl: okFetch() })).sent).toBe(1);
    expect(note.id).toBe(sent.id);
  });

  it("respects the off switch unless forced", async () => {
    await saveFeedbackNote(context, "הערה");
    setAutoSendEnabled(false);
    const fetchImpl = okFetch();
    expect((await flushPendingFeedback({ online: true, fetchImpl })).skipped).toBe("disabled");
    expect((await flushPendingFeedback({ online: true, fetchImpl, force: true })).sent).toBe(1);
  });

  it("sends only note text and context, nothing from the notebook", () => {
    const payload = buildFeedbackPayload({ id: "feedback-1", context, content: "טקסט", createdAt: "2026-12-06T10:00:00.000Z" }, "otzaria");
    expect(Object.keys(payload).sort()).toEqual(["_captcha", "_subject", "_template", "הקשר", "מזהה הערה", "סביבה", "תוכן", "נוצרה"].sort());
    expect(payload["תוכן"]).toBe("טקסט");
  });

  it("adds the reply email only when it is valid, and shows why a send failed", async () => {
    const note = { id: "feedback-2", context, content: "טקסט", createdAt: "2026-12-06T10:00:00.000Z" };
    expect(buildFeedbackPayload(note, "browser", "me@example.com").email).toBe("me@example.com");
    expect("email" in buildFeedbackPayload(note, "browser", "לא מייל")).toBe(false);
    const activation: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({ success: "false", message: "This form needs Activation" }) });
    expect((await sendFeedbackNote(note, activation)).reason).toContain("ממתין להפעלה");
    await saveFeedbackNote(context, "הערה");
    setReplyEmail("me@example.com");
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => ({ ok: true, status: 200, json: async () => ({ success: "true", seen: String(init?.body) }) }));
    expect((await flushPendingFeedback({ online: true, fetchImpl })).sent).toBe(1);
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("me@example.com");
    await saveFeedbackNote(context, "עוד הערה");
    expect((await flushPendingFeedback({ online: true, fetchImpl: activation })).lastReason).toContain("הפעלה");
    expect((await listFeedbackNotes()).find((n) => !n.sentAt)?.sendError).toContain("הפעלה");
  });

  it("adds the reply email only when valid, and explains why a send failed", async () => {
    const note = { id: "feedback-2", context, content: "טקסט", createdAt: "2026-12-06T10:00:00.000Z" };
    expect(buildFeedbackPayload(note, "browser", "me@example.com").email).toBe("me@example.com");
    expect("email" in buildFeedbackPayload(note, "browser", "לא מייל")).toBe(false);
    const activation: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({ success: "false", message: "This form needs Activation" }) });
    expect((await sendFeedbackNote(note, activation)).reason).toContain("ממתין להפעלה");
    await saveFeedbackNote(context, "הערה");
    setReplyEmail("me@example.com");
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, status: 200, json: async () => ({ success: "true" }) }));
    expect((await flushPendingFeedback({ online: true, fetchImpl })).sent).toBe(1);
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("me@example.com");
    await saveFeedbackNote(context, "עוד הערה");
    expect((await flushPendingFeedback({ online: true, fetchImpl: activation })).lastReason).toContain("הפעלה");
    expect((await listFeedbackNotes()).find((n) => !n.sentAt)?.sendError).toContain("הפעלה");
  });

  it("a request that never answers times out instead of blocking later sends", async () => {
    setRequestTimeoutForTests(20);
    try {
      await saveFeedbackNote(context, "תקוע");
      const hanging: FetchLike = () => new Promise(() => undefined);
      const result = await flushPendingFeedback({ online: true, fetchImpl: hanging });
      expect(result.failed).toBe(1);
      expect(result.lastReason).toContain("תם הזמן");
    } finally { setRequestTimeoutForTests(45_000); }
    expect((await flushPendingFeedback({ online: true, fetchImpl: okFetch() })).sent).toBe(1);
  });

  it("sends many notes in few requests and backs off after a 429", async () => {
    for (let index = 0; index < 12; index += 1) await saveFeedbackNote(context, `הערה ${index}`);
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, status: 200, json: async () => ({ success: "true" }) }));
    expect((await flushPendingFeedback({ online: true, fetchImpl })).sent).toBe(12);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("10 הערות");

    for (let index = 0; index < 25; index += 1) await saveFeedbackNote(context, `עוד ${index}`);
    const limited = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: false, status: 429, json: async () => ({ message: "Rate limit exceeded" }) }));
    const result = await flushPendingFeedback({ online: true, fetchImpl: limited });
    expect(limited).toHaveBeenCalledTimes(1);
    expect(result.lastReason).toContain("429");
    expect(getCooldownUntil()).toBeGreaterThan(Date.now());
    const again = vi.fn(okFetch());
    expect((await flushPendingFeedback({ online: true, fetchImpl: again, force: true })).skipped).toBe("cooldown");
    expect(again).not.toHaveBeenCalled();
  });
});

describe("reporting through Otzaria (D-148)", () => {
  const install = (reply: () => unknown) => {
    const call = vi.fn(async (_method: string, _params?: Record<string, unknown>) => reply());
    (window as unknown as { Otzaria: unknown }).Otzaria = { call, on: () => undefined };
    return call;
  };
  afterEach(() => { delete (window as unknown as { Otzaria?: unknown }).Otzaria; });

  it("uses feedback.report with the note text and reply email, and never the network", async () => {
    const call = install(() => ({ success: true, data: "sent" }));
    setReplyEmail("me@example.com");
    await saveFeedbackNote(context, "באג בלוח");
    expect((await flushPendingFeedback({ force: true })).sent).toBe(1);
    expect(call).toHaveBeenCalledTimes(1);
    const [method, params] = call.mock.calls[0];
    expect(method).toBe("feedback.report");
    expect(params?.details).toContain("באג בלוח");
    expect(params?.reporterEmail).toBe("me@example.com");
    expect((await listFeedbackNotes())[0].sentAt).toBeTruthy();
  });

  it("hands notes to Otzaria's queue when offline and does not send them again", async () => {
    const call = install(() => ({ success: true, data: "queued" }));
    await saveFeedbackNote(context, "הערה");
    expect((await flushPendingFeedback({ force: true, online: false })).queued).toBe(1);
    expect((await listFeedbackNotes())[0].queuedInOtzaria).toBe(true);
    await flushPendingFeedback({ force: true });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("keeps the note pending after a cancel and opens no further dialogs", async () => {
    const call = install(() => ({ success: true, data: "cancelled" }));
    await saveFeedbackNote(context, "א".repeat(4000));
    await saveFeedbackNote(context, "ב".repeat(4000));
    expect((await flushPendingFeedback({ force: true })).cancelled).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);
    expect((await listFeedbackNotes()).every((note) => !note.sentAt)).toBe(true);
  });

  it("groups short notes into one report and never exceeds Otzaria's length limit", async () => {
    const call = install(() => ({ success: true, data: "sent" }));
    for (let index = 0; index < 12; index += 1) await saveFeedbackNote(context, `${index} ${"א".repeat(900)}`);
    expect((await flushPendingFeedback({ force: true })).sent).toBe(12);
    expect(call.mock.calls.length).toBeLessThan(5);
    for (const [, params] of call.mock.calls) expect(String(params?.details).length).toBeLessThanOrEqual(5000);
    await saveFeedbackNote(context, "א".repeat(6000));
    call.mockClear();
    expect((await flushPendingFeedback({ force: true })).lastReason).toContain("ארוכה");
    expect(call).not.toHaveBeenCalled();
  });

  it("sends only the requested note, and explains a failure in Hebrew", async () => {
    const call = install(() => ({ success: false, error: { code: "error.internal", message: "x" } }));
    await saveFeedbackNote(context, "ישנה");
    const fresh = await saveFeedbackNote(context, "חדשה");
    const result = await flushPendingFeedback({ force: true, noteId: fresh.id });
    expect(result.failed).toBe(1);
    expect(result.lastReason).toContain("השרת דחה");
    expect(call.mock.calls[0][1]?.details).not.toContain("ישנה");
  });

  it("waits for the user without a time limit and opens nothing in the background", async () => {
    setRequestTimeoutForTests(5);
    try {
      const call = install(() => new Promise((resolve) => setTimeout(() => resolve({ success: true, data: "sent" }), 60)));
      const note = await saveFeedbackNote(context, "הערה");
      const stop = startFeedbackAutoSend(undefined, "otzaria");
      window.dispatchEvent(new Event("eruvin-feedback-saved"));
      window.dispatchEvent(new Event("online"));
      await new Promise((resolve) => setTimeout(resolve, 30));
      stop();
      expect(call).not.toHaveBeenCalled();
      const first = flushPendingFeedback({ force: true, noteId: note.id });
      expect((await flushPendingFeedback({ force: true })).skipped).toBe("busy");
      expect((await first).sent).toBe(1);
    } finally { setRequestTimeoutForTests(45_000); }
  });
});
