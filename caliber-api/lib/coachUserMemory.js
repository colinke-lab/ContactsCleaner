const crypto = require('crypto');
const fsp = require('fs').promises;
const path = require('path');
const {
  mergePlayerProfileFromText,
  normalizePlayerProfile,
  formatPlayerProfileForPrompt,
} = require('./playerProfileExtract');

const DATA_DIR = path.join(__dirname, '..', 'data', 'coach-memory');
const MAX_MESSAGES = 400;
const MAX_SUMMARY_CHARS = 12000;
const MAX_CONTENT_PER_MSG = 100000;

/** 保留字段：曾用于首问版本号；首问是否下发改由档案完整性与会话是否已出现询问决定 */
const INTAKE_PROMPT_VERSION = 2;
const INTAKE_COACH_PROMPT_TEXT =
  '你好，请问怎么称呼你？为了教练能更有针对性的提供指导和反馈，请提供以下个人信息：1. 性别，2. 身高，3. 体重，4. 其它拍类运动水平（如，网球 4.0），5. 习惯的打法（进攻，防守，底线，上网，均衡全面）。';

const INTAKE_COACH_PROMPT_TEXT_EN =
  'Hi! What should I call you? To tailor coaching and feedback, please share: 1) gender, 2) height, 3) weight, 4) other racket sports and your level (e.g. tennis 4.0), 5) your usual playing style (aggressive, defensive, baseline, net play, or balanced all-court).';

const INTAKE_QUESTION_MARKER = '请问怎么称呼你';
const INTAKE_QUESTION_MARKER_EN = 'What should I call you';

/** 档案是否已具备首问所收集的核心字段（齐全则不再下发首问） */
function isProfileIntakeComplete(playerProfile) {
  const p = normalizePlayerProfile(playerProfile || {});
  return Boolean(
    p.gender &&
      p.height &&
      p.weight &&
      p.otherRacketSports &&
      p.playStyle,
  );
}

function intakeQuestionAlreadyInMessages(messages) {
  return (messages || []).some(
    (m) =>
      m &&
      m.role === 'coach' &&
      typeof m.content === 'string' &&
      (m.content.includes(INTAKE_QUESTION_MARKER) || m.content.includes(INTAKE_QUESTION_MARKER_EN)),
  );
}

/**
 * 外部用户标识：登录前可为客户端生成的 UUID；登录后可换绑为 wechat_openid 或业务 uid。
 * 仅允许安全字符，防止路径穿越。
 */
function sanitizeExternalUserId(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 128) return null;
  if (!/^[a-zA-Z0-9._\-:@]+$/.test(s)) return null;
  return s;
}

function filePathForUser(sanitizedId) {
  const hash = crypto.createHash('sha256').update(sanitizedId, 'utf8').digest('hex');
  return path.join(DATA_DIR, `${hash}.json`);
}

function defaultProfile(externalUserId) {
  return {
    externalUserId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    longTermSummary: '',
    messages: [],
    linkedWechatOpenId: null,
    playerProfile: {},
    intakePromptAckVersion: 0,
  };
}

async function readProfileSafe(externalUserId) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) return null;
  const fp = filePathForUser(id);
  try {
    const raw = await fsp.readFile(fp, 'utf8');
    const j = JSON.parse(raw);
    if (!j || typeof j !== 'object') return defaultProfile(id);
    const p = defaultProfile(id);
    p.createdAt = typeof j.createdAt === 'string' ? j.createdAt : p.createdAt;
    p.longTermSummary = typeof j.longTermSummary === 'string' ? j.longTermSummary : '';
    const rawMsgs = Array.isArray(j.messages) ? j.messages : [];
    p.messages = rawMsgs
      .filter((m) => m && typeof m === 'object')
      .map((m) => {
        let role = m.role === 'assistant' ? 'coach' : m.role;
        if (role !== 'user' && role !== 'coach') return null;
        const content = typeof m.content === 'string' ? m.content.trim() : '';
        if (!content) return null;
        return {
          role,
          content: content.slice(0, MAX_CONTENT_PER_MSG),
          at: typeof m.at === 'string' ? m.at : new Date().toISOString(),
        };
      })
      .filter(Boolean);
    p.linkedWechatOpenId =
      typeof j.linkedWechatOpenId === 'string' && j.linkedWechatOpenId.trim()
        ? j.linkedWechatOpenId.trim()
        : null;
    p.playerProfile = normalizePlayerProfile(j.playerProfile);
    p.intakePromptAckVersion = Number.isFinite(Number(j.intakePromptAckVersion))
      ? Number(j.intakePromptAckVersion)
      : 0;
    return p;
  } catch {
    return defaultProfile(id);
  }
}

