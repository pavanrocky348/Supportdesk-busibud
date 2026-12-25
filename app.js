
/* =====================================
   SUPPORTDESK - SUPABASE APPLICATION
===================================== */

const CONFIG = window.SUPPORTDESK_CONFIG;

if (!CONFIG || !CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) {
  alert("Supabase configuration is missing. Check config.js.");
  throw new Error("Supabase configuration missing");
}

const SUPABASE_URL = CONFIG.supabaseUrl.replace(/\/$/, "");
const SUPABASE_KEY = CONFIG.supabaseAnonKey;

let session = null;
let tickets = [];
let currentView = "dashboard";
let currentTicket = null;

const loginView = document.getElementById("loginView");
const appLayout = document.getElementById("appLayout");
const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");
const loginBtn = document.getElementById("loginBtn");

const headers = {
  apikey: SUPABASE_KEY,
  "Content-Type": "application/json"
};

/* =====================================
   AUTHENTICATION
===================================== */

function saveSession(data) {
  session = data;
  sessionStorage.setItem("supportdesk_session", JSON.stringify(data));
}

function clearSession() {
  session = null;
  sessionStorage.removeItem("supportdesk_session");
}

function showLogin() {
  loginView.classList.remove("hidden");
  appLayout.classList.add("hidden");
}

function showApp() {
  loginView.classList.add("hidden");
  appLayout.classList.remove("hidden");

  const email = session?.user?.email || "Support Agent";
  document.getElementById("agentName").textContent = email;
}

async function login(email, password) {
  const response = await fetch(
    `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        email,
        password
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.msg || data.message || data.error_description || "Login failed. Check your email and password.");
  }

  saveSession(data);
  return data;
}

async function refreshSession() {
  const saved = sessionStorage.getItem("supportdesk_session");

  if (!saved) return false;

  try {
    const oldSession = JSON.parse(saved);

    if (!oldSession.refresh_token) {
      clearSession();
      return false;
    }

    const response = await fetch(
      `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          refresh_token: oldSession.refresh_token
        })
      }
    );

    if (!response.ok) {
      clearSession();
      return false;
    }

    const data = await response.json();
    saveSession(data);
    return true;

  } catch (error) {
    clearSession();
    return false;
  }
}

loginForm.addEventListener("submit", async function(event) {
  event.preventDefault();

  loginError.textContent = "";
  loginBtn.disabled = true;
  loginBtn.textContent = "Signing in...";

  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;

  try {
    await login(email, password);
    showApp();
    await loadTickets();
    showView("dashboard");

  } catch (error) {
    loginError.textContent = error.message;

  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = "Sign In";
  }
});

async function logout() {
  try {
    if (session?.access_token) {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: "POST",
        headers: {
          ...headers,
          Authorization: `Bearer ${session.access_token}`
        }
      });
    }
  } catch (error) {
    console.error("Logout error:", error);
  }

  clearSession();
  tickets = [];
  showLogin();
}

document.getElementById("logoutBtn").addEventListener("click", logout);

/* =====================================
   API REQUEST
===================================== */

