const crypto = require('crypto');
const fsp = require('fs').promises;
const path = require('path');
const { normalizePlayerProfile } = require('./playerProfileExtract');
const { sanitizeExternalUserId } = require('./coachUserMemory');

const DATA_DIR = path.join(__dirname, '..', 'data', 'coach-soul-memory');
const MAX_MD_FILE = 120000;
/** 注入大模型 system 时单文件上限，避免撑爆上下文 */
const MAX_INJECT_CHARS = 12000;
/** GET thread 返回给小程序端展示/缓存的上限 */
const MAX_CLIENT_TRANSFER = 60000;

const COACH_TYPES = new Set(['专业型', '幽默型', '亲和型']);

function normalizeCoachType(raw) {
  const s = String(raw ?? '').trim();
  if (COACH_TYPES.has(s)) return s;
  if (s === '幽默性') return '幽默型';
  return null;
}

function userDirForId(sanitizedId) {
  const hash = crypto.createHash('sha256').update(sanitizedId, 'utf8').digest('hex');
  return path.join(DATA_DIR, hash);
}

function pathsForSanitizedId(sanitizedId) {
  const dir = userDirForId(sanitizedId);
  return {
    dir,
    meta: path.join(dir, 'meta.json'),
    soul: path.join(dir, 'soul.md'),
    memory: path.join(dir, 'memory.md'),
  };
}

function defaultSoulTemplate(coachType) {
  const commonFooter =
    '\n\n---\n\n## 用户对教练风格与沟通方式的偏好（可随对话增量更新）\n\n> 以下为占位；当用户表达希望如何教学、如何沟通时，将在此追加摘录。\n\n（暂无）\n';

  if (coachType === '幽默型') {
    return (
      '# 教练灵魂设定（soul.md）\n\n' +
      '## 基调：幽默型\n\n' +
      '- 用轻松、风趣的方式讲解技术，适当用比喻或小段子化解紧张感，但**不牺牲技术准确性**。\n' +
      '- 先让用户愿意听，再给可执行的动作要点；避免冷场式说教。\n' +
      '- 在关键纠错处仍要明确、具体，幽默服务于理解而非敷衍。\n' +
      commonFooter
    );
  }
  if (coachType === '亲和型') {
    return (
      '# 教练灵魂设定（soul.md）\n\n' +
      '## 基调：亲和型\n\n' +
      '- 语气耐心、鼓励式，多肯定进步再指出改进点，避免打击积极性。\n' +
      '- 用「我们一起练」的姿态，把复杂技术拆成小步骤，降低心理压力。\n' +
      '- 保持专业底线：亲和不等于含糊，结论与练习建议仍须清晰可执行。\n' +
      commonFooter
    );
  }
  // 专业型
  return (
    '# 教练灵魂设定（soul.md）\n\n' +
    '## 基调：专业型\n\n' +
    '- 沟通直接、结构化，优先给出可量化或可自检的动作指令与训练安排。\n' +
    '- 少废话、多干货；诊断 → 修正 → 练习，一环扣一环。\n' +
    '- 在尊重用户情绪的前提下，仍以技术正确性与效率为第一目标。\n' +
    commonFooter
  );
}

function defaultMemoryTemplate() {
  return (
    '# 用户记忆（memory.md）\n\n' +
    '> 存放个人信息、重要对话摘要与用户明确要求记住的内容。\n\n' +
    '## 个人信息\n\n（待补充）\n\n' +
    '## 须长期记住\n\n（待补充）\n\n' +
    '## 重要对话摘录\n\n（暂无）\n'
  );
}

async function pathExists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readMdSafe(fp) {
  try {
    const t = await fsp.readFile(fp, 'utf8');
    return String(t).slice(0, MAX_MD_FILE);
  } catch {
    return '';
  }
}

/**
 * 是否已完成「教练类型」初始化（存在 meta + soul）。
 */
async function isInitializedForSanitizedId(sanitizedId) {
  const { meta, soul } = pathsForSanitizedId(sanitizedId);
  if (!(await pathExists(meta)) || !(await pathExists(soul))) return false;
  const soulText = await readMdSafe(soul);
  return soulText.trim().length > 20;
}

