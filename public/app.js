const REFRESH_MS = 4000;
const QUIET_MS = 20 * 60_000;
const CLOUD_QUIET_MS = 2 * 3600_000;
const STAGES = { blocked: "Blocked", queued: "Queued", building: "Building", review: "Review", fixing: "Fixing", checks: "Checks", merging: "Merging", landed: "Landed" };

const icon = (path, box = 24) => `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const ICONS = {
  cloud: icon('<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.5 1.5A3.8 3.8 0 0 1 17.5 18.5z"/>'),
  issue: icon('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="1.5"/>'),
  pr: icon('<circle cx="6.5" cy="6" r="2.3"/><circle cx="6.5" cy="18" r="2.3"/><circle cx="17.5" cy="18" r="2.3"/><path d="M6.5 8.3v7.4M17.5 15.7V9a3 3 0 0 0-3-3H12m2.5-2.5L12 6l2.5 2.5"/>'),
  chat: icon('<path d="M4.5 5.5h15v10.500h-8l-4 3.500v-3.500h-3z"/>'),
  back: icon('<path d="m14.500 5.500-6.500 6.500 6.500 6.500"/>'),
  close: icon('<path d="m6 6 12 12M18 6 6 18"/>'),
};

const app = { data: null, past: new Map(), error: null };
const $ = (id) => document.getElementById(id);
const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const stored = (key, value) => {
  try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { /* Private window: the choice lasts until reload. */ }
  return value ?? null;
};
const touch = /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let opensIn = stored("opens-in") ?? (touch ? "app" : "browser");

const threadUrl = (id) => {
  const path = `${encodeURIComponent(app.data.environmentId)}/${encodeURIComponent(id)}`;
  return opensIn === "app" ? `t3code://threads/${path}` : `http://${location.hostname}:${app.data.t3Port}/${path}`;
};
// A link to an app stays in this tab: a new one would be left empty.
const link = (url, cls, body, label = "") =>
  `<a class="${cls}" href="${esc(url)}"${url.startsWith("t3code:") ? "" : ' target="_blank" rel="noopener"'}${label ? ` aria-label="${esc(label)}"` : ""}>${body}</a>`;
const agentUrl = (agent) => agent.url ?? threadUrl(agent.threadId);

