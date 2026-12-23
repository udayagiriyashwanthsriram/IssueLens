const $ = (id) => document.getElementById(id);
const state = { issues: [], debounce: null, classifierDraft: null, currentIssueId: null, currentPage: "overview" };

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}
function toast(message) {
  const node = $("toast");
  node.textContent = message;
  node.classList.add("show");
  window.setTimeout(() => node.classList.remove("show"), 2800);
}
function statusClass(value) { return String(value || "").toLowerCase().replaceAll(" ", "-"); }
function priorityClass(value) { return `priority-${String(value || "").toLowerCase()}`; }
function formatDate(value, withTime = false) {
  if (!value) return "Recently";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return date.toLocaleString(undefined, withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
}
function statusOptions(current) {
  return ["Open", "In Progress", "Blocked", "Resolved"].map((status) => `<option value="${status}" ${status === current ? "selected" : ""}>${status}</option>`).join("");
}

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json", ...(options.headers || {}) }, ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || `Request failed (${response.status})`);
  return body;
}

function navigateTo(page, issueId = null) {
  if (page === "detail" && !issueId) return;
  state.currentPage = page;
  if (issueId) state.currentIssueId = String(issueId);
  document.querySelectorAll(".view-page").forEach((view) => {
    const active = view.dataset.page === page;
    view.hidden = !active;
    view.classList.toggle("active", active);
  });
  const activeNavPage = page === "detail" ? "issues" : page;
  document.querySelectorAll(".nav-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.route === activeNavPage);
  });
  const labels = {
    overview: "OVERVIEW", issues: "ISSUE REGISTER", classifier: "INTAKE CLASSIFIER",
    similarity: "SIMILARITY SCAN", review: "HUMAN REVIEW", detail: "ISSUE INSPECTOR"
  };
  $("crumb-current").textContent = labels[page] || "OVERVIEW";
  document.title = `IssueLens — ${labels[page] || "Overview"}`;
  const hash = page === "detail" ? `#issue/${issueId || state.currentIssueId}` : `#${page}`;
  if (window.location.hash !== hash) history.pushState(null, "", hash);
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (page === "issues") loadIssues();
  if (page === "review") loadReviewQueue();
  if (page === "detail" && state.currentIssueId) loadIssueDetail(state.currentIssueId);
}