async function getStateForClient(externalUserId) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) {
    return {
      soul_md: '',
      memory_md: '',
      needs_coach_type_selection: false,
      coach_type: null,
    };
  }
  const p = pathsForSanitizedId(id);
  const initialized = await isInitializedForSanitizedId(id);
  let coachType = null;
  if (await pathExists(p.meta)) {
    try {
      const raw = await fsp.readFile(p.meta, 'utf8');
      const j = JSON.parse(raw);
      if (j && typeof j.coachType === 'string') coachType = j.coachType;
    } catch {
      coachType = null;
    }
  }
  const soul_md = initialized ? await readMdSafe(p.soul) : '';
  const memory_md = initialized ? await readMdSafe(p.memory) : '';
  return {
    soul_md: soul_md.slice(0, MAX_CLIENT_TRANSFER),
    memory_md: memory_md.slice(0, MAX_CLIENT_TRANSFER),
    needs_coach_type_selection: !initialized,
    coach_type: coachType,
  };
}

/**
 * 已初始化用户：读取 soul/memory 并裁剪后拼成一段，供服务端注入 system（未初始化返回空串）。
 */
async function buildSystemAppendForUser(externalUserId) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id || !(await isInitializedForSanitizedId(id))) return '';
  const p = pathsForSanitizedId(id);
  const soul = clipInject(await readMdSafe(p.soul));
  const mem = clipInject(await readMdSafe(p.memory));
  return buildSoulMemorySystemBlock(soul, mem);
}

async function initCoachType(externalUserId, coachTypeRaw, options = {}) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) throw new Error('invalid external_user_id');
  const coachType = normalizeCoachType(coachTypeRaw);
  if (!coachType) throw new Error('coach_type 须为 专业型、幽默型 或 亲和型');

  const p = pathsForSanitizedId(id);
  await fsp.mkdir(p.dir, { recursive: true });

  if ((await isInitializedForSanitizedId(id)) && !options.force) {
    let existing = coachType;
    if (await pathExists(p.meta)) {
      try {
        const raw = await fsp.readFile(p.meta, 'utf8');
        const j = JSON.parse(raw);
        if (j && typeof j.coachType === 'string') existing = j.coachType;
      } catch {
        /* keep coachType */
      }
    }
    return { ok: true, already_initialized: true, coach_type: existing };
  }

  const soulBody = defaultSoulTemplate(coachType);
  await fsp.writeFile(p.soul, soulBody, 'utf8');

  if (!(await pathExists(p.memory)) || options.force) {
    await fsp.writeFile(p.memory, defaultMemoryTemplate(), 'utf8');
  }

  const meta = {
    coachType,
    createdAt: new Date().toISOString(),
    externalUserIdHint: 'sha256-dir',
  };
  await fsp.writeFile(p.meta, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  return { ok: true, coach_type: coachType };
}

function clipInject(s) {
  const t = String(s ?? '').trim();
  if (!t) return '';
  return t.length > MAX_INJECT_CHARS ? `${t.slice(0, MAX_INJECT_CHARS)}\n\n…（已截断）` : t;
}

/**
 * 拼入文字/视频教练的 system 末尾块（与 JSON 档案并存，供小程序侧长期人格与记忆文件）。
 */
function buildSoulMemorySystemBlock(soulMd, memoryMd) {
  const soul = clipInject(soulMd);
  const mem = clipInject(memoryMd);
  if (!soul && !mem) return '';
  const parts = [];
  if (soul) {
    parts.push(
      '【教练人格与沟通约定（来自该用户的 soul.md，须严格遵守；与上文全局教练设定不冲突时优先满足本节）】\n' +
        soul,
    );
  }
  if (mem) {
    parts.push(
      '【用户长期记忆（来自该用户的 memory.md；勿与当前轮次未出现的事实混淆；称呼与身体相关信息须一致）】\n' +
        mem,
    );
  }
  return parts.join('\n\n');
}

function shouldRunExtractionHeuristic(userText) {
  const t = String(userText || '').trim();
  if (t.length < 4 || t.length > 8000) return false;
  const soulHints =
    /希望|想要|麻烦|沟通|语气|方式|教我|别说|不要总|严肃|幽默|轻松|简短|详细|啰嗦|亲和|凶一点|温柔|鼓励|打击|专业点|随意|像朋友|像老师/i;
  const memHints =
    /记住|别忘了|帮我记|记一下|提醒我|以后都|记牢|保存|个人信息|我叫|称呼我|身高|体重|左撇子|右撇子/i;
  return soulHints.test(t) || memHints.test(t);
}

async function appendSoulDelta(sanitizedId, markdownFragment) {
  const frag = String(markdownFragment || '').trim();
  if (!frag) return;
  const id = sanitizeExternalUserId(sanitizedId);
  if (!id) return;
  const p = pathsForSanitizedId(id);
  if (!(await isInitializedForSanitizedId(id))) return;
  const prev = await readMdSafe(p.soul);
  const stamp = new Date().toISOString();
  const block = `\n\n---\n*自动摘录 ${stamp}*\n\n${frag}\n`;
  const next = (prev + block).slice(-MAX_MD_FILE);
  await fsp.writeFile(p.soul, next, 'utf8');
}