async function writeProfile(p) {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const id = sanitizeExternalUserId(p.externalUserId);
  if (!id) throw new Error('invalid externalUserId');
  p.updatedAt = new Date().toISOString();
  if (p.messages.length > MAX_MESSAGES) {
    p.messages = p.messages.slice(-MAX_MESSAGES);
  }
  if (p.longTermSummary.length > MAX_SUMMARY_CHARS) {
    p.longTermSummary = p.longTermSummary.slice(0, MAX_SUMMARY_CHARS);
  }
  p.playerProfile = normalizePlayerProfile(p.playerProfile);
  const fp = filePathForUser(id);
  await fsp.writeFile(fp, JSON.stringify(p, null, 2), 'utf8');
  try {
    const coachSoulMemoryMd = require('./coachSoulMemoryMd');
    await coachSoulMemoryMd.syncMemoryMdPersonalInfoFromProfile(id, p.playerProfile);
  } catch (e) {
    console.warn('⚠️ memory.md 个人信息同步:', e?.message || e);
  }
}

const LOADING_SKIP = new Set(['分析中…', '正在分析视频…']);

function validateIncomingMessages(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const m of arr) {
    if (!m || typeof m !== 'object') continue;
    let role = m.role;
    if (role === 'assistant') role = 'coach';
    if (role !== 'user' && role !== 'coach') continue;
    const content = typeof m.content === 'string' ? m.content : '';
    const trimmed = content.trim();
    if (!trimmed) continue;
    if (LOADING_SKIP.has(trimmed)) continue;
    if (trimmed.length > MAX_CONTENT_PER_MSG) continue;
    out.push({
      role,
      content: trimmed,
      at: new Date().toISOString(),
    });
  }
  return out.slice(-MAX_MESSAGES);
}

async function saveThreadFromClient(externalUserId, messages) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) return { ok: false, error: 'invalid external_user_id' };
  const validated = validateIncomingMessages(messages);
  const prev = await readProfileSafe(id);
  prev.messages = validated;

  const userTexts = validated.filter((m) => m.role === 'user').map((m) => m.content);
  const slice = userTexts.slice(-12);
  let merged = normalizePlayerProfile(prev.playerProfile || {});
  for (const text of slice) {
    merged = mergePlayerProfileFromText(text, merged);
  }
  prev.playerProfile = normalizePlayerProfile(merged);

  await writeProfile(prev);
  return { ok: true, count: validated.length };
}

async function mergeAndPersistProfileFromUserText(externalUserId, userText) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id || !String(userText || '').trim()) return;
  const p = await readProfileSafe(id);
  p.playerProfile = normalizePlayerProfile(
    mergePlayerProfileFromText(String(userText), p.playerProfile || {}),
  );
  await writeProfile(p);
}

/**
 * 按时间顺序合并多条 user 文本进球员档案；仅一次读盘、一次写盘，避免长 history 时 N 次 I/O 拖垮 /api/coach（易触发小程序超时→「网络异常」）。
 * @param {string} externalUserId
 * @param {Array<{ role: string, content?: string }>} apiMessages OpenAI 形态（user/assistant）
 */
async function mergeAndPersistProfileFromApiUserTurns(externalUserId, apiMessages) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id || !Array.isArray(apiMessages)) return;
  const texts = [];
  for (const m of apiMessages) {
    if (m.role === 'user' && typeof m.content === 'string' && m.content.trim()) {
      texts.push(m.content.trim());
    }
  }
  if (texts.length === 0) return;
  const p = await readProfileSafe(id);
  let merged = normalizePlayerProfile(p.playerProfile || {});
  for (const text of texts) {
    merged = normalizePlayerProfile(mergePlayerProfileFromText(text, merged));
  }
  p.playerProfile = merged;
  await writeProfile(p);
}

function isEnglishLanguageHint(raw) {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
  return s === 'en' || s.startsWith('en-');
}

