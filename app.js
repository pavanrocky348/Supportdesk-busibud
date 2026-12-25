
const SUPABASE_URL = window.SUPABASE_URL;
const SUPABASE_KEY = window.SUPABASE_KEY;

const CURRENT_USER = "Support Agent";

let tickets = [];
let currentView = "dashboard";
let currentTicket = null;

const $ = id => document.getElementById(id);

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function getHeaders() {
  return {
    "apikey": SUPABASE_KEY,
    "Authorization": `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json"
  };
}

function getStatusClass(status) {
  return "status-" + String(status).toLowerCase();
}

function getPriorityClass(priority) {
  return "priority-" + String(priority).toLowerCase();
}

async function apiRequest(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Supabase configuration is missing.");
  }

  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/${path}`,
    {
      ...options,
      headers: {
        ...getHeaders(),
        ...options.headers
      }
    }
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  if (response.status === 204) return null;

  return response.json();
}

async function loadTickets() {
  try {
    tickets = await apiRequest(
      "tickets?select=*&order=created_at.desc"
    );

    renderDashboard();
    renderTickets();
  } catch (error) {
    console.error(error);
    alert("Unable to load tickets. Check Supabase configuration and table permissions.");
  }
}

function renderDashboard() {
  $("totalCount").textContent = tickets.length;

  $("openCount").textContent =
    tickets.filter(t => t.status === "Open").length;

  $("mineCount").textContent =
    tickets.filter(t => t.assigned_to === CURRENT_USER).length;

  $("resolvedCount").textContent =
    tickets.filter(t => t.status === "Resolved").length;

  $("recentTickets").innerHTML =
    tickets.slice(0, 6).map(t => `
      <tr>
        <td><strong>${escapeHTML(t.ticket_id)}</strong></td>
        <td>${escapeHTML(t.customer_name)}</td>
        <td>${escapeHTML(t.subject)}</td>
        <td><span class="priority ${getPriorityClass(t.priority)}">${escapeHTML(t.priority)}</span></td>
        <td><span class="status ${getStatusClass(t.status)}">${escapeHTML(t.status)}</span></td>
        <td>${escapeHTML(t.assigned_to || "Unassigned")}</td>
      </tr>
    `).join("") || `
      <tr><td colspan="6">No tickets created yet.</td></tr>
    `;
}

function renderTickets() {
  const search = (
    $("ticketSearch")?.value ||
    $("globalSearch")?.value ||
    ""
  ).toLowerCase();

  const priority = $("priorityFilter")?.value || "";
  const status = $("statusFilter")?.value || "";

  let filtered = tickets.filter(t => {
    const matchesSearch =
      [t.ticket_id, t.customer_name, t.subject]
        .some(value => String(value || "").toLowerCase().includes(search));

    return matchesSearch &&
      (!priority || t.priority === priority) &&
      (!status || t.status === status);
  });

  if (currentView === "mine") {
    filtered = filtered.filter(t => t.assigned_to === CURRENT_USER);
  }

  if (currentView === "pending") {
    filtered = filtered.filter(t => t.status === "Pending");
  }

  if (currentView === "resolved") {
    filtered = filtered.filter(t => t.status === "Resolved");
  }

  $("ticketTable").innerHTML = filtered.map(t => `
    <tr>
      <td><strong>${escapeHTML(t.ticket_id)}</strong></td>
      <td>${escapeHTML(t.customer_name)}</td>
      <td>${escapeHTML(t.subject)}</td>
      <td><span class="priority ${getPriorityClass(t.priority)}">${escapeHTML(t.priority)}</span></td>
      <td><span class="status ${getStatusClass(t.status)}">${escapeHTML(t.status)}</span></td>
      <td>${escapeHTML(t.assigned_to || "Unassigned")}</td>
      <td>
        <button class="table-action" data-open="${escapeHTML(t.id)}">
          View
        </button>
      </td>
    </tr>
  `).join("") || `
    <tr><td colspan="7">No matching tickets found.</td></tr>
  `;
}

function showView(view) {
  currentView = view;

  document.querySelectorAll(".view").forEach(section => {
    section.classList.add("hidden");
  });

  const section = view === "detail"
    ? $("detailView")
    : $(view + "View");

  if (section) section.classList.remove("hidden");

  document.querySelectorAll(".nav-item").forEach(item => {
    item.classList.toggle(
      "active",
      item.dataset.view === view
    );
  });

  const titles = {
    dashboard: "Dashboard",
    tickets: "All Tickets",
    mine: "Assigned to Me",
    pending: "Pending Tickets",
    resolved: "Resolved Tickets",
    create: "Create Ticket",
    detail: "Ticket Details"
  };

  $("pageTitle").textContent = titles[view] || "SupportDesk";

  if (["tickets", "mine", "pending", "resolved"].includes(view)) {
    $("ticketHeading").textContent = titles[view];
    renderTickets();
  }
}

async function createTicket(event) {
  event.preventDefault();

  const ticket = {
    ticket_id: "SD-" + Date.now(),
    customer_name: $("customerName").value.trim(),
    customer_email: $("customerEmail").value.trim(),
    subject: $("ticketSubject").value.trim(),
    description: $("ticketDescription").value.trim(),
    priority: $("ticketPriority").value,
    status: $("ticketStatus").value,
    assigned_to: null
  };

  try {
    await apiRequest("tickets", {
      method: "POST",
      headers: { "Prefer": "return=minimal" },
      body: JSON.stringify(ticket)
    });

    $("ticketForm").reset();

    await loadTickets();
    showView("tickets");

    alert("Ticket created successfully!");
  } catch (error) {
    console.error(error);
    alert("Ticket creation failed: " + error.message);
  }
}

async function updateTicket(id, changes) {
  try {
    await apiRequest(
      `tickets?id=eq.${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { "Prefer": "return=minimal" },
        body: JSON.stringify(changes)
      }
    );

    await loadTickets();

    if (currentTicket) {
      const updated = tickets.find(
        t => String(t.id) === String(id)
      );

      if (updated) openTicket(updated.id);
    }
  } catch (error) {
    console.error(error);
    alert("Unable to update ticket: " + error.message);
  }
}

async function assignToMe(id) {
  await updateTicket(id, {
    assigned_to: CURRENT_USER
  });
}

function openTicket(id) {
  const ticket = tickets.find(
    t => String(t.id) === String(id)
  );

  if (!ticket) return;

  currentTicket = ticket;

  $("ticketDetails").innerHTML = `
    <div class="section-heading" style="margin-top:25px">
      <div>
        <h2>${escapeHTML(ticket.subject)}</h2>
        <p>${escapeHTML(ticket.ticket_id)} · ${escapeHTML(ticket.customer_name)}</p>
      </div>
      <span class="status ${getStatusClass(ticket.status)}">
        ${escapeHTML(ticket.status)}
      </span>
    </div>

    <div class="detail-grid">
      <div class="detail-box">
        <h4>Issue Description</h4>
        <p>${escapeHTML(ticket.description)}</p>
        <br>
        <h4>Customer Information</h4>
        <p>Name: ${escapeHTML(ticket.customer_name)}</p>
        <p>Email: ${escapeHTML(ticket.customer_email)}</p>
      </div>

      <div class="detail-box">
        <h4>Ticket Management</h4>
        <p>Priority: ${escapeHTML(ticket.priority)}</p>
        <p>Assigned: ${escapeHTML(ticket.assigned_to || "Unassigned")}</p>

        <br>

        <button class="primary-btn" id="assignBtn">
          Assign to Me
        </button>

        <br><br>

        <label>Update Status</label>
        <select id="detailStatus">
          ${["Open", "Pending", "Resolved", "Closed"].map(s => `
            <option ${ticket.status === s ? "selected" : ""}>${s}</option>
          `).join("")}
        </select>

        <br><br>

        <button class="primary-btn" id="saveStatus">
          Save Status
        </button>
      </div>
    </div>
  `;

  $("assignBtn").addEventListener("click", () => {
    assignToMe(ticket.id);
  });

  $("saveStatus").addEventListener("click", () => {
    updateTicket(ticket.id, {
      status: $("detailStatus").value
    });
  });

  showView("detail");
}

document.addEventListener("click", event => {
  const navigation = event.target.closest("[data-view]");

  if (navigation) {
    event.preventDefault();
    showView(navigation.dataset.view);
  }

  const viewButton = event.target.closest("[data-open]");

  if (viewButton) {
    openTicket(viewButton.dataset.open);
  }
});

$("ticketForm").addEventListener("submit", createTicket);

$("ticketSearch").addEventListener("input", renderTickets);
$("priorityFilter").addEventListener("change", renderTickets);
$("statusFilter").addEventListener("change", renderTickets);

$("globalSearch").addEventListener("input", () => {
  if (!["tickets", "mine", "pending", "resolved"].includes(currentView)) {
    showView("tickets");
  }

  $("ticketSearch").value = $("globalSearch").value;
  renderTickets();
});

$("logoutBtn").addEventListener("click", () => {
  alert("Login authentication will be connected in the next stage.");
});

loadTickets();
