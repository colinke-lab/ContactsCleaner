/**
 * 从用户自然语言中尽力抽取「球员档案」字段；无法结构化时写入 freeformNotes 片段。
 * 供每次对话与 thread 同步时调用，实现「随时提到、随时并入档案」。
 */

const PROFILE_KEYS = ['preferredName', 'gender', 'height', 'weight', 'otherRacketSports', 'playStyle'];

function normalizePlayStyle(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/进攻/.test(s)) return '进攻型';
  if (/防守/.test(s)) return '防守型';
  if (/底线/.test(s)) return '底线型';
  if (/上网/.test(s)) return '上网型';
  if (/均衡|全面/.test(s)) return '均衡全面型';
  return s.slice(0, 32);
}

function pickLineAfterNumber(text, num) {
  const re = new RegExp(`(?:^|\\n)\\s*${num}\\s*[\\.、\\)]\\s*([^\\n]+)`, 'im');
  const m = String(text || '').match(re);
  return m ? m[1].trim().replace(/^(性别|身高|体重|其它拍类[^\\n]*|习惯的打法|打法)\\s*[:：]\\s*/i, '').trim() : '';
}

/** 整句短文本若误当「称呼」会污染档案；与 extractPreferredName 的兜底规则配套 */
const SOLO_NAME_DENYLIST = new Set(
  [
    '男',
    '女',
    '好的',
    '谢谢',
    '嗯',
    '是',
    '否',
    'ok',
    'OK',
    'Hi',
    'hi',
    '哈喽',
    '在吗',
    '有人吗',
    '测试',
    '试试',
    '试试看',
    '试一下',
    '呵呵',
    '哈哈',
    '嘿嘿',
    '嗯嗯',
    '好吧',
    '算了',
    '随便',
    '无聊',
    '收到',
    '是的',
    '不是',
    '可以',
    '不行',
    '没有',
    '有了',
    '明天',
    '今天',
    '教练',
    '你好',
    '您好',
    'test',
  ].map((s) => s.toLowerCase()),
);

function looksLikeNonNameSoloPhrase(raw) {
  const x = String(raw || '').trim();
  if (!x) return true;
  if (SOLO_NAME_DENYLIST.has(x.toLowerCase())) return true;
  // 叠字双字（哈哈、试试）
  if (x.length === 2 && /^(.)\1$/u.test(x)) return true;
  // 明显粗口、测试口吻或戏谑子串（整句短且无「请叫我」等显式标记时一律不当名字）
  if (/屁|屎|傻|滚|操|艹|卧槽|垃圾|测试一下|试一下|放个屁|扯淡|胡说|无聊|不搞|搞一下|玩一下|来一下/i.test(x)) return true;
  // 句末语气词结尾，多半不是自称姓名
  if (/吗|呢|吧|啊|呀|哦|唉|哼|嘛[？！?!]*$/u.test(x)) return true;
  // 常见英文闲聊（纯字母短串分支里也会用到）
  if (/^(hi|ok|no|yes|hey|why|lol|test|cool|nice|help|pls|please|thanks|hello|bye|wow|wtf)$/i.test(x)) return true;
  return false;
}

/**
 * @param {string} text
 * @param {Record<string, string>} prev
 * @returns {Record<string, string>}
 */
/** 从本轮文本抽取称呼；无法抽取时返回 null（不覆盖已有档案） */
function extractPreferredName(t, prevName) {
  const prevTrim = typeof prevName === 'string' ? prevName.trim() : '';
  let name = '';

  const nm1 = t.match(
    /(?:请叫我|叫我|称呼我|就叫我|可以叫我|昵称|英文名)\s*[:：]?\s*([^\s，。\n、；;]{1,20})/,
  );
  if (nm1) name = nm1[1].trim();

  if (!name) {
    const nm2 = t.match(/(?:怎么称呼|如何称呼|名字|姓名|贵姓)\s*[:：]\s*([^\s，。\n、；;]{1,20})/);
    if (nm2) name = nm2[1].trim();
  }

  if (!name) {
    const first = t.match(/^([^\n]+?)\s*\n\s*1\s*[\.、\)]/m);
    if (first) {
      let candidate = first[1].trim().replace(/^(你好[，,]?|嗨[,，]?)/, '');
      candidate = candidate.replace(/[，,]\s*下面.*$/, '').trim();
      if (
        candidate.length >= 2 &&
        candidate.length <= 16 &&
        !/性别|身高|体重|男|女|^\d+$/.test(candidate) &&
        !/个人信息/.test(candidate) &&
        !/怎么称呼/.test(candidate)
      ) {
        name = candidate;
      }
    }
  }

  // 无「请叫我 / 名字：」等显式标记时，不再把任意 2～12 字整句当称呼（易把「试试」「教练放个屁」写入档案）。
  // 仅接受：2～4 个汉字（常见「名」长度），或 2～15 个纯英文字母；且须通过 looksLikeNonNameSoloPhrase。
  if (!name) {
    const soloZh = t.match(/^([\u4e00-\u9fff]{2,4})$/u);
    if (soloZh) {
      const cand = soloZh[1].trim();
      if (!looksLikeNonNameSoloPhrase(cand)) name = cand;
    }
  }
  if (!name) {
    const soloEn = t.match(/^([a-zA-Z]{2,15})$/);
    if (soloEn) {
      const cand = soloEn[1].trim();
      if (!looksLikeNonNameSoloPhrase(cand)) name = cand;
    }
  }

  if (!name) return null;
  const out = name.slice(0, 24);
  if (out === prevTrim) return null;
  return out;
}

