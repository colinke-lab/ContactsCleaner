const {
  SERVER_URL,
  MAX_VIDEO_BYTES,
  I18N,
  INTAKE_COACH_PROMPT_ZH,
  INTAKE_COACH_PROMPT_EN,
  isIntakePromptContent,
  localizeCoachThreadContent,
  SOUL_MEMORY_ZH_TO_EN_RULES,
} = require('./caliber-constants.js');

/** 与 reference_web.html 中 localStorage 键一致 */
const STORAGE_KEY_LANG = 'caliber_lang';
const STORAGE_KEY_LAST_DISPLAY_USERNAME = 'caliber_last_display_username';

function feedbackStorageKey(userId) {
  return 'caliber_feedback_' + userId;
}

/**
 * 小程序无 window.crypto.subtle：使用 reference 中 SHA-256 分支之后的 fallback
 *（逐字符 charCode → 十六进制，前缀 webm:，总长截断至 128）
 */
function displayNameToExternalUserId(displayName) {
  const t = String(displayName || '').trim();
  if (!t) return null;
  let hexRun = '';
  for (let i = 0; i < t.length; i++) {
    hexRun += t.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return ('webm:' + hexRun).slice(0, 128);
}

function getStorageString(key, defaultValue) {
  try {
    const v = wx.getStorageSync(key);
    if (v === '' || v === undefined || v === null) return defaultValue;
    return String(v);
  } catch (_) {
    return defaultValue;
  }
}

function setStorageString(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {
    console.error('setStorageSync', key, e);
  }
}

/** 首次进入且用户未手动切换过语言时，与微信/系统语言对齐 */
function detectSystemLang() {
  try {
    const info =
      typeof wx.getAppBaseInfo === 'function' ? wx.getAppBaseInfo() : wx.getSystemInfoSync();
    const lang = String(info.language || info.hostLanguage || '').toLowerCase();
    if (lang.startsWith('en')) return 'en';
    return 'zh';
  } catch (_) {
    return 'zh';
  }
}

function readCaliberLang() {
  try {
    const v = wx.getStorageSync(STORAGE_KEY_LANG);
    if (v !== '' && v !== undefined && v !== null) {
      const raw = String(v);
      if (I18N[raw]) return raw;
    }
  } catch (_) {}
  return detectSystemLang();
}

function writeCaliberLang(lang) {
  setStorageString(STORAGE_KEY_LANG, I18N[lang] ? lang : 'zh');
}

function getFileSizeBytes(filePath) {
  return new Promise((resolve, reject) => {
    const fs = wx.getFileSystemManager();
    fs.stat({
      path: filePath,
      success: (res) => {
        const size = Number(res.stats && res.stats.size) || 0;
        if (size > 0) {
          resolve(size);
          return;
        }
        wx.getFileInfo({
          filePath,
          success: (info) => resolve(Number(info.size) || 0),
          fail: reject,
        });
      },
      fail: () => {
        wx.getFileInfo({
          filePath,
          success: (info) => resolve(Number(info.size) || 0),
          fail: reject,
        });
      },
    });
  });
}

/** chooseMedia / chooseVideo 的 size 在部分真机为 0，需 stat 再读；取 reported 与 stat 的较大值 */
async function resolveVideoSizeBytes(filePath, reportedSize) {
  let statSize = 0;
  try {
    statSize = await getFileSizeBytes(filePath);
  } catch (_) {}
  const reported = Number(reportedSize);
  const size = Math.max(
    Number.isFinite(reported) && reported > 0 ? reported : 0,
    statSize,
  );
  if (size <= 0) throw new Error('size_unavailable');
  return size;
}

function isVideoOverLimit(sizeBytes) {
  return Number(sizeBytes) > MAX_VIDEO_BYTES;
}

function showVideoTooLargeModal(lang) {
  const L = I18N[lang] || I18N.zh;
  wx.showModal({
    title: L.videoTooLargeTitle,
    content: L.videoTooLargeDetail,
    showCancel: false,
    confirmText: lang === 'zh' ? '知道了' : 'OK',
  });
}

function videoCheckLoadingTitle(lang) {
  return lang === 'zh' ? '检查视频大小…' : 'Checking video size…';
}

function readLastDisplayUsername() {
  return getStorageString(STORAGE_KEY_LAST_DISPLAY_USERNAME, '');
}

function writeLastDisplayUsername(name) {
  setStorageString(STORAGE_KEY_LAST_DISPLAY_USERNAME, String(name || '').trim());
}

function loadFeedbackMapFromStorage(userId) {
  if (!userId) return {};
  try {
    const raw = wx.getStorageSync(feedbackStorageKey(userId));
    if (raw === '' || raw === undefined || raw === null) return {};
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
    return JSON.parse(String(raw));
  } catch (_) {
    return {};
  }
}

function saveFeedbackMapToStorage(userId, feedbackMap) {
  if (!userId) return;
  try {
    wx.setStorageSync(feedbackStorageKey(userId), JSON.stringify(feedbackMap || {}));
  } catch (e) {
    console.error('saveFeedbackMapToStorage', e);
  }
}

function localizeSoulMemoryMarkdown(md, lang) {
  if (!md || lang !== 'en') return md;
  let out = String(md);
  for (let i = 0; i < SOUL_MEMORY_ZH_TO_EN_RULES.length; i++) {
    const rule = SOUL_MEMORY_ZH_TO_EN_RULES[i];
    const zh = rule[0];
    const en = rule[1];
    if (typeof zh === 'string' && zh) out = out.split(zh).join(en);
  }
  out = out.replace(/\n\n---\n\*自动摘录 /g, '\n\n---\n*Auto excerpt ');
  return out;
}

/** 与 reference_web.html 中 COACH_LOADING_CONTENT 一致 */
const COACH_LOADING_CONTENT = new Set([
  '分析中…',
  '正在分析视频…',
  'Analyzing...',
  'Analyzing video...',
]);

const COACH_TYPE_CHOICES = [
  { id: 'prof', serverZh: '专业型', labelKey: 'coachProfLabel', descKey: 'coachProfDesc' },
  { id: 'hum', serverZh: '幽默型', labelKey: 'coachHumLabel', descKey: 'coachHumDesc' },
  { id: 'warm', serverZh: '亲和型', labelKey: 'coachWarmLabel', descKey: 'coachWarmDesc' },
];
const USER_BUBBLE_BG = '#2f54eb';
const COACH_BUBBLE_BG = '#ffffff';

/**
 * 从微信账号信息读取线上版本号（开发/体验版常为空，正式版由管理后台维护）。
 */
function readMiniProgramVersionLabel() {
  try {
    const info = typeof wx.getAccountInfoSync === 'function' ? wx.getAccountInfoSync() : null;
    const raw =
      info && info.miniProgram && typeof info.miniProgram.version === 'string'
        ? info.miniProgram.version.trim()
        : '';
    if (!raw) return '';
    return raw.startsWith('v') ? raw : `v${raw}`;
  } catch (_) {
    return '';
  }
}

/**
 * 自定义导航栏：「对话」上边沿与胶囊上边沿对齐；用户名在其下；右侧按钮在胶囊带内垂直居中。
 */
function computeHeaderInsets() {
  const rpx2px = (rpx, windowWidth) => Math.ceil((rpx * windowWidth) / 750);
  try {
    const win = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const rect = wx.getMenuButtonBoundingClientRect();
    const windowWidth = win.windowWidth || win.screenWidth || 375;
    const statusBarHeight = Math.ceil(win.statusBarHeight || 0);
    let navBarHeight = 44;
    if (rect && typeof rect.top === 'number' && typeof rect.height === 'number' && rect.top >= statusBarHeight) {
      navBarHeight = Math.ceil((rect.top - statusBarHeight) * 2 + rect.height);
    }
    navBarHeight = Math.max(navBarHeight, 40);
    const right =
      rect && typeof rect.left === 'number' ? Math.ceil(windowWidth - rect.left + 8) : 120;
    const bandTopPx =
      rect && typeof rect.top === 'number' && rect.top >= statusBarHeight
        ? Math.max(0, Math.ceil(rect.top - statusBarHeight))
        : 0;
    const capsuleHeightPx =
      rect && typeof rect.height === 'number' && rect.height > 0 ? Math.ceil(rect.height) : 32;
    const headerTitleLineHeightPx = rpx2px(34, windowWidth);
    return {
      headerPadTopPx: statusBarHeight,
      headerBarMinHeightPx: statusBarHeight + navBarHeight,
      headerPadRightPx: Math.max(right, 80),
      headerTitleMarginTopPx: bandTopPx + 8,
      headerTitleLineHeightPx,
      headerActionsPaddingTopPx: bandTopPx,
      headerActionsHeightPx: capsuleHeightPx,
      headerCapsuleHeightPx: capsuleHeightPx,
    };
  } catch (_) {
    return {
      headerPadTopPx: 44,
      headerBarMinHeightPx: 88,
      headerPadRightPx: 120,
      headerTitleMarginTopPx: 8,
      headerTitleLineHeightPx: 17,
      headerActionsPaddingTopPx: 0,
      headerActionsHeightPx: 32,
      headerCapsuleHeightPx: 32,
    };
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getAdaptiveTextColor(bgHex) {
  const hex = String(bgHex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return '#111111';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // 感知亮度：深色底用白字，浅色底用深字
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance < 160 ? '#ffffff' : '#111111';
}

/** 用户气泡：纯文本转安全 HTML */
function formatUserHtml(raw) {
  const textColor = getAdaptiveTextColor(USER_BUBBLE_BG);
  return `<p class="md-plain md-plain--user" style="color:${textColor};">${escapeHtml(raw).replace(/\n/g, '<br/>')}</p>`;
}

/** 加载中气泡：无 Markdown，保留 loading-dots 样式类 */
function formatLoadingHtml(raw) {
  return `<p class="md-plain md-plain--loading">${escapeHtml(raw)}</p>`;
}

function renderInlineMarkdown(raw) {
  const tokens = [];
  const src = String(raw || '');
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('**', i)) {
      const end = src.indexOf('**', i + 2);
      if (end !== -1) {
        tokens.push({ t: 'strong', v: src.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }
    if (src.startsWith('*', i)) {
      const end = src.indexOf('*', i + 1);
      if (end !== -1) {
        tokens.push({ t: 'em', v: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (src.startsWith('`', i)) {
      const end = src.indexOf('`', i + 1);
      if (end !== -1) {
        tokens.push({ t: 'code', v: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (src.startsWith('[', i)) {
      const mid = src.indexOf('](', i + 1);
      const end = mid !== -1 ? src.indexOf(')', mid + 2) : -1;
      if (mid !== -1 && end !== -1) {
        tokens.push({
          t: 'link',
          txt: src.slice(i + 1, mid),
          href: src.slice(mid + 2, end),
        });
        i = end + 1;
        continue;
      }
    }
    tokens.push({ t: 'txt', v: src[i] });
    i += 1;
  }

  return tokens
    .map((k) => {
      if (k.t === 'strong') return `<strong>${escapeHtml(k.v)}</strong>`;
      if (k.t === 'em') return `<em>${escapeHtml(k.v)}</em>`;
      if (k.t === 'code') return `<code>${escapeHtml(k.v)}</code>`;
      if (k.t === 'link') {
        const href = escapeHtml(k.href);
        return `<a href="${href}">${escapeHtml(k.txt)}</a>`;
      }
      return escapeHtml(k.v);
    })
    .join('')
    .replace(/\n/g, '<br/>');
}

function markdownToHtml(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inUl = false;
  let inOl = false;
  let inCode = false;
  let codeLang = '';
  let codeBuf = [];

  const closeLists = () => {
    if (inUl) out.push('</ul>');
    if (inOl) out.push('</ol>');
    inUl = false;
    inOl = false;
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    const codeFence = line.match(/^```([a-zA-Z0-9_-]+)?\s*$/);
    if (codeFence) {
      if (!inCode) {
        closeLists();
        inCode = true;
        codeLang = codeFence[1] || '';
        codeBuf = [];
      } else {
        const cls = codeLang ? ` class="language-${escapeHtml(codeLang)}"` : '';
        out.push(`<pre><code${cls}>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
        inCode = false;
        codeLang = '';
        codeBuf = [];
      }
      continue;
    }

    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    if (!line.trim()) {
      closeLists();
      continue;
    }

    const h = line.match(/^(#{1,6})\s+(.+)$/);
    if (h) {
      closeLists();
      const lv = Math.min(h[1].length, 6);
      out.push(`<h${lv}>${renderInlineMarkdown(h[2])}</h${lv}>`);
      continue;
    }

    const bq = line.match(/^>\s?(.+)$/);
    if (bq) {
      closeLists();
      out.push(`<blockquote>${renderInlineMarkdown(bq[1])}</blockquote>`);
      continue;
    }

    const ul = line.match(/^\s*[-*+]\s+(.+)$/);
    if (ul) {
      if (inOl) {
        out.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        out.push('<ul>');
        inUl = true;
      }
      out.push(`<li>${renderInlineMarkdown(ul[1])}</li>`);
      continue;
    }

    const ol = line.match(/^\s*\d+\.\s+(.+)$/);
    if (ol) {
      if (inUl) {
        out.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        out.push('<ol>');
        inOl = true;
      }
      out.push(`<li>${renderInlineMarkdown(ol[1])}</li>`);
      continue;
    }

    closeLists();
    out.push(`<p class="md-plain">${renderInlineMarkdown(line)}</p>`);
  }

  closeLists();
  if (inCode) out.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
  return out.join('');
}

/** 教练气泡：更完整 Markdown（标题/列表/引用/代码块/链接/粗斜体） */
function formatCoachHtml(raw) {
  const textColor = getAdaptiveTextColor(COACH_BUBBLE_BG);
  return `<div class="md-plain" style="color:${textColor};">${markdownToHtml(raw)}</div>`;
}

function enrichMessage(m, _lang) {
  const loading = m.role === 'coach' && COACH_LOADING_CONTENT.has(m.content);
  const actionable = m.role === 'coach' && !loading;
  const html =
    m.role === 'user'
      ? formatUserHtml(m.content)
      : loading
        ? formatLoadingHtml(m.content)
        : formatCoachHtml(m.content);
  return { role: m.role, _id: m._id, content: m.content, html, actionable };
}

function enrichMessages(list, lang) {
  return (list || []).map((m) => enrichMessage(m, lang));
}

function isAbortError(err) {
  const msg = err && (err.errMsg || err.message || String(err));
  return /abort/i.test(String(msg));
}

function wxRequest(options) {
  return new Promise((resolve, reject) => {
    const task = wx.request({
      url: options.url,
      method: options.method || 'GET',
      data: options.data,
      header: options.header || {},
      success(res) {
        resolve(res);
      },
      fail(err) {
        if (isAbortError(err)) reject(Object.assign(new Error('AbortError'), { name: 'AbortError' }));
        else reject(err);
      },
    });
    if (typeof options.onTask === 'function') options.onTask(task);
  });
}

Page({
  data: {
    currentLang: 'zh',
    i18n: I18N,
    appVersion: '',
    messages: [],
    isLoading: false,
    quoteTarget: null,
    needsCoachTypeSelection: false,
    userId: null,
    displayUserName: '',
    displayUserNameShort: '',
    loginTabMode: 'login',
    threadSoulMd: '',
    threadMemoryMd: '',
    feedbackMap: {},
    showPersonaModal: false,
    showVideoModal: false,
    loginUsername: '',
    chatInput: '',
    videoNote: '',
    personaSoulHtml: '',
    personaMemHtml: '',
    coachTypes: COACH_TYPE_CHOICES,
    loginSubmitting: false,
    pendingVideoPath: '',
    scrollIntoView: '',
    headerPadTopPx: 44,
    headerBarMinHeightPx: 88,
    headerPadRightPx: 120,
    headerTitleMarginTopPx: 8,
    headerTitleLineHeightPx: 17,
    headerActionsPaddingTopPx: 0,
    headerActionsHeightPx: 32,
    headerCapsuleHeightPx: 32,
  },

  _coachRequestTask: null,
  _uploadTask: null,

  applyScreenInsets() {
    const ins = computeHeaderInsets();
    this.setData({
      ...ins,
      appVersion: readMiniProgramVersionLabel(),
    });
  },

  enableShareMenu() {
    wx.showShareMenu({
      menus: ['shareAppMessage'],
      fail(err) {
        console.warn('[Caliber] showShareMenu(shareAppMessage) failed', err);
      },
    });
  },

  onLoad() {
    const currentLang = readCaliberLang();
    this.applyScreenInsets();
    this.setData({
      currentLang,
      i18n: I18N,
      loginUsername: readLastDisplayUsername(),
    });
  },

  onReady() {
    this.enableShareMenu();
  },

  onShow() {
    this.applyScreenInsets();
    this.enableShareMenu();
  },

  onShareAppMessage() {
    const L = I18N[this.data.currentLang] || I18N.zh;
    return {
      title: L.shareTitle || 'Caliber Coach',
      path: '/pages/index/index',
    };
  },

  abortActive() {
    try {
      if (this._coachRequestTask) {
        this._coachRequestTask.abort();
        this._coachRequestTask = null;
      }
    } catch (_) {}
    try {
      if (this._uploadTask) {
        this._uploadTask.abort();
        this._uploadTask = null;
      }
    } catch (_) {}
  },

  noop() {},

  showError(title, content) {
    wx.showModal({ title: title || 'Error', content: content || '', showCancel: false });
  },

  scrollChatToBottom() {
    const msgs = this.data.messages;
    if (!msgs || !msgs.length) return;
    const last = msgs[msgs.length - 1];
    const sid = `msg-${last._id}`;
    const run = () => this.setData({ scrollIntoView: sid });
    this.setData({ scrollIntoView: '' }, () => {
      if (typeof wx.nextTick === 'function') wx.nextTick(run);
      else setTimeout(run, 0);
    });
  },

  syncThreadToServer(msgs) {
    const userId = this.data.userId;
    if (!userId) return;
    const lang = this.data.currentLang;
    const welcome = I18N[lang].coachIntro;
    const payload = [{ role: 'coach', content: welcome }, ...msgs.map((m) => ({ role: m.role, content: m.content }))];
    wx.request({
      url: `${SERVER_URL}/api/coach/memory/thread`,
      method: 'POST',
      header: { 'Content-Type': 'application/json' },
      data: { external_user_id: userId, messages: payload },
    });
  },

  async loadMemoryThread() {
    const userId = this.data.userId;
    if (!userId) return;
    const currentLang = this.data.currentLang;
    const res = await wxRequest({
      url: `${SERVER_URL}/api/coach/memory/thread`,
      method: 'GET',
      data: {
        external_user_id: userId,
        language: currentLang,
      },
    });
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error('thread_http_' + res.statusCode);
    }
    const data = res.data || {};
    let threadSoulMd = typeof data.soul_md === 'string' ? data.soul_md : '';
    let threadMemoryMd = typeof data.memory_md === 'string' ? data.memory_md : '';

    const soulReady =
      (threadSoulMd && threadSoulMd.trim().length > 20) || !!(data.coach_type && String(data.coach_type).trim());
    let needsCoachTypeSelection = false;
    if (typeof data.needs_coach_type_selection === 'boolean') {
      needsCoachTypeSelection = data.needs_coach_type_selection;
    } else {
      needsCoachTypeSelection = !soulReady;
    }

    let threadLocalized = false;
    let nextMsgs = (data.messages || [])
      .filter(
        (m) =>
          m.content &&
          m.content.trim() !== '' &&
          m.content !== I18N.zh.coachIntro &&
          m.content !== I18N.en.coachIntro,
      )
      .map((m, i) => {
        const localized = localizeCoachThreadContent(m.content, currentLang);
        if (localized !== m.content) threadLocalized = true;
        return {
          role: m.role === 'user' ? 'user' : 'coach',
          content: localized,
          _id: Date.now() + i,
        };
      });

    let intakeInjected = false;
    if (!needsCoachTypeSelection) {
      const pendingIntake =
        typeof data.pendingCoachPrompt === 'string' && data.pendingCoachPrompt.trim();
      if (pendingIntake) {
        const intake =
          currentLang === 'en' ? INTAKE_COACH_PROMPT_EN : INTAKE_COACH_PROMPT_ZH;
        const hasIntake = nextMsgs.some(
          (m) =>
            m.role === 'coach' &&
            typeof m.content === 'string' &&
            isIntakePromptContent(m.content),
        );
        if (!hasIntake) {
          nextMsgs = [{ role: 'coach', content: intake, _id: Date.now() - 400000 }, ...nextMsgs];
          intakeInjected = true;
        }
      }
    }

    const messages = enrichMessages(nextMsgs, currentLang);
    this.setData(
      {
        threadSoulMd,
        threadMemoryMd,
        needsCoachTypeSelection,
        messages,
      },
      () => {
        this.scrollChatToBottom();
      },
    );

    if (intakeInjected || threadLocalized) {
      this.syncThreadToServer(nextMsgs);
    }
  },

  async submitLoginForm() {
    const raw = this.data.loginUsername;
    const t = String(raw || '').trim();
    const L = I18N[this.data.currentLang] || I18N.zh;
    if (!t) {
      this.showError('', L.loginEmpty);
      return;
    }
    if (t.length > 48) {
      this.showError('', L.loginTooLong);
      return;
    }
    let derived;
    try {
      derived = displayNameToExternalUserId(t);
    } catch (e) {
      console.error(e);
      this.showError('', L.loginHashFailed);
      return;
    }
    if (!derived) {
      this.showError('', L.loginEmpty);
      return;
    }

    this.setData({ loginSubmitting: true });
    const short = t.length > 14 ? t.slice(0, 14) + '…' : t;
    writeLastDisplayUsername(t);
    const feedbackMap = loadFeedbackMapFromStorage(derived);
    this.setData({
      userId: derived,
      displayUserName: t,
      displayUserNameShort: short,
      feedbackMap,
    });

    try {
      await this.loadMemoryThread();
      this.setData({ loginSubmitting: false });
    } catch (e) {
      console.error(e);
      const detail = e && (e.message || String(e)) ? String(e.message || e) : '';
      this.showError('', L.loginLoadFailed + (detail ? '\n\n' + detail : '') + '\n\n' + L.loginLoadFailedHint);
      this.setData({
        loginSubmitting: false,
        userId: null,
        displayUserName: '',
        displayUserNameShort: '',
        messages: [],
        feedbackMap: {},
        needsCoachTypeSelection: false,
        threadSoulMd: '',
        threadMemoryMd: '',
      });
    }
  },

  onLoginSubmit() {
    void this.submitLoginForm();
  },

  onToggleLang() {
    const currentLang = this.data.currentLang === 'zh' ? 'en' : 'zh';
    writeCaliberLang(currentLang);

    const nextMsgs = (this.data.messages || []).map((msg) => ({
      role: msg.role,
      _id: msg._id,
      content: localizeCoachThreadContent(msg.content, currentLang),
    }));

    const messages = enrichMessages(nextMsgs, currentLang);
    this.setData({ currentLang, messages }, () => {
      this.scrollChatToBottom();
      if (this.data.showPersonaModal) {
        this.refreshPersonaHtml();
      }
    });
  },

  refreshPersonaHtml() {
    const lang = this.data.currentLang;
    const soulMd = localizeSoulMemoryMarkdown(this.data.threadSoulMd || '', lang);
    const memMd = localizeSoulMemoryMarkdown(this.data.threadMemoryMd || '', lang);
    const soulHtml = soulMd.trim() ? personaLocalMdToHtml(soulMd) : '';
    const memHtml = memMd.trim() ? personaLocalMdToHtml(memMd) : '';
    this.setData({
      personaSoulHtml: soulHtml,
      personaMemHtml: memHtml,
    });
  },

  onLoginTab(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({
      loginTabMode: mode === 'register' ? 'register' : 'login',
    });
  },

  onLoginUsernameInput(e) {
    this.setData({ loginUsername: e.detail.value });
  },

  onSwitchUser() {
    this.abortActive();
    this.setData({
      userId: null,
      displayUserName: '',
      displayUserNameShort: '',
      messages: [],
      needsCoachTypeSelection: false,
      threadSoulMd: '',
      threadMemoryMd: '',
      feedbackMap: {},
      quoteTarget: null,
      showPersonaModal: false,
      showVideoModal: false,
      isLoading: false,
      chatInput: '',
      videoNote: '',
      personaSoulHtml: '',
      personaMemHtml: '',
      pendingVideoPath: '',
      scrollIntoView: '',
      loginUsername: readLastDisplayUsername(),
    });
  },

  async onOpenPersona() {
    if (!this.data.userId || this.data.needsCoachTypeSelection) return;
    const userId = this.data.userId;
    const currentLang = this.data.currentLang;
    try {
      const res = await wxRequest({
        url: `${SERVER_URL}/api/coach/memory/thread`,
        method: 'GET',
        data: {
          external_user_id: userId,
          language: currentLang,
        },
      });
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const data = res.data || {};
        this.setData(
          {
            threadSoulMd: typeof data.soul_md === 'string' ? data.soul_md : '',
            threadMemoryMd: typeof data.memory_md === 'string' ? data.memory_md : '',
          },
          () => {
            this.refreshPersonaHtml();
            this.setData({ showPersonaModal: true });
          },
        );
        return;
      }
    } catch (err) {
      console.error(err);
    }
    this.refreshPersonaHtml();
    this.setData({ showPersonaModal: true });
  },

  onClosePersona() {
    this.setData({ showPersonaModal: false });
  },

  /**
   * 对应 reference 的 closeVideoModal：关闭弹窗并丢弃已选临时视频。
   */
  closeVideoModal() {
    this.setData({ showVideoModal: false, videoNote: '', pendingVideoPath: '' });
  },

  onVideoNoteInput(e) {
    this.setData({ videoNote: e.detail.value });
  },

  onChatInput(e) {
    this.setData({ chatInput: e.detail.value });
  },

  /**
   * 选视频 → stat 校验 50MB → 打开备注弹窗。
   * 使用 chooseVideo(compressed:false) 避免真机上先压缩导致 size 偏小；2.21+ 亦可用 chooseMedia+original。
   */
  async validatePickedVideo(tempFilePath, reportedSize, lang) {
    wx.showLoading({ title: videoCheckLoadingTitle(lang), mask: true });
    try {
      const size = await resolveVideoSizeBytes(tempFilePath, reportedSize);
      wx.hideLoading();
      if (isVideoOverLimit(size)) {
        showVideoTooLargeModal(lang);
        return;
      }
      this.setData({
        pendingVideoPath: tempFilePath,
        videoNote: '',
        showVideoModal: true,
      });
    } catch (err) {
      wx.hideLoading();
      console.warn('validatePickedVideo fail', err);
      this.showError(
        '',
        lang === 'zh' ? '无法读取视频大小，请重新选择。' : 'Could not read video size. Please pick again.',
      );
    }
  },

  handleFileSelect() {
    if (!this.data.userId) return;
    if (this.data.needsCoachTypeSelection) {
      const L = I18N[this.data.currentLang] || I18N.zh;
      wx.showToast({ title: L.coachTypeBlocked, icon: 'none' });
      return;
    }
    if (this.data.isLoading) return;
    const lang = this.data.currentLang;
    const onPicked = (tempFilePath, size) => {
      if (!tempFilePath) return;
      void this.validatePickedVideo(tempFilePath, size, lang);
    };
    const onPickFail = (err) => {
      const msg = err && err.errMsg ? String(err.errMsg) : '';
      if (/cancel|取消/i.test(msg)) return;
      console.warn('pick video fail', err);
    };
    if (typeof wx.chooseVideo === 'function') {
      wx.chooseVideo({
        sourceType: ['album', 'camera'],
        compressed: false,
        success: (res) => onPicked(res.tempFilePath, res.size),
        fail: onPickFail,
      });
      return;
    }
    wx.chooseMedia({
      count: 1,
      mediaType: ['video'],
      sourceType: ['album', 'camera'],
      sizeType: ['original'],
      success: (res) => {
        const f = (res.tempFiles && res.tempFiles[0]) || null;
        if (!f || !f.tempFilePath) return;
        onPicked(f.tempFilePath, f.size);
      },
      fail: onPickFail,
    });
  },

  onStopAnalysis() {
    this.abortActive();
    this.setData({ isLoading: false });
  },

  async onCoachType(e) {
    const coachTypeZh = e.currentTarget.dataset.serverZh;
    if (!coachTypeZh || !this.data.userId) return;
    const L = I18N[this.data.currentLang] || I18N.zh;
    try {
      const res = await wxRequest({
        url: `${SERVER_URL}/api/coach/soul-memory/init`,
        method: 'POST',
        header: { 'Content-Type': 'application/json' },
        data: {
          external_user_id: this.data.userId,
          coach_type: coachTypeZh,
        },
      });
      const j = res.data && typeof res.data === 'object' ? res.data : {};
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw new Error(j.error || j.message || String(res.statusCode));
      }
      await this.loadMemoryThread();
    } catch (err) {
      console.error(err);
      this.showError(L.initFailed, (err && err.message) || String(err));
    }
  },

  onClearQuote() {
    this.setData({ quoteTarget: null });
  },

  onSetQuote(e) {
    const id = e.currentTarget.dataset.id;
    const msg = (this.data.messages || []).find((m) => m._id == id);
    if (!msg) return;
    const displayContent = String(msg.content).replace(/\n/g, ' ');
    const text = displayContent.length > 20 ? displayContent.slice(0, 20) + '...' : displayContent;
    this.setData({
      quoteTarget: { _id: msg._id, content: msg.content, text },
    });
  },

  onCopyMessage(e) {
    const id = e.currentTarget.dataset.id;
    const msg = (this.data.messages || []).find((m) => m._id == id);
    if (!msg) return;
    const L = I18N[this.data.currentLang] || I18N.zh;
    wx.setClipboardData({
      data: String(msg.content),
      success: () => {
        wx.showToast({ title: L.toastCopied, icon: 'none' });
      },
      fail: () => {
        wx.showToast({ title: L.toastCopyFail, icon: 'none' });
      },
    });
  },

  async onFeedback(e) {
    const userId = this.data.userId;
    if (!userId) return;
    const id = e.currentTarget.dataset.id;
    const rating = e.currentTarget.dataset.rating;
    const msg = (this.data.messages || []).find((m) => m._id == id);
    const idKey = String(id);
    if (!msg || this.data.feedbackMap[idKey] === rating) return;

    const feedbackMap = { ...this.data.feedbackMap, [idKey]: rating };
    saveFeedbackMapToStorage(userId, feedbackMap);
    this.setData({ feedbackMap });

    try {
      await wxRequest({
        url: `${SERVER_URL}/api/coach/feedback`,
        method: 'POST',
        header: { 'Content-Type': 'application/json' },
        data: {
          external_user_id: userId,
          message_id: idKey,
          rating,
          message_content: msg.content,
          client_ts: Date.now(),
        },
      });
    } catch (err) {
      console.error('反馈同步失败', err);
    }
  },

  async onSend() {
    const userId = this.data.userId;
    if (!userId || this.data.isLoading) return;
    if (this.data.needsCoachTypeSelection) {
      const L = I18N[this.data.currentLang] || I18N.zh;
      wx.showToast({ title: L.coachTypeBlocked, icon: 'none' });
      return;
    }
    const rawInput = String(this.data.chatInput || '').trim();
    if (!rawInput) return;

    const L = I18N[this.data.currentLang] || I18N.zh;
    const quoteTarget = this.data.quoteTarget;
    const finalInput = quoteTarget
      ? `【${L.quotePrefix}】\n${quoteTarget.content}\n\n${rawInput}`
      : rawInput;

    const newMessagesRaw = [...this.data.messages.map((m) => ({ role: m.role, content: m.content, _id: m._id })), { role: 'user', content: finalInput, _id: Date.now() }];
    const withAnalyzing = [
      ...newMessagesRaw,
      { role: 'coach', content: L.analyzing, _id: Date.now() + 1 },
    ];
    const messages = enrichMessages(withAnalyzing, this.data.currentLang);

    this.setData(
      {
        chatInput: '',
        quoteTarget: null,
        messages,
        isLoading: true,
      },
      () => this.scrollChatToBottom(),
    );

    const history = [{ role: 'coach', content: L.coachIntro }, ...newMessagesRaw.map((m) => ({ role: m.role, content: m.content }))];

    try {
      const res = await wxRequest({
        url: `${SERVER_URL}/api/coach`,
        method: 'POST',
        header: { 'Content-Type': 'application/json' },
        data: {
          input: finalInput,
          history,
          external_user_id: userId,
          language: this.data.currentLang,
        },
        onTask: (task) => {
          this._coachRequestTask = task;
        },
      });
      this._coachRequestTask = null;
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw new Error(L.networkError);
      }
      const data = res.data || {};
      const reply = data.reply || L.coachNoResponse;
      const base = newMessagesRaw.map((m) => ({ role: m.role, content: m.content, _id: m._id }));
      const finalRaw = [...base, { role: 'coach', content: reply, _id: Date.now() }];
      const enriched = enrichMessages(finalRaw, this.data.currentLang);
      this.setData({ messages: enriched, isLoading: false }, () => {
        this.scrollChatToBottom();
        this.syncThreadToServer(finalRaw);
      });
    } catch (e) {
      this._coachRequestTask = null;
      const base = newMessagesRaw.map((m) => ({ role: m.role, content: m.content, _id: m._id }));
      const errText =
        e && e.name === 'AbortError'
          ? this.data.currentLang === 'zh'
            ? '🛑 分析已取消。'
            : '🛑 Analysis cancelled.'
          : L.networkError;
      const finalRaw = [...base, { role: 'coach', content: errText, _id: Date.now() }];
      this.setData({ messages: enrichMessages(finalRaw, this.data.currentLang), isLoading: false }, () =>
        this.scrollChatToBottom(),
      );
    }
  },

  /**
   * 对应 reference 的 confirmVideoUpload：先关弹窗再追加消息，wx.uploadFile + UploadTask.abort。
   */
  async confirmVideoUpload() {
    const userId = this.data.userId;
    if (!userId || this.data.isLoading) return;
    if (this.data.needsCoachTypeSelection) {
      const L = I18N[this.data.currentLang] || I18N.zh;
      wx.showToast({ title: L.coachTypeBlocked, icon: 'none' });
      return;
    }
    const filePath = this.data.pendingVideoPath;
    if (!filePath) {
      this.closeVideoModal();
      return;
    }

    let sizeBytes = 0;
    wx.showLoading({ title: videoCheckLoadingTitle(this.data.currentLang), mask: true });
    try {
      sizeBytes = await resolveVideoSizeBytes(filePath, 0);
    } catch (err) {
      wx.hideLoading();
      console.warn('resolveVideoSizeBytes fail', err);
      this.showError(
        '',
        this.data.currentLang === 'zh' ? '无法读取视频大小，请重新选择。' : 'Could not read video size. Please pick again.',
      );
      return;
    }
    wx.hideLoading();
    if (isVideoOverLimit(sizeBytes)) {
      showVideoTooLargeModal(this.data.currentLang);
      this.closeVideoModal();
      return;
    }

    const lang = this.data.currentLang;
    const L = I18N[lang] || I18N.zh;
    const note = String(this.data.videoNote || '').trim();
    let bubbleText = note
      ? lang === 'zh'
        ? `已上传视频，针对：${note}`
        : `Uploaded video, focusing on: ${note}`
      : lang === 'zh'
        ? '已上传动作视频，未指定重点球员。'
        : 'Uploaded video. Analyzing all players.';

    let formDataInput = note;
    const quoteTarget = this.data.quoteTarget;
    if (quoteTarget) {
      formDataInput = `【${L.quotePrefix}】\n${quoteTarget.content}\n\n${note || ''}`;
      bubbleText = (lang === 'zh' ? '（引用上文）' : '(Quoted) ') + bubbleText;
    }

    const userMsgId = Date.now();
    const coachLoadingId = userMsgId + 1;
    const newMessagesRaw = [
      ...this.data.messages.map((m) => ({ role: m.role, content: m.content, _id: m._id })),
      { role: 'user', content: bubbleText, _id: userMsgId },
    ];
    const withAnalyzing = [...newMessagesRaw, { role: 'coach', content: L.videoAnalyzing, _id: coachLoadingId }];
    const messagesAfterAppend = enrichMessages(withAnalyzing, lang);

    this.setData({ showVideoModal: false, videoNote: '' }, () => {
      this.setData(
        {
          pendingVideoPath: '',
          quoteTarget: null,
          messages: messagesAfterAppend,
          isLoading: true,
        },
        () => this.scrollChatToBottom(),
      );
    });

    const historyForUpload = [{ role: 'coach', content: L.coachIntro }, ...newMessagesRaw.map((m) => ({ role: m.role, content: m.content }))];

    const formData = {
      history: JSON.stringify(historyForUpload),
      external_user_id: String(userId),
      language: String(lang),
      input: String(formDataInput || ''),
    };

    try {
      const reply = await new Promise((resolve, reject) => {
        const uploadTask = wx.uploadFile({
          url: `${SERVER_URL}/api/coach/video`,
          filePath,
          name: 'video',
          formData,
          success: (upRes) => {
            const text = String(upRes.data || '');
            if (upRes.statusCode < 200 || upRes.statusCode >= 300) {
              if (upRes.statusCode === 400) {
                try {
                  const parsed = JSON.parse(text);
                  const reply = String(parsed.reply || parsed.message || '');
                  if (/50\s*MB|MB\s*以内|too large|视频请控制|视频过大/i.test(reply)) {
                    reject(Object.assign(new Error('VIDEO_TOO_LARGE'), { name: 'VideoTooLargeError' }));
                    return;
                  }
                } catch (_) {}
              }
              reject(new Error(L.uploadFailed));
              return;
            }
            let parsed = null;
            try {
              parsed = JSON.parse(text);
            } catch (_) {
              resolve(text);
              return;
            }
            resolve(parsed.reply || parsed.message || parsed.error || L.coachNoResponse);
          },
          fail: (err) => {
            if (isAbortError(err)) reject(Object.assign(new Error('AbortError'), { name: 'AbortError' }));
            else reject(err);
          },
        });
        this._uploadTask = uploadTask;
      });
      this._uploadTask = null;

      const base = newMessagesRaw.map((m) => ({ role: m.role, content: m.content, _id: m._id }));
      const coachReplyId = Date.now();
      const finalRaw = [...base, { role: 'coach', content: reply, _id: coachReplyId }];
      this.setData({ messages: enrichMessages(finalRaw, this.data.currentLang), isLoading: false }, () => {
        this.scrollChatToBottom();
        this.syncThreadToServer(finalRaw);
      });
    } catch (e) {
      this._uploadTask = null;
      const base = newMessagesRaw.map((m) => ({ role: m.role, content: m.content, _id: m._id }));
      const errText =
        e && e.name === 'AbortError'
          ? lang === 'zh'
            ? '🛑 视频分析已取消。'
            : '🛑 Video analysis cancelled.'
          : e && (e.name === 'VideoTooLargeError' || e.message === 'VIDEO_TOO_LARGE')
            ? (I18N[lang] || I18N.zh).videoTooLargeDetail
            : L.uploadFailed;
      if (e && (e.name === 'VideoTooLargeError' || e.message === 'VIDEO_TOO_LARGE')) {
        showVideoTooLargeModal(lang);
      }
      const finalRaw = [...base, { role: 'coach', content: errText, _id: Date.now() }];
      this.setData({ messages: enrichMessages(finalRaw, this.data.currentLang), isLoading: false }, () => this.scrollChatToBottom());
    }
  },
});

/**
 * Persona 弹窗：入参已为当前语言下 localizeSoulMemoryMarkdown 之后的结果，仅做分段与 ** 粗体 → HTML。
 */
function personaLocalMdToHtml(processedMd) {
  return markdownToHtml(processedMd);
}
