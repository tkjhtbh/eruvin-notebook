// @vitest-environment node
import { promises as fs } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COPIES_FOLDER, copiesToDelete, keepBeforeSave, listCopies, readCopy, saveCopy } from "./dataCopies";
import { handleNotebookApi } from "./notebookApi";

let directory: string;
beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), "eruvin-copies-")); });
afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });

describe("earlier copies of the data file (D-171)", () => {
  it("keeps the file as it was, at most once in 10 minutes unless asked", async () => {
    const file = path.join(directory, "data.json");
    const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 8, minutes));
    await keepBeforeSave(directory, file, false, at(0));
    expect(await listCopies(directory)).toEqual([]);
    await fs.writeFile(file, "1"); await keepBeforeSave(directory, file, false, at(1));
    await fs.writeFile(file, "2"); await keepBeforeSave(directory, file, false, at(5));
    await fs.writeFile(file, "3"); await keepBeforeSave(directory, file, false, at(12));
    await fs.writeFile(file, "4"); await keepBeforeSave(directory, file, true, at(13));
    const copies = await listCopies(directory);
    expect(await Promise.all(copies.map((copy) => readCopy(directory, copy.name)))).toEqual([4, 3, 1]);
  });

  it("keeps the 10 newest, one a day before them, and never counts the other kinds with them", () => {
    const name = (day: number, hour: number, kind: string) => `2026-01-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}-00-00-000Z.${kind}.json`;
    const today = Array.from({ length: 10 }, (_, hour) => name(9, hour, "auto"));
    const older = [name(8, 1, "auto"), name(8, 2, "auto"), name(7, 1, "auto")];
    expect(copiesToDelete([...today, ...older, name(1, 1, "unsynced"), "mine.json"])).toEqual([name(8, 1, "auto")]);
  });

  it("reads nothing outside the copies folder", async () => {
    await expect(readCopy(directory, "../data.json")).rejects.toThrow();
  });
});

describe("data folder API with copies (D-171)", () => {
  const before = process.env.APPDATA;
  let server: http.Server;
  let base: string;
  beforeEach(async () => {
    process.env.APPDATA = path.join(directory, "appdata");
    await fs.mkdir(path.join(directory, "appdata", "eruvin-notebook"), { recursive: true });
    await fs.writeFile(path.join(directory, "appdata", "eruvin-notebook", "settings.json"), JSON.stringify({ dataDirectory: path.join(directory, "נתונים") }));
    server = http.createServer((req, res) => { void handleNotebookApi(req, res); });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/notebook`;
  });
  afterEach(async () => {
    if (before === undefined) delete process.env.APPDATA; else process.env.APPDATA = before;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const send = async (method: string, address: string, body: unknown) => {
    const response = await fetch(base + address, { method, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  const get = async (address: string) => await (await fetch(base + address)).json() as { copies: Array<{ name: string; kind: string }>; backup: unknown; exists: boolean; revision: string };

  it("saves, keeps the previous file, refuses a stale save and reads a copy back", async () => {
    const first = await send("PUT", "/data", { backup: { n: 1 }, expectedRevision: null });
    const second = await send("PUT", "/data", { backup: { n: 2 }, expectedRevision: first.body.revision });
    expect(second.status).toBe(200);
    expect((await send("PUT", "/data", { backup: { n: 3 }, expectedRevision: first.body.revision })).status).toBe(409);
    await send("POST", "/copies", { backup: { mine: true }, kind: "unsynced" });
    const { copies } = await get("/copies");
    expect(copies.map((copy) => copy.kind).sort()).toEqual(["auto", "unsynced"]);
    const auto = copies.find((copy) => copy.kind === "auto")!;
    expect((await get(`/copies?name=${encodeURIComponent(auto.name)}`)).backup).toEqual({ n: 1 });
    expect((await send("POST", "/copies", { backup: { a: 1 }, kind: "auto" })).status).toBe(400);
  });

  it("reports a damaged file instead of hiding it, and can replace it while keeping it", async () => {
    const data = path.join(directory, "נתונים");
    await fs.mkdir(data, { recursive: true });
    await fs.writeFile(path.join(data, "eruvin-notebook-data.json"), "{broken");
    const damaged = await get("/data");
    expect(damaged).toMatchObject({ exists: true, backup: null });
    expect((await send("PUT", "/data", { backup: { n: 1 }, expectedRevision: damaged.revision, keepCopy: true })).status).toBe(200);
    expect(await fs.readdir(path.join(data, COPIES_FOLDER))).toHaveLength(1);
  });

  it("keeps drawings even when a copy cannot be written", async () => {
    const first = await send("PUT", "/data", { backup: { n: 1 }, expectedRevision: null });
    await fs.writeFile(path.join(directory, "נתונים", COPIES_FOLDER), "a file in the way");
    expect((await send("PUT", "/data", { backup: { n: 2 }, expectedRevision: first.body.revision })).status).toBe(200);
  });

  it("saves a copy with a Hebrew folder name", async () => {
    const name = await saveCopy(path.join(directory, "נתונים"), "restore", "{}");
    expect(name).toMatch(/\.restore\.json$/);
  });
});
