// ==================== DABRIX SCRIPT ====================

// ===== STATE =====
let state = {
  user: null,
  token: null,
  history: [],        // { role, content, time }[]
  chatHistory: [],    // saved conversations for History panel
  theme: 'dark',
  fontSize: 16
};

// ===== DOM =====
const $ = id => document.getElementById(id);
const splash         = $('splash');
const app            = $('app');
const loginScreen    = $('login-screen');
const chatScreen     = $('chat-screen');
const messages       = $('messages');
const msgInput       = $('msg-input');
const sendBtn        = $('send-btn');
const typingInd      = $('typing-indicator');
const chatWelcome    = $('chat-welcome');
const chatArea       = $('chat-area');
const sidebar        = $('sidebar');
const overlay        = $('overlay');
const historyPanel   = $('history-panel');
const settingsPanel  = $('settings-panel');
const helpPanel      = $('help-panel');
const historyList    = $('history-list');
const toastContainer = document.createElement('div');
toastContainer.id    = 'toast-container';
document.body.appendChild(toastContainer);

// ===== INIT =====
window.addEventListener('DOMContentLoaded', () => {
  // Animate splash then show app
  setTimeout(() => {
    splash.style.opacity = '0';
    setTimeout(() => {
      splash.style.display = 'none';
      app.classList.remove('hidden');
      loadSaved();
      if (state.user) {
        showChat();
      } else {
        loginScreen.classList.remove('hidden');
        initGoogleSignIn();
      }
    }, 600);
  }, 2200);
});

function loadSaved() {
  try {
    const saved = localStorage.getItem('dabrix_state');
    if (saved) {
      const s = JSON.parse(saved);
      state.user        = s.user        || null;
      state.token       = s.token       || null;
      state.theme       = s.theme       || 'dark';
      state.fontSize    = s.fontSize    || 16;
      state.chatHistory = s.chatHistory || [];
    }
  } catch(_) {}
  applyTheme(state.theme);
  applyFontSize(state.fontSize);
}

function saveState() {
  try {
    localStorage.setItem('dabrix_state', JSON.stringify({
      user:        state.user,
      token:       state.token,
      theme:       state.theme,
      fontSize:    state.fontSize,
      chatHistory: state.chatHistory.slice(-50)
    }));
  } catch(_) {}
}

// ===== GOOGLE SIGN IN =====
async function initGoogleSignIn() {
  try {
    const cfg = await fetch('/api/config').then(r => r.json());
    if (!cfg.googleClientId || cfg.googleClientId === 'YOUR_GOOGLE_CLIENT_ID_HERE') {
      console.warn('Google Client ID not configured. Google Sign In will not work.');
      return;
    }
    // Wait for GSI to load
    if (window.google?.accounts) {
      setupGSI(cfg.googleClientId);
    } else {
      document.querySelector('#google-gsi').addEventListener('load', () => setupGSI(cfg.googleClientId));
    }
  } catch(e) {
    console.warn('Config fetch failed:', e.message);
  }
}

function setupGSI(clientId) {
  google.accounts.id.initialize({
    client_id: clientId,
    callback: handleGoogleCredential,
    auto_select: false,
    context: 'signin'
  });
}

async function handleGoogleCredential(response) {
  try {
    const r = await fetch('/api/google-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: response.credential })
    });
    const data = await r.json();
    if (data.success) {
      state.user  = data.user;
      state.token = data.token;
      saveState();
      showChat();
      toast(`Welcome, ${data.user.name}!`, 'success');
    } else {
      toast('Google Sign In failed: ' + data.error, 'error');
    }
  } catch(e) {
    toast('Sign in error: ' + e.message, 'error');
  }
}

// ===== LOGIN BUTTONS =====
$('google-btn').addEventListener('click', async () => {
  try {
    const cfg = await fetch('/api/config').then(r => r.json());
    if (!cfg.googleClientId || cfg.googleClientId === 'YOUR_GOOGLE_CLIENT_ID_HERE') {
      toast('Google Client ID not configured. See server.js for instructions.', 'error');
      return;
    }
    google.accounts.id.prompt(notification => {
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        // Fallback: render button popup
        google.accounts.id.renderButton(
          document.createElement('div'),
          { theme:'outline', size:'large' }
        );
        toast('If the popup was blocked, allow popups for this site.', 'info');
      }
    });
  } catch(e) {
    toast('Google Sign In unavailable. Is the page loaded from localhost?', 'error');
  }
});

