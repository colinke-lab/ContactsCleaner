/**
 * Caliber Coach — 从 reference_web.html 抽离的文案与 soul/memory 中英展示映射。
 * 小程序页面通过 require 引用，勿与 Page 混写。
 */

/** 与 reference 中 `!hostname` 分支一致；真机调试请改为可访问的后端地址 */
const SERVER_URL = 'https://www.calibersports.cn';

/** 与后端 MAX_VIDEO_BYTES 一致 */
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const I18N = {
  zh: {
    title: '对话',
    coachIntro: '你好！我是 Caliber 专属教练。请发送你的动作视频，或直接向我提问。',
    uploadTitle: '上传视频并分析',
    uploadDesc: '不填时教练会对画面中全体可见球员做较短点评。',
    uploadSizeLimit: '单个视频不超过 50MB；超过请重新选择文件。',
    videoPlaceholder: '说明想重点分析哪位球员',
    cancel: '取消',
    startAnalysis: '开始分析',
    inputPlaceholder: '描述你的打法痛点…',
    btnSend: '',
    analyzing: '分析中…',
    videoAnalyzing: '正在分析视频…',
    coachNoResponse: '教练暂无回应',
    networkError: '网络异常',
    uploadFailed: '上传失败',
    quotePrefix: '引用中：',
    btnUp: '赞',
    btnDown: '踩',
    btnCopy: '复制',
    btnQuote: '引用',
    personaBtn: '设定',
    coachTypeTitle: '选择教练风格',
    coachTypeSubtitle:
      '首次使用请选择。之后可在对话里说希望如何沟通，系统会更新教练设定。',
    coachProfLabel: '专业型',
    coachProfDesc: '直接、结构化、偏硬核技术',
    coachHumLabel: '幽默型',
    coachHumDesc: '轻松有趣，技术仍要讲清楚',
    coachWarmLabel: '亲和型',
    coachWarmDesc: '耐心鼓励，小步拆解',
    personaModalTitle: '教练设定与记忆',
    personaSoulHeading: 'soul.md（人格与沟通）',
    personaMemHeading: 'memory.md（长期记忆）',
    personaClose: '关闭',
    personaEmpty: '（暂无）',
    coachTypeBlocked: '请先选择教练风格。',
    initFailed: '保存失败',
    loginTitle: '用户登录',
    loginHint:
      '无密码：输入相同用户名即可加载该账号的对话与 soul / memory。刷新页面后需重新输入。首次使用请切到「首次创建」，创建后选择教练风格。',
    tabLogin: '已有用户名',
    tabRegister: '首次创建',
    loginUserLabel: '用户名',
    loginUserPlaceholder: '例如：张三 或 player01',
    loginTabHintLogin: '输入你之前用过的用户名，点「进入」加载历史。',
    loginTabHintRegister:
      '新用户名将在服务端对应独立目录；进入后若尚未选过教练风格，将弹出选择。',
    btnEnter: '进入',
    btnCreate: '创建用户名',
    btnSwitchUser: '换用户',
    loginEmpty: '请输入用户名。',
    loginTooLong: '用户名请勿超过 48 个字符。',
    loginLoadFailed: '加载失败，请检查网络或稍后重试。',
    loginLoadFailedHint:
      '若用 https 打开本页，请确保本站已配置 /api 反代到后端；勿再直连 http:3000。',
    loginHashFailed: '无法生成用户标识，请换浏览器或缩短用户名。',
    loginLoading: '加载中…',
    toastCopied: '已复制',
    toastCopyFail: '复制失败',
    videoTooLarge: '视频须小于 50MB',
    videoTooLargeTitle: '视频过大',
    videoTooLargeDetail: '该视频超过 50MB，无法上传。请重新选择较小的视频文件。',
    shareTitle: 'Caliber 专属教练',
    /** 当前为中文界面时，语言按钮显示为「切到英文」 */
    langSwitchButton: 'EN',
  },
  en: {
    title: 'Chat',
    coachIntro: "Hi! I'm Caliber Coach. Send a video or ask a question.",
    uploadTitle: 'Upload Video',
    uploadDesc: 'Coach will analyze visible players if left blank.',
    uploadSizeLimit: 'Max 50MB per video. Please pick a smaller file if over the limit.',
    videoPlaceholder: 'Focus on a specific player…',
    cancel: 'Cancel',
    startAnalysis: 'Analyze',
    inputPlaceholder: 'Describe pain points...',
    btnSend: '',
    analyzing: 'Analyzing...',
    videoAnalyzing: 'Analyzing video...',
    coachNoResponse: 'No response.',
    networkError: 'Network error.',
    uploadFailed: 'Failed.',
    quotePrefix: 'Quoting: ',
    btnUp: 'Like',
    btnDown: 'Dislike',
    btnCopy: 'Copy',
    btnQuote: 'Quote',
    personaBtn: 'Profile',
    coachTypeTitle: 'Choose coach style',
    coachTypeSubtitle:
      'First-time setup. You can later ask for different tone; the server updates your profile.',
    coachProfLabel: 'Professional',
    coachProfDesc: 'Direct, structured, technical',
    coachHumLabel: 'Humorous',
    coachHumDesc: 'Light and fun, still precise',
    coachWarmLabel: 'Supportive',
    coachWarmDesc: 'Patient, step-by-step',
    personaModalTitle: 'Coach persona & memory',
    personaSoulHeading: 'soul.md (persona)',
    personaMemHeading: 'memory.md (long-term)',
    personaClose: 'Close',
    personaEmpty: '(Empty)',
    coachTypeBlocked: 'Please choose a coach style first.',
    initFailed: 'Save failed',
    loginTitle: 'Sign in',
    loginHint:
      "No password: type the same display name to load that account's chat and soul / memory. After refresh, enter again. First time: switch to \"Create\", then pick coach style.",
    tabLogin: 'Existing account',
    tabRegister: 'Create new',
    loginUserLabel: 'Display name',
    loginUserPlaceholder: 'e.g. Alex or 张三',
    loginTabHintLogin: 'Enter the name you used before, then Continue.',
    loginTabHintRegister:
      "A new name maps to a new server-side folder; you'll pick coach style if not set yet.",
    btnEnter: 'Continue',
    btnCreate: 'Create name',
    btnSwitchUser: 'Switch',
    loginEmpty: 'Please enter a display name.',
    loginTooLong: 'Max 48 characters.',
    loginLoadFailed: 'Load failed. Check network.',
    loginLoadFailedHint:
      'If this page is https, /api must be reverse-proxied to the Node backend.',
    loginHashFailed: 'Could not derive user id.',
    loginLoading: 'Loading…',
    toastCopied: 'Copied',
    toastCopyFail: 'Failed to copy',
    videoTooLarge: 'Video must be under 50MB',
    videoTooLargeTitle: 'Video too large',
    videoTooLargeDetail: 'This video is over 50MB and cannot be uploaded. Please choose a smaller file.',
    shareTitle: 'Caliber Coach',
    /** 当前为英文界面时，语言按钮显示为「切到中文」 */
    langSwitchButton: '中',
  },
};