async function apiRequest(endpoint, options = {}) {
  if (!session?.access_token) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/${endpoint}`,
    {
      ...options,
      headers: {
        ...headers,
        Authorization: `Bearer ${session.access_token}`,
        ...(options.headers || {})
      }
    }
  );

  if (response.status === 401) {
    clearSession();
    showLogin();
    throw new Error("Session expired. Please sign in again.");
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || error.details || "Database request failed.");
  }

  if (response.status === 204) return null;

  return response.json();
}

/* =====================================
   LOAD TICKETS
===================================== */

async function loadTickets() {
  try {
    tickets = await apiRequest(
      "tickets?select=*&order=created_at.desc"
    );

    updateDashboard();
    renderTickets();
    renderRecentTickets();

  } catch (error) {
    console.error(error);
    alert("Unable to load tickets: " + error.message);
  }
}

/* =====================================
   DASHBOARD
===================================== */

function updateDashboard() {
  const email = session?.user?.email || "";

  document.getElementById("totalCount").textContent = tickets.length;

  document.getElementById("openCount").textContent =
    tickets.filter(t => t.status === "Open").length;

  document.getElementById("mineCount").textContent =
    tickets.filter(t => t.assigned_to === email).length;

  document.getElementById("resolvedCount").textContent =
    tickets.filter(t => t.status === "Resolved").length;
}

/* =====================================
   SAFE HTML
===================================== */

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

/* =====================================
   TICKET TABLE
===================================== */

function renderRecentTickets() {
  const body = document.getElementById("recentTickets");

  body.innerHTML = tickets.slice(0, 5).map(ticket => `
    <tr>
      <td>${escapeHTML(ticket.ticket_id)}</td>
      <td>${escapeHTML(ticket.customer_name)}</td>
      <td>${escapeHTML(ticket.subject)}</td>
      <td>${escapeHTML(ticket.priority)}</td>
      <td>${escapeHTML(ticket.status)}</td>
      <td>${escapeHTML(ticket.assigned_to || "Unassigned")}</td>
    </tr>
  `).join("");

  if (!tickets.length) {
    body.innerHTML = `<tr><td colspan="6">No tickets found.</td></tr>`;
  }
}

function getFilteredTickets() {
  const email = session?.user?.email || "";
  const search = document.getElementById("ticketSearch").value.toLowerCase();
  const priority = document.getElementById("priorityFilter").value;
  const status = document.getElementById("statusFilter").value;

  return tickets.filter(ticket => {
    let matchesView = true;

    if (currentView === "mine") {
      matchesView = ticket.assigned_to === email;
    } else if (currentView === "pending") {
      matchesView = ticket.status === "Pending";
    } else if (currentView === "resolved") {
      matchesView = ticket.status === "Resolved";
    }

    const searchable = [
      ticket.ticket_id,
      ticket.customer_name,
      ticket.customer_email,
      ticket.subject
    ].join(" ").toLowerCase();

    return matchesView &&
      searchable.includes(search) &&
      (!priority || ticket.priority === priority) &&
      (!status || ticket.status === status);
  });
}

function renderTickets() {
  const body = document.getElementById("ticketTable");
  const filtered = getFilteredTickets();

  body.innerHTML = filtered.map(ticket => `
    <tr>
      <td>${escapeHTML(ticket.ticket_id)}</td>
      <td>${escapeHTML(ticket.customer_name)}</td>
      <td>${escapeHTML(ticket.subject)}</td>
      <td>${escapeHTML(ticket.priority)}</td>
      <td>${escapeHTML(ticket.status)}</td>
      <td>${escapeHTML(ticket.assigned_to || "Unassigned")}</td>
      <td>
        <button class="text-btn"
          onclick="openTicket('${ticket.id}')">
          View
        </button>
      </td>
    </tr>
  `).join("");

  if (!filtered.length) {
    body.innerHTML = `
      <tr><td colspan="7">No matching tickets found.</td></tr>
    `;
  }
}

/* =====================================
   NAVIGATION
===================================== */

function showView(view) {
  currentView = view;

  document.querySelectorAll(".view").forEach(section => {
    section.classList.add("hidden");
  });

  const viewMap = {
    dashboard: "dashboardView",
    tickets: "ticketsView",
    mine: "ticketsView",
    pending: "ticketsView",
    resolved: "ticketsView",
    create: "createView",
    detail: "detailView"
  };

  const target = document.getElementById(viewMap[view] || "dashboardView");
  target.classList.remove("hidden");

  const titles = {
    dashboard: "Dashboard",
    tickets: "All Tickets",
    mine: "Assigned to Me",
    pending: "Pending Tickets",
    resolved: "Resolved Tickets",
    create: "Create Ticket",
    detail: "Ticket Details"
  };

  document.getElementById("pageTitle").textContent =
    titles[view] || "Dashboard";

  document.getElementById("ticketHeading").textContent =
    titles[view] || "All Tickets";

  document.querySelectorAll(".nav-item").forEach(item => {
    item.classList.toggle("active", item.dataset.view === view);
  });

  if (["tickets", "mine", "pending", "resolved"].includes(view)) {
    renderTickets();
  }
}

document.querySelectorAll("[data-view]").forEach(button => {
  button.addEventListener("click", function(event) {
    event.preventDefault();
    showView(this.dataset.view);
  });
});

/* =====================================
   CREATE TICKET
===================================== */

document.getElementById("ticketForm").addEventListener("submit", async function(event) {
  event.preventDefault();

  const ticket = {
    ticket_id: "SD-" + Date.now(),
    customer_name: document.getElementById("customerName").value.trim(),
    customer_email: document.getElementById("customerEmail").value.trim(),
    subject: document.getElementById("ticketSubject").value.trim(),
    description: document.getElementById("ticketDescription").value.trim(),
    priority: document.getElementById("ticketPriority").value,
    status: document.getElementById("ticketStatus").value,
    assigned_to: null
  };

  try {
    await apiRequest("tickets", {
      method: "POST",
      headers: {
        Prefer: "return=representation"
      },
      body: JSON.stringify(ticket)
    });

    alert("Ticket created successfully!");
    this.reset();

    await loadTickets();
    showView("tickets");

  } catch (error) {
    alert("Unable to create ticket: " + error.message);
  }
});

/* =====================================
   TICKET DETAILS
===================================== */

function openTicket(id) {
  const ticket = tickets.find(t => t.id === id);
  if (!ticket) return;

  currentTicket = ticket;

  document.getElementById("ticketDetails").innerHTML = `
    <div class="ticket-detail-content">
      <h2>${escapeHTML(ticket.subject)}</h2>
      <p><strong>Ticket ID:</strong> ${escapeHTML(ticket.ticket_id)}</p>
      <p><strong>Customer:</strong> ${escapeHTML(ticket.customer_name)}</p>
      <p><strong>Email:</strong> ${escapeHTML(ticket.customer_email)}</p>
      <p><strong>Description:</strong></p>
      <p>${escapeHTML(ticket.description)}</p>
      <p><strong>Priority:</strong> ${escapeHTML(ticket.priority)}</p>
      <p><strong>Status:</strong> ${escapeHTML(ticket.status)}</p>
      <p><strong>Assigned to:</strong> ${escapeHTML(ticket.assigned_to || "Unassigned")}</p>

      <div class="form-row">
        <div>
          <label for="detailStatus">Update Status</label>
          <select id="detailStatus">
            <option ${ticket.status === "Open" ? "selected" : ""}>Open</option>
            <option ${ticket.status === "Pending" ? "selected" : ""}>Pending</option>
            <option ${ticket.status === "Resolved" ? "selected" : ""}>Resolved</option>
            <option ${ticket.status === "Closed" ? "selected" : ""}>Closed</option>
          </select>
        </div>
      </div>

      <div class="form-actions">
        <button class="secondary-btn" onclick="assignToMe('${ticket.id}')">
          Assign to Me
        </button>
        <button class="primary-btn" onclick="updateTicketStatus('${ticket.id}')">
          Save Changes
        </button>
      </div>
    </div>
  `;

  showView("detail");
}

/* =====================================
   UPDATE TICKET
===================================== */

async function updateTicket(id, changes) {
  try {
    await apiRequest(
      `tickets?id=eq.${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: {
          Prefer: "return=minimal"
        },
        body: JSON.stringify(changes)
      }
    );

    await loadTickets();
    return true;

  } catch (error) {
    alert("Unable to update ticket: " + error.message);
    return false;
  }
}

async function assignToMe(id) {
  const email = session?.user?.email;

  if (!email) return;

  const success = await updateTicket(id, {
    assigned_to: email
  });

  if (success) {
    alert("Ticket assigned to you.");
    openTicket(id);
  }
}

async function updateTicketStatus(id) {
  const status = document.getElementById("detailStatus").value;

  const success = await updateTicket(id, {
    status
  });

  if (success) {
    alert("Ticket status updated.");
    showView("tickets");
  }
}

/* =====================================
   SEARCH AND FILTERS
===================================== */

document.getElementById("ticketSearch").addEventListener("input", renderTickets);
document.getElementById("priorityFilter").addEventListener("change", renderTickets);
document.getElementById("statusFilter").addEventListener("change", renderTickets);

document.getElementById("globalSearch").addEventListener("input", function() {
  document.getElementById("ticketSearch").value = this.value;
  showView("tickets");
  renderTickets();
});

/* =====================================
   APPLICATION START
===================================== */

async function initializeApp() {
  const restored = await refreshSession();

  if (restored) {
    showApp();
    await loadTickets();
    showView("dashboard");
  } else {
    showLogin();
  }
}

initializeApp();
