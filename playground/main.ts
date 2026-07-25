import type { Release } from "../src/index";
import { createExecutionBlocker } from "../src/index";

/* ── one blocker, several queues under play ───────────────────────── */

const blocker = createExecutionBlocker();

/* ── tiny DOM helpers ─────────────────────────────────────────────── */

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const on = (id: string, fn: () => void) => $(id).addEventListener("click", fn);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const logEl = $("log");
const log = (key: string, message: string) => {
  const line = document.createElement("div");
  const time = new Date().toLocaleTimeString();
  line.innerHTML = `<span class="t">${time}</span><span class="k">${key}</span>`;
  line.append(message);
  logEl.prepend(line);
};

/* ── theme toggle (system preference is only the starting point) ──── */

const prefersDark =
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-color-scheme: dark)").matches;
if (prefersDark) document.documentElement.dataset.theme = "dark";
on("theme-toggle", () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
});

/* ── rendering: badges + waiting lanes reflect the blocker's state ── */

const badge = (id: string, queue: string) => {
  const el = $(id);
  el.textContent = `pending: ${blocker.pending(queue)}`;
  el.classList.toggle("on", blocker.isLocked(queue));
};

interface LaneTask {
  label: string;
  running: boolean;
}
const lanes: Record<"payments" | "emails", LaneTask[]> = { payments: [], emails: [] };

const render = () => {
  badge("payments-badge", "payments");
  badge("emails-badge", "emails");
  badge("manual-badge", "manual");
  badge("token-badge", "auth");

  for (const queue of ["payments", "emails"] as const) {
    const lane = $(`${queue}-lane`);
    lane.innerHTML = "";
    for (const task of lanes[queue]) {
      const chip = document.createElement("span");
      chip.className = task.running ? "chip running" : "chip";
      chip.textContent = task.running ? `${task.label} ▶` : task.label;
      lane.append(chip);
    }
    $(`${queue}-value`).textContent = blocker.isLocked(queue)
      ? `${lanes[queue].find((t) => t.running)?.label ?? "…"} is running, ${
          blocker.pending(queue) - 1
        } waiting`
      : "idle";
  }
};

/* ── payments / emails: tasks that visibly take time ──────────────── */

let taskSeq = 0;

const enqueue = (queue: "payments" | "emails", duration: number, fail = false) => {
  const label = `#${++taskSeq}`;
  const task: LaneTask = { label, running: false };
  lanes[queue].push(task);
  log(
    queue,
    `${label} enqueued${fail ? " (will throw)" : ""} — pending: ${blocker.pending(queue) + 1}`,
  );

  blocker
    .run(queue, async () => {
      task.running = true;
      log(queue, `${label} started`);
      render();
      await sleep(duration);
      if (fail) throw new Error(`${label} exploded`);
      return label;
    })
    .then((done) => log(queue, `${done} finished`))
    .catch((error: Error) => log(queue, `${error.message} — queue moves on`))
    .finally(() => {
      lanes[queue] = lanes[queue].filter((t) => t !== task);
      render();
    });

  render();
};

on("payments-add", () => enqueue("payments", 1500));
on("payments-fail", () => enqueue("payments", 700, true));
on("emails-add", () => enqueue("emails", 800));

/* ── manual block() / release() ───────────────────────────────────── */

const holds: Release[] = [];
let manualSeq = 0;

const renderManual = () => {
  $("manual-value").textContent =
    holds.length === 0
      ? blocker.isLocked("manual")
        ? "a block() call is waiting for a release…"
        : "no holds"
      : `${holds.length} hold(s) acquired — release() frees the next in line`;
  render();
};

on("manual-block", () => {
  const label = `hold #${++manualSeq}`;
  log("manual", `${label}: block() called — pending: ${blocker.pending("manual") + 1}`);
  renderManual();
  blocker.block("manual").then((release) => {
    holds.push(release);
    log("manual", `${label}: acquired`);
    renderManual();
  });
});

on("manual-release", () => {
  const release = holds.shift();
  if (!release) {
    log("manual", "nothing acquired to release");
    return;
  }
  release();
  log("manual", "released — next waiter (if any) acquires now");
  renderManual();
});

/* ── refresh-token pattern: 5 parallel calls, 1 refresh ───────────── */

let token: { value: string; expired: boolean } = { value: "tok_0", expired: true };
let refreshSeq = 0;

const renderToken = () => {
  $("token-value").textContent = `token = ${token.value} (${token.expired ? "expired" : "valid"})`;
  render();
};

const ensureToken = () =>
  blocker.run("auth", async () => {
    if (!token.expired) return token.value; // a later caller finds it already fresh
    log("auth", "token expired → refreshing (slow network…)");
    await sleep(1200);
    token = { value: `tok_${++refreshSeq}`, expired: false };
    log("auth", `refreshed once → ${token.value}`);
    renderToken();
    return token.value;
  });

on("token-call", () => {
  log("auth", "5 parallel calls need a token — only the first one refreshes");
  for (let i = 1; i <= 5; i++) {
    ensureToken().then((value) => log("auth", `call ${i} proceeds with ${value}`));
  }
  render();
});

on("token-expire", () => {
  token = { ...token, expired: true };
  log("auth", "token marked expired");
  renderToken();
});

/* ── go ───────────────────────────────────────────────────────────── */

log("playground", "ready — every queue is independent, log is newest-first");
renderToken();
renderManual();
render();
setInterval(render, 300); // keep badges fresh while tasks run in the background