/** 与 caliber-api/lib/coachUserMemory.js 首问文案一致 */
const INTAKE_COACH_PROMPT_ZH =
  '你好，请问怎么称呼你？为了教练能更有针对性的提供指导和反馈，请提供以下个人信息：1. 性别，2. 身高，3. 体重，4. 其它拍类运动水平（如，网球 4.0），5. 习惯的打法（进攻，防守，底线，上网，均衡全面）。';

const INTAKE_COACH_PROMPT_EN =
  'Hi! What should I call you? To tailor coaching and feedback, please share: 1) gender, 2) height, 3) weight, 4) other racket sports and your level (e.g. tennis 4.0), 5) your usual playing style (aggressive, defensive, baseline, net play, or balanced all-court).';

const INTAKE_MARKER_ZH = '请问怎么称呼你';
const INTAKE_MARKER_EN = 'What should I call you';

function isIntakePromptContent(content) {
  return (
    typeof content === 'string' &&
    (content.includes(INTAKE_MARKER_ZH) || content.includes(INTAKE_MARKER_EN))
  );
}

/** 将会话里固定话术（欢迎语、首问、加载中等）对齐到当前 UI 语言 */
function localizeCoachThreadContent(content, lang) {
  if (!content || typeof content !== 'string') return content;
  const L = I18N[lang] || I18N.zh;
  if (content === I18N.zh.coachIntro || content === I18N.en.coachIntro) return L.coachIntro;
  if (isIntakePromptContent(content)) {
    return lang === 'en' ? INTAKE_COACH_PROMPT_EN : INTAKE_COACH_PROMPT_ZH;
  }
  const alt = lang === 'zh' ? 'en' : 'zh';
  const Lalt = I18N[alt];
  if (content === Lalt.analyzing) return L.analyzing;
  if (content === Lalt.videoAnalyzing) return L.videoAnalyzing;
  if (content === Lalt.coachNoResponse) return L.coachNoResponse;
  if (content === Lalt.networkError) return L.networkError;
  if (content === Lalt.uploadFailed) return L.uploadFailed;
  const oldPrefix = `【${Lalt.quotePrefix}】`;
  const newPrefix = `【${L.quotePrefix}】`;
  if (content.includes(oldPrefix)) return content.split(oldPrefix).join(newPrefix);
  return content;
}

const _SM_FOOTER_ZH =
  '\n\n---\n\n## 用户对教练风格与沟通方式的偏好（可随对话增量更新）\n\n> 以下为占位；当用户表达希望如何教学、如何沟通时，将在此追加摘录。\n\n（暂无）\n';
const _SM_FOOTER_EN =
  '\n\n---\n\n## Your preferences on coach style & communication (updated over time)\n\n> Placeholder: when you say how you want to be taught or spoken to, excerpts will be appended here.\n\n(None yet)\n';