const age = (since) => {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ${minutes < 600 && minutes % 60 ? `${minutes % 60}m` : ""}`.trim();
  return `${Math.floor(minutes / 1440)}d`;
};
const ago = (since) => `<time data-since="${esc(since)}">${age(since)}</time>`;
const quietFor = (agent) => {
  if (!agent.running) return null;
  if (agent.cloud) return null;
  const last = agent.lastActivity;
  return last && Date.now() - Date.parse(last) > QUIET_MS ? last : null;
};

const route = () => {
  const [, spec, ticket] = /^#\/([^/]+)(?:\/([^/]+))?/.exec(location.hash) ?? [];
  return { spec: spec && decodeURIComponent(spec), ticket: ticket && decodeURIComponent(ticket) };
};
const wide = matchMedia("(min-width: 761px)");
const chosen = () => {
  const { spec: key } = route();
  if (!key) return wide.matches ? app.data.specs[0] : undefined;
  return app.data.specs.find((spec) => spec.key === key) ?? app.past.get(key);
};
const hrefOf = (spec, ticket) => `#/${encodeURIComponent(spec.key)}${ticket ? `/${encodeURIComponent(ticket.id)}` : ""}`;

const needs = (spec) => {
  const items = [];
  const coordinator = spec.coordinator ? link(threadUrl(spec.coordinator.threadId), "link", "Open coordinator") : "";
  const say = (text, links) => items.push(`<li>${text} ${links}</li>`);
  if (spec.question) say(esc(spec.question), coordinator);
  if (spec.status === "stopped" && spec.reason) say(`<b>The run stopped:</b> ${esc(spec.reason)}`, coordinator);
  const agents = (list, of) => {
    for (const agent of list) {
      if (!agent.running) continue;
      const open = link(agentUrl(agent), "link", "Open agent");
      const quiet = quietFor(agent);
      if (agent.asking) say(`<b>${of}${esc(agent.role)}</b> is waiting for an answer.`, open);
      else if (quiet) say(`<b>${of}${esc(agent.role)}</b> has been quiet for ${ago(quiet)}.`, open);
      else if (agent.cloud && Date.now() - Date.parse(agent.startedAt) > CLOUD_QUIET_MS) say(`<b>${of}${esc(agent.role)}</b> has been in the cloud for ${ago(agent.startedAt)}.`, open);
    }
  };
  for (const ticket of spec.tickets) {
    const of = `<a href="${hrefOf(spec, ticket)}">${esc(ticket.label)}</a> `;
    if (ticket.question) say(`<b>${of}</b>${esc(ticket.question)}`, coordinator);
    if (ticket.stopped && spec.status !== "past") say(`<b>${of}stopped:</b> ${esc(ticket.stopped)}`, `<a class="link" href="${hrefOf(spec, ticket)}">Details</a>`);
    agents(ticket.agents, of);
  }
  agents(spec.agents, "");
  return items;
};

const progress = (spec) => {
  if (!spec.tickets.length) return "";
  let x = 0;
  const parts = Object.keys(STAGES).reverse().map((stage) => {
    const width = (spec.tickets.filter((ticket) => ticket.stage === stage).length / spec.tickets.length) * 100;
    const part = width ? `<rect data-stage="${stage}" x="${x}" y="0" width="${width}" height="6"/>` : "";
    x += width;
    return part;
  });
  return `<div class="bar"><svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">${parts.join("")}</svg></div>`;
};

const specItem = (spec, current) => {
  const landed = spec.tickets.filter((ticket) => ticket.stage === "landed").length;
  const waiting = spec.status === "past" ? 0 : needs(spec).length;
  const state = spec.status === "past" ? spec.ended : spec.status === "stopped" ? "Stopped" : spec.phase || "Running";
  const inner = `<span class="top"><i class="dot ${spec.status}"></i>${esc(spec.label)} · ${esc(state)}${waiting ? ` · <span class="alert">${waiting} need${waiting === 1 ? "s" : ""} you</span>` : ""}</span>
    <strong>${esc(spec.title)}</strong>${progress(spec)}${spec.tickets.length ? `<span class="small soft">${landed} of ${spec.tickets.length} tickets landed</span>` : ""}`;
  if (spec.status === "next") return link(spec.url, "spec", inner);
  return `<a class="spec" href="${hrefOf(spec)}" data-key="${spec.key}"${current === spec.key ? ' aria-current="page"' : ""}>${inner}</a>`;
};

const specList = (current) => {
  const group = (title, status) => {
    const specs = app.data.specs.filter((spec) => spec.status === status);
    return specs.length ? `<h2 class="group">${title}</h2>${specs.map((spec) => specItem(spec, current)).join("")}` : "";
  };
  const live = group("Running", "running") + group("Stopped", "stopped") + group("Up next", "next");
  const pastOpen = $("specs").querySelector("details.past")?.open || app.data.past.some((spec) => spec.key === current);
  return `<h1>Workflows</h1>${live || '<p class="empty">No workflow is running in T3 Code.</p>'}
    <details class="past"${pastOpen ? " open" : ""}><summary class="group">Past runs (${app.data.past.length})</summary>${app.data.past.map((spec) => specItem(spec, current)).join("")}</details>
    <div class="setting">Open T3 Code threads in<div class="switch">
      <button data-opens="app" aria-pressed="${opensIn === "app"}">The app</button><button data-opens="browser" aria-pressed="${opensIn === "browser"}">The browser</button></div></div>
    ${app.data.problem ? `<p class="setting">${esc(app.data.problem)}. Titles and checks may be old.</p>` : ""}`;
};

const checksText = (pr) => {
  if (!pr?.info) return "";
  const { passed, failed, pending } = pr.info;
  if (!passed && !failed && !pending) return "";
  return `${passed} passed${failed ? `, <span class="alert">${failed} failed</span>` : ""}${pending ? `, ${pending} running` : ""}`;
};

const cloudMark = '<span class="cloud" role="img" aria-label="Built in the cloud" title="Built in the cloud">' + ICONS.cloud + "</span>";
const card = (spec, ticket) => {
  const running = ticket.agents.filter((agent) => agent.running);
  const alarm = ticket.stopped || ticket.question || running.some((agent) => agent.asking || quietFor(agent));
  const checks = ticket.stage === "checks" || ticket.stage === "merging" ? checksText(ticket.pr) : "";
  const latest = running.length ? running : ticket.agents.slice(0, 1);
  const chips = [
    link(ticket.url, "chip", `${ICONS.issue}Ticket`, `${ticket.label} ticket`),
    ticket.pr ? link(ticket.pr.url, "chip", `${ICONS.pr}${esc(ticket.pr.label)}`) : "",
    ...latest.map((agent) => link(agentUrl(agent), "chip", `${agent.cloud ? ICONS.cloud : ICONS.chat}${esc(agent.role.replace(/, round \d+$/, ""))}`)),
  ];
  return `<li class="card${alarm ? " alarm" : ""}">
    <div class="top">${esc(ticket.label)}${ticket.cloud ? cloudMark : ""}${ticket.since ? `<span class="when">${ago(ticket.since)}</span>` : ""}</div>
    <a class="title" href="${hrefOf(spec, ticket)}" data-key="${ticket.id}">${esc(ticket.title || ticket.label)}</a>
    <p class="note">${ticket.stopped ? `<span class="alert">${esc(ticket.note)}</span>` : esc(ticket.note === STAGES[ticket.stage] ? "" : ticket.note)}${checks ? `${ticket.note === STAGES[ticket.stage] ? "" : " · "}${checks}` : ""}${ticket.failedChecks ? ` <span class="soft">· checks failed ${ticket.failedChecks === 1 ? "once" : `${ticket.failedChecks} times`}</span>` : ""}</p>
    <div class="chips">${chips.join("")}</div></li>`;
};

const agentLine = (agent) => link(agentUrl(agent), "line", `${agent.running ? '<i class="live"></i>' : ""}<span class="grow">${esc(agent.role)}
  <span class="small soft"><br>${agent.cloud ? "Claude cloud session" : esc(agent.model ?? "T3 Code thread")} · ${agent.running ? `running ${ago(agent.startedAt)}` : `started ${ago(agent.startedAt)} ago`}${agent.asking ? ' · <span class="alert">waiting for an answer</span>' : ""}</span></span>${agent.cloud ? ICONS.cloud : ICONS.chat}`);

const specPage = (spec) => {
  const by = (stage) => spec.tickets.filter((ticket) => ticket.stage === stage);
  const items = spec.status === "past" ? [] : needs(spec);
  const strip = Object.entries(STAGES).map(([stage, name]) => {
    const count = by(stage).length;
    return count ? `<a data-stage="${stage}" data-jump="${stage}" href="${hrefOf(spec)}"><b>${count}</b>${name}</a>` : `<span data-stage="${stage}"><b>0</b>${name}</span>`;
  }).join("");
  const columns = Object.entries(STAGES).filter(([stage]) => stage !== "landed" && by(stage).length).map(([stage, name]) =>
    `<section class="column" id="stage-${stage}" data-stage="${stage}"><h3>${name}<span class="soft">${by(stage).length}</span></h3><ul class="cards">${by(stage).map((ticket) => card(spec, ticket)).join("")}</ul></section>`).join("");
  const landed = by("landed").reverse();
  const fold = (id, title, body, open) => `<details class="fold" id="${id}" data-stage="landed"${($(id)?.dataset.of === spec.key ? $(id).open : open) ? " open" : ""} data-of="${spec.key}"><summary>${title}</summary>${body}</details>`;
  return `<div class="head">
      <h2>${esc(spec.title)}</h2>
      <p class="meta">${esc(spec.project)} ${esc(spec.label)} · ${esc(spec.branch)} · ${esc(spec.status === "past" ? spec.ended : spec.status === "stopped" ? "Stopped" : spec.phase || "Running")} · started ${ago(spec.startedAt)} ago</p>
      <div class="actions">${spec.coordinator ? link(threadUrl(spec.coordinator.threadId), "button main", `${ICONS.chat}Coordinator`, `Open ${spec.coordinator.title}`) : ""}
        ${spec.url ? link(spec.url, "button", `${ICONS.issue}Spec ${esc(spec.label)}`) : ""}${spec.pr ? link(spec.pr.url, "button", `${ICONS.pr}${esc(spec.pr.label)}`) : ""}</div></div>
    ${items.length ? `<section class="needs"><h3>Needs you</h3><ul>${items.join("")}</ul></section>` : ""}
    <div class="stages">${strip}</div><div class="board">${columns}</div>
    ${landed.length ? fold("stage-landed", `Landed (${landed.length})`, `<ul class="lines">${landed.map((ticket) => `<li><a class="line" href="${hrefOf(spec, ticket)}"><span class="soft">${esc(ticket.label)}</span><span class="grow">${esc(ticket.title)}</span>${ticket.cloud ? cloudMark : ""}</a></li>`).join("")}</ul>`, !columns) : ""}
    ${spec.agents.length ? fold("activity", `Activity (${spec.agents.length} agents)`, `<ul class="lines">${spec.agents.map((agent) => `<li>${agentLine(agent)}</li>`).join("")}</ul>`, false) : ""}`;
};

const ticketSheet = (spec, ticket) => `<div class="sheet" data-stage="${ticket.stage}">
  <div class="bar-top">${esc(ticket.label)}${ticket.cloud ? cloudMark : ""}<button class="close" data-close aria-label="Close">${ICONS.close}</button></div>
  <h2>${esc(ticket.title || ticket.label)}</h2>
  <p class="note">${STAGES[ticket.stage]}${ticket.note && ticket.note !== STAGES[ticket.stage] ? ` · ${esc(ticket.note)}` : ""}${ticket.since ? ` · ${ago(ticket.since)}` : ""}</p>
  ${ticket.stopped ? `<p class="alert">${esc(ticket.stopped)}</p>` : ""}${ticket.question ? `<p class="alert">${esc(ticket.question)}</p>` : ""}
  <p class="small soft">${[ticket.round ? `${ticket.round} review round${ticket.round === 1 ? "" : "s"}` : "", ticket.runs > 1 ? `attempt ${ticket.runs}` : "", ticket.failedChecks ? `checks failed ${ticket.failedChecks === 1 ? "once" : `${ticket.failedChecks} times`}` : "", checksText(ticket.pr) && `checks: ${checksText(ticket.pr)}`].filter(Boolean).join(" · ")}</p>
  <div class="actions">${link(ticket.url, "button", `${ICONS.issue}Ticket ${esc(ticket.label)}`)}${ticket.pr ? link(ticket.pr.url, "button", `${ICONS.pr}${esc(ticket.pr.label)}`) : ""}</div>
  <h3>Agents</h3>${ticket.agents.length ? `<ul class="lines">${ticket.agents.map((agent) => `<li>${agentLine(agent)}</li>`).join("")}</ul>` : '<p class="soft">No agent has started on this ticket.</p>'}</div>`;

// Writes only what changed, and puts the keyboard back where it was.
const put = (element, html) => {
  if (element.written === html) return;
  const at = element.contains(document.activeElement) ? [...element.querySelectorAll("a, button, summary")].indexOf(document.activeElement) : -1;
  element.innerHTML = element.written = html;
  if (at >= 0) element.querySelectorAll("a, button, summary")[at]?.focus({ preventScroll: true });
};

const render = () => {
  if (!app.data) return put($("main"), `<p class="empty">${app.error ? esc(app.error) : "Loading…"}</p>`);
  const at = route();
  const spec = chosen();
  document.body.classList.toggle("reading", Boolean(at.spec));
  document.title = spec ? `${spec.label} ${spec.title}` : "Workflow board";
  put($("specs"), specList(spec?.key));
  const offline = app.error ? `<p class="offline alert">${esc(app.error)}</p>` : "";
  put($("main"), `<a class="back" href="#/">${ICONS.back}Workflows</a>${offline}${spec ? specPage(spec) : `<p class="empty">${at.spec ? "Loading this run…" : "Pick a past run on the left, or start a workflow in T3 Code."}</p>`}`);
  const ticket = spec?.tickets.find((each) => each.id === at.ticket);
  const sheet = $("sheet");
  if (ticket) { put(sheet, ticketSheet(spec, ticket)); if (!sheet.open) { sheet.showModal(); sheet.focus(); } }
  else if (sheet.open) sheet.close();
};

const read = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`The board could not read T3 Code (${response.status}).`);
  return response.json();
};
let reading = false;
const refresh = async () => {
  if (reading || document.hidden) return;
  reading = true;
  try {
    app.data = await read("api/state");
    const { spec: key } = route();
    if (key && !app.data.specs.some((spec) => spec.key === key)) {
      const found = await read(`api/state?spec=${encodeURIComponent(key)}`);
      const spec = [...found.specs, ...found.past][0];
      if (spec) app.past.set(key, spec); else location.hash = "#/";
    }
    app.error = null;
  } catch (error) { app.error = error instanceof TypeError ? "The board is out of reach. Trying again…" : error.message; }
  reading = false;
  render();
};