function mergePlayerProfileFromText(text, prev = {}) {
  const next = { ...prev };
  const t = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!t) return next;

  const extractedName = extractPreferredName(t, next.preferredName);
  if (extractedName) next.preferredName = extractedName;

  const g1 = pickLineAfterNumber(t, 1);
  if (g1) {
    const gm = g1.match(/^(男|女)/);
    if (gm) next.gender = gm[1];
    else if (/男|女/.test(g1)) next.gender = /女/.test(g1) && !/男/.test(g1) ? '女' : '男';
  }
  if (!next.gender) {
    const gm = t.match(/性别\s*[:：]?\s*(男|女)/);
    if (gm) next.gender = gm[1];
  }
  if (!next.gender && !/男女/.test(t)) {
    const nv = /(?:女生|女性)/.test(t);
    const nan = /(?:男生|男性)/.test(t);
    if (nv && !nan) next.gender = '女';
    else if (nan && !nv) next.gender = '男';
  }
  if (!next.gender) {
    const gm2 = t.match(/(?:^|[\s，,；;])(男|女)性(?:\s|$|[，,；;])/);
    if (gm2) next.gender = gm2[1];
  }

  const h1 = pickLineAfterNumber(t, 2);
  if (h1) next.height = h1.slice(0, 40);
  if (!next.height) {
    const hm = t.match(/身高\s*[:：]?\s*([^\n，。;；]{1,40})/i);
    if (hm) next.height = hm[1].trim();
  }
  if (!next.height) {
    const hm2 = t.match(/(?:身高|净高)\s*约?\s*(\d{2,3}(?:\.\d)?)\s*(?:cm|CM|厘米)?/i);
    if (hm2) next.height = `${hm2[1]}cm`;
  }
  if (!next.height) {
    const hm3 = t.match(/(\d{2,3})\s*cm\s*[，,、／/]\s*\d{2,3}\s*kg/i);
    if (hm3) next.height = `${hm3[1]}cm`;
  }

  const w1 = pickLineAfterNumber(t, 3);
  if (w1) next.weight = w1.slice(0, 40);
  if (!next.weight) {
    const wm = t.match(/体重\s*[:：]?\s*([^\n，。;；]{1,40})/i);
    if (wm) next.weight = wm[1].trim();
  }
  if (!next.weight) {
    const wm2 = t.match(/(?:体重|净重)\s*约?\s*(\d{2,3}(?:\.\d)?)\s*(?:kg|KG|公斤|千克)?/i);
    if (wm2) next.weight = `${wm2[1]}kg`;
  }
  if (!next.weight) {
    const wm3 = t.match(/\d{2,3}\s*cm\s*[，,、／/]\s*(\d{2,3})\s*kg/i);
    if (wm3) next.weight = `${wm3[1]}kg`;
  }

  const o1 = pickLineAfterNumber(t, 4);
  if (o1) next.otherRacketSports = o1.slice(0, 200);
  if (!next.otherRacketSports) {
    const nt = t.match(/(?:NTRP|ntrp)\s*[:：约]?\s*(\d+(?:\.\d+)?)/i);
    if (nt) next.otherRacketSports = `网球 NTRP ${nt[1]}`;
  }
  if (!next.otherRacketSports) {
    const rkt = t.match(
      /(网球|羽毛球|乒乓球)\s*(?:大概|大约|左右|水平)?\s*(?:[:：]\s*)?(\d+(?:\.\d+)?)/i,
    );
    if (rkt) next.otherRacketSports = `${rkt[1]} ${rkt[2]}`;
  }
  if (!next.otherRacketSports) {
    const om = t.match(/(?:其它拍类|其他拍类|拍类运动)\s*[:：]?\s*([^\n]{2,120})/i);
    if (om) next.otherRacketSports = om[1].trim().slice(0, 200);
  }

  const p1 = pickLineAfterNumber(t, 5);
  if (p1) {
    const sty = normalizePlayStyle(p1);
    if (sty) next.playStyle = sty;
  }
  if (!next.playStyle) {
    const pm = t.match(
      /(?:习惯的打法|打法|风格|类型)\s*[:：]?\s*(进攻性?|防守型?|底线型?|上网型?|均衡全面型?|均衡|全面)/i,
    );
    if (pm) next.playStyle = normalizePlayStyle(pm[1]);
  }
  if (!next.playStyle) {
    const pm2 = t.match(
      /(?:打法|风格)[^，。\n]{0,14}?(进攻性?|防守型?|底线型?|上网型?|均衡全面型?|均衡|全面|底线|进攻|防守|上网)/i,
    );
    if (pm2) next.playStyle = normalizePlayStyle(pm2[1]);
  }
  if (!next.playStyle && /均衡\s*全面|均衡全面型/.test(t)) {
    next.playStyle = '均衡全面型';
  }

  const hasAny = PROFILE_KEYS.some((k) => next[k] && String(next[k]).trim());
  const nameChanged = Boolean(extractedName);
  const numbered = /\n\s*\d+\s*[\.、\)]/.test(`\n${t}`) || /^\s*\d+\s*[\.、\)]/.test(t);
  const looksLongProfileNarrative =
    t.length >= 120 &&
    (/性别|身高|体重|打法|网球|羽毛球|乒乓球|NTRP|UTR|档案|更新/.test(t) || numbered);

  if (looksLongProfileNarrative && t.length <= 2000) {
    const snippet = t.length > 400 ? `${t.slice(0, 400)}…` : t;
    const stamp = new Date().toISOString().slice(0, 19);
    const prevNotes = typeof next.freeformNotes === 'string' ? next.freeformNotes.trim() : '';
    const block = `[${stamp}] ${snippet}`;
    next.freeformNotes = prevNotes ? `${prevNotes}\n---\n${block}` : block;
    if (next.freeformNotes.length > 8000) {
      next.freeformNotes = next.freeformNotes.slice(-8000);
    }
  }

  if (hasAny || nameChanged || (next.freeformNotes && next.freeformNotes !== (prev.freeformNotes || ''))) {
    next.profileUpdatedAt = new Date().toISOString();
  }

  return next;
}

