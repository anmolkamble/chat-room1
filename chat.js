// chat.js — upgraded client with DM, history, admin bar, acks + toasts
const stored = sessionStorage.getItem('chat_user');
if (!stored) {
  window.location.href = '/';
  throw new Error('No user data');
}
const user = JSON.parse(stored);

// connect socket
const socket = io();

// UI elements
const usersList = document.getElementById('usersList');
const countEl = document.getElementById('count');
const messagesEl = document.getElementById('messages');
const msgForm = document.getElementById('msgForm');
const msgInput = document.getElementById('msgInput');
const meInfo = document.getElementById('meInfo');
const logoutBtn = document.getElementById('logoutBtn');

// Admin toolbar refs (created dynamically)
let adminBar, adminCastInput, adminCastBtn;

// DM state
let currentDM = null; // username you are DM-ing to

meInfo.textContent = `You: ${user.username} (${user.gender || 'N/A'}, ${user.age || 'N/A'})`;

// join the chat (server verifies again)
socket.emit('join', user);

// --- History on join ---
socket.on('history', (arr) => {
  (arr || []).forEach(m => appendAny(m));
});

// --- Handle join result ---
socket.on('joinError', (data) => {
  alert('Join error: ' + (data && data.message ? data.message : 'Unknown'));
  sessionStorage.removeItem('chat_user');
  window.location.href = '/';
});

socket.on('joinSuccess', (data) => {
  user.isAdmin = !!(data && data.isAdmin);
  updateUsers(data.onlineUsers, data.onlineCount);

  const badge = user.isAdmin ? ' (Admin)' : '';
  meInfo.textContent = `You: ${user.username}${badge} (${user.gender || 'N/A'}, ${user.age || 'N/A'})`;

  appendSystem(`${data.username}, welcome to The Chat room!`);

  if (user.isAdmin) mountAdminBar();
});

// --- Others join/leave ---
socket.on('userJoined', (data) => {
  updateUsers(data.onlineUsers, data.onlineCount);
  appendSystem(`${data.username} joined the room.`);
});

socket.on('userLeft', (data) => {
  updateUsers(data.onlineUsers, data.onlineCount);
  appendSystem(`${data.username} left the room.`);
});

// --- Public messages ---
socket.on('message', (m) => appendAny(m));

// --- Private messages ---
socket.on('privateMessage', (m) => appendAny(m));

// --- System messages ---
socket.on('system', (m) => appendAny(m));

// --- Server-initiated clear (when anyone leaves) ---
socket.on('clearChat', () => {
  const messagesEl = document.getElementById('messages');
  if (messagesEl) messagesEl.innerHTML = '';
});

socket.on('userLeft', (data) => {
  updateUsers(data.onlineUsers, data.onlineCount);
  appendSystem(`${data.username} left the room.`);
  // also clear immediately:
  const messagesEl = document.getElementById('messages');
  if (messagesEl) messagesEl.innerHTML = '';
});


// --- Kicked ---
socket.on('kicked', ({ reason }) => {
  alert(reason || 'Kicked');
  sessionStorage.removeItem('chat_user');
  window.location.href = '/';
});

// --- Admin acknowledgements (broadcast/kick results) ---
socket.on('adminAck', (res) => {
  if (res && res.ok) {
    if (res.action === 'broadcast') toast('[Admin] Broadcast sent.');
    if (res.action === 'kick') toast(`[Admin] Kicked ${res.username}.`);
  } else {
    toast(`[Admin Error] ${res && res.action ? res.action : 'action'}: ${res && res.error ? res.error : 'Unknown error'}`);
  }
});

// --- Send message / commands ---
msgForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = msgInput.value.trim();
  if (!txt) return;

  if (txt.startsWith('/dm ')) {
    // /dm username message...
    const parts = txt.split(' ');
    if (parts.length >= 3) {
      const to = parts[1];
      const body = txt.slice(4 + to.length).trim();
      socket.emit('privateMessage', { to: to, text: body });
    } else {
      appendSystem('Usage: /dm <username> <message>');
    }
  } else if (txt.startsWith('/to ')) {
    // /to username — set current DM target
    const to = txt.slice(4).trim();
    if (to) {
      currentDM = to;
      updatePlaceholder();
      appendSystem(`DM target set to @${to}. Type /clear to reset.`);
    }
  } else if (txt === '/clear') {
    currentDM = null;
    updatePlaceholder();
    appendSystem('DM target cleared. Messages are public again.');
  } else {
    if (currentDM) {
      socket.emit('privateMessage', { to: currentDM, text: txt });
    } else {
      socket.emit('message', txt);
    }
  }

  msgInput.value = '';
});

