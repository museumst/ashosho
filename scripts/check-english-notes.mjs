import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../apps/english-1001/index.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const nodes = new Map();
const classes = new Set();
const legacyKey = "ashosho-english-practice-notes";
const legacy = '{"42":"legacy local note"}';
const storage = new Map([[legacyKey, legacy]]);
const badge = { dataset: { openNote: "42" }, classList: { toggle(_, enabled) {
  if (enabled) classes.add("has-note"); else classes.delete("has-note");
} } };
const document = {
  addEventListener() {},
  querySelector(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      addEventListener() {}, focus() {}, classList: { toggle() {} },
      showModal() { this.open = true; },
      close() { this.open = false; },
      querySelectorAll() { return [badge]; }
    });
    return nodes.get(selector);
  }
};
const writes = [];
const listeners = [];
let authChanged;
let user = null;
let nextWrite;
const ctx = vm.createContext({
  URLSearchParams, document, location: { search: "?set=practice" }, window: {},
  localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  requestAnimationFrame: callback => callback(), console: { error() {} },
  auth: { currentUser: () => user, onAuthChange: callback => { authChanged = callback; } },
  firestore: {
    collection: (_, ...parts) => parts.join("/"),
    doc: (path, id) => `${path}/${id}`,
    onSnapshot(path, options, update) {
      assert.equal(options.includeMetadataChanges, true);
      const listener = { path, update, stopped: false };
      listeners.push(listener);
      return () => { listener.stopped = true; };
    },
    async setDoc(path, { text }) {
      writes.push(["set", path, text]);
      await nextWrite?.();
    },
    async deleteDoc(path) { writes.push(["delete", path]); }
  }
});
const run = (code) => vm.runInContext(code, ctx);
// Load the same UI logic without fetching the sentence list or Firebase modules.
const startup = script.indexOf("      (isPractice ? showPractice() : showPrivate()).catch(showLoadError);");
assert(startup > 0);
run(script.slice(0, startup));
run('sentences = [{ no: 42, en: "A sample." }]; watchPracticeNotes(auth, firestore)');

const open = () => run("openNote(42)");
const close = () => run("closeNote()");
const signIn = (uid) => { user = uid ? { uid } : null; authChanged(user); };
const snapshot = (index, text, fromCache = false) => listeners[index].update({
  docs: text === undefined ? [] : [{ id: "42", data: () => ({ text }) }],
  metadata: { fromCache },
});
const context = nodes.get("#note-context");
const input = nodes.get("#note-input");
const dialog = nodes.get("#note-dialog");
const actions = nodes.get("#note-actions");

signIn(null);
open();
assert.equal(context.textContent, "로그인 후 사용할 수 있습니다");
assert(input.hidden && actions.hidden);
await run('submitNote("should not save")');
assert.equal(writes.length, 0);
close();

signIn("account-a");
assert.equal(listeners[0].path, "users/account-a/sentences1000Notes");
snapshot(0, "stale cached note", true);
open();
assert(input.hidden);
close();
snapshot(0, "note from another device");
open();
assert.equal(input.value, "note from another device");
assert(!input.hidden && !actions.hidden && classes.has("has-note"));
await run('submitNote("updated")');
assert.deepEqual(writes[0], ["set", "users/account-a/sentences1000Notes/42", "updated"]);
snapshot(0, "updated");
open();
await run('submitNote("", "삭제")');
assert.deepEqual(writes[1], ["delete", "users/account-a/sentences1000Notes/42"]);
snapshot(0);
assert(!classes.has("has-note"));

open();
input.value = "unsaved draft";
nextWrite = async () => { throw new Error("write failed"); };
await run('submitNote("unsaved draft")');
assert(dialog.open && !input.readOnly);
assert.equal(input.value, "unsaved draft");
assert.match(nodes.get("#note-feedback").textContent, /저장하지 못했습니다/);
nextWrite = undefined;

signIn("account-b");
assert(listeners[0].stopped && !dialog.open);
assert.equal(input.value, "");
snapshot(0, "late update from old account");
snapshot(1);
open();
assert.equal(input.value, "");
assert(!classes.has("has-note"));
signIn(null);
assert(listeners[1].stopped && !dialog.open);
assert.equal(storage.get(legacyKey), legacy);
console.log("Checked login gating, per-account sync, deletion, write failure, and logout isolation.");