$('guest-btn').addEventListener('click', async () => {
  try {
    const r = await fetch('/api/guest-login', { method:'POST' });
    const data = await r.json();
    if (data.success) {
      state.user  = data.user;
      state.token = data.token;
      saveState();
      showChat();
      toast('Continuing as Guest', 'info');
    }
  } catch(e) {
    toast('Could not connect to server. Is it running?', 'error');
  }
});

// ===== SHOW CHAT =====
function showChat() {
  loginScreen.classList.add('hidden');
  chatScreen.classList.remove('hidden');
  updateUserUI();
  setupChatListeners();
  setupSidebarListeners();
  setupToolListeners();
  setupPanelListeners();
  msgInput.focus();
  $('menu-btn').style.display = 'flex';
}

function updateUserUI() {
  const u = state.user;
  if (!u) return;
  $('sidebar-name').textContent  = u.name;
  $('sidebar-type').textContent  = u.type === 'google' ? 'Google Account' : 'Guest Account';
  $('topbar-user').textContent   = u.name;
  const av = $('sidebar-avatar');
  if (u.avatar) {
    av.innerHTML = `<img src="${u.avatar}" alt="${u.name}">`;
  } else {
    av.textContent = u.name[0].toUpperCase();
  }
}

// ===== CHAT LISTENERS =====
function setupChatListeners() {
  sendBtn.addEventListener('click', handleSend);
  msgInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  });
  msgInput.addEventListener('input', () => {
    msgInput.style.height = 'auto';
    msgInput.style.height = Math.min(msgInput.scrollHeight, 120) + 'px';
  });
  document.querySelectorAll('.qa-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      msgInput.value = btn.dataset.msg;
      handleSend();
    });
  });
  $('voice-btn').addEventListener('click', toggleVoice);
}

// ===== SIDEBAR LISTENERS =====
function setupSidebarListeners() {
  $('menu-btn').addEventListener('click', openSidebar);
  $('sidebar-close').addEventListener('click', closeSidebar);
  overlay.addEventListener('click', closeSidebar);
  $('logout-btn').addEventListener('click', logout);
  $('nav-chat').addEventListener('click', () => { closeSidebar(); });
  $('nav-history').addEventListener('click', () => { closeSidebar(); openPanel(historyPanel); renderHistory(); });
  $('nav-settings').addEventListener('click', () => { closeSidebar(); openPanel(settingsPanel); });
  $('nav-help').addEventListener('click', () => { closeSidebar(); openPanel(helpPanel); });
}

function openSidebar()  { sidebar.classList.add('open'); overlay.classList.remove('hidden'); }
function closeSidebar() { sidebar.classList.remove('open'); overlay.classList.add('hidden'); }

// ===== TOOL LISTENERS =====
function setupToolListeners() {
  $('clear-tool').addEventListener('click', clearChat);
}

// ===== PANEL LISTENERS =====
function setupPanelListeners() {
  $('history-close').addEventListener('click',  () => closePanel(historyPanel));
  $('settings-close').addEventListener('click', () => closePanel(settingsPanel));
  $('help-close').addEventListener('click',     () => closePanel(helpPanel));

  // Theme
  document.querySelectorAll('.theme-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.theme-opt').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.theme = btn.dataset.theme;
      applyTheme(state.theme);
      saveState();
    });
  });

  // Font size
  const slider = $('font-slider');
  slider.addEventListener('input', () => {
    state.fontSize = parseInt(slider.value);
    applyFontSize(state.fontSize);
    $('font-label').textContent = state.fontSize + 'px';
    saveState();
  });
  slider.value = state.fontSize;
  $('font-label').textContent = state.fontSize + 'px';

  // Clear history
  $('clear-history-btn').addEventListener('click', () => {
    state.chatHistory = [];
    saveState();
    toast('History cleared', 'success');
  });

}

function openPanel(panel)  { panel.classList.remove('hidden'); }
function closePanel(panel) { panel.classList.add('hidden'); }