async function getThreadForClient(externalUserId, options = {}) {
  const coachSoulMemoryMd = require('./coachSoulMemoryMd');
  const id = sanitizeExternalUserId(externalUserId);
  const wantEn = isEnglishLanguageHint(options.language);
  if (!id) {
    const sm = await coachSoulMemoryMd.getStateForClient(null);
    return {
      messages: [],
      longTermSummary: '',
      playerProfile: {},
      pendingCoachPrompt: null,
      intakePromptVersion: INTAKE_PROMPT_VERSION,
      soul_md: sm.soul_md,
      memory_md: sm.memory_md,
      needs_coach_type_selection: sm.needs_coach_type_selection,
      coach_type: sm.coach_type,
    };
  }
  const p = await readProfileSafe(id);
  const complete = isProfileIntakeComplete(p.playerProfile);
  const alreadyAsked = intakeQuestionAlreadyInMessages(p.messages);
  const pendingCoachPrompt =
    !complete && !alreadyAsked
      ? wantEn
        ? INTAKE_COACH_PROMPT_TEXT_EN
        : INTAKE_COACH_PROMPT_TEXT
      : null;
  const soulState = await coachSoulMemoryMd.getStateForClient(id);
  return {
    messages: p.messages.map(({ role, content }) => ({ role, content })),
    longTermSummary: typeof p.longTermSummary === 'string' ? p.longTermSummary : '',
    linkedWechatOpenId: p.linkedWechatOpenId || null,
    playerProfile: normalizePlayerProfile(p.playerProfile),
    pendingCoachPrompt,
    intakePromptVersion: INTAKE_PROMPT_VERSION,
    soul_md: soulState.soul_md,
    memory_md: soulState.memory_md,
    needs_coach_type_selection: soulState.needs_coach_type_selection,
    coach_type: soulState.coach_type,
  };
}

async function ackIntakePrompt(externalUserId, version) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) throw new Error('invalid external_user_id');
  const v = Number(version);
  const target = Number.isFinite(v) && v > 0 ? v : INTAKE_PROMPT_VERSION;
  const p = await readProfileSafe(id);
  if ((Number(p.intakePromptAckVersion) || 0) < target) {
    p.intakePromptAckVersion = target;
    await writeProfile(p);
  }
}

/** 将长期摘要 + 球员档案并入 system（文字与视频教练共用） */
function buildCoachSystemPromptWithProfile(basePrompt, prof) {
  if (!prof) return basePrompt;
  const parts = [basePrompt];
  const lt = (prof.longTermSummary || '').trim();
  if (lt) {
    parts.push(
      `【该用户的长期记忆摘要】（以下为经授权的本人相关摘要；若与当前问题无关可忽略，勿与本次对话未出现的事实混淆）\n${lt}`,
    );
  }
  const pf = formatPlayerProfileForPrompt(prof.playerProfile);
  if (pf) parts.push(pf);
  if (parts.length === 1) return basePrompt;
  return parts.join('\n\n');
}

/** @deprecated 保留兼容 */
function buildSystemPromptWithMemory(basePrompt, longTermSummary) {
  return buildCoachSystemPromptWithProfile(basePrompt, {
    longTermSummary: longTermSummary || '',
    playerProfile: {},
  });
}

async function setLongTermSummary(externalUserId, summary) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) throw new Error('invalid external_user_id');
  const p = await readProfileSafe(id);
  p.longTermSummary = String(summary ?? '')
    .trim()
    .slice(0, MAX_SUMMARY_CHARS);
  await writeProfile(p);
}

async function linkWechatOpenId(externalUserId, wechatOpenId) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) throw new Error('invalid external_user_id');
  const openid = String(wechatOpenId ?? '')
    .trim()
    .slice(0, 128);
  if (!openid || !/^[a-zA-Z0-9._-]+$/.test(openid)) throw new Error('invalid wechat_openid');
  const p = await readProfileSafe(id);
  p.linkedWechatOpenId = openid;
  await writeProfile(p);
}

/**
 * 删除该用户在 coach-memory 下的对话/档案 JSON（按 sha256(external_user_id).json）。
 * 不删除反馈 JSONL 或其它目录数据。
 */
async function deleteCoachMemoryForUser(externalUserId) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) return { ok: false, error: 'invalid external_user_id' };
  const fp = filePathForUser(id);
  const rel = path.relative(DATA_DIR, fp);
  if (!rel || rel.includes('..') || path.isAbsolute(rel) || path.dirname(rel) !== '.') {
    return { ok: false, error: 'invalid_path' };
  }
  if (!/^[a-f0-9]{64}\.json$/i.test(rel)) return { ok: false, error: 'invalid_path' };
  try {
    await fsp.unlink(fp);
    return { ok: true, removed: true, file: path.basename(fp) };
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, removed: false, file: path.basename(fp) };
    throw e;
  }
}

module.exports = {
  DATA_DIR,
  INTAKE_PROMPT_VERSION,
  INTAKE_COACH_PROMPT_TEXT,
  INTAKE_COACH_PROMPT_TEXT_EN,
  isProfileIntakeComplete,
  intakeQuestionAlreadyInMessages,
  sanitizeExternalUserId,
  readProfileSafe,
  writeProfile,
  saveThreadFromClient,
  getThreadForClient,
  mergeAndPersistProfileFromUserText,
  mergeAndPersistProfileFromApiUserTurns,
  buildCoachSystemPromptWithProfile,
  buildSystemPromptWithMemory,
  ackIntakePrompt,
  setLongTermSummary,
  linkWechatOpenId,
  deleteCoachMemoryForUser,
};
