"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  buildCases,
  buildTimes,
  changesSince,
  emptyState,
  isAhead,
  mergeStates,
  parseState,
  restoreBackup,
  seenAgain,
  type AppState,
} from "./state";
import type { Mode } from "./modes";
import {
  canMove,
  DEFAULT_SESSION,
  movedTo,
  newId,
  solveMode,
  type Recording,
  type Solve,
  type TimeSession,
} from "./times";
import { DEFAULT_SETTINGS, type TrainerSettings } from "./trainer";
import type { CaseEdit } from "./types";

/*
 * Local-first store. Edits hit localStorage at once and reach the server about
 * a second later, sending only what the server does not have yet. Both sides
 * merge piece by piece by updatedAt.
 */
const STATE_KEY = "ollpll.state";
const WRITE_KEY = "ollpll.canWrite";
const SYNC_DELAY = 1000;
const SEEN_DELAY = 4000;
const RETRY_DELAY = 15000;
const SOLVES_PER_PUSH = 5000; // keeps a big import under the size limit
const KEEPALIVE_BYTES = 60000; // browsers allow 64 KB to outlive the page

export type SyncStatus = "loading" | "saved" | "saving" | "offline" | "readonly" | "unconfigured";
type Snapshot = { state: AppState; canWrite: boolean; sync: SyncStatus; ready: boolean };

const SERVER: Snapshot = { state: emptyState(), canWrite: false, sync: "loading", ready: false };
let snap = SERVER;
let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let pushing: Promise<void> | null = null;
/** What the server is known to have. Null until it has answered once. */
let known: AppState | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<Snapshot>) {
  snap = { ...snap, ...patch };
  listeners.forEach((l) => l());
}

function readLocal(): AppState {
  try {
    return parseState(JSON.parse(localStorage.getItem(STATE_KEY) ?? "null"));
  } catch {
    return emptyState();
  }
}
function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be full or blocked; the server copy still works.
  }
}
function saveState(state: AppState) {
  writeLocal(STATE_KEY, JSON.stringify(state));
  set({ state });
}

function toLogin() {
  window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
}

async function load() {
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (res.status === 401) return toLogin();
    const body = await res.json();
    const canWrite = body.canWrite === true;
    writeLocal(WRITE_KEY, canWrite ? "1" : "0");
    if (!res.ok) {
      const down = res.status === 503 ? "unconfigured" : "offline";
      return set({ canWrite, sync: canWrite ? down : "readonly" });
    }
    const server = parseState(body.state);
    known = server;
    if (!canWrite)
      return set({
        state: { ...server, trainer: snap.state.trainer ?? server.trainer },
        canWrite,
        sync: "readonly",
      });
    const local = snap.state;
    saveState(mergeStates(server, local));
    set({ canWrite, sync: "saved" });
    if (isAhead(local, server)) schedule(0);
  } catch {
    set({ sync: "offline" });
    schedule(RETRY_DELAY);
  }
}

function schedule(delay: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void push(), delay);
}

async function push(): Promise<void> {
  clearTimeout(timer);
  if (pushing) {
    await pushing;
    return push();
  }
  if (!snap.canWrite || !known) return load();
  const base = known;
  pushing = (async () => {
    const sent = changesSince(snap.state, base);
    sent.solves = Object.fromEntries(Object.entries(sent.solves).slice(0, SOLVES_PER_PUSH));
    set({ sync: "saving" });
    try {
      const body = JSON.stringify({ ...sent, changesOnly: true });
      const res = await fetch("/api/state", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body,
        // Lets the last save finish while the tab is closing.
        keepalive: document.visibilityState === "hidden" && body.length < KEEPALIVE_BYTES,
      });
      if (res.status === 401) return toLogin();
      if (res.status === 503) return set({ sync: "unconfigured" });
      if (!res.ok) throw new Error(String(res.status));
      const newer = parseState((await res.json()).newer);
      known = mergeStates(newer, mergeStates(base, sent));
      saveState(mergeStates(newer, snap.state));
      if (isAhead(snap.state, known)) schedule(SYNC_DELAY);
      else set({ sync: "saved" });
    } catch {
      set({ sync: "offline" });
      schedule(RETRY_DELAY);
    }
  })();
  await pushing;
  pushing = null;
}

function start() {
  if (started) return;
  started = true;
  let canWrite = false;
  try {
    canWrite = localStorage.getItem(WRITE_KEY) === "1";
  } catch {
    // treated as read-only until the server answers
  }
  set({ state: canWrite ? readLocal() : emptyState(), canWrite, ready: true });
  window.addEventListener("storage", (e) => {
    if (e.key === STATE_KEY && e.newValue && snap.canWrite)
      set({ state: mergeStates(snap.state, readLocal()) });
  });
  window.addEventListener("online", () => void load());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (snap.sync === "saving" || timer) void flush();
    } else void load();
  });
  // First-ever visit on this device: pick up local edits once write access is known.
  if (!canWrite) {
    const stored = readLocal();
    void load().then(() => {
      if (snap.canWrite && isAhead(stored, snap.state)) commit(mergeStates(snap.state, stored));
    });
  } else void load();
}

function commit(state: AppState, delay = SYNC_DELAY) {
  if (!snap.canWrite) return;
  saveState(state);
  set({ sync: "saving" });
  schedule(delay);
}

/** Sends pending edits now. */
export async function flush() {
  if (snap.canWrite && snap.sync !== "saved") await push();
}

const now = () => new Date().toISOString();