// ===== THEME & FONT =====
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('.theme-opt').forEach(b => {
    b.classList.toggle('active', b.dataset.theme === theme);
  });
}
function applyFontSize(size) {
  messages.style.fontSize = size + 'px';
}

// ===== SEND MESSAGE =====
async function handleSend() {
  const text = msgInput.value.trim();
  if (!text) return;
  msgInput.value = '';
  msgInput.style.height = 'auto';
  sendBtn.disabled = true;

  chatWelcome.style.display = 'none';
  addMessage('user', text);
  showTyping();

  try {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history: state.history.slice(-14) })
    });
    const data = await r.json();
    hideTyping();

    if (data.error) { addMessage('bot', `Error: ${data.error}`); }
    else {
      const reply = data.reply;
      // Check for special triggers
      if (reply.startsWith('__WEATHER__:')) {
        const loc = reply.slice(12);
        await fetchWeatherAndShow(loc);
      } else if (reply.startsWith('__NEWS__:')) {
        const topic = reply.slice(9);
        await fetchNewsAndShow(topic);
      } else if (reply.startsWith('__WIKI__:')) {
        const topic = reply.slice(9);
        addMessage('bot', `Here's a Wikipedia search for **${topic}**:`);
        addLinkMessage(`https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(topic)}`, `Wikipedia: ${topic}`);
      } else {
        addMessage('bot', reply);
      }
      // Save to history
      state.history.push({ role:'user', content:text });
      state.history.push({ role:'assistant', content: reply.startsWith('__') ? '[action]' : reply });
      state.chatHistory.unshift({ q:text, a:reply.startsWith('__') ? '[see above]' : reply.slice(0,120), time:new Date().toLocaleString() });
      saveState();
    }
  } catch(e) {
    hideTyping();
    addMessage('bot', 'Could not reach the server. Make sure it is running.');
  }
  sendBtn.disabled = false;
}

// ===== RENDER MESSAGES =====
function addMessage(role, text) {
  const wrap = document.createElement('div');
  wrap.className = `msg-wrap ${role}`;

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML = formatText(text);

  const time = document.createElement('div');
  time.className = 'msg-time';
  time.textContent = new Date().toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' });

  wrap.appendChild(bubble);
  wrap.appendChild(time);
  messages.appendChild(wrap);
  scrollBottom();
}

function addWeatherMessage(data) {
  const wrap = document.createElement('div');
  wrap.className = 'msg-wrap bot';
  const emoji = data.isDay ? '☀️' : '🌙';
  wrap.innerHTML = `
    <div class="msg-bubble" style="padding:0;background:none;border:none;">
      <div class="weather-card">
        <div class="wc-loc">${emoji} ${data.location}</div>
        <div class="wc-temp">${data.temp}°C</div>
        <div class="wc-cond">${data.condition}</div>
        <div class="wc-wind"><i class="fas fa-wind"></i> ${data.windspeed} km/h</div>
      </div>
    </div>
    <div class="msg-time">${new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</div>
  `;
  messages.appendChild(wrap);
  scrollBottom();
}

function addNewsMessage(articles, topic) {
  const wrap = document.createElement('div');
  wrap.className = 'msg-wrap bot';
  const items = articles.map(a => `
    <div class="news-item">
      <a href="${a.url}" target="_blank">${a.title}</a>
      <div class="news-meta">${a.source} · ${new Date(a.publishedAt).toLocaleDateString()}</div>
    </div>
  `).join('');
  wrap.innerHTML = `
    <div class="msg-bubble" style="padding:0;background:none;border:none;max-width:340px;">
      <div style="font-size:0.78rem;color:var(--text2);margin-bottom:6px;">News: ${topic}</div>
      <div class="news-list">${items}</div>
    </div>
    <div class="msg-time">${new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</div>
  `;
  messages.appendChild(wrap);
  scrollBottom();
}

function addLinkMessage(url, label) {
  const wrap = document.createElement('div');
  wrap.className = 'msg-wrap bot';
  wrap.innerHTML = `<div class="msg-bubble"><a href="${url}" target="_blank">🔗 ${label}</a></div>`;
  messages.appendChild(wrap);
  scrollBottom();
}

