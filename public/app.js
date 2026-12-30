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
  build: icon('<path d="M12 4v11m-4.500-4.500L12 15l4.500-4.500M5 19.500h14"/>'),
  close: icon('<path d="m6 6 12 12M18 6 6 18"/>'),
};

const app = { data: null, past: new Map(), error: null, drafts: new Map(), sent: new Set() };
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
const sinceText = (time) => (age(time) === "now" ? "just now" : `${age(time)} ago`);
const past = (since) => `<time data-since="${esc(since)}" data-past>${sinceText(since)}</time>`;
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

// --- Questions: what you pick and write is kept apart from the page, so a refresh never loses it.

const questionKey = (question) => `${question.run} ${question.wait}`;
const draftOf = (key) => { if (!app.drafts.has(key)) app.drafts.set(key, { choice: null, reason: "", error: "", busy: false }); return app.drafts.get(key); };
const questionItem = (question, of, coordinator) => {
  const key = questionKey(question);
  if (app.sent.has(key)) return `<li><b>${of}</b>Answer sent. The run picks it up in a moment.</li>`;
  const recommended = (choice) => choice.value === question.recommendation;
  const options = question.choices.map((choice, index) => `<label class="option"><input type="radio" name="${esc(key)}" value="${index}">
    <span><b>${esc(choice.value)}</b>${recommended(choice) ? ' <span class="tag">Recommended</span>' : ""}${choice.description ? `<br><span class="small soft">${esc(choice.requireReason ? "Write your answer below" : choice.description)}</span>` : ""}</span></label>`).join("");
  const advice = question.recommendation && !question.choices.some(recommended) ? `<p><b>Recommendation:</b> ${esc(question.recommendation)}</p>` : "";
  const form = question.choices.length ? `<fieldset><legend class="hidden">Options</legend>${options}</fieldset>
    <textarea rows="2" maxlength="4000" aria-label="Your own words" placeholder="Add a note, or answer in your own words"></textarea>
    <p class="alert" data-error role="alert"></p><div class="actions"><button class="button main" type="submit">Send answer</button>${coordinator}</div>` : coordinator;
  return `<li class="question"><p class="ask">${of ? `<b>${of}</b>` : ""}${esc(question.text)}</p>${advice}${question.why ? `<p class="small why">Why${question.recommendation ? ` “${esc(question.recommendation)}”` : ""}: ${esc(question.why)}</p>` : ""}
    <form data-question="${esc(key)}">${form}</form></li>`;
};
const findQuestion = (key) => app.data.specs.concat([...app.past.values()]).flatMap((spec) => [...spec.questions, ...spec.tickets.flatMap((ticket) => ticket.questions)]).find((question) => questionKey(question) === key);
const fillForms = () => {
  for (const form of document.querySelectorAll("form[data-question]")) {
    const draft = draftOf(form.dataset.question);
    const question = findQuestion(form.dataset.question);
    if (!question?.choices.length) continue;
    form.querySelectorAll("input").forEach((input, index) => { input.checked = question.choices[index].value === draft.choice; });
    const field = form.querySelector("textarea");
    if (field.value !== draft.reason) field.value = draft.reason;
    form.querySelector("[data-error]").textContent = draft.error;
    const button = form.querySelector("button");
    button.disabled = draft.busy || draft.choice === null || (question.choices.find((each) => each.value === draft.choice)?.requireReason && !draft.reason.trim());
    button.textContent = draft.busy ? "Sending…" : "Send answer";
  }
};
const sendAnswer = async (key) => {
  const question = findQuestion(key);
  const draft = draftOf(key);
  if (!question || draft.busy || draft.choice === null) return;
  Object.assign(draft, { busy: true, error: "" });
  fillForms();
  try {
    const response = await fetch("api/answer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ run: question.run, wait: question.wait, choice: draft.choice, reason: draft.reason }) });
    if (response.ok) { app.sent.add(key); app.drafts.delete(key); } else draft.error = (await response.json().catch(() => ({}))).error ?? "The answer did not go through.";
  } catch { draft.error = "Choreo is out of reach. Your answer was not sent."; }
  draft.busy = false;
  render();
  fillForms();
};

// --- Posts --------------------------------------------------------------------------------------

const media = (picture, ticket) => {
  const caption = picture.caption || ticket ? `<figcaption>${picture.caption ? esc(picture.caption) : ""}${ticket ? ` <a class="link" href="${ticket.href}">${esc(ticket.label)}</a>` : ""}</figcaption>` : "";
  const src = `media/${esc(picture.id)}`;
  return `<figure>${picture.type.startsWith("video/") ? `<video src="${src}" controls playsinline preload="metadata"></video>` : `<a href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="${esc(picture.caption || "Screenshot")}" loading="lazy"></a>`}${caption}</figure>`;
};
const gallery = (posts, ticketLink) => {
  const all = posts.flatMap((post) => post.pictures.map((picture) => media(picture, ticketLink?.(post))));
  return all.length ? `<div class="gallery">${all.join("")}</div>` : "";
};
const ticketLinkOf = (post) => post.ticket ? { label: (post.project === "ecos" ? "" : "#") + post.ticket, href: `#/${encodeURIComponent(`${post.project}-${post.spec}`)}/${encodeURIComponent(post.ticket)}` } : null;
const postBody = (post) => `${post.whatsNew ? `${post.kind === "note" ? "" : "<h4>What’s new</h4>"}<p class="prose">${esc(post.whatsNew)}</p>` : ""}${post.whatToTry.length ? `<h4>What to try</h4><ul class="try">${post.whatToTry.map((each) => `<li>${esc(each)}</li>`).join("")}</ul>` : ""}`;
const postLinks = (post, main) => post.links.length ? `<div class="actions">${post.links.map((each) => link(each.url, main ? "button main" : "button", `${main ? ICONS.build : ""}${esc(each.label)}`)).join("")}</div>` : "";
const buildCard = (post) => `<article class="post${post.replaced ? " replaced" : ""}"><p class="small soft">${past(post.postedAt)}${post.replaced ? " · Replaced by a newer build" : ""}</p><h3>${esc(post.title)}</h3>${postLinks(post, true)}${postBody(post)}</article>`;
const noteCard = (post) => { const at = ticketLinkOf(post); return `<article class="post"><p class="small soft">${past(post.postedAt)}${at && post.spec ? ` · <a class="link" href="${at.href}">${esc(at.label)}</a>` : ""}</p><h3>${esc(post.title)}</h3>${postLinks(post, false)}${postBody(post)}</article>`; };
const postsOf = (spec) => app.data.posts.filter((post) => post.spec !== null && `${post.project}-${post.spec}` === spec.key);
const PICTURES_SHOWN = 8;
const feedParts = (posts, key) => {
  const [build, ...older] = posts.filter((post) => post.kind === "build");
  const notes = posts.filter((post) => post.kind === "note");
  const shots = posts.flatMap((post) => post.pictures.map((picture) => ({ ...post, pictures: [picture] })));
  const link = (post) => (post.spec ? ticketLinkOf(post) : null);
  return `${build ? `<section class="feed" id="build-${esc(key)}"><h3>Try this build</h3>${buildCard(build)}${older.length ? fold(`builds-${key}`, key, `Older builds (${older.length})`, older.map(buildCard).join("")) : ""}</section>` : ""}
    ${notes.length ? `<section class="feed"><h3>Updates</h3>${notes.slice(0, 3).map(noteCard).join("")}${notes.length > 3 ? fold(`notes-${key}`, key, `Older updates (${notes.length - 3})`, notes.slice(3).map(noteCard).join("")) : ""}</section>` : ""}
    ${shots.length ? `<section class="feed"><h3>Screenshots</h3>${gallery(shots.slice(0, PICTURES_SHOWN), link)}${shots.length > PICTURES_SHOWN ? fold(`shots-${key}`, key, `More screenshots (${shots.length - PICTURES_SHOWN})`, gallery(shots.slice(PICTURES_SHOWN), link)) : ""}</section>` : ""}`;
};
// A fold keeps the state you left it in when the page is written again.
const fold = (id, of, title, body, open = false, stage = "") => `<details class="fold" id="${esc(id)}"${stage ? ` data-stage="${stage}"` : ""}${($(id)?.dataset.of === of ? $(id).open : open) ? " open" : ""} data-of="${esc(of)}"><summary>${title}</summary>${body}</details>`;
const feedPage = () => `<div class="head"><h2>Builds and screenshots</h2></div>${[...new Set(app.data.posts.map((post) => post.project))].map((project) =>
  `<section><h2 class="project">${project === "ecos" ? "Ecos" : "Notebook"}</h2>${feedParts(app.data.posts.filter((post) => post.project === project), `all-${project}`)}</section>`).join("") || '<p class="empty">No agent has posted a build or a screenshot yet.</p>'}`;

const needs = (spec) => {
  const items = [];
  const coordinator = spec.coordinator ? link(threadUrl(spec.coordinator.threadId), "link", "Open coordinator") : "";
  const say = (text, links) => items.push(`<li>${text} ${links}</li>`);
  for (const question of spec.questions) items.push(questionItem(question, "", coordinator));
  if (spec.paused) say(`<b>Paused:</b> ${esc(spec.paused)}`, coordinator);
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
    for (const question of ticket.questions) items.push(questionItem(question, of, coordinator));
    if (ticket.paused) say(`<b>${of}is paused:</b> ${esc(ticket.paused)}`, coordinator);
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
  const newest = app.data.posts.filter((post) => post.kind === "build" && !post.replaced);
  const posted = app.data.posts.length ? `<h2 class="group">Builds and screenshots</h2><a class="spec" href="#/feed"${current === "feed" ? ' aria-current="page"' : ""}>
    ${newest.map((post) => `<span class="top">Newest ${post.project === "ecos" ? "Ecos" : "Notebook"} build · ${past(post.postedAt)}</span><strong>${esc(post.title)}</strong>`).join("") || "<strong>Screenshots and updates</strong>"}</a>` : "";
  return `<h1>Choreo</h1>${live || '<p class="empty">No workflow is running in T3 Code.</p>'}${posted}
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
  const alarm = ticket.stopped || ticket.questions.length || ticket.paused || running.some((agent) => agent.asking || quietFor(agent));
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
  <span class="small soft"><br>${agent.cloud ? "Claude cloud session" : esc(agent.model ?? "T3 Code thread")} · ${agent.running ? `running ${ago(agent.startedAt)}` : `started ${past(agent.startedAt)}`}${agent.asking ? ' · <span class="alert">waiting for an answer</span>' : ""}</span></span>${agent.cloud ? ICONS.cloud : ICONS.chat}`);

const specPage = (spec) => {
  const by = (stage) => spec.tickets.filter((ticket) => ticket.stage === stage);
  const items = spec.status === "past" ? [] : needs(spec);
  const strip = Object.entries(STAGES).map(([stage, name]) => {
    const count = by(stage).length;
    return count ? `<a data-stage="${stage}" data-jump="stage-${stage}" href="${hrefOf(spec)}"><b>${count}</b>${name}</a>` : `<span data-stage="${stage}"><b>0</b>${name}</span>`;
  }).join("");
  const columns = Object.entries(STAGES).filter(([stage]) => stage !== "landed" && by(stage).length).map(([stage, name]) =>
    `<section class="column" id="stage-${stage}" data-stage="${stage}"><h3>${name}<span class="soft">${by(stage).length}</span></h3><ul class="cards">${by(stage).map((ticket) => card(spec, ticket)).join("")}</ul></section>`).join("");
  const landed = by("landed").reverse();
  return `<div class="head">
      <h2>${esc(spec.title)}</h2>
      <p class="meta">${esc(spec.project)} ${esc(spec.label)} · ${esc(spec.branch)} · ${esc(spec.status === "past" ? spec.ended : spec.status === "stopped" ? "Stopped" : spec.phase || "Running")} · started ${past(spec.startedAt)}</p>
      <div class="actions">${spec.coordinator ? link(threadUrl(spec.coordinator.threadId), "button main", `${ICONS.chat}Coordinator`, `Open ${spec.coordinator.title}`) : ""}
        ${spec.url ? link(spec.url, "button", `${ICONS.issue}Spec ${esc(spec.label)}`) : ""}${spec.pr ? link(spec.pr.url, "button", `${ICONS.pr}${esc(spec.pr.label)}`) : ""}${postsOf(spec).some((post) => post.kind === "build" && !post.replaced) ? `<a class="button" href="${hrefOf(spec)}" data-jump="build-${spec.key}">${ICONS.build}Try the new build</a>` : ""}</div></div>
    ${items.length ? `<section class="needs"><h3>Needs you</h3><ul>${items.join("")}</ul></section>` : ""}
    <div class="stages">${strip}</div><div class="board">${columns}</div>
    ${feedParts(postsOf(spec), spec.key)}
    ${landed.length ? fold("stage-landed", spec.key, `Landed (${landed.length})`, `<ul class="lines">${landed.map((ticket) => `<li><a class="line" href="${hrefOf(spec, ticket)}"><span class="soft">${esc(ticket.label)}</span><span class="grow">${esc(ticket.title)}</span>${ticket.cloud ? cloudMark : ""}</a></li>`).join("")}</ul>`, !columns, "landed") : ""}
    ${spec.agents.length ? fold("activity", spec.key, `Activity (${spec.agents.length} agents)`, `<ul class="lines">${spec.agents.map((agent) => `<li>${agentLine(agent)}</li>`).join("")}</ul>`) : ""}`;
};

const ticketSheet = (spec, ticket) => `<div class="sheet" data-stage="${ticket.stage}">
  <div class="bar-top">${esc(ticket.label)}${ticket.cloud ? cloudMark : ""}<button class="close" data-close aria-label="Close">${ICONS.close}</button></div>
  <h2>${esc(ticket.title || ticket.label)}</h2>
  <p class="note">${STAGES[ticket.stage]}${ticket.note && ticket.note !== STAGES[ticket.stage] ? ` · ${esc(ticket.note)}` : ""}${ticket.since ? ` · ${ago(ticket.since)}` : ""}</p>
  ${ticket.stopped ? `<p class="alert">${esc(ticket.stopped)}</p>` : ""}${ticket.paused ? `<p class="alert">Paused: ${esc(ticket.paused)}</p>` : ""}${ticket.questions.map((question) => `<p class="alert">Asks: ${esc(question.text)}</p>`).join("")}
  <p class="small soft">${[ticket.round ? `${ticket.round} review round${ticket.round === 1 ? "" : "s"}` : "", ticket.runs > 1 ? `attempt ${ticket.runs}` : "", ticket.failedChecks ? `checks failed ${ticket.failedChecks === 1 ? "once" : `${ticket.failedChecks} times`}` : "", checksText(ticket.pr) && `checks: ${checksText(ticket.pr)}`].filter(Boolean).join(" · ")}</p>
  <div class="actions">${link(ticket.url, "button", `${ICONS.issue}Ticket ${esc(ticket.label)}`)}${ticket.pr ? link(ticket.pr.url, "button", `${ICONS.pr}${esc(ticket.pr.label)}`) : ""}</div>
  <h3>Agents</h3>${ticket.agents.length ? `<ul class="lines">${ticket.agents.map((agent) => `<li>${agentLine(agent)}</li>`).join("")}</ul>` : '<p class="soft">No agent has started on this ticket.</p>'}
  ${((posts) => `${posts.filter((post) => post.kind !== "pictures").length ? `<h3>Updates</h3>${posts.filter((post) => post.kind !== "pictures").map((post) => (post.kind === "build" ? buildCard(post) : noteCard(post))).join("")}` : ""}${gallery(posts) ? `<h3>Screenshots</h3>${gallery(posts)}` : ""}`)(postsOf(spec).filter((post) => post.ticket === ticket.id))}</div>`;

// Writes only what changed, and puts the keyboard back where it was.
const put = (element, html) => {
  if (element.written === html) return;
  if (document.activeElement?.tagName === "TEXTAREA" && element.contains(document.activeElement)) return; // Drawn once you stop typing.
  const at = element.contains(document.activeElement) ? [...element.querySelectorAll("a, button, summary")].indexOf(document.activeElement) : -1;
  element.innerHTML = element.written = html;
  if (at >= 0) element.querySelectorAll("a, button, summary")[at]?.focus({ preventScroll: true });
};

const render = () => {
  if (!app.data) return put($("main"), `<p class="empty">${app.error ? esc(app.error) : "Loading…"}</p>`);
  const at = route();
  const feed = at.spec === "feed";
  const spec = feed ? undefined : chosen();
  document.body.classList.toggle("reading", Boolean(at.spec));
  document.title = spec ? `${spec.label} ${spec.title}` : "Choreo";
  put($("specs"), specList(feed ? "feed" : spec?.key));
  const offline = app.error ? `<p class="offline alert">${esc(app.error)}</p>` : "";
  put($("main"), `<a class="back" href="#/">${ICONS.back}Choreo</a>${offline}${feed ? feedPage() : spec ? specPage(spec) : `<p class="empty">${at.spec ? "Loading this run…" : "Pick a past run on the left, or start a workflow in T3 Code."}</p>`}`);
  const ticket = spec?.tickets.find((each) => each.id === at.ticket);
  const sheet = $("sheet");
  if (ticket) { put(sheet, ticketSheet(spec, ticket)); if (!sheet.open) { sheet.showModal(); sheet.focus(); } }
  else if (sheet.open) sheet.close();
  fillForms();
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
    if (key && key !== "feed" && !app.data.specs.some((spec) => spec.key === key)) {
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
    const to = $(jump);
    if (to?.tagName === "DETAILS") to.open = true;
    to?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
});
document.addEventListener("input", (event) => {
  const form = event.target.closest("form[data-question]");
  if (!form) return;
  const question = findQuestion(form.dataset.question);
  const draft = draftOf(form.dataset.question);
  draft.error = "";
  if (event.target.type === "radio") draft.choice = question.choices[Number(event.target.value)].value;
  else { draft.reason = event.target.value; draft.choice ??= question.choices.find((choice) => choice.requireReason)?.value ?? null; }
  fillForms();
});
document.addEventListener("submit", (event) => { event.preventDefault(); void sendAnswer(event.target.dataset.question); });
// Late enough that a tap on a button still finds the button it began on.
document.addEventListener("focusout", (event) => { if (event.target.tagName === "TEXTAREA") setTimeout(render, 400); });
document.addEventListener("visibilitychange", refresh);
wide.addEventListener("change", () => app.data && render());
setInterval(refresh, REFRESH_MS);
setInterval(() => { for (const time of document.querySelectorAll("time[data-since]")) time.textContent = "past" in time.dataset ? sinceText(time.dataset.since) : age(time.dataset.since); }, 15_000);
render();
void refresh();
