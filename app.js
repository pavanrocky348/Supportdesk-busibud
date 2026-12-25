
const { createClient } = supabase;

const client = createClient(
  window.SUPPORTDESK_CONFIG.supabaseUrl,
  window.SUPPORTDESK_CONFIG.supabaseAnonKey
);

let currentUser = null;
let tickets = [];
let currentView = "dashboard";
let selectedTicket = null;

const $ = (id) => document.getElementById(id);

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function showLogin() {
  document.body.innerHTML = `
    <div class="login-screen">
      <form id="login-form" class="login-card">
        <h1>SupportDesk</h1>
        <p>Agent workspace login</p>
        <label>Email</label>
        <input id="login-email" type="email" required>
        <label>Password</label>
        <input id="login-password" type="password" required>
        <button class="primary-button" type="submit">Sign in</button>
        <p id="login-error" class="error-message"></p>
      </form>
    </div>`;

  $("login-form").addEventListener("submit", signIn);
}

async function signIn(event) {
  event.preventDefault();

  const email = $("login-email").value.trim();
  const password = $("login-password").value;
  $("login-error").textContent = "Signing in...";

  const { error } = await client.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    $("login-error").textContent = error.message;
    return;
  }

  location.reload();
}

async function signOut() {
  await client.auth.signOut();
  location.reload();
}

async function loadTickets() {
  const { data, error } = await client
    .from("tickets")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    alert("Unable to load tickets: " + error.message);
    return;
  }

  tickets = data || [];
  updateStats();
  renderTickets();
}

function updateStats() {
  $("total-count").textContent = tickets.length;
  $("open-count").textContent =
    tickets.filter(t => t.status === "Open").length;
  $("progress-count").textContent =
    tickets.filter(t => t.status === "In Progress").length;
  $("resolved-count").textContent =
    tickets.filter(t => t.status === "Resolved").length;
}

function getVisibleTickets() {
  const query = $("search-input").value.toLowerCase();

  return tickets.filter(ticket => {
    const matchesSearch = [
      ticket.ticket_number,
      ticket.customer_name,
      ticket.customer_email,
      ticket.subject
    ].some(value => String(value || "").toLowerCase().includes(query));

    const matchesView =
      currentView === "dashboard" || currentView === "all"
        ? true
        : currentView === "mine"
        ? ticket.assigned_to === currentUser.id
        : currentView === "unassigned"
        ? !ticket.assigned_to
        : currentView === "high"
        ? ticket.priority === "High"
        : currentView === "resolved"
        ? ticket.status === "Resolved"
        : true;

    return matchesSearch && matchesView;
  });
}