let listScroll = 0;
let shown = route().spec;
addEventListener("hashchange", () => {
  const { spec } = route();
  if (spec !== shown) {
    if (!shown) listScroll = scrollY;
    if (app.data) render();
    scrollTo(0, spec ? 0 : listScroll);
    shown = spec;
    void refresh();
  } else if (app.data) render();
});
const closeSheet = () => { const spec = chosen(); if (spec) location.hash = hrefOf(spec); };
$("sheet").addEventListener("cancel", (event) => { event.preventDefault(); closeSheet(); });
document.addEventListener("click", (event) => {
  if (event.target === $("sheet") || event.target.closest("[data-close]")) return closeSheet();
  const opens = event.target.closest("[data-opens]")?.dataset.opens;
  if (opens) { opensIn = opens; stored("opens-in", opens); return render(); }
  const jump = event.target.closest("[data-jump]")?.dataset.jump;
  if (jump) {
    event.preventDefault();
    const to = $(`stage-${jump}`);
    if (to?.tagName === "DETAILS") to.open = true;
    to?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
});
document.addEventListener("visibilitychange", refresh);
wide.addEventListener("change", () => app.data && render());
setInterval(refresh, REFRESH_MS);
setInterval(() => { for (const time of document.querySelectorAll("time[data-since]")) time.textContent = age(time.dataset.since); }, 15_000);
render();
void refresh();