function formatText(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

function showTyping() { typingInd.classList.remove('hidden'); scrollBottom(); }
function hideTyping() { typingInd.classList.add('hidden'); }
function scrollBottom() { chatArea.scrollTop = chatArea.scrollHeight; }

// ===== WEATHER =====
async function fetchWeatherAndShow(location) {
  try {
    const r = await fetch('/api/weather', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ location })
    });
    const data = await r.json();
    if (data.error) { addMessage('bot', `Weather error: ${data.error}`); return; }
    addMessage('bot', `Here's the current weather for **${data.location}**:`);
    addWeatherMessage(data);
  } catch(e) {
    addMessage('bot', 'Could not fetch the weather. Make sure the server is running.');
  }
}

// ===== NEWS =====
async function fetchNewsAndShow(topic) {
  try {
    const r = await fetch('/api/news', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ query: topic })
    });
    const data = await r.json();
    if (data.fallback) {
      addMessage('bot', `No GNews key set. Here's a Google News link for **${topic}**:`);
      addLinkMessage(data.url, `Google News: ${topic}`);
      return;
    }
    if (data.error) { addMessage('bot', `News error: ${data.error}`); return; }
    addNewsMessage(data.articles, topic);
  } catch(e) {
    addMessage('bot', 'Could not fetch news. Make sure the server is running.');
  }
}

// ===== VOICE INPUT =====
let recognition = null;
let isRecording = false;

function toggleVoice() {
  const btn = $('voice-btn');
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) { toast('Voice input not supported on this browser', 'error'); return; }

  if (isRecording) {
    recognition?.stop();
    isRecording = false;
    btn.classList.remove('recording');
    btn.querySelector('i').className = 'fas fa-microphone';
    return;
  }

  recognition = new SpeechRecognition();
  recognition.lang = 'en-US';
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    isRecording = true;
    btn.classList.add('recording');
    btn.querySelector('i').className = 'fas fa-microphone-slash';
    toast('Listening…', 'info');
  };

  recognition.onresult = e => {
    const transcript = Array.from(e.results).map(r => r[0].transcript).join('');
    msgInput.value = transcript;
    msgInput.style.height = 'auto';
    msgInput.style.height = Math.min(msgInput.scrollHeight, 120) + 'px';
  };

  recognition.onend = () => {
    isRecording = false;
    btn.classList.remove('recording');
    btn.querySelector('i').className = 'fas fa-microphone';
  };

  recognition.onerror = e => {
    isRecording = false;
    btn.classList.remove('recording');
    btn.querySelector('i').className = 'fas fa-microphone';
    if (e.error !== 'aborted') toast('Voice error: ' + e.error, 'error');
  };

  recognition.start();
}

// ===== HISTORY PANEL =====
function renderHistory() {
  if (!state.chatHistory.length) {
    historyList.innerHTML = '<div class="history-empty"><i class="fas fa-history"></i><br>No history yet</div>';
    return;
  }
  historyList.innerHTML = state.chatHistory.map((h, i) => `
    <div class="history-entry" data-idx="${i}">
      <div class="he-q">${escHtml(h.q)}</div>
      <div class="he-a">${escHtml(h.a?.replace(/\*\*/g,''))}</div>
      <div class="he-t">${h.time}</div>
    </div>
  `).join('');
  historyList.querySelectorAll('.history-entry').forEach(el => {
    el.addEventListener('click', () => {
      const h = state.chatHistory[parseInt(el.dataset.idx)];
      msgInput.value = h.q;
      closePanel(historyPanel);
      msgInput.focus();
    });
  });
}

// ===== CLEAR CHAT =====
function clearChat() {
  messages.innerHTML = '';
  state.history = [];
  chatWelcome.style.display = 'block';
  toast('Chat cleared', 'success');
}

// ===== LOGOUT =====
function logout() {
  state.user  = null;
  state.token = null;
  state.history = [];
  saveState();
  chatScreen.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  messages.innerHTML = '';
  chatWelcome.style.display = 'block';
  closeSidebar();
  initGoogleSignIn();
  toast('Signed out', 'info');
}

// ===== TOAST =====
function toast(msg, type='info') {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  toastContainer.appendChild(t);
  setTimeout(() => { t.style.opacity='0'; t.style.transition='opacity 0.3s'; setTimeout(()=>t.remove(), 300); }, 3000);
}

// ===== UTILS =====
function escHtml(s) {
  return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