function normalizePlayerProfile(raw) {
  const o = {};
  if (!raw || typeof raw !== 'object') return o;
  for (const k of PROFILE_KEYS) {
    if (typeof raw[k] === 'string' && raw[k].trim()) {
      const max =
        k === 'otherRacketSports' ? 200 : k === 'preferredName' ? 24 : 80;
      o[k] = raw[k].trim().slice(0, max);
    }
  }
  if (typeof raw.freeformNotes === 'string' && raw.freeformNotes.trim()) {
    o.freeformNotes = raw.freeformNotes.trim().slice(0, 8000);
  }
  if (typeof raw.profileUpdatedAt === 'string') o.profileUpdatedAt = raw.profileUpdatedAt;
  return o;
}

function formatPlayerProfileForPrompt(profile) {
  const p = normalizePlayerProfile(profile);
  const lines = [];
  if (p.preferredName) {
    lines.push(
      `- 称呼：${p.preferredName}（在全部回复中须用此称呼指代该用户；勿擅自改用其它昵称、勿加不雅或戏谑称呼；若用户日后更新称呼，以档案中最新一条为准）`,
    );
  }
  if (p.gender) lines.push(`- 性别：${p.gender}`);
  if (p.height) lines.push(`- 身高：${p.height}`);
  if (p.weight) lines.push(`- 体重：${p.weight}`);
  if (p.otherRacketSports) lines.push(`- 其它拍类运动与水平：${p.otherRacketSports}`);
  if (p.playStyle) lines.push(`- 习惯的匹克球打法：${p.playStyle}`);
  if (p.freeformNotes) lines.push(`- 补充自述（按时间摘录）：\n${p.freeformNotes}`);
  if (lines.length === 0) return '';
  return `【球员档案】（经用户授权的自述信息；技术指导、负荷与伤病风险提示、战术与站位须一贯结合以下特征；若与当前问题无关可略作收敛，但不得与用户档案明显矛盾。称呼字段为强约束。）\n${lines.join('\n')}`;
}

module.exports = {
  mergePlayerProfileFromText,
  normalizePlayerProfile,
  formatPlayerProfileForPrompt,
};
