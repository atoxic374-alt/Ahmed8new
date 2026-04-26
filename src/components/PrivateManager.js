// Private Manager — real-time multi-account chat-style DM viewer.
import { buildAccountPicker } from '../utils/accountPicker.js';
import { showNotification } from '../utils/ui.js';
import { listClientsList } from '../utils/discord.js';
import { t } from '../utils/i18n.js';
import { icon } from '../utils/icons.js';

export class PrivateManager {
  constructor(contentArea) {
    this.contentArea = contentArea;
    this.account = null;          // null => use active
    this.botsOnly = false;
    this.search = '';
    this.dms = [];                // [{id, username, displayName, avatar, bot, unread, preview, ts}]
    this.activeDM = null;         // dm object
    this.messages = [];
    this.currentUserId = null;
    this.es = null;               // EventSource
    this.connState = 'connecting';// 'connecting' | 'live' | 'down'
    this.sending = false;
    this.unread = new Map();      // channelId -> count
    this._initialized = false;
  }

  async init() {
    this._initialized = true;
    await this.render();
    this.connectStream();
  }

  async refresh() {
    await this.render();
  }

  // ─── SSE realtime
  connectStream() {
    this.disconnectStream();
    const q = this.account ? `?account=${encodeURIComponent(this.account)}` : '';
    this.connState = 'connecting';
    this.updateConnPill();
    try {
      const es = new EventSource('/api/private/stream' + q);
      this.es = es;
      es.onopen = () => { this.connState = 'live'; this.updateConnPill(); };
      es.onerror = () => { this.connState = 'down'; this.updateConnPill(); };
      es.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === 'dm') this.onIncomingDM(data);
        } catch (e) {}
      };
    } catch (e) {
      this.connState = 'down'; this.updateConnPill();
    }
  }

  disconnectStream() {
    if (this.es) { try { this.es.close(); } catch (e) {} this.es = null; }
  }

  updateConnPill() {
    const el = document.getElementById('pm-conn');
    if (!el) return;
    el.classList.remove('live', 'down');
    if (this.connState === 'live') el.classList.add('live');
    if (this.connState === 'down') el.classList.add('down');
    el.querySelector('.pm-conn-text').textContent =
      this.connState === 'live' ? t('pm.connected') :
      this.connState === 'down' ? t('pm.disconnected') :
      t('pm.connecting');
  }

  onIncomingDM(data) {
    // Update list (find or insert)
    const idx = this.dms.findIndex(d => d.id === data.channelId);
    if (idx >= 0) {
      const it = this.dms[idx];
      it.preview = data.message.content;
      it.ts = data.message.ts;
      if (!data.fromMe && (!this.activeDM || this.activeDM.id !== data.channelId)) it.unread = (it.unread || 0) + 1;
      this.dms.splice(idx, 1); this.dms.unshift(it);
    } else if (!data.fromMe) {
      this.dms.unshift({
        id: data.channelId,
        userId: data.userId,
        username: data.username || 'Unknown',
        displayName: data.username || 'Unknown',
        avatar: data.avatar,
        bot: false,
        unread: 1,
        preview: data.message.content,
        ts: data.message.ts
      });
    }
    this.renderList();

    // If active chat, append
    if (this.activeDM && this.activeDM.id === data.channelId) {
      this.messages.push({
        id: data.message.id,
        content: data.message.content,
        ts: data.message.ts,
        author: data.message.author
      });
      this.renderChatBody();
      this.markAsRead(data.channelId);
    } else if (!data.fromMe) {
      this.flashToast(`${t('pm.new_msg')} @${data.username || ''}`, data.channelId);
    }
  }

  flashToast(text, channelId) {
    const old = document.getElementById('pm-toast');
    if (old) old.remove();
    const div = document.createElement('div');
    div.id = 'pm-toast';
    div.className = 'pm-toast';
    div.innerHTML = `${icon('bell')} <span>${this.escHtml(text)}</span>`;
    div.onclick = () => {
      const dm = this.dms.find(d => d.id === channelId);
      if (dm) this.openChat(dm);
      div.remove();
    };
    document.body.appendChild(div);
    setTimeout(() => { try { div.remove(); } catch (e) {} }, 4500);
  }

  // ─── Render
  async render() {
    this.contentArea.innerHTML = `
      <div class="mm-page pm-page">
        <div class="mm-header">
          <div class="mm-title-row">
            <span class="mm-icon">${icon('message')}</span>
            <div>
              <h2 class="mm-title">${t('pm.title')}</h2>
              <p class="mm-subtitle">${t('pm.subtitle')}</p>
            </div>
          </div>
        </div>

        <div class="pm-toolbar" id="pm-toolbar"></div>

        <div class="pm-shell ${this.activeDM ? 'has-active' : ''}" id="pm-shell">
          <div class="pm-list" id="pm-list"><div class="mm-info-row mm-muted">${t('common.loading')}</div></div>
          <div class="pm-chat" id="pm-chat">${this.renderChat()}</div>
        </div>
      </div>
    `;

    const toolbar = this.contentArea.querySelector('#pm-toolbar');
    const picker = await buildAccountPicker({ selectId: 'pm-acct', selected: this.account });

    toolbar.innerHTML = `
      ${picker.html}
      <label class="toggle-pill ${this.botsOnly ? 'on' : ''}" id="pm-bots">
        ${icon('bot')} <span>${t('pm.bots_only')}</span>
        <input type="checkbox" ${this.botsOnly ? 'checked' : ''}>
      </label>
      <input type="text" class="pm-search" id="pm-search" placeholder="${t('pm.search_dm')}" value="${this.escAttr(this.search)}">
      <span class="pm-status" id="pm-conn"><span class="pm-dot"></span><span class="pm-conn-text">${t('pm.connecting')}</span></span>
    `;
    picker.bind(toolbar, (val) => {
      this.account = val;
      this.activeDM = null; this.messages = [];
      this.connectStream();
      this.loadList();
      this.renderChatPane();
    });
    toolbar.querySelector('#pm-bots').addEventListener('click', (e) => {
      e.preventDefault();
      this.botsOnly = !this.botsOnly;
      this.loadList();
      toolbar.querySelector('#pm-bots').classList.toggle('on', this.botsOnly);
    });
    toolbar.querySelector('#pm-search').addEventListener('input', (e) => {
      this.search = e.target.value || '';
      this.renderList();
    });
    this.updateConnPill();

    await this.loadList();
  }

  async loadList() {
    const el = this.contentArea.querySelector('#pm-list');
    if (!el) return;
    el.innerHTML = `<div class="mm-info-row mm-muted">${t('common.loading')}</div>`;
    try {
      const r = await window.electronAPI.privateDMs(this.account, this.botsOnly);
      if (!r.success) {
        el.innerHTML = `<div class="pm-list-empty">${t('pm.no_accounts')}</div>`;
        return;
      }
      this.dms = r.dms || [];
      this.renderList();
    } catch (e) {
      el.innerHTML = `<div class="pm-list-empty">${this.escHtml(e.message)}</div>`;
    }
  }

  renderList() {
    const el = this.contentArea.querySelector('#pm-list');
    if (!el) return;
    let items = this.dms;
    if (this.search.trim()) {
      const q = this.search.trim().toLowerCase();
      items = items.filter(d =>
        (d.username || '').toLowerCase().includes(q) ||
        (d.displayName || '').toLowerCase().includes(q));
    }
    if (!items.length) {
      el.innerHTML = `<div class="pm-list-empty">${t('pm.empty')}</div>`;
      return;
    }
    el.innerHTML = items.map(d => `
      <div class="pm-list-item ${this.activeDM?.id === d.id ? 'active' : ''}" data-id="${d.id}" onclick="window.privateManager.openChatById('${d.id}')">
        <div class="pm-list-avatar"><img src="${d.avatar}" alt="" onerror="this.src='/discord.png'"></div>
        <div class="pm-list-meta">
          <div class="pm-list-name">
            ${this.escHtml(d.displayName)}
            ${d.bot ? `<span class="pm-bot-tag">${icon('bot')} BOT</span>` : ''}
          </div>
          <div class="pm-list-handle">${this.escHtml(d.preview || ('@' + d.username))}</div>
        </div>
        ${d.unread > 0 ? `<span class="pm-unread-dot" title="${d.unread} ${t('pm.unread')}">${d.unread > 9 ? '9+' : d.unread}</span>` : ''}
      </div>
    `).join('');
  }

  openChatById(id) {
    const dm = this.dms.find(d => d.id === id);
    if (dm) this.openChat(dm);
  }

  async openChat(dm) {
    this.activeDM = dm;
    dm.unread = 0;
    this.messages = [];
    this.renderList();
    document.getElementById('pm-shell')?.classList.add('has-active');
    this.renderChatPane();
    try {
      const r = await window.electronAPI.privateMessages(this.account, dm.id);
      if (r.success) {
        this.currentUserId = r.currentUserId;
        this.messages = r.messages || [];
        this.renderChatBody();
        this.markAsRead(dm.id);
      }
    } catch (e) {}
  }

  closeChat() {
    this.activeDM = null;
    this.messages = [];
    document.getElementById('pm-shell')?.classList.remove('has-active');
    this.renderChatPane();
  }

  renderChatPane() {
    const el = this.contentArea.querySelector('#pm-chat');
    if (el) el.innerHTML = this.renderChat();
  }

  renderChat() {
    if (!this.activeDM) {
      return `<div class="pm-chat-empty">${icon('message')} <span>${t('pm.no_chat')}</span></div>`;
    }
    const d = this.activeDM;
    return `
      <div class="pm-chat-head">
        <button class="pm-back" onclick="window.privateManager.closeChat()" title="${t('common.back')}">${icon('arrow_left')}</button>
        <div class="pm-list-avatar"><img src="${d.avatar}" alt="" onerror="this.src='/discord.png'"></div>
        <div>
          <div class="pm-chat-title">${this.escHtml(d.displayName)}${d.bot ? ` <span class="pm-bot-tag">${icon('bot')} BOT</span>` : ''}</div>
          <div class="pm-chat-sub">@${this.escHtml(d.username)}</div>
        </div>
      </div>
      <div class="pm-chat-body" id="pm-chat-body">${this.renderMessages()}</div>
      <div class="pm-composer">
        <textarea id="pm-input" rows="1" placeholder="${t('pm.type_msg')}"></textarea>
        <button id="pm-send" onclick="window.privateManager.send()">${icon('send')} ${t('pm.send')}</button>
      </div>
    `;
  }

  renderChatBody() {
    const el = this.contentArea.querySelector('#pm-chat-body');
    if (!el) return;
    el.innerHTML = this.renderMessages();
    el.scrollTop = el.scrollHeight;
  }

  renderMessages() {
    if (!this.messages.length) {
      return `<div class="pm-chat-empty-msgs">${t('pm.empty_msg')}</div>`;
    }
    const oldest = this.messages[0];
    const loadMore = oldest ? `<button class="pm-load-more" onclick="window.privateManager.loadOlder('${oldest.id}')">${t('pm.load_more')}</button>` : '';
    const rows = this.messages.map(m => {
      const me = m.author?.id === this.currentUserId;
      return `
        <div class="pm-msg-row ${me ? 'me' : 'them'}">
          <div class="pm-msg-bubble">${this.escHtml(m.content || '')}</div>
          <div class="pm-msg-time">${this.fmtTime(m.ts)}</div>
        </div>
      `;
    }).join('');
    return loadMore + rows;
  }

  async loadOlder(beforeId) {
    if (!this.activeDM) return;
    try {
      const r = await window.electronAPI.privateMessages(this.account, this.activeDM.id, beforeId);
      if (r.success && (r.messages || []).length) {
        const body = this.contentArea.querySelector('#pm-chat-body');
        const prevH = body?.scrollHeight || 0;
        this.messages = [...r.messages, ...this.messages];
        this.renderChatBody();
        if (body) body.scrollTop = body.scrollHeight - prevH;
      }
    } catch (e) {}
  }

  async send() {
    if (this.sending || !this.activeDM) return;
    const input = document.getElementById('pm-input');
    const text = (input?.value || '').trim();
    if (!text) return;
    this.sending = true;
    const sendBtn = document.getElementById('pm-send');
    if (sendBtn) sendBtn.disabled = true;
    try {
      const r = await window.electronAPI.privateSend(this.account, this.activeDM.id, text);
      if (r.success) {
        this.messages.push({
          id: r.id, content: text, ts: r.ts || Date.now(),
          author: { id: this.currentUserId, username: t('pm.you') }
        });
        if (input) input.value = '';
        this.renderChatBody();
      } else {
        showNotification(`${t('pm.send_failed')}: ${r.error || ''}`);
      }
    } catch (e) {
      showNotification(`${t('pm.send_failed')}: ${e.message}`);
    } finally {
      this.sending = false;
      if (sendBtn) sendBtn.disabled = false;
    }
  }

  async markAsRead(channelId) {
    try { await window.electronAPI.privateMarkRead(this.account, channelId); } catch (e) {}
  }

  fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    if (sameDay) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  escHtml(s = '') { return String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c])); }
  escAttr(s = '') { return this.escHtml(s); }
}