export function editCases(ids: string[], patch: Omit<CaseEdit, "updatedAt">) {
  const cases = { ...snap.state.cases };
  for (const id of ids) cases[id] = { ...cases[id], ...patch, updatedAt: now() };
  const seen = { ...snap.state.seen };
  // Marking a case yellow or white starts the count toward green over.
  if (patch.status === "white" || patch.status === "yellow")
    for (const id of ids) if (seen[id]) seen[id] = { ...seen[id], since: 0, updatedAt: now() };
  commit({ ...snap.state, cases, seen });
}
/** Counts one showing in the trainer. Syncs lazily, since it happens every few seconds. */
export function markSeen(id: string) {
  const seen = { ...snap.state.seen, [id]: seenAgain(snap.state.seen[id], now()) };
  commit({ ...snap.state, seen }, SEEN_DELAY);
}
export function applyEdits(edits: Record<string, Omit<CaseEdit, "updatedAt">>) {
  const cases = { ...snap.state.cases };
  for (const [id, patch] of Object.entries(edits))
    cases[id] = { ...cases[id], ...patch, updatedAt: now() };
  commit({ ...snap.state, cases });
}
export function saveTrainer(settings: TrainerSettings) {
  const state = { ...snap.state, trainer: { settings, updatedAt: now() } };
  // Read-only visitors can still drive the trainer; it just is not saved.
  if (snap.canWrite) commit(state);
  else set({ state });
}
/** Records a solve and returns its id. */
export function addSolve(solve: Omit<Solve, "at" | "editedAt" | "deleted">): string {
  const id = newId();
  commit({ ...snap.state, solves: { ...snap.state.solves, [id]: { ...solve, at: now() } } });
  return id;
}
/** Makes the solves another kind, and returns them as they were so it can be undone. */
export function moveSolves(ids: string[], mode: Mode): Record<string, Solve> {
  const before: Record<string, Solve> = {};
  const solves = { ...snap.state.solves };
  for (const id of ids) {
    const solve = solves[id];
    if (!solve || !canMove(solveMode(solve), mode)) continue;
    before[id] = solve;
    solves[id] = { ...movedTo(solve, mode), editedAt: now() };
  }
  if (Object.keys(before).length) commit({ ...snap.state, solves });
  return before;
}
/** Puts solves back as they were, e.g. after moveSolves. */
export function restoreSolves(before: Record<string, Solve>) {
  const solves = { ...snap.state.solves };
  for (const [id, solve] of Object.entries(before)) solves[id] = { ...solve, editedAt: now() };
  commit({ ...snap.state, solves });
}
export function editSolve(id: string, patch: Pick<Solve, "penalty"> | { deleted: true }) {
  const solve = snap.state.solves[id];
  if (!solve) return;
  const solves = { ...snap.state.solves, [id]: { ...solve, ...patch, editedAt: now() } };
  commit({ ...snap.state, solves });
}
/** Starts a session filmed by a phone and returns its id. */
export function addRecording(recording: Omit<Recording, "updatedAt">): string {
  const id = newId();
  const recordings = { ...snap.state.recordings, [id]: { ...recording, updatedAt: now() } };
  commit({ ...snap.state, recordings });
  return id;
}
export function editRecording(id: string, patch: Partial<Recording>) {
  const recording = snap.state.recordings[id];
  if (!recording) return;
  const recordings = { ...snap.state.recordings, [id]: { ...recording, ...patch, updatedAt: now() } };
  commit({ ...snap.state, recordings });
}
/** Makes a session and records into it from now on. */
export function addSession(name: string): string {
  const id = newId();
  const settings = snap.state.trainer?.settings ?? DEFAULT_SETTINGS;
  commit({
    ...snap.state,
    sessions: { ...snap.state.sessions, [id]: { name, updatedAt: now() } },
    trainer: { settings: { ...settings, sessionId: id }, updatedAt: now() },
  });
  return id;
}
export function renameSession(id: string, name: string) {
  const sessions = { ...snap.state.sessions, [id]: { name, updatedAt: now() } };
  commit({ ...snap.state, sessions });
}
/** Deletes a session and the given solves in it. The default session is only emptied. */
export function deleteSession(id: string, solveIds: string[]) {
  const solves = { ...snap.state.solves };
  for (const key of solveIds) solves[key] = { ...solves[key], deleted: true, editedAt: now() };
  const sessions = { ...snap.state.sessions };
  if (id !== DEFAULT_SESSION && sessions[id])
    sessions[id] = { ...sessions[id], deleted: true, updatedAt: now() };
  commit({ ...snap.state, sessions, solves });
}
/** Adds whole sessions at once. */
export function importSolves(
  sessions: Record<string, TimeSession>,
  solves: Record<string, Solve>,
) {
  commit({
    ...snap.state,
    sessions: { ...snap.state.sessions, ...sessions },
    solves: { ...snap.state.solves, ...solves },
  });
}
export function importBackup(backup: AppState) {
  commit(restoreBackup(snap.state, backup, now()));
}

export async function logout() {
  await flush();
  // Without a server copy, this device holds the only one.
  if (
    snap.canWrite &&
    snap.sync !== "saved" &&
    !window.confirm(
      "Your data is not saved on the server. Logging out erases it from this device. Log out anyway?",
    )
  )
    return;
  await fetch("/api/logout", { method: "POST" });
  try {
    localStorage.removeItem(STATE_KEY);
    localStorage.removeItem(WRITE_KEY);
  } catch {
    // nothing stored
  }
  window.location.replace("/login");
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
  };
}

export function useStore() {
  const s = useSyncExternalStore(subscribe, () => snap, () => SERVER);
  const cases = useMemo(() => buildCases(s.state), [s.state]);
  const times = useMemo(() => buildTimes(s.state), [s.state]);
  return { ...s, cases, ...times, trainerSettings: s.state.trainer?.settings ?? DEFAULT_SETTINGS };
}
