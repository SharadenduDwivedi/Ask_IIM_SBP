const $ = selector => document.querySelector(selector);
const input = $('#input'), send = $('#send'), conversation = $('#conversation'), scroll = $('#chatScroll');
const welcome = $('#welcome').cloneNode(true);
const STORAGE = 'sambalpur-assist-conversations-v1';
let state;
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null');
  state = saved && Array.isArray(saved.chats) ? saved : {activeId: null, chats: []};
} catch { state = {activeId: null, chats: []}; }
if (!state.chats.some(chat => chat.id === state.activeId)) state.activeId = null;
const pending = new Set();

function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}
function save() {
  try { localStorage.setItem(STORAGE, JSON.stringify(state)); }
  catch { $('#sidebarStatus').textContent = 'Browser storage full; chats may not be saved'; }
}
function active() { return state.chats.find(chat => chat.id === state.activeId); }
function titleFrom(text) {
  const first = text.replace(/\s+/g, ' ').trim().match(/^.*?[.!?](?=\s|$)/)?.[0];
  return first || text.replace(/\s+/g, ' ').trim();
}
function closeSidebar() { $('#sidebar').classList.remove('open'); $('#overlay').classList.remove('show'); }
function listChats() {
  const list = $('#chatList'); list.replaceChildren();
  $('#chatCount').textContent = state.chats.length || '';
  if (!state.chats.length) list.append(node('p', 'chat-empty', 'Your conversations will appear here.'));
  for (const chat of [...state.chats].sort((a,b) => b.updated - a.updated)) {
    const button = node('button', `chat-item${chat.id === state.activeId ? ' active' : ''}`);
    button.type = 'button'; button.title = chat.title; button.setAttribute('aria-current', chat.id === state.activeId ? 'page' : 'false');
    button.append(node('span', 'chat-item-icon', '▤'));
    const copy = node('span', 'chat-item-copy'); copy.append(node('strong', '', chat.title), node('small', '', new Date(chat.updated).toLocaleDateString(undefined, {month:'short', day:'numeric'})));
    button.append(copy); button.addEventListener('click', () => openChat(chat.id)); list.append(button);
  }
}
function updateComposer() { send.disabled = !input.value.trim() || pending.has(state.activeId); }
function openChat(id) {
  state.activeId = id; save(); listChats();
  const chat = active(); $('#activeTitle').textContent = chat?.title || 'New conversation';
  conversation.replaceChildren();
  if (!chat?.messages.length) {
    conversation.append(welcome.cloneNode(true));
    conversation.querySelectorAll('[data-question]').forEach(button => button.addEventListener('click', () => ask(button.dataset.question)));
  } else {
    for (const item of chat.messages) item.role === 'user' ? renderUser(item.content) : renderAssistant(item);
    if (pending.has(chat.id)) showTyping(assistantFrame());
  }
  input.value = ''; input.style.height = 'auto'; updateComposer(); closeSidebar();
  requestAnimationFrame(() => scroll.scrollTop = scroll.scrollHeight);
}
function newChat() {
  const current = active();
  if (current && !current.messages.length) { openChat(current.id); input.focus(); return; }
  const id = crypto.randomUUID();
  state.chats.unshift({id, title:'New conversation', updated:Date.now(), messages:[]});
  openChat(id); input.focus();
}
function messageList() {
  let list = conversation.querySelector('.messages');
  if (!list) { conversation.replaceChildren(); list = node('div', 'messages'); conversation.append(list); }
  return list;
}
function bottom() { scroll.scrollTop = scroll.scrollHeight; }
function renderUser(text) {
  const row = node('div', 'message user-message'); row.append(node('div', 'user-bubble', text)); messageList().append(row); bottom();
}
function assistantFrame() {
  const row = node('div', 'message assistant-row'); row.append(node('div', 'assistant-avatar', '✦'));
  const content = node('div', 'assistant-content'); row.append(content); messageList().append(row); bottom(); return content;
}
function showTyping(content) { const indicator = node('div', 'typing'); for (let i=0; i<3; i++) indicator.append(node('i')); content.append(indicator); return content; }
function cleanMath(text) {
  if (!text) return '';
  const map = {
    '\\\\ge(?:q)?': '≥', '\\\\le(?:q)?': '≤', '\\\\neq': '≠', '\\\\approx': '≈',
    '\\\\times': '×', '\\\\div': '÷', '\\\\pm': '±', '\\\\rightarrow': '→', '\\\\to': '→',
    '\\\\%': '%', '\\\\cdot': '·'
  };
  let out = text;
  for (const [pat, sym] of Object.entries(map)) {
    out = out.replace(new RegExp(`\\$?${pat}\\$?`, 'g'), sym);
  }
  return out.replace(/\$([^$]{1,40})\$/g, '$1');
}
function renderAnswer(content, data) {
  content.replaceChildren();
  if (data.escalation?.urgent) {
    const alert = node('section', 'emergency-banner');
    alert.setAttribute('role', 'alert');
    alert.append(node('strong', '', 'EMERGENCY · CALL NOW'), node('p', '', data.answer || 'Call local emergency services immediately.'));
    content.append(alert);
  } else {
    const cleanText = cleanMath(data.answer || 'I could not complete that answer.');
    content.append(node('p', '', cleanText));
    if (window.speechSynthesis && data.answer) {
      const actions = node('div', 'answer-actions');
      const tts = node('button', 'tts-btn', '🔊 Listen');
      tts.type = 'button';
      tts.addEventListener('click', () => {
        if (window.speechSynthesis.speaking) {
          window.speechSynthesis.cancel();
          tts.textContent = '🔊 Listen';
          return;
        }
        const u = new SpeechSynthesisUtterance(data.answer.replace(/\[S\d+\]/g, ''));
        u.lang = 'en-IN';
        u.onend = () => { tts.textContent = '🔊 Listen'; };
        u.onerror = () => { tts.textContent = '🔊 Listen'; };
        tts.textContent = '⏹ Stop';
        window.speechSynthesis.speak(u);
      });
      actions.append(tts);
      for (const [vote, label] of [['up', '👍'], ['down', '👎']]) {
        const fb = node('button', 'tts-btn fb-btn', label);
        fb.type = 'button';
        fb.addEventListener('click', () => {
          actions.querySelectorAll('.fb-btn').forEach(b => { b.disabled = true; b.classList.remove('active'); });
          fb.classList.add('active');
          fetch('/api/feedback', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({vote})}).catch(() => {});
        });
        actions.append(fb);
      }
      content.append(actions);
    }
  }
  if (data.sources?.length) {
    const card = node('section', 'meta-card'); card.append(node('div', 'meta-heading', 'SOURCES FROM APPROVED DOCUMENTS'));
    for (const source of data.sources) {
      const item = node('div', 'source-item'); const link = node('a', 'source-link', `[${source.label}] ${source.document}`);
      link.href = `/api/source/${source.id}#page=${source.page}`; link.target = '_blank'; link.rel = 'noopener noreferrer';
      item.append(link, node('span', '', ` · Page ${source.page}`));
      const details = node('details'); details.append(node('summary', '', 'View supporting excerpt'), node('p', '', source.excerpt)); item.append(details); card.append(item);
    }
    content.append(card);
  }
  if (data.escalation) {
    const card = node('section', `meta-card escalation${data.escalation.urgent ? ' emergency' : ''}`); card.append(node('div', 'meta-heading', data.escalation.urgent ? 'IMMEDIATE HUMAN HELP' : 'HUMAN SUPPORT'), node('p', '', data.escalation.message || 'Please contact an appropriate IIM Sambalpur office.'));
    for (const c of data.escalation.contacts || (data.escalation.contact ? [data.escalation.contact] : [])) {
      const entry = node('div', 'contact-entry');
      entry.append(node('strong', '', [c.office, c.person].filter(Boolean).join(' · ')));
      if (c.description) entry.append(node('small', '', c.description));
      if (c.phone) { const a = node('a', data.escalation.urgent && c.phone === '112' ? 'call-button' : 'contact-phone', 'Call ' + c.phone + (c.extension ? ' ext. ' + c.extension : '')); a.href = 'tel:' + c.phone.replace(/[^+\d]/g, ''); entry.append(a); }
      if (c.email) { const a = node('a', 'contact-email', c.email); a.href = 'mailto:' + c.email; entry.append(a); }
      if (c.source) { const a = node('a', 'contact-source', 'View official source'); a.href = c.source; a.target = '_blank'; a.rel = 'noopener noreferrer'; entry.append(a); }
      card.append(entry);
    }
    content.append(card);
  }
  if (data.suggested_topic) {
    const wrap = node('div', 'followup-chips');
    const yesBtn = node('button', 'followup-chip', 'YES');
    yesBtn.type = 'button';
    yesBtn.addEventListener('click', () => ask(data.suggested_topic));
    const noBtn = node('button', 'followup-chip', 'NO');
    noBtn.type = 'button';
    noBtn.addEventListener('click', () => {
      wrap.remove();
      content.append(node('p', '', 'Nothing is found regarding the original query.'));
    });
    wrap.append(yesBtn, noBtn);
    content.append(wrap);
  }
  if (data.follow_ups?.length) {
    const wrap = node('div', 'followup-chips');
    for (const q of data.follow_ups) {
      const chip = node('button', 'followup-chip', q);
      chip.type = 'button';
      chip.addEventListener('click', () => ask(q));
      wrap.append(chip);
    }
    content.append(wrap);
  }
  bottom();
}
function renderAssistant(item) {
  const content = assistantFrame();
  if (item.data) renderAnswer(content, item.data);
  else content.append(node('p', 'error', item.content || 'Something went wrong.'));
  return content;
}
async function ask(text) {
  text = text.trim(); if (!text) return;
  if (!active()) newChat();
  const chat = active(); if (pending.has(chat.id)) return;
  const history = chat.messages.slice(-12).map(item => ({role:item.role, content:item.content}));
  pending.add(chat.id); input.value = ''; input.style.height = 'auto'; updateComposer();
  if (!chat.messages.length) chat.title = titleFrom(text);
  chat.messages.push({role:'user', content:text}); chat.updated = Date.now(); save(); listChats(); $('#activeTitle').textContent = chat.title;
  renderUser(text);
  const content = showTyping(assistantFrame()); bottom();
  const slowTimer = setTimeout(() => { if (content.isConnected) content.textContent = 'This is taking a bit longer, please wait...'; }, 3500);
  try {
    const response = await fetch('/api/chat', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({message:text, history})});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || 'The service is unavailable.');
    chat.messages.push({role:'assistant', content:data.answer, data});
    if (state.activeId === chat.id) { if (content.isConnected) renderAnswer(content, data); else openChat(chat.id); }
  } catch (error) {
    const message = error.message || 'Something went wrong. Please try again.';
    chat.messages.push({role:'assistant', content:message});
    if (state.activeId === chat.id) { if (content.isConnected) content.replaceChildren(node('p', 'error', message)); else openChat(chat.id); }
  } finally {
    clearTimeout(slowTimer);
    pending.delete(chat.id); chat.updated = Date.now(); save(); listChats(); updateComposer(); bottom();
  }
}
input.addEventListener('input', () => { updateComposer(); input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 170) + 'px'; });
input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); ask(input.value); } });
send.addEventListener('click', () => ask(input.value));
$('#newChat').addEventListener('click', newChat);
async function checkAuth() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    if (data.auth_required && !data.authenticated) $('#authGate').hidden = false;
    if (data.auth_required && data.authenticated) $('#signOut').hidden = false;
  } catch {}
}
$('#authForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#authError'); err.hidden = true;
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username: $('#authUser').value.trim(), password: $('#authPass').value})
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Invalid username or password.');
    $('#authGate').hidden = true;
    $('#signOut').hidden = false;
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  }
});
$('#signOut')?.addEventListener('click', async () => {
  await fetch('/api/logout', {method: 'POST'});
  $('#signOut').hidden = true;
  $('#authGate').hidden = false;
});
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRec) {
  const mic = $('#mic');
  mic.hidden = false;
  let rec = null;
  mic.addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    mic.classList.add('recording');
    rec.onresult = e => {
      const t = e.results[0]?.[0]?.transcript || '';
      if (t) { input.value = (input.value ? input.value + ' ' : '') + t; updateComposer(); }
    };
    rec.onend = () => { mic.classList.remove('recording'); rec = null; };
    rec.onerror = () => { mic.classList.remove('recording'); rec = null; };
    rec.start();
  });
}
checkAuth();
$('#menu').addEventListener('click', () => { $('#sidebar').classList.toggle('open'); $('#overlay').classList.toggle('show'); });
const overlay = node('div', 'mobile-overlay'); overlay.id = 'overlay'; document.body.append(overlay); overlay.addEventListener('click', closeSidebar);
if (state.activeId) openChat(state.activeId); else newChat();
fetch('/api/status').then(r => r.json()).then(s => { $('#sidebarStatus').textContent = s.passages ? `${s.passages} approved passages indexed` : 'Awaiting approved documents'; if (s.ready) $('.status-dot').classList.add('ready'); }).catch(() => { $('#sidebarStatus').textContent = 'Service unavailable'; });

const chatSearch = $('#chatSearch');
if (chatSearch) {
  chatSearch.addEventListener('input', () => {
    const q = chatSearch.value.trim().toLowerCase();
    for (const item of $('#chatList').children) {
      item.style.display = !q || item.textContent.toLowerCase().includes(q) ? '' : 'none';
    }
  });
}
const themeBtn = $('#themeToggle');
function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (themeBtn) themeBtn.textContent = dark ? '☀️' : '🌙';
  localStorage.setItem('sbp_theme', dark ? 'dark' : 'light');
}
applyTheme(localStorage.getItem('sbp_theme') === 'dark');
themeBtn?.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme !== 'dark'));