/** 将 JSON 球员档案写入 memory.md 的「## 个人信息」区块（与 coach-memory/*.json 保持一致）。 */
function buildPersonalInfoSectionBody(playerProfile) {
  const p = normalizePlayerProfile(playerProfile || {});
  const lines = [];
  if (p.preferredName) lines.push(`- **称呼**：${p.preferredName}`);
  if (p.gender) lines.push(`- **性别**：${p.gender}`);
  if (p.height) lines.push(`- **身高**：${p.height}`);
  if (p.weight) lines.push(`- **体重**：${p.weight}`);
  if (p.otherRacketSports) lines.push(`- **其它拍类运动与水平**：${p.otherRacketSports}`);
  if (p.playStyle) lines.push(`- **习惯的打法**：${p.playStyle}`);
  if (p.freeformNotes) {
    lines.push('');
    lines.push('**补充自述（摘录）：**');
    lines.push(p.freeformNotes.slice(0, 4000));
  }
  if (lines.length === 0) return '（待补充）\n';
  return `${lines.join('\n')}\n`;
}

function replacePersonalInfoSection(fullMd, innerMd) {
  const inner = String(innerMd || '').trimEnd() + '\n';
  const re = /(^|\n)(##\s+个人信息)\s*\n([\s\S]*?)(?=\n##\s|$)/m;
  if (re.test(fullMd)) {
    return fullMd.replace(re, (_, pre, h) => `${pre}${h}\n\n${inner}`);
  }
  const t = String(fullMd || '').trimEnd();
  return `${t}\n\n## 个人信息\n\n${inner}`;
}

async function syncMemoryMdPersonalInfoFromProfile(externalUserId, playerProfile) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) return;
  if (!(await isInitializedForSanitizedId(id))) return;
  const fp = pathsForSanitizedId(id).memory;
  let md = await readMdSafe(fp);
  if (!md.trim()) md = defaultMemoryTemplate();
  const body = buildPersonalInfoSectionBody(playerProfile);
  const next = replacePersonalInfoSection(md, body).slice(0, MAX_MD_FILE);
  await fsp.writeFile(fp, next, 'utf8');
}

async function appendMemoryDelta(sanitizedId, markdownFragment) {
  const frag = String(markdownFragment || '').trim();
  if (!frag) return;
  const id = sanitizeExternalUserId(sanitizedId);
  if (!id) return;
  const p = pathsForSanitizedId(id);
  if (!(await isInitializedForSanitizedId(id))) return;
  const prev = await readMdSafe(p.memory);
  const stamp = new Date().toISOString();
  const block = `\n\n---\n*自动摘录 ${stamp}*\n\n${frag}\n`;
  const next = (prev + block).slice(-MAX_MD_FILE);
  await fsp.writeFile(p.memory, next, 'utf8');
}

/**
 * 删除该用户在 coach-soul-memory 下的整目录（meta.json、soul.md、memory.md 等）。
 */
async function deleteSoulMemoryForUser(externalUserId) {
  const id = sanitizeExternalUserId(externalUserId);
  if (!id) return { ok: false, error: 'invalid external_user_id' };
  const { dir } = pathsForSanitizedId(id);
  const rel = path.relative(DATA_DIR, dir);
  if (!rel || rel.includes('..') || path.isAbsolute(rel) || path.dirname(rel) !== '.') {
    return { ok: false, error: 'invalid_path' };
  }
  if (!/^[a-f0-9]{64}$/i.test(rel)) return { ok: false, error: 'invalid_path' };
  try {
    await fsp.rm(dir, { recursive: true, force: true });
    return { ok: true, removed: true, dir: rel };
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, removed: false, dir: rel };
    throw e;
  }
}

module.exports = {
  DATA_DIR,
  COACH_TYPES: Array.from(COACH_TYPES),
  normalizeCoachType,
  getStateForClient,
  initCoachType,
  buildSoulMemorySystemBlock,
  buildSystemAppendForUser,
  shouldRunExtractionHeuristic,
  isInitializedForSanitizedId,
  appendSoulDelta,
  appendMemoryDelta,
  syncMemoryMdPersonalInfoFromProfile,
  readMdSafe,
  pathsForSanitizedId,
  deleteSoulMemoryForUser,
};