function renderTickets() {
  const visible = getVisibleTickets();

  $("ticket-list").innerHTML = visible.length
    ? visible.map(ticket => `
      <tr class="ticket-row" data-id="${ticket.id}">
        <td>#${ticket.ticket_number}</td>
        <td>${escapeHTML(ticket.customer_name)}</td>
        <td>${escapeHTML(ticket.subject)}</td>
        <td>
          <span class="priority priority-${ticket.priority.toLowerCase()}">
            ${escapeHTML(ticket.priority)}
          </span>
        </td>
        <td>
          <span class="status status-${ticket.status.toLowerCase().replaceAll(" ", "-")}">
            ${escapeHTML(ticket.status)}
          </span>
        </td>
        <td>${ticket.assigned_to ? "Assigned" : "Unassigned"}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="6">No tickets found.</td></tr>`;

  document.querySelectorAll(".ticket-row").forEach(row => {
    row.addEventListener("click", () => openTicket(row.dataset.id));
  });
}

async function createTicket() {
  const customer_name = prompt("Customer name:");
  if (!customer_name) return;

  const customer_email = prompt("Customer email:");
  if (!customer_email) return;

  const subject = prompt("Ticket subject:");
  if (!subject) return;

  const description = prompt("Describe the issue:");
  if (!description) return;

  const priority = prompt("Priority: Low, Medium or High", "Medium");
  if (!["Low", "Medium", "High"].includes(priority)) {
    alert("Please enter Low, Medium or High.");
    return;
  }

  const { error } = await client.from("tickets").insert({
    customer_name,
    customer_email,
    subject,
    description,
    priority,
    created_by: currentUser.id
  });

  if (error) {
    alert("Could not create ticket: " + error.message);
    return;
  }

  await loadTickets();
  alert("Ticket created successfully!");
}

async function openTicket(id) {
  const ticket = tickets.find(t => t.id === id);
  if (!ticket) return;

  selectedTicket = ticket;

  const { data: messages, error } = await client
    .from("ticket_messages")
    .select("*")
    .eq("ticket_id", id)
    .order("created_at");

  if (error) {
    alert(error.message);
    return;
  }

  $("ticket-detail").hidden = false;
  $("ticket-detail").innerHTML = `
    <div class="section-header">
      <div>
        <h2>#${ticket.ticket_number} — ${escapeHTML(ticket.subject)}</h2>
        <p>${escapeHTML(ticket.customer_name)} · ${escapeHTML(ticket.customer_email)}</p>
      </div>
      <button id="close-detail">Close</button>
    </div>

    <p><strong>Issue:</strong> ${escapeHTML(ticket.description)}</p>

    <p><strong>Priority:</strong> ${escapeHTML(ticket.priority)}</p>

    <div class="ticket-actions">
      <button id="claim-ticket">Assign to me</button>
      <select id="status-select">
        ${["Open", "In Progress", "Pending", "Resolved"].map(status =>
          `<option ${ticket.status === status ? "selected" : ""}>${status}</option>`
        ).join("")}
      </select>
      <button id="save-status">Update status</button>
    </div>

    <h3>Conversation</h3>

    <div class="messages">
      ${messages.map(message => `
        <div class="message ${message.is_internal_note ? "internal-note" : ""}">
          <strong>${message.is_internal_note ? "Private note" : "Reply"}</strong>
          <p>${escapeHTML(message.body)}</p>
        </div>
      `).join("")}
    </div>

    <form id="reply-form">
      <textarea id="reply-body" required placeholder="Write a reply or internal note..."></textarea>
      <label>
        <input type="checkbox" id="internal-note">
        Private internal note
      </label>
      <button class="primary-button" type="submit">Send message</button>
    </form>
  `;

  $("close-detail").onclick = () => {
    $("ticket-detail").hidden = true;
    selectedTicket = null;
  };

  $("claim-ticket").onclick = claimTicket;
  $("save-status").onclick = updateStatus;
  $("reply-form").onsubmit = sendMessage;

  $("ticket-detail").scrollIntoView({ behavior: "smooth" });
}

async function claimTicket() {
  if (!selectedTicket) return;

  const { error } = await client
    .from("tickets")
    .update({ assigned_to: currentUser.id })
    .eq("id", selectedTicket.id);

  if (error) {
    alert(error.message);
    return;
  }

  alert("Ticket assigned to you.");
  await loadTickets();
  await openTicket(selectedTicket.id);
}

async function updateStatus() {
  if (!selectedTicket) return;

  const status = $("status-select").value;

  const { error } = await client
    .from("tickets")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", selectedTicket.id);

  if (error) {
    alert(error.message);
    return;
  }

  const id = selectedTicket.id;
  await loadTickets();
  await openTicket(id);
}

async function sendMessage(event) {
  event.preventDefault();

  if (!selectedTicket) return;

  const body = $("reply-body").value.trim();
  if (!body) return;

  const is_internal_note = $("internal-note").checked;

  const { error } = await client
    .from("ticket_messages")
    .insert({
      ticket_id: selectedTicket.id,
      sender_id: currentUser.id,
      body,
      is_internal_note
    });

  if (error) {
    alert(error.message);
    return;
  }

  await openTicket(selectedTicket.id);
}

function setupNavigation() {
  document.querySelectorAll(".nav-item").forEach(button => {
    button.addEventListener("click", () => {
      currentView = button.dataset.view;

      document.querySelectorAll(".nav-item").forEach(item =>
        item.classList.remove("active")
      );

      button.classList.add("active");

      const titles = {
        dashboard: "Dashboard",
        all: "All Tickets",
        mine: "My Tickets",
        unassigned: "Unassigned Tickets",
        high: "High Priority",
        resolved: "Resolved Tickets"
      };

      $("page-title").textContent = titles[currentView];
      $("list-title").textContent = titles[currentView];
      $("ticket-detail").hidden = true;

      renderTickets();
    });
  });

  $("search-input").addEventListener("input", renderTickets);
  $("create-ticket-btn").addEventListener("click", createTicket);
}

async function startApp() {
  const { data: { session } } = await client.auth.getSession();

  if (!session) {
    showLogin();
    return;
  }

  currentUser = session.user;
  setupNavigation();
  await loadTickets();
}

startApp();