// --- Logout button ---
logoutBtn.addEventListener('click', () => {
  sessionStorage.removeItem('chat_user');
  window.location.href = '/';
});

// =================== Helpers ===================

function updateUsers(list, count) {
  usersList.innerHTML = '';
  (list || []).forEach(function (name) {
    const li = document.createElement('li');
    li.textContent = name;
    li.dataset.username = name;

    // click to DM this person
    if (name !== user.username) {
      li.title = 'Click to DM @' + name;
      li.style.cursor = 'pointer';
      li.addEventListener('click', function () {
        currentDM = name;
        updatePlaceholder();
        appendSystem('DM target set to @' + name + '. Type /clear to reset.');
      });
    }

    // admin kick button
    if (user.isAdmin && name !== user.username) {
      const kick = document.createElement('button');
      kick.textContent = 'Kick';
      kick.className = 'kickBtn';
      kick.addEventListener('click', function (e) {
        e.stopPropagation();
        if (confirm('Kick ' + name + '?')) {
          socket.emit('kickUser', { username: name });
        }
      });
      li.appendChild(kick);
    }

    usersList.appendChild(li);
  });
  countEl.textContent = (typeof count === 'number') ? count : (list ? list.length : 0);
}

function appendAny(m) {
  if (!m) return;
  if (m.type === 'system') return appendSystem(m.text, m.time);
  if (m.type === 'dm')   return appendDM(m);
  return appendMessage(m.from, m.text, m.time);
}

function appendSystem(text, time) {
  const div = document.createElement('div');
  div.className = 'sys';
  div.textContent = withTs(text, time);
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function appendMessage(from, text, time) {
  const div = document.createElement('div');
  div.className = 'msg';
  div.innerHTML =
    '<span class="from">' + escapeHtml(from) + '</span> ' +
    '<span class="ts">[' + formatTs(time) + ']</span>: ' +
    '<span class="txt">' + escapeHtml(text) + '</span>';
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function appendDM(m) {
  const div = document.createElement('div');
  div.className = 'msg dm';
  const tag = (m.from === user.username) ? '→ @' + m.to : '← @' + m.from;
  div.innerHTML =
    '<span class="from">[DM] ' + escapeHtml(tag) + '</span> ' +
    '<span class="ts">[' + formatTs(m.time) + ']</span>: ' +
    '<span class="txt">' + escapeHtml(m.text) + '</span>';
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function withTs(text, time) {
  return time ? '[' + formatTs(time) + '] ' + text : text;
}

function formatTs(t) {
  try {
    const d = new Date(t);
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString();
  } catch (e) {
    const dd = new Date();
    return dd.toLocaleDateString() + ' ' + dd.toLocaleTimeString();
  }
}

// very small sanitizer
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, function (c) {
    return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c];
  });
}

// toast helper to show quick notices in chat stream
function toast(msg) {
  const div = document.createElement('div');
  div.className = 'sys';
  div.textContent = msg;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function updatePlaceholder() {
  msgInput.placeholder = currentDM
    ? 'DM to @' + currentDM + '...  (type /clear to go public)'
    : 'Type message...  (use /dm <user> <text> or click a name for DM)';
}

// Admin bar mounts dynamically for admins
function mountAdminBar() {
  if (adminBar) return;
  const header = document.querySelector('main.chat header');
  adminBar = document.createElement('div');
  adminBar.className = 'adminBar';
  adminBar.innerHTML =
    '<input id="adminCastInput" placeholder="Admin broadcast message..." maxlength="500" />' +
    '<button id="adminCastBtn" title="Send system-wide notice">Broadcast</button>';
  header.appendChild(adminBar);

  adminCastInput = document.getElementById('adminCastInput');
  adminCastBtn = document.getElementById('adminCastBtn');
  adminCastBtn.addEventListener('click', function () {
    const txt = (adminCastInput.value || '').trim();
    if (txt) socket.emit('adminBroadcast', txt);
    adminCastInput.value = '';
  });
}

// initial hint
updatePlaceholder();