const SOUL_MEMORY_ZH_TO_EN_RULES = [
  [
    '# 教练灵魂设定（soul.md）\n\n## 基调：幽默型\n\n- 用轻松、风趣的方式讲解技术，适当用比喻或小段子化解紧张感，但**不牺牲技术准确性**。\n- 先让用户愿意听，再给可执行的动作要点；避免冷场式说教。\n- 在关键纠错处仍要明确、具体，幽默服务于理解而非敷衍。\n' +
      _SM_FOOTER_ZH,
    '# Coach persona (soul.md)\n\n## Tone: Humorous\n\n- Explain technique in a light, witty way; use analogies or short asides to ease tension, **without sacrificing accuracy**.\n- Get the user engaged first, then give actionable cues; avoid preachy dead air.\n- On critical fixes, stay concrete and clear—humor serves understanding, not hand-waving.\n' +
      _SM_FOOTER_EN,
  ],
  [
    '# 教练灵魂设定（soul.md）\n\n## 基调：亲和型\n\n- 语气耐心、鼓励式，多肯定进步再指出改进点，避免打击积极性。\n- 用「我们一起练」的姿态，把复杂技术拆成小步骤，降低心理压力。\n- 保持专业底线：亲和不等于含糊，结论与练习建议仍须清晰可执行。\n' +
      _SM_FOOTER_ZH,
    '# Coach persona (soul.md)\n\n## Tone: Warm & supportive\n\n- Patient, encouraging tone: affirm progress before corrections; avoid discouraging the user.\n- Use a “we practice together” stance; break complex skills into small steps to lower pressure.\n- Stay professional: warmth is not vagueness—conclusions and drills must still be clear and actionable.\n' +
      _SM_FOOTER_EN,
  ],
  [
    '# 教练灵魂设定（soul.md）\n\n## 基调：专业型\n\n- 沟通直接、结构化，优先给出可量化或可自检的动作指令与训练安排。\n- 少废话、多干货；诊断 → 修正 → 练习，一环扣一环。\n- 在尊重用户情绪的前提下，仍以技术正确性与效率为第一目标。\n' +
      _SM_FOOTER_ZH,
    '# Coach persona (soul.md)\n\n## Tone: Professional\n\n- Direct, structured communication; prioritize measurable or self-checkable cues and training plans.\n- Less chatter, more signal: diagnose → fix → drill, in sequence.\n- Respect emotions, but prioritize technical correctness and efficiency.\n' +
      _SM_FOOTER_EN,
  ],
  [
    '# 用户记忆（memory.md）\n\n> 存放个人信息、重要对话摘要与用户明确要求记住的内容。\n\n## 个人信息\n\n（待补充）\n\n## 须长期记住\n\n（待补充）\n\n## 重要对话摘录\n\n（暂无）\n',
    '# User memory (memory.md)\n\n> Personal facts, important chat summaries, and anything you asked to remember.\n\n## Personal info\n\n(To be filled in)\n\n## Long-term memory\n\n(To be filled in)\n\n## Key chat excerpts\n\n(None yet)\n',
  ],
  [_SM_FOOTER_ZH, _SM_FOOTER_EN],
  [
    '> 存放个人信息、重要对话摘要与用户明确要求记住的内容。',
    '> Personal facts, important chat summaries, and anything you asked to remember.',
  ],
  ['# 教练灵魂设定（soul.md）', '# Coach persona (soul.md)'],
  ['# 用户记忆（memory.md）', '# User memory (memory.md)'],
  ['## 基调：专业型', '## Tone: Professional'],
  ['## 基调：幽默型', '## Tone: Humorous'],
  ['## 基调：亲和型', '## Tone: Warm & supportive'],
  [
    '## 用户对教练风格与沟通方式的偏好（可随对话增量更新）',
    '## Your preferences on coach style & communication (updated over time)',
  ],
  [
    '> 以下为占位；当用户表达希望如何教学、如何沟通时，将在此追加摘录。',
    '> Placeholder: excerpts appear when you say how you want to be taught or spoken to.',
  ],
  ['## 个人信息', '## Personal info'],
  ['## 须长期记住', '## Long-term memory'],
  ['## 重要对话摘录', '## Key chat excerpts'],
  ['- **称呼**：', '- **How to address you:**'],
  ['- **性别**：', '- **Gender:**'],
  ['- **身高**：', '- **Height:**'],
  ['- **体重**：', '- **Weight:**'],
  ['- **其它拍类运动与水平**：', '- **Other racket sports & level:**'],
  ['- **习惯的打法**：', '- **Usual playing style:**'],
  ['**补充自述（摘录）：**', '**Free-form notes (excerpt):**'],
  ['（待补充）', '(To be filled in)'],
  ['（暂无）', '(None yet)'],
];

module.exports = {
  SERVER_URL,
  MAX_VIDEO_BYTES,
  I18N,
  INTAKE_COACH_PROMPT_ZH,
  INTAKE_COACH_PROMPT_EN,
  INTAKE_MARKER_ZH,
  INTAKE_MARKER_EN,
  isIntakePromptContent,
  localizeCoachThreadContent,
  SOUL_MEMORY_ZH_TO_EN_RULES,
};