function routeFromHash() {
  const raw = window.location.hash.replace(/^#/, "");
  if (raw.startsWith("issue/")) { navigateTo("detail", raw.split("/")[1]); return; }
  const allowed = ["overview", "issues", "classifier", "similarity", "review"];
  navigateTo(allowed.includes(raw) ? raw : "overview");
}

function renderOverviewQueue(recent) {
  const node = $("overview-issue-list");
  if (!recent?.length) {
    node.innerHTML = '<div class="empty-state">No incoming signals yet. Capture an issue to start the queue.</div>';
    return;
  }
  node.innerHTML = recent.slice(0, 5).map((item) => `
    <button type="button" class="overview-issue-row" data-open-issue="${item.id}">
      <span class="overview-row-key">${esc(item.issue_key)}</span>
      <span class="overview-row-main"><b>${esc(item.title)}</b><small>${esc(item.assigned_team)} · ${formatDate(item.created_at)}</small></span>
      <span class="priority-pill ${priorityClass(item.priority)}">${esc(item.priority)}</span>
      <span class="overview-row-arrow">↗</span>
    </button>`).join("");
  node.querySelectorAll("[data-open-issue]").forEach((button) => button.addEventListener("click", () => showIssueDetail(button.dataset.openIssue)));
}

async function loadDashboard() {
  const data = await api("/api/dashboard");
  $("metric-total").textContent = data.total;
  $("metric-open").textContent = data.open;
  $("metric-progress").textContent = data.in_progress;
  $("metric-high").textContent = data.high_priority_active;
  $("nav-count").textContent = data.total;
  $("register-total").textContent = data.total;
  const reviewCount = data.open + data.blocked;
  $("review-count").textContent = reviewCount;
  $("review-total").textContent = reviewCount;
  const statuses = [["Open", data.open, ""], ["In Progress", data.in_progress, "progress"], ["Blocked", data.blocked, "blocked"], ["Resolved", data.resolved, "resolved"]];
  $("status-bars").innerHTML = statuses.map(([name, value, cls]) => `
    <div class="status-bar-item"><div class="bar-label"><span>${name}</span><strong>${value}</strong></div>
    <div class="bar-track"><div class="bar-fill ${cls}" style="width:${data.total ? (value / data.total) * 100 : 0}%"></div></div></div>`).join("");
  renderOverviewQueue(data.recent || []);
  const stream = $("signal-stream");
  const recent = data.recent || [];
  stream.innerHTML = recent.length ? recent.slice(0, 5).map((item, index) => {
    const level = item.priority === "High" ? "high" : item.priority === "Medium" ? "medium" : "violet";
    return `<button type="button" class="stream-item ${level}" data-open-issue="${item.id}"><span class="stream-code">${String(index + 1).padStart(2, "0")}</span><span><span class="stream-title">${esc(item.title)}</span><span class="stream-meta">${esc(item.issue_key)} · ${esc(item.status)} · ${formatDate(item.created_at)}</span></span><span class="stream-priority">${esc(item.priority)}</span></button>`;
  }).join("") : '<div class="stream-empty">No recent signals yet.</div>';
  stream.querySelectorAll("[data-open-issue]").forEach((button) => button.addEventListener("click", () => showIssueDetail(button.dataset.openIssue)));
}

function renderIssueRows(items) {
  const body = $("issues-body");
  if (!items.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty-cell">No matching issues. Try another filter or capture a new issue.</td></tr>';
    return;
  }
  body.innerHTML = items.map((item) => `
    <tr>
      <td><button type="button" class="issue-cell-link" data-detail="${item.id}"><span class="issue-title" title="${esc(item.title)}">${esc(item.title)}</span><span class="issue-key">${esc(item.issue_key)} · ${formatDate(item.created_at)}</span></button></td>
      <td><span class="type-pill">${esc(item.issue_type)}</span></td>
      <td><span class="priority-pill ${priorityClass(item.priority)}">${esc(item.priority)}</span></td>
      <td>${esc(item.assigned_team)}</td>
      <td><select class="status-select status-${statusClass(item.status)}" data-id="${item.id}" aria-label="Update status for ${esc(item.issue_key)}">${statusOptions(item.status)}</select></td>
      <td><button class="row-action" type="button" data-detail="${item.id}" aria-label="Inspect issue ${esc(item.issue_key)}">↗</button></td>
    </tr>`).join("");
  body.querySelectorAll(".status-select").forEach((select) => select.addEventListener("change", updateIssueStatus));
  body.querySelectorAll("[data-detail]").forEach((button) => button.addEventListener("click", () => showIssueDetail(button.dataset.detail)));
}

async function loadIssues() {
  const params = new URLSearchParams({ q: $("search").value, status: $("status-filter").value, priority: $("priority-filter").value });
  const data = await api(`/api/issues?${params}`);
  state.issues = data.items;
  if ($("record-count")) $("record-count").textContent = `${data.count} RECORDS`;
  if ($("table-summary")) $("table-summary").textContent = `Showing ${data.count} issue${data.count === 1 ? "" : "s"}`;
  renderIssueRows(data.items);
}

async function loadReviewQueue() {
  const data = await api("/api/issues?q=&status=All&priority=All");
  const filter = $("review-filter").value;
  const pending = data.items.filter((issue) => {
    if (filter === "Open") return issue.status === "Open";
    if (filter === "Blocked") return issue.status === "Blocked";
    if (filter === "All") return issue.status !== "Resolved";
    return ["Open", "Blocked"].includes(issue.status);
  }).sort((a, b) => (a.priority === "High" ? -1 : 0) - (b.priority === "High" ? -1 : 0) || b.id - a.id);
  $("review-total").textContent = pending.length;
  const node = $("review-list");
  if (!pending.length) { node.innerHTML = '<div class="empty-state">The review queue is clear. No matching reports need attention.</div>'; return; }
  node.innerHTML = pending.map((item, index) => `
    <article class="review-card ${item.priority.toLowerCase()}">
      <div class="review-card-index">${String(index + 1).padStart(2, "0")}</div>
      <div class="review-card-body"><div class="review-card-meta"><span>${esc(item.issue_key)}</span><span>${esc(item.issue_type)}</span><span class="priority-pill ${priorityClass(item.priority)}">${esc(item.priority)} priority</span></div><h3>${esc(item.title)}</h3><p>${esc(item.description)}</p><div class="review-card-footer"><span class="review-team">Suggested team · <b>${esc(item.assigned_team)}</b></span><select class="status-select status-${statusClass(item.status)}" data-review-status="${item.id}" aria-label="Update ${esc(item.issue_key)} status">${statusOptions(item.status)}</select><button class="secondary-button compact-button" type="button" data-review-detail="${item.id}">Inspect record ↗</button></div></div>
    </article>`).join("");
  node.querySelectorAll("[data-review-status]").forEach((select) => select.addEventListener("change", updateIssueStatus));
  node.querySelectorAll("[data-review-detail]").forEach((button) => button.addEventListener("click", () => showIssueDetail(button.dataset.reviewDetail)));
}

async function refresh() {
  try {
    await loadDashboard();
    if (state.currentPage === "issues") await loadIssues();
    if (state.currentPage === "review") await loadReviewQueue();
    if (state.currentPage === "detail" && state.currentIssueId) await loadIssueDetail(state.currentIssueId);
    toast("Workspace refreshed.");
  } catch (error) { toast(error.message); }
}

function openModal() {
  $("create-modal").classList.add("open");
  $("create-modal").setAttribute("aria-hidden", "false");
  $("issue-title").focus();
}
function closeModal() {
  $("create-modal").classList.remove("open");
  $("create-modal").setAttribute("aria-hidden", "true");
}

function triageMarkup(data, includeCreate = false) {
  return `<div class="triage-result-top"><span class="result-kicker">SUGGESTED CLASSIFICATION</span><span class="method-stamp">RULE-BASED SIGNALS</span></div>
    <div class="triage-tags"><span class="type-pill">${esc(data.issue_type)}</span><span class="priority-pill ${priorityClass(data.priority)}">${esc(data.priority)} priority</span><span class="team-pill">${esc(data.assigned_team)}</span></div>
    <div class="reason-list">${(data.reasons || []).map((reason, index) => `<div class="reason-row"><span>${String(index + 1).padStart(2, "0")}</span><p>${esc(reason)}</p></div>`).join("")}</div>
    ${includeCreate ? '<button type="button" class="primary-button result-create" id="create-from-classifier">Create this issue ↗</button>' : ''}`;
}
function renderTriage(data) {
  $("triage-preview").classList.remove("hidden");
  $("triage-preview").innerHTML = `<strong>Suggested triage</strong><div class="preview-tags"><span class="type-pill">${esc(data.issue_type)}</span><span class="priority-pill ${priorityClass(data.priority)}">${esc(data.priority)} priority</span><span class="type-pill">${esc(data.assigned_team)}</span></div>${(data.reasons || []).map((r) => `<p class="preview-reason">• ${esc(r)}</p>`).join("")}<p class="preview-reason"><strong>Method:</strong> ${esc(data.method)}</p>`;
  const matches = data.similar_issues || [];
  $("similar-preview").classList.toggle("hidden", matches.length === 0);
  if (matches.length) $("similar-preview").innerHTML = `<strong>Potentially related issues</strong>${matches.map((x) => `<div class="similar-line"><strong>${esc(x.issue_key)}</strong> · ${esc(x.title)} <span class="similar-score">${Math.round(x.similarity * 100)}% match</span></div>`).join("")}<p class="preview-reason">Similarity is a review signal, not proof of duplication.</p>`;
}

async function getPreview(title, description) {
  const params = new URLSearchParams({ title, description });
  return api(`/api/triage/preview?${params}`);
}
async function previewTriage() {
  const title = $("issue-title").value.trim();
  const description = $("issue-description").value.trim();
  if (title.length < 5 || description.length < 15) { toast("Enter a title (5+ characters) and description (15+ characters)."); return; }
  try { renderTriage(await getPreview(title, description)); }
  catch (error) { toast(error.message); }
}

async function createIssue(title, description, submitButton = null) {
  if (submitButton) { submitButton.disabled = true; submitButton.dataset.originalText = submitButton.textContent; submitButton.textContent = "Creating…"; }
  try {
    const data = await api("/api/issues", { method: "POST", body: JSON.stringify({ title: title.trim(), description: description.trim() }) });
    toast(`${data.issue.issue_key} created successfully.`);
    closeModal();
    $("issue-form").reset();
    $("triage-preview").classList.add("hidden");
    $("similar-preview").classList.add("hidden");
    $("classifier-form")?.reset();
    $("classifier-result").innerHTML = '<div class="result-placeholder"><span class="placeholder-orbit">◎</span><b>Issue captured</b><p>The report has been added to the register. Open its record to inspect activity.</p></div>';
    await loadDashboard();
    if (state.currentPage === "issues") await loadIssues();
    if (state.currentPage === "review") await loadReviewQueue();
    navigateTo("detail", data.issue.id);
  } catch (error) { toast(error.message); }
  finally { if (submitButton) { submitButton.disabled = false; submitButton.textContent = submitButton.dataset.originalText || "Create issue"; } }
}
async function createIssueFromModal(event) {
  event.preventDefault();
  await createIssue($("issue-title").value, $("issue-description").value, $("submit-issue"));
}
async function updateIssueStatus(event) {
  const select = event.currentTarget;
  try {
    await api(`/api/issues/${select.dataset.id || select.dataset.reviewStatus}/status`, { method: "PATCH", body: JSON.stringify({ status: select.value, note: "Updated during human review." }) });
    toast("Issue status updated and recorded.");
    await loadDashboard();
    if (state.currentPage === "issues") await loadIssues();
    if (state.currentPage === "review") await loadReviewQueue();
    if (state.currentPage === "detail" && state.currentIssueId) await loadIssueDetail(state.currentIssueId);
  } catch (error) { toast(error.message); if (state.currentPage === "issues") await loadIssues(); if (state.currentPage === "review") await loadReviewQueue(); }
}

async function submitClassifier(event) {
  event.preventDefault();
  const title = $("classifier-title").value.trim();
  const description = $("classifier-description").value.trim();
  if (title.length < 5 || description.length < 15) { toast("Add a longer title and description before analysis."); return; }
  const button = $("run-classifier"); button.disabled = true; button.textContent = "Analysing…";
  try {
    const data = await getPreview(title, description);
    state.classifierDraft = { title, description };
    $("classifier-result").innerHTML = triageMarkup(data, true);
    $("create-from-classifier").addEventListener("click", () => createIssue(state.classifierDraft.title, state.classifierDraft.description, $("create-from-classifier")));
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; button.textContent = "Analyse intake ↗"; }
}

async function submitSimilarity(event) {
  event.preventDefault();
  const title = $("similarity-title").value.trim();
  const description = $("similarity-description").value.trim();
  if (title.length < 5 || description.length < 15) { toast("Add a title and description before scanning."); return; }
  const button = event.submitter || $("similarity-form").querySelector("button[type=submit]");
  button.disabled = true; button.textContent = "Scanning…";
  try {
    const data = await getPreview(title, description);
    const matches = data.similar_issues || [];
    $("similarity-count").textContent = `${matches.length} MATCH${matches.length === 1 ? "" : "ES"}`;
    $("similarity-results").innerHTML = matches.length ? matches.map((item, index) => `
      <button class="match-card" type="button" data-match-id="${item.id}"><span class="match-rank">${String(index + 1).padStart(2, "0")}</span><span class="match-main"><small>${esc(item.issue_key)} · ${esc(item.status)}</small><b>${esc(item.title)}</b><span class="match-meter"><i style="width:${Math.round(item.similarity * 100)}%"></i></span></span><span class="match-value">${Math.round(item.similarity * 100)}<small>%</small></span></button>`).join("") : '<div class="result-placeholder"><span class="placeholder-orbit violet-orbit">◎</span><b>No strong text matches found</b><p>There were no candidates above the similarity threshold in the current issue register.</p></div>';
    $("similarity-results").querySelectorAll("[data-match-id]").forEach((el) => el.addEventListener("click", () => showIssueDetail(el.dataset.matchId)));
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; button.textContent = "Run similarity scan ↗"; }
}

async function showIssueDetail(id) { navigateTo("detail", id); }
async function loadIssueDetail(id) {
  try {
    const data = await api(`/api/issues/${id}`);
    const issue = data.issue;
    const activity = data.activity || [];
    $("issue-detail-content").innerHTML = `
      <div class="detail-main-column">
        <div class="panel detail-primary"><div class="detail-issue-top"><span class="detail-key">${esc(issue.issue_key)} / ${formatDate(issue.created_at)}</span><span class="priority-pill ${priorityClass(issue.priority)}">${esc(issue.priority)} priority</span></div><h1>${esc(issue.title)}</h1><p class="detail-description">${esc(issue.description)}</p><div class="detail-tags"><span class="type-pill">${esc(issue.issue_type)}</span><span class="team-pill">${esc(issue.assigned_team)}</span><span class="status-label status-${statusClass(issue.status)}">${esc(issue.status)}</span></div><div class="detail-triage"><div class="section-kicker">TRIAGE REASONING</div><p>${esc(issue.triage_reason)}</p><small>Rule-based suggestion · Human review required</small></div></div>
        <div class="panel timeline-panel"><div class="panel-heading compact"><div><div class="section-kicker"><span>02</span> AUDIT TRAIL</div><h2>Activity timeline</h2></div><span class="record-count">${activity.length} EVENTS</span></div><div class="timeline">${activity.length ? activity.map((entry) => `<div class="timeline-item"><span class="timeline-dot"></span><div><b>${esc(entry.action)}</b><p>${esc(entry.details)}</p><small>${formatDate(entry.created_at, true)}</small></div></div>`).join("") : '<div class="empty-state">No activity recorded.</div>'}</div></div>
      </div>
      <aside class="detail-side-column"><div class="panel detail-control"><div class="section-kicker"><span>01</span> WORK CONTROL</div><h2>Move this issue</h2><p>Every state change is stored in the audit trail.</p><label class="field-label" for="detail-status">Current status</label><select id="detail-status" class="detail-status-select">${statusOptions(issue.status)}</select><button id="save-detail-status" class="primary-button full-button" type="button" data-id="${issue.id}">Update status</button><div class="detail-fact"><span>ASSIGNED TEAM</span><b>${esc(issue.assigned_team)}</b></div><div class="detail-fact"><span>LAST UPDATED</span><b>${formatDate(issue.updated_at, true)}</b></div></div>
      <form class="panel note-panel" id="activity-form"><div class="section-kicker"><span>03</span> ADD CONTEXT</div><h2>Leave an activity note</h2><textarea id="activity-note" rows="4" maxlength="500" minlength="2" placeholder="Add a handoff note, finding or next step…" required></textarea><button class="secondary-button full-button" type="submit">Add to timeline ↗</button></form></aside>`;
    $("save-detail-status").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      if ($("detail-status").value === issue.status) { toast("Choose a different status to update this issue."); return; }
      button.disabled = true;
      try { await api(`/api/issues/${issue.id}/status`, { method: "PATCH", body: JSON.stringify({ status: $("detail-status").value, note: "Updated from issue inspector." }) }); toast("Status updated."); await loadIssueDetail(issue.id); await loadDashboard(); }
      catch (error) { toast(error.message); }
      finally { button.disabled = false; }
    });
    $("activity-form").addEventListener("submit", async (event) => {
      event.preventDefault(); const note = $("activity-note").value.trim();
      try { await api(`/api/issues/${issue.id}/activity`, { method: "POST", body: JSON.stringify({ note }) }); toast("Activity note added."); await loadIssueDetail(issue.id); }
      catch (error) { toast(error.message); }
    });
  } catch (error) { $("issue-detail-content").innerHTML = `<div class="panel error-panel">${esc(error.message)} <button class="secondary-button" data-route="issues" type="button">Return to register</button></div>`; }
}

