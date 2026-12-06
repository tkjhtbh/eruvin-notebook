import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listFeedbackNotes, saveFeedbackNote } from "./feedbackStorage";
import { buildFeedbackPayload, getCooldownUntil, otzariaFetch, PROJECT_ORIGIN, flushPendingFeedback, sendFeedbackNote, setAutoSendEnabled, setRequestTimeoutForTests, setReplyEmail, type FetchLike } from "./feedbackSender";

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

  it("explains Otzaria's error codes in Hebrew", async () => {
    const note = { id: "feedback-3", context, content: "טקסט", createdAt: "2026-12-06T10:00:00.000Z" };
    const forbidden: FetchLike = async () => { throw new Error("error.forbidden: URL not allowlisted"); };
    expect((await sendFeedbackNote(note, forbidden)).reason).toContain("רשימת ההיתר");
    const denied: FetchLike = async () => { throw new Error("error.permission_denied: x"); };
    expect((await sendFeedbackNote(note, denied)).reason).toContain("גישה לרשת");
  });

  it("inside Otzaria the request carries a website Origin so FormSubmit accepts it", async () => {
    const call = vi.fn(() => ({
      async *[Symbol.asyncIterator]() { yield { type: "response", status: 200, ok: true }; yield { type: "data", body: "{\"success\":\"true\"}" }; },
    }));
    (window as unknown as { Otzaria: unknown }).Otzaria = { call, on: () => undefined };
    try {
      const response = await otzariaFetch("https://formsubmit.co/ajax/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      expect(response.ok).toBe(true);
      expect(await response.json()).toEqual({ success: "true" });
      const params = (call.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1];
      expect(params.headers.Origin).toBe(PROJECT_ORIGIN);
      expect(params.headers["Content-Type"]).toBe("application/json");
    } finally { delete (window as unknown as { Otzaria?: unknown }).Otzaria; }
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
