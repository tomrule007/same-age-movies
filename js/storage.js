// Safe localStorage access (falls back to in-memory if storage is blocked).

import { state } from "./state.js";

// ---- Safe storage (falls back to in-memory if localStorage is blocked) ----

const memoryStore = {};

export function safeGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (e) {
    state.storageBroken = true;
    return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
  }
}

export function safeSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (e) {
    state.storageBroken = true;
    memoryStore[key] = value;
  }
}

export function testStorage() {
  const testKey = "__storage_test__";
  safeSet(testKey, "1");
  if (safeGet(testKey) !== "1") {
    state.storageBroken = true;
  }
}

export function genId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}