// Navigation and page actions.
document.querySelectorAll("[data-route]").forEach((button) => button.addEventListener("click", () => navigateTo(button.dataset.route)));
window.addEventListener("hashchange", routeFromHash);
window.addEventListener("popstate", routeFromHash);
$("header-create").addEventListener("click", openModal);
$("open-create").addEventListener("click", openModal);
$("refresh-dashboard").addEventListener("click", refresh);
$("close-create").addEventListener("click", closeModal);
$("create-modal").addEventListener("click", (event) => { if (event.target === $("create-modal")) closeModal(); });
$("preview-triage").addEventListener("click", previewTriage);
$("issue-form").addEventListener("submit", createIssueFromModal);
$("classifier-form").addEventListener("submit", submitClassifier);
$("similarity-form").addEventListener("submit", submitSimilarity);
$("review-filter").addEventListener("change", loadReviewQueue);
["status-filter", "priority-filter"].forEach((id) => $(id).addEventListener("change", () => { if (state.currentPage === "issues") loadIssues(); }));
$("search").addEventListener("input", () => { window.clearTimeout(state.debounce); state.debounce = window.setTimeout(() => { if (state.currentPage === "issues") loadIssues(); }, 220); });
window.addEventListener("keydown", (event) => { if (event.key === "Escape") closeModal(); });

loadDashboard().then(() => routeFromHash()).catch((error) => toast(error.message));
