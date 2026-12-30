import { esc, markdown } from "./markdown.js";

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
  file: icon('<path d="M6 3.500h8l4.500 4.500v12.500H6z"/><path d="M13.500 3.500V8.500h5"/>'),
  build: icon('<path d="M12 4v11m-4.500-4.500L12 15l4.500-4.500M5 19.500h14"/>'),
  close: icon('<path d="m6 6 12 12M18 6 6 18"/>'),
};

const app = { data: null, past: new Map(), error: null, drafts: new Map(), sent: new Set(), writing: new Set() };
const $ = (id) => document.getElementById(id);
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

const questionKey = (question) => (question.post ? `post ${question.post}` : `${question.run} ${question.wait}`);
const draftOf = (key) => { if (!app.drafts.has(key)) app.drafts.set(key, { choice: null, reason: "", error: "", busy: false }); return app.drafts.get(key); };
const answerForm = (question, tag, beside) => {
  const key = questionKey(question);
  const recommended = (choice) => choice.value === question.recommendation;
  const options = question.choices.map((choice, index) => `<label class="option"><input type="radio" name="${esc(key)}" value="${index}">
    <span><b>${esc(choice.value)}</b>${recommended(choice) ? ` <span class="tag">${tag}</span>` : ""}${choice.description ? `<br><span class="small soft">${esc(choice.requireReason ? "Write your answer below" : choice.description)}</span>` : ""}</span></label>`).join("");
  return `<form data-question="${esc(key)}"><fieldset><legend class="hidden">Options</legend>${options}</fieldset>
    <textarea rows="2" maxlength="4000" aria-label="Your own words" placeholder="Add a note, or answer in your own words"></textarea>
    <p class="alert" data-error role="alert"></p><div class="actions"><button class="button main" type="submit">Send answer</button>${beside}</div></form>`;
};
const whyLine = (question) => (question.why ? `<p class="small why">Why${question.recommendation ? ` “${esc(question.recommendation)}”` : ""}: ${esc(question.why)}</p>` : "");
const questionItem = (question, of, coordinator) => {
  if (app.sent.has(questionKey(question))) return `<li><b>${of}</b>Answer sent. The run picks it up in a moment.</li>`;
  const advice = question.recommendation && !question.choices.some((choice) => choice.value === question.recommendation) ? `<p><b>Recommendation:</b> ${esc(question.recommendation)}</p>` : "";
  return `<li class="question"><p class="ask">${of ? `<b>${of}</b>` : ""}${esc(question.text)}</p>${advice}${whyLine(question)}${question.choices.length ? answerForm(question, "Recommended", coordinator) : coordinator}</li>`;
};
// A posted question in the shape of a run's own.
const askedIn = (post) => ({
  post: post.key, text: post.title, recommendation: post.recommendation, why: post.why,
  choices: [...post.options.map((option) => ({ value: option.label, description: option.description, requireReason: false })), { value: "Something else", description: "", requireReason: true }].map((choice) => (choice.requireReason ? { ...choice, description: "Write your answer below" } : choice)),
});
const findQuestion = (key) => key.startsWith("post ") ? app.data.posts.filter((post) => post.kind === "question" && !post.answer).map(askedIn).find((question) => questionKey(question) === key) : app.data.specs.concat([...app.past.values()]).flatMap((spec) => [...spec.questions, ...spec.tickets.flatMap((ticket) => ticket.questions)]).find((question) => questionKey(question) === key);
const fillForms = () => {
  for (const form of document.querySelectorAll("form[data-reply]")) {
    const draft = draftOf(form.dataset.reply);
    const field = form.querySelector("textarea");
    if (field.value !== draft.reason) field.value = draft.reason;
    form.querySelector("[data-error]").textContent = draft.error;
    const button = form.querySelector("[type=submit]");
    button.disabled = draft.busy || !draft.reason.trim();
    button.textContent = draft.busy ? "Sending…" : "Send";
  }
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
// --- Writing to the orchestrator: on a message, or on the spec as a whole.

const replyForm = (key, open) => app.writing.has(key) ? `<form class="reply" data-reply="${esc(key)}"><textarea rows="3" maxlength="4000" aria-label="Your message" placeholder="Write to the orchestrator"></textarea>
  <p class="alert" data-error role="alert"></p><div class="actions"><button class="button main" type="submit">Send</button><button class="button" type="button" data-write="${esc(key)}">Cancel</button></div></form>`
  : open ? `<button class="button" type="button" data-write="${esc(key)}">${ICONS.chat}${open}</button>` : "";
const sendReply = async (key) => {
  const draft = draftOf(key);
  if (draft.busy || !draft.reason.trim()) return;
  Object.assign(draft, { busy: true, error: "" });
  fillForms();
  const spec = app.data.specs.concat([...app.past.values()]).find((each) => `spec ${each.key}` === key);
  try {
    const response = await postJson("api/reply", { ...(spec ? { project: spec.project.toLowerCase(), spec: spec.id } : { to: key.slice("message ".length) }), text: draft.reason });
    if (response.ok) { app.drafts.delete(key); app.writing.delete(key); await refresh(); } else draft.error = (await response.json().catch(() => ({}))).error ?? "It did not go through.";
  } catch { draft.error = "Choreo is out of reach. Nothing was sent."; }
  draft.busy = false;
  render();
};
const deliveryLine = (sent, again) => {
  if (sent.delivery === "sent") return `<p class="small soft">${past(sent.at)} · Sent to ${link(threadUrl(sent.thread), "link", "the orchestrator")}</p>`;
  if (sent.delivery === "sending" && Date.now() - Date.parse(sent.at) < 90_000) return '<p class="small soft">Sending to the orchestrator…</p>';
  return `<p class="alert">Not delivered${sent.problem ? `: ${esc(sent.problem)}` : ""}.</p><div class="actions"><button class="button" ${again}>Send again</button></div>`;
};
const replyNote = (reply) => `<div class="yours"><p class="words">${esc(reply.text)}</p>${deliveryLine(reply, `data-again-reply="${esc(reply.id)}"`)}</div>`;

const postJson = (path, body) => fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const sendAnswer = async (key) => {
  const question = findQuestion(key);
  const draft = draftOf(key);
  if (!question || draft.busy || draft.choice === null) return;
  Object.assign(draft, { busy: true, error: "" });
  fillForms();
  try {
    const to = question.post ? { post: question.post } : { run: question.run, wait: question.wait };
    const response = await postJson(question.post ? "api/answer-post" : "api/answer", { ...to, choice: draft.choice, reason: draft.reason });
    if (response.ok) { app.drafts.delete(key); if (question.post) await refresh(); else app.sent.add(key); } else draft.error = (await response.json().catch(() => ({}))).error ?? "The answer did not go through.";
  } catch { draft.error = "Choreo is out of reach. Your answer was not sent."; }
  draft.busy = false;
  render();
  fillForms();
};

// --- Posts --------------------------------------------------------------------------------------

const inPlaceKinds = { image: true, video: true };
const artifactsOf = (post) => {
  const inPlace = post.artifacts.filter((each) => inPlaceKinds[each.shown]);
  const files = post.artifacts.filter((each) => !inPlaceKinds[each.shown]);
  const src = (each) => `media/${esc(each.id)}`;
  const figure = (each) => `<figure>${each.shown === "video" ? `<video src="${src(each)}" controls playsinline preload="metadata"></video>`
    : `<a href="${src(each)}" target="_blank" rel="noopener"><img src="${src(each)}" alt="${esc(each.caption || each.name)}" loading="lazy"></a>`}${each.caption ? `<figcaption>${esc(each.caption)}</figcaption>` : ""}</figure>`;
  const line = (each) => `<li><a class="line" href="${src(each)}" ${each.shown === "download" ? "download" : 'target="_blank" rel="noopener"'}>${each.shown === "download" ? ICONS.build : ICONS.file}<span class="grow">${esc(each.caption || each.name)}${each.caption ? `<br><span class="small soft">${esc(each.name)}</span>` : ""}</span></a></li>`;
  return `${inPlace.length ? `<div class="gallery">${inPlace.map(figure).join("")}</div>` : ""}${files.length ? `<ul class="lines files">${files.map(line).join("")}</ul>` : ""}`;
};
const ticketLinkOf = (post) => post.ticket ? { label: (post.project === "ecos" ? "" : "#") + post.ticket, href: `#/${encodeURIComponent(`${post.project}-${post.spec}`)}/${encodeURIComponent(post.ticket)}` } : null;
const postMeta = (post) => { const at = ticketLinkOf(post); return [past(post.postedAt), at && (post.spec ? `<a class="link" href="${at.href}">${esc(at.label)}</a>` : esc(at.label)), esc(post.from)].filter(Boolean).join(" · "); };
const postLinks = (post, main) => post.links.length ? `<div class="actions">${post.links.map((each) => (each.url ? link(each.url, main ? "button main" : "button", `${main ? ICONS.build : ""}${esc(each.label)}`) : `<span class="button dead">${esc(each.label)}</span>`)).join("")}</div>` : "";
const proseOf = (post) => (post.text ? `<div class="prose">${markdown(post.text, { links: !post.replaced })}</div>` : "");
const messageCard = (post) => `<article class="post${post.replaced ? " replaced" : ""}"><p class="small soft">${postMeta(post)}${post.replaced ? " · Replaced by a newer build" : ""}</p><h3>${esc(post.title)}</h3>${postLinks(post, post.replaces !== null && !post.replaced)}${proseOf(post)}${artifactsOf(post)}
  ${app.data.replies.filter((reply) => reply.to === post.key).reverse().map(replyNote).join("")}<div class="answering">${replyForm(`message ${post.key}`, "Reply")}</div></article>`;

// --- Posted questions. The work goes on with the default, unless a run waits for the answer.

const undelivered = (post) => post.answer?.by === "page" && post.answer.delivery !== "sent";
const questionCard = (post) => `<article class="post question"><p class="small soft">${postMeta(post)}</p><h3>${esc(post.title)}</h3>
  ${post.answer ? `<p class="chosen">You chose <b>${esc(post.answer.choice)}</b>${post.answer.reason ? `: ${esc(post.answer.reason)}` : ""}${post.answer.choice === post.recommendation ? "" : ` <span class="soft">(the default was ${esc(post.recommendation)})</span>`}</p>${post.answer.by === "chat" ? '<p class="small soft">Answered in chat</p>' : deliveryLine(post.answer, `data-again="${esc(post.key)}"`)}` : post.over ? '<p class="small soft">No longer waiting for an answer</p>' : `${whyLine(post)}${answerForm(askedIn(post), post.waits ? "Recommended" : "Default · work goes on with this", "")}`}</article>`;

const postsOf = (spec) => app.data.posts.filter((post) => post.spec !== null && `${post.project}-${post.spec}` === spec.key);
const openQuestionsIn = (posts) => posts.filter((post) => post.kind === "question" && !post.over && (!post.answer || undelivered(post)));
const blockingIn = (posts) => openQuestionsIn(posts).filter((post) => post.waits);
const TOGETHER_MS = 10 * 60_000;
// What an agent posted to go with a question of its own.
const besideOf = (question, posts) => posts.filter((post) => post.kind === "message" && post.run && post.from && post.run === question.run && post.from === question.from
  && Math.abs(Date.parse(post.postedAt) - Date.parse(question.postedAt)) < TOGETHER_MS);
const shownBeside = (posts) => new Set(openQuestionsIn(posts).flatMap((question) => besideOf(question, posts)));
const newestBuild = (posts) => posts.find((post) => post.replaces !== null && !post.replaced);
const MESSAGES_SHOWN = 6;
const questionsWithMessages = (open, posts) => {
  const shown = new Set([newestBuild(posts)]);
  return open.map((question) => {
    const beside = besideOf(question, posts).filter((post) => !shown.has(post));
    for (const post of beside) shown.add(post);
    return `<div class="together">${beside.map(messageCard).join("")}${questionCard(question)}</div>`;
  }).join("");
};
// On a spec, the questions a run waits for are under "Needs you" instead.
const questionsPart = (posts, key, blocking = false) => {
  const all = openQuestionsIn(posts);
  const open = all.filter((post) => blocking || !post.waits);
  const answered = posts.filter((post) => post.kind === "question" && !all.includes(post));
  if (!open.length && !answered.length) return "";
  return `<section class="feed">${open.length ? `<h3>Questions</h3>${questionsWithMessages(open, posts)}` : ""}${answered.length ? fold(`answered-${key}`, key, `Answered questions (${answered.length})`, answered.map(questionCard).join("")) : ""}</section>`;
};
// Its links are at hand; what is new waits behind a tap, so that the tickets stay near the top.
const buildPart = (posts, key) => {
  const post = newestBuild(posts);
  if (!post) return "";
  const more = proseOf(post) + artifactsOf(post);
  return `<section class="feed"><h3>Try this build</h3><article class="post"><p class="small soft">${postMeta(post)}</p><h3>${esc(post.title)}</h3>${postLinks(post, true)}${more ? fold(`build-${key}`, `${key} ${post.key}`, "About this build", more) : ""}</article></section>`;
};
const messagesPart = (posts, key, written = []) => {
  const build = newestBuild(posts);
  const beside = shownBeside(posts);
  const messages = posts.filter((post) => post.kind === "message" && post !== build && !beside.has(post)).map((post) => ({ at: post.postedAt, html: () => messageCard(post) }));
  const yours = written.map((reply) => ({ at: reply.at, html: () => `<article class="post"><p class="small soft">You wrote</p>${replyNote(reply)}</article>` }));
  const all = [...messages, ...yours].sort((a, b) => (a.at < b.at ? 1 : -1)).map((each) => each.html());
  return all.length ? `<section class="feed"><h3>Messages</h3>${all.slice(0, MESSAGES_SHOWN).join("")}${all.length > MESSAGES_SHOWN ? fold(`messages-${key}`, key, `Older messages (${all.length - MESSAGES_SHOWN})`, all.slice(MESSAGES_SHOWN).join("")) : ""}</section>` : "";
};
const ATTACHMENTS_SHOWN = 4;
const attachmentCard = (post) => `<article class="post"><p class="small soft">${postMeta(post)}</p>${post.title ? `<h3>${esc(post.title)}</h3>` : ""}${artifactsOf(post)}</article>`;
const attachmentsPart = (posts, key) => {
  const all = posts.filter((post) => post.kind === "attachment").map(attachmentCard);
  return all.length ? `<section class="feed"><h3>Artifacts</h3>${all.slice(0, ATTACHMENTS_SHOWN).join("")}${all.length > ATTACHMENTS_SHOWN ? fold(`artifacts-${key}`, key, `Older artifacts (${all.length - ATTACHMENTS_SHOWN})`, all.slice(ATTACHMENTS_SHOWN).join("")) : ""}</section>` : "";
};
// A fold keeps the state you left it in when the page is written again.
const fold = (id, of, title, body, open = false, stage = "") => `<details class="fold" id="${esc(id)}"${stage ? ` data-stage="${stage}"` : ""}${($(id)?.dataset.of === of ? $(id).open : open) ? " open" : ""} data-of="${esc(of)}"><summary>${title}</summary>${body}</details>`;
const feedPage = () => `<div class="head"><h2>Messages and builds</h2></div>${[...new Set(app.data.posts.map((post) => post.project))].map((project) => {
  const posts = app.data.posts.filter((post) => post.project === project);
  return `<section><h2 class="project">${project === "ecos" ? "Ecos" : "Notebook"}</h2>${questionsPart(posts, `all-${project}`, true)}${buildPart(posts, `all-${project}`)}${messagesPart(posts, `all-${project}`)}${attachmentsPart(posts, `all-${project}`)}</section>`;
}).join("") || '<p class="empty">No agent has posted anything yet.</p>'}`;

const needs = (spec) => {
  const items = [];
  const coordinator = spec.coordinator ? link(threadUrl(spec.coordinator.threadId), "link", "Open orchestrator") : "";
  const say = (text, links) => items.push(`<li>${text} ${links}</li>`);
  const posts = postsOf(spec);
  for (const post of blockingIn(posts)) items.push(`<li class="posted">${besideOf(post, posts).map(messageCard).join("")}${questionCard(post)}</li>`);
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
  const asked = openQuestionsIn(postsOf(spec)).filter((post) => !post.waits).length;
  const state = spec.status === "past" ? spec.ended : spec.status === "stopped" ? "Stopped" : spec.phase || "Running";
  const inner = `<span class="top"><i class="dot ${spec.status}"></i>${esc(spec.label)} · ${esc(state)}${waiting ? ` · <span class="alert">${waiting} need${waiting === 1 ? "s" : ""} you</span>` : ""}</span>
    <strong>${esc(spec.title)}</strong>${progress(spec)}${spec.tickets.length ? `<span class="small soft">${landed} of ${spec.tickets.length} tickets landed${asked ? ` · ${asked} question${asked === 1 ? "" : "s"}` : ""}</span>` : ""}`;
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
  const newest = app.data.posts.filter((post) => post.replaces !== null && !post.replaced);
  const asked = openQuestionsIn(app.data.posts).length;
  const posted = app.data.posts.length ? `<h2 class="group">Messages and builds</h2><a class="spec" href="#/feed"${current === "feed" ? ' aria-current="page"' : ""}>
    ${newest.slice(0, 3).map((post) => `<span class="top">${post.project === "ecos" ? "Ecos" : "Notebook"} build · ${past(post.postedAt)}</span><strong>${esc(post.title)}</strong>`).join("") || ((post) => `<span class="top">Newest ${post.kind === "attachment" ? "artifact" : post.kind} · ${past(post.postedAt)}</span><strong>${esc(post.title || post.artifacts[0]?.name)}</strong>`)(app.data.posts[0])}${asked ? `<span class="small soft">${asked} question${asked === 1 ? "" : "s"} for you</span>` : ""}</a>` : "";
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
  const asks = ticket.asks && !ticket.questions.length;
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
    <p class="note">${[ticket.stopped ? `<span class="alert">${esc(ticket.note)}</span>` : ticket.note === STAGES[ticket.stage] ? "" : esc(ticket.note), checks,
    ticket.failedChecks && `<span class="soft">checks failed ${ticket.failedChecks === 1 ? "once" : `${ticket.failedChecks} times`}</span>`, asks && '<span class="soft">waits for an answer</span>'].filter(Boolean).join(" · ")}</p>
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
      <div class="actions">${spec.coordinator ? link(threadUrl(spec.coordinator.threadId), "button main", `${ICONS.chat}Orchestrator`, `Open ${spec.coordinator.title}`) : ""}
        ${spec.url ? link(spec.url, "button", `${ICONS.issue}Spec ${esc(spec.label)}`) : ""}${spec.pr ? link(spec.pr.url, "button", `${ICONS.pr}${esc(spec.pr.label)}`) : ""}${spec.coordinator && !app.writing.has(`spec ${spec.key}`) ? replyForm(`spec ${spec.key}`, "Write") : ""}</div>${replyForm(`spec ${spec.key}`, "")}</div>
    ${items.length ? `<section class="needs"><h3>Needs you</h3><ul>${items.join("")}</ul></section>` : ""}
    ${questionsPart(postsOf(spec), spec.key)}${buildPart(postsOf(spec), spec.key)}
    <div class="stages">${strip}</div><div class="board">${columns}</div>
    ${messagesPart(postsOf(spec), spec.key, app.data.replies.filter((reply) => reply.to === null && `${reply.project}-${reply.spec}` === spec.key))}${attachmentsPart(postsOf(spec), spec.key)}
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
  ${((posts) => (posts.length ? `<h3>Messages</h3>${posts.map((post) => (post.kind === "question" ? questionCard(post) : messageCard(post))).join("")}` : ""))(postsOf(spec).filter((post) => post.ticket === ticket.id && post.kind !== "attachment"))}${((posts) => (posts.length ? `<h3>Artifacts</h3>${posts.map(attachmentCard).join("")}` : ""))(postsOf(spec).filter((post) => post.ticket === ticket.id && post.kind === "attachment"))}</div>`;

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
let reading = null;
const refresh = async () => {
  if (document.hidden) return;
  if (reading) await reading; // One that began earlier can miss what just changed.
  return (reading ??= readAll().finally(() => { reading = null; }));
};
const readAll = async () => {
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
  const again = event.target.closest("[data-again]");
  const write = event.target.closest("[data-write]")?.dataset.write;
  if (write) {
    if (!app.writing.delete(write)) app.writing.add(write);
    render();
    return void [...document.querySelectorAll("form[data-reply]")].find((form) => form.dataset.reply === write && form.offsetParent)?.querySelector("textarea").focus();
  }
  const resend = event.target.closest("[data-again-reply]");
  if (resend) { resend.disabled = true; resend.textContent = "Sending…"; return void postJson("api/reply", { again: resend.dataset.againReply }).catch(() => {}).then(refresh); }
  if (again) { again.disabled = true; again.textContent = "Sending…"; return void postJson("api/answer-post", { post: again.dataset.again, again: true }).catch(() => {}).then(refresh); }
  const jump = event.target.closest("[data-jump]")?.dataset.jump;
  if (jump) {
    event.preventDefault();
    const to = $(jump);
    if (to?.tagName === "DETAILS") to.open = true;
    to?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
});
document.addEventListener("input", (event) => {
  const reply = event.target.closest("form[data-reply]");
  if (reply) { Object.assign(draftOf(reply.dataset.reply), { reason: event.target.value, error: "" }); return fillForms(); }
  const form = event.target.closest("form[data-question]");
  if (!form) return;
  const question = findQuestion(form.dataset.question);
  const draft = draftOf(form.dataset.question);
  draft.error = "";
  if (event.target.type === "radio") draft.choice = question.choices[Number(event.target.value)].value;
  else { draft.reason = event.target.value; draft.choice ??= question.choices.find((choice) => choice.requireReason)?.value ?? null; }
  fillForms();
});
document.addEventListener("submit", (event) => { event.preventDefault(); const { question, reply } = event.target.dataset; void (reply ? sendReply(reply) : sendAnswer(question)); });
// Late enough that a tap on a button still finds the button it began on.
document.addEventListener("focusout", (event) => { if (event.target.tagName === "TEXTAREA") setTimeout(render, 400); });
document.addEventListener("visibilitychange", refresh);
wide.addEventListener("change", () => app.data && render());
setInterval(refresh, REFRESH_MS);
setInterval(() => { for (const time of document.querySelectorAll("time[data-since]")) time.textContent = "past" in time.dataset ? sinceText(time.dataset.since) : age(time.dataset.since); }, 15_000);
render();
void refresh();
