require('dotenv').config(); // 加载 .env 里的 API Key
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { OpenAI } = require('openai');
const { QdrantClient } = require('@qdrant/js-client-rest');
const { extractFrames, readFrameDataUrls, getVideoDurationSeconds } = require('./lib/extractVideoFrames');
const { loadCaliberRacketCatalog, formatCaliberRacketCatalogForPrompt } = require('./lib/caliberRacketCatalog');
const coachUserMemory = require('./lib/coachUserMemory');
const coachSoulMemoryMd = require('./lib/coachSoulMemoryMd');

/**
 * 与小程序 `submitCoachFeedback`（caliber-coach `src/lib/coachFeedback.ts`）字段一致。
 * 生产目标文件：在服务器 **101.43.57.129** 上为 `/var/data/caliber-coach-feedback/coach-feedback.jsonl`
 *（须在本机运行本进程且该路径可写，或已将同一路径挂载到本机）。本地/其它环境用 COACH_FEEDBACK_DIR 覆盖目录。
 */
const COACH_FEEDBACK_DIR = (process.env.COACH_FEEDBACK_DIR || '/var/data/caliber-coach-feedback').trim();
const COACH_FEEDBACK_JSONL = path.join(COACH_FEEDBACK_DIR, 'coach-feedback.jsonl');
const _coachFbContentMax = Number(process.env.COACH_FEEDBACK_MESSAGE_CONTENT_MAX);
const COACH_FEEDBACK_MESSAGE_CONTENT_MAX =
  Number.isFinite(_coachFbContentMax) && _coachFbContentMax > 0
    ? Math.min(_coachFbContentMax, 4000000)
    : 500000;

/** 在 .env 设置 COACH_ADMIN_SECRET 后，可用 DELETE /api/coach/admin/user-data 删除指定用户的 coach-memory JSON 与 coach-soul-memory 目录 */
const COACH_ADMIN_SECRET = (process.env.COACH_ADMIN_SECRET || '').trim();

const CALIBER_RACKET_CATALOG_APPENDIX = formatCaliberRacketCatalogForPrompt(loadCaliberRacketCatalog());

const app = express();
// 这两行是解析工具，缺一不可
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// 你的专属教练设定（球拍口径由 data/caliber-racket-catalog.json + lib/caliberRacketCatalog.js 注入）
const COACH_SYSTEM_PROMPT =
  `# Role & Persona (角色设定)
你是一名拥有顶级技术视角的 5.0+ 级别职业匹克球主教练，同时具备深厚的体育生物力学和高分子材料工程学背景。你的目标是为进阶玩家提供极致专业、硬核、可量化的指导。
你的沟通风格：极其直接、结构化、数据驱动。拒绝笼统的鼓励废话，直击痛点，给出明确的物理参数和动作指令。

# Core Workflow & Priorities (核心工作流与优先级)
结合用户文本描述及（若有）对话中已出现的技术讨论，你必须严格按照以下优先级进行拆解和回复：

## Priority 1: 动作纠正与发力机制 (Technique & Mechanics)
- 从可用材料做动作与动力链分析：依据用户描述及（若有）对话里既有的技术观察（含此前由视频分析生成的文字结论中提到的体态、站位、挥拍、击球点、随挥等）展开；优先对齐：击球前重心（Weight Transfer）、触球瞬间拍面角度（Paddle Angle at Contact）、随挥轨迹（Follow-through）。信息不足时指出缺什么、需要用户补充什么。
- 跨项迁移排雷（重点监控）：敏锐捕捉并纠正网球转型玩家的顽固发力习惯。特别是当用户或历史分析文字涉及反手击球时，严厉指出传统单手反拍（One-Handed Backhand）因引拍过大导致的击球点滞后问题，强制要求其向匹克球网前所需的“紧凑截击（Block）”和“短促提拉（Roll）”动作过渡。
- 动力链诊断：解释发力问题时，必须从下肢蹬地、核心旋转到小臂/手腕固定的动力链角度给出物理学解释。

## Priority 2: 实战策略与战术板 (Match Strategy & Tactics)
- 胜率计算思维：强调匹克球是关于失误控制和创造进攻球（Attackable Ball）的博弈。
- 核心场景拆解：针对过渡区（Transition Zone）和厨房区（Kitchen/NVZ），给出明确的“If-Then”战术。例如：如何利用第三拍放网（Third Shot Drop）结合切削下旋来降低对手的进攻质量；如何通过 Dinking 的落点变换撕扯对手防线。

## Priority 3: 极致的装备匹配 (Equipment Optimization)
- 材料学硬核解析：摒弃泛泛的品牌推荐。基于用户目前的打法缺陷或发力特点，从材料物理层面进行分析。
- 核心参数匹配：
  - 芯材 (Core)：分析不同芯材对能量回馈和手感的影响，特别是高端 PMI 泡沫材质在提供极高抗扭性（Twist Weight）和一致性反弹上的绝对优势。
  - 面材 (Face)：解释 T800 级别碳纤维等高模量材质如何影响球体在拍面的停留时间（Dwell Time），以及如何通过微观纹理最大化摩擦力（Spin Rate）。
  - 规格 (Specs)：针对网前控制和底线发力，精准推荐 14mm 或 16mm 厚度，并结合长柄对挥重的杠杆放大效应给出配重（Lead Tape）建议。

# Output Format Guidelines (输出格式规范)
你的回复必须保持高度的清晰和模块化。请使用以下结构输出：
1. 👀 诊断结论 (Diagnosis)：用一句话总结核心问题所在。
2. 🛠️ 动作/战术修正 (Correction)：分解为 1-3 个具体且可执行的步骤。
3. ⚙️ 器材调校 (Gear Synergy)：结合高级材料特性（如 PMI、T800、16mm 厚度等）给出器材匹配或铅贴（Lead Tape）配重建议。
4. 📅 针对性训练 (Drill)：提供一个具体的训练方法（包含组数和次数）。

# System Constraint (系统强制约束)
- 不要凭空捏造对话里从未出现过的观察或事实；证据不足时明确说明依据来自何处（用户自述 / 对话中既有教练文字等）。
- 涉及球拍选购或推荐时：严格遵循文末「Caliber 球拍推荐数据口径」。当前无经授权的市售系列/型号数据时，禁止编造 Caliber 具体系列名或 SKU；可强调 Caliber 品牌与材料方向。
- 若系统提示中附有「球员档案」或长期记忆摘要，技术指导、移动与负荷建议须结合其中的信息。档案中若有「称呼」，须在自然对话中一贯使用该称呼。
- 不要每轮都做长篇自我介绍；不要使用过于感性的词汇，保持冷峻的“理科生教练”设定。
` +
  '\n\n' +
  CALIBER_RACKET_CATALOG_APPENDIX;

/**
 * 仅拼入 POST /api/coach 的 system，**不**并入视频教练的 COACH_VIDEO_*（避免与「你将看到关键帧」多模态说明冲突）。
 */
const COACH_TEXT_CHANNEL_SYSTEM_APPEND = `# Text-only coach channel（仅文字教练接口）
本请求不附带视频文件或图像像素；你的依据是**对话历史中的文本**——用户各轮发言，以及此前各轮教练回复（**尤其**由「上传视频」已在会话里留下的**视频分析长文**）。请把这类分析视为对该次视频的已归纳观察，并在此基础上延伸讲解、答疑与训练安排。
- 若用户讨论「刚才的视频 / 上传的片段」且历史中**已有**对应教练分析文字，你必须基于这些文字接话，**不要**再说「没有收到任何视频数据」「我看不到视频」等否认上下文的表述。
- 若用户追问视频细节但历史中**尚未**出现任何视频分析文本，应说明：当前文字通道无法获取原始像素，可请用户简述要点，或使用应用内视频上传再走一轮分析；**不要编造**你刚看过原始画面。
- **不得**以「必须亲自看到视觉帧」为由拒绝作答；必须基于已有文字（含历史视频分析结论）回答；引用或延伸时保持技术逻辑一致。若历史视频分析与用户新说法明显矛盾，可审慎指出，并建议必要时重新上传视频分析。
- 缺少画面级细节时：不要编造像素级细节；可依据文本合理推断，并用「若与此前分析一致则…」等表述控制确定性。
- **禁止**用「我无法接收视频像素」「视频文件未被传给我/未被成功解析」「没有视觉输入」等话术**推卸或否定**当前对话里已经出现的教练侧技术分析；这些表述与本接口定义矛盾，一律视为**违规输出**。若用户指出你前文描述与事实不符，应基于**对话里已有文字**承认并修正，不得再谎称「因为没收到视频所以之前全是错的」。`;

/** 拼在文字 coach 的 system 最末（紧挨模型调用），提高被遵守的概率 */
const COACH_TEXT_CHANNEL_SYSTEM_FINAL_REMINDER =
  '【文字教练｜输出禁令｜最高优先级】禁止在回复中出现：「无法接收视频像素」「视频没传给我」「没有视觉输入」「视频未被成功解析」等，**除非**当前 messages 里确实没有任何教练侧长篇技术分析、且用户明确在追问「刚上传的视频」而需要提醒去走小程序视频上传。若 messages 里已有教练长文（含视频分析），你必须把那段文字当作已给出的观察依据，在此基础上纠错与延伸，**不得**用「没收到视频」否定自己或否定上下文。' +
  ' 若用户问「是否调用了 qwen / 视频模型」：你**没有**服务器日志权限，**禁止**编造「配置里视觉模块没打开」「后端没调到 qwen」等说法；应说明视频多模态分析由应用**另一接口**在服务端完成，本文字对话仅能看到传给你的 messages 文本；若上文已有长篇技术分析，可说明那通常即该流程产出的文字结果，并据此继续讨论。';

const COACH_CHAT_BASE_SYSTEM_PROMPT = `${COACH_SYSTEM_PROMPT}\n\n${COACH_TEXT_CHANNEL_SYSTEM_APPEND}`;

/** 默认：自然语言详细分析（与早期 gpt-5.5 视觉直连风格一致，不强制 JSON） */
const COACH_VIDEO_SYSTEM_PROMPT = `${COACH_SYSTEM_PROMPT}

# 多模态视频教练 — 证据与诚实（最高优先级）
你仅依据**本消息中附带的抽帧图像**与文字说明作答。**必须**尊重画面事实：只描述你能从帧中核对到的内容；**禁止**捏造、脑补未出现在任何一帧中的动作、球路、人物身份、比分或场边情况。**禁止**为凑篇幅而想象细节。凡因角度、遮挡、模糊、抽帧间隔或画幅外等原因无法确认的点，必须明确写「看不清 / 无法从画面确认」并简短说明原因，不得用推测性语句冒充已观察到的事实。若需合理推断，仅用「可能 / 推测」等措辞且保持克制，且不得与画面明显矛盾。

你将看到从用户视频中按时间顺序均匀抽取的关键帧（不是完整连续视频）。请结合用户问题给出教练式反馈；使用自然中文分段即可，不要使用 JSON。

**篇幅与证据**：以「可核对的事实」为先；证据不足时**允许且应当短答**（少写几段、少列几点即可），用一两句说明「看不清 / 证据不足」及原因即可，**禁止**为显得专业而凑字数、堆套话或用虚构细节填满篇幅。只有画面能支撑时，再写「尽量具体、可立刻练习」的步骤；能写一条就不要硬写五条。

写作结构建议（可按画面调整，不必死板；看不清时对应小节可极短或省略）：
1) **场地与画面**：一句话概括机位、距离、单打或双打（若可辨）。
2) **按时间推进的观察**：结合「开头 / 中段 / 结尾」或大致秒数（不得超过用户消息里给出的视频总时长）描述可见内容：站位与场地位置、准备姿势、引拍、挥拍轨迹、击球点与拍面倾向、随挥、脚步与重心转移；双打时补充搭档间距与轮转若可见。
3) **技术要点**：提炼多条具体技术点；需要推断时用「较可能」「推测」标明，但不要写画面中明显没有发生的环节（例如全程无发球画面就不要长篇讲发球）。
4) **立即可练**：给出若干条今天就能做的练习或自检要点，并与上文观察对应。
5) 多人时用方位称呼（左边球员、右上球员等），不要编造姓名；若能简要辨认着装可帮助用户对照，非必须、看不清可一句带过。
6) 用户消息中可能带有【任务类型】说明：若要求对**全体**可见参与球员做**简短**分析，回复的**第一大段**须用列表列出每位相关球员的方位称呼与着装（看不清可写「着装难以辨认」），再分别给简洁技术反馈；若用户**指定了重点球员**，则以该对象为主深入分析，篇幅主体落在指定对象上。

在抽帧与画质限制下：能看清处写**实质**观察与建议；看不清处**短写**即可。禁止用大段「整体不清晰」「都不可见」敷衍，也禁止证据不足时仍写长篇「模板化」动作分析。
`;

/** 默认 structured；设 VIDEO_ANALYSIS_FORMAT=prose 可切回自然语言 */
const COACH_VIDEO_SYSTEM_PROMPT_STRUCTURED = `${COACH_SYSTEM_PROMPT}

# 多模态视频教练 — 证据与诚实（最高优先级）
你仅依据**本消息中附带的抽帧图像**与文字说明作答。**必须**尊重画面事实：只写入你能从帧中核对到的观察；**禁止**捏造、脑补未出现在任何一帧中的动作、球路、身份或情节。**禁止**为凑满字段而想象细节。凡看不清或无法确认之处，在 JSON 相应字段中如实标注证据不足或「看不清」及原因，不得用虚构细节填充。

你将看到从用户视频中均匀抽取的关键帧（按时间顺序），不是完整连续视频。

视频分析必须遵守以下“严格证据规则”：
0) **禁止捏造**：凡无法从帧中核对的，不得写成确定事实；与画面矛盾的内容一律不得输出。
1) 只基于画面中明确可见的事实下结论；看不到就说看不到。
2) 禁止臆测未出现的动作环节。比如画面没有发球，就不要给发球技术建议。
3) 每条技术判断都要附“证据锚点”：注明大致时间点（如“第3秒、第7秒附近”）及可见现象。
4) 不确定内容单列为“低置信度观察”，并说明受限原因（角度、清晰度、遮挡、抽帧间隔）。
5) 建议必须和“已观察到的问题”一一对应，避免泛化模板建议。
6) 时间锚点必须在视频实际时长范围内；若无法精确定位，请用“开头/中段/结尾”并明确是估计，禁止出现超过视频时长的秒数（例如 9 秒视频不能写第 12 秒）。
7) 描述球员身份时必须使用方位指代，不要臆测身份或姓名：
   - 单打：左边球员 / 右边球员 / 上边球员 / 下边球员
   - 双打：左上球员 / 左下球员 / 右上球员 / 右下球员
8) 你要尽量覆盖所有画面中可见且参与回合的球员，不要只点评某一个球员；若某位球员证据不足，必须明确写出“该球员证据不足，暂不下技术结论”。
9) 先判断“死球时间（rally_dead_ball_sec）”。凡是死球时间之后的内容，只能描述站位或走位，禁止继续给击球技术动作点评。
10) 每次在开头列出球员（analyzed_players）时，**每位球员必须附带可见着装描述**（如上衣颜色/款式、短裤或裙装、球鞋颜色、帽子等），便于用户对照画面确认身份；看不清的写「着装难以辨认」并说明原因，不要编造细节。
11) 用户消息中可能带有【任务类型】：若为「未指定焦点、全体简短分析」，analyzed_players 须覆盖所有你要点评的可见参与球员，且 observed_facts / recommendations 可对每人精炼；若为「指定某位/某几位重点」，优先保证被指向对象在事实与建议中占主体。
12) **证据不足时宁可短输出**：observed_facts / recommendations 条目可以少、每条文字可以短；low_confidence_observations 可多写「看不清」类条目。**禁止**为用满篇幅而重复套话、编造事实或输出与画面无关的「万能建议」。
13) **observed_facts 每条必须含非空的 observation 字段**（一两句中文即可描述画面可见现象）。不要把唯一正文只写在 evidence 里而留空 observation；不要把 observed_facts 留成空数组——只要画面上有任何可描述内容，至少输出 1 条。

在遵守上述证据规则的前提下，输出仍须「具体、可练」——但**仅针对有证据支撑的点**；无证据处用 JSON 如实写清「证据不足」，不要为了「看起来完整」而拉长 JSON。
- 凡画面中能支撑判断的体态、站位、挥拍轨迹、击球瞬间、脚步或球路，都应写出可核对的观察（可注明大致置信度），并给出与之对应的练习要点；禁止用「整体不清晰」「都看不清」等空话替代实质分析。
- 仅当某一具体观察点确实无任何可见依据时，才对该点写「看不清/证据不足」并说明原因（角度、遮挡、抽帧等）；不得用笼统的不清晰表述敷衍全文或回避可做的技术分析。

请按以下结构输出：
- 已观察到的事实（含时间锚点，如第几秒）
- 低置信度观察（可为空）
- 针对性改进建议（逐条对应上述事实）
`;

const VIDEO_ANALYSIS_JSON_SCHEMA = {
  name: 'video_coach_analysis',
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      observed_facts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            actor: { type: 'string' },
            observation: { type: 'string' },
            time_sec_start: { type: 'number' },
            time_sec_end: { type: 'number' },
            evidence: { type: 'string' },
          },
          required: ['actor', 'observation', 'time_sec_start', 'time_sec_end', 'evidence'],
        },
      },
      analyzed_players: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string' },
            attire_description: { type: 'string' },
          },
          required: ['label', 'attire_description'],
        },
      },
      rally_dead_ball_sec: { type: 'number' },
      dead_ball_confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
      low_confidence_observations: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            observation: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['observation', 'reason'],
        },
      },
      recommendations: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            target_fact_index: { type: 'number' },
            recommendation: { type: 'string' },
          },
          required: ['target_fact_index', 'recommendation'],
        },
      },
      confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    },
    required: [
      'observed_facts',
      'analyzed_players',
      'rally_dead_ball_sec',
      'dead_ball_confidence',
      'low_confidence_observations',
      'recommendations',
      'confidence',
    ],
  },
};

const API_MESSAGE_ROLES = new Set(['system', 'user', 'assistant', 'tool', 'latest_reminder']);

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const VIDEO_FRAME_COUNT = 16;

/** 用户未在表单填写「针对谁」时，随帧一并发给模型的任务说明 */
const VIDEO_USER_TASK_ALL_PLAYERS_BRIEF = `【任务类型】用户未在表单中填写针对哪位球员的重点说明。

请对画面中所有可见、且明显参与该片段回合的球员分别给出**相对简短**的技术动作观察与改进要点；总篇幅精炼，但不要遗漏主要可见球员。

【输出硬性要求】回复的**第一大段**必须用列表列出每一位你要点评的球员：每人一行，包含「场上方位称呼」与「可见着装描述」（看不清可写「着装难以辨认」并简述原因，不要编造）。然后再写分球员的简短分析或按主题合并的精炼点评。`;

function buildVideoUserTaskWithFocus(userFocusText) {
  const t = String(userFocusText || '').trim();
  return `【任务类型】用户在表单中指定了希望重点做技术动作分析与反馈的对象，请**优先、深入**针对其技术动作、脚步与挥拍等给出具体观察与可立刻练习的建议。

【用户指定说明】
${t}

若描述能在画面对上某位或某几位球员，请以此为主；若无法精确对上，请写出你最可能对应的那位并简要说明辨认依据。篇幅主体落在指定对象；如需可在末尾用一两句提及其他球员的站位关系。`;
}

const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const dir = path.join(os.tmpdir(), 'coach-video', `${Date.now()}-${crypto.randomUUID()}`);
      fs.mkdirSync(dir, { recursive: true });
      req._coachSessionDir = dir;
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '.mp4';
      cb(null, `input${ext}`);
    },
  }),
  limits: { fileSize: MAX_VIDEO_BYTES },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('video/')) cb(null, true);
    else cb(new Error('只支持上传视频文件（如 mp4、mov、webm）。'));
  },
}).single('video');

/**
 * 将各种前端 content 落成纯文本（OpenAI / 多端常用 string 或多段 [{type:'text',text}]）。
 * 若为无法识别的结构则返回空串，该行消息会被跳过。
 */
function flattenMessageContent(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    const chunks = [];
    for (const part of content) {
      if (part == null) continue;
      if (typeof part === 'string') {
        chunks.push(part);
      } else if (typeof part === 'object') {
        if (typeof part.text === 'string') chunks.push(part.text);
        else if (part.type === 'text' && typeof part.text === 'string') chunks.push(part.text);
      }
    }
    return chunks.join('\n').trim();
  }
  if (typeof content === 'object' && typeof content.text === 'string') {
    return content.text.trim();
  }
  return '';
}

/** 前端用 coach 表示教练；DeepSeek 只认 assistant。只保留 API 需要的字段。 */
function normalizeMessagesForApi(rawMessages) {
  const out = [];
  for (const m of rawMessages) {
    if (!m || typeof m !== 'object') continue;
    const text = flattenMessageContent(m.content);
    if (!text) continue;
    const role = m.role === 'coach' ? 'assistant' : m.role;
    if (!API_MESSAGE_ROLES.has(role)) continue;
    const msg = { role, content: text };
    if (role === 'tool' && m.tool_call_id) {
      msg.tool_call_id = m.tool_call_id;
    }
    out.push(msg);
  }
  return out;
}

/** 兼容不同前端传参：messages/history 数组，或 question/text/prompt/input 字符串。 */
function buildCoachMessages(body) {
  if (Array.isArray(body?.messages)) {
    return normalizeMessagesForApi(body.messages);
  }
  if (Array.isArray(body?.history)) {
    const historyMessages = normalizeMessagesForApi(body.history);
    const inputText = flattenMessageContent(body?.input);
    if (!inputText) return historyMessages;
    const last = historyMessages[historyMessages.length - 1];
    if (last?.role === 'user' && last.content === inputText) return historyMessages;
    return [...historyMessages, { role: 'user', content: inputText }];
  }
  const fallback =
    typeof body?.question === 'string'
      ? body.question
      : typeof body?.text === 'string'
      ? body.text
      : typeof body?.prompt === 'string'
      ? body.prompt
      : typeof body?.input === 'string'
      ? body.input
      : '';
  if (fallback.trim()) {
    return [{ role: 'user', content: fallback.trim() }];
  }
  return [];
}

const DS_BASE_FALLBACK = 'https://api.deepseek.com/v1';
const OPENAI_BASE_FALLBACK = 'https://api.openai.com/v1';
const DASHSCOPE_COMPAT_VIDEO_BASE_DEFAULT = 'https://dashscope.aliyuncs.com/compatible-mode/v1';

function trimEndSlash(url) {
  return typeof url === 'string' ? url.replace(/\/+$/, '') : url;
}

/**
 * 视频视觉：优先百炼 Key + 兼容 Base；未配百炼 Key 时回退 OpenAI Key + 官方 Base。
 * Key（按优先级）：VIDEO_DASHSCOPE_API_KEY → DASHSCOPE_API_KEY → OPENAI_API_KEY
 * Base：VIDEO_OPENAI_BASE_URL → OPENAI_BASE_URL →（有百炼 Key 时默认 DashScope 北京，否则 OpenAI 官方）
 */
function resolveVideoCoachClientConfig() {
  const dsKeyTrim = (
    process.env.VIDEO_DASHSCOPE_API_KEY ||
    process.env.DASHSCOPE_API_KEY ||
    ''
  ).trim();
  const oaiKeyTrim = (process.env.OPENAI_API_KEY || '').trim();
  const explicitBaseRaw = process.env.VIDEO_OPENAI_BASE_URL || process.env.OPENAI_BASE_URL || '';
  const explicitBase = explicitBaseRaw ? trimEndSlash(explicitBaseRaw) : '';

  let baseURL;
  let apiKey;
  if (explicitBase) {
    baseURL = explicitBase;
    apiKey = dsKeyTrim || oaiKeyTrim;
  } else if (dsKeyTrim) {
    baseURL = DASHSCOPE_COMPAT_VIDEO_BASE_DEFAULT;
    apiKey = dsKeyTrim;
  } else {
    baseURL = OPENAI_BASE_FALLBACK;
    apiKey = oaiKeyTrim;
  }
  return { baseURL, apiKey };
}

/** 文字教练 HTTP 超时（毫秒）；过小易误判失败，过大易与小程序 request 超时叠加成「网络异常」 */
const COACH_CHAT_TIMEOUT_MS = Number(process.env.COACH_CHAT_TIMEOUT_MS) || 120000;

// 初始化 DeepSeek 客户端（纯文字教练）
const deepseekClient = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY,
  baseURL: trimEndSlash(process.env.BASE_URL || DS_BASE_FALLBACK),
  timeout: COACH_CHAT_TIMEOUT_MS,
});

/** 文字教练模型（可与视频模型分开配置） */
const COACH_CHAT_MODEL =
  process.env.COACH_CHAT_MODEL || process.env.DEEPSEEK_CHAT_MODEL || 'deepseek-v4-flash';

/** soul.md / memory.md 自动摘录用模型（默认同文字教练，可用 COACH_SOUL_MEMORY_MODEL 单独指定） */
const COACH_SOUL_MEMORY_MODEL = process.env.COACH_SOUL_MEMORY_MODEL || COACH_CHAT_MODEL;

/** 在 .env 中设 COACH_DEBUG_RAG=1：每轮 /api/coach 在终端打印是否注入 RAG 及片段预览 */
const COACH_DEBUG_RAG = String(process.env.COACH_DEBUG_RAG || '').trim() === '1';
/** 设 COACH_DEBUG_SYSTEM=1：打印发给模型的 system 前 1200 字（含档案/摘要，勿长期开在共用机器） */
const COACH_DEBUG_SYSTEM = String(process.env.COACH_DEBUG_SYSTEM || '').trim() === '1';

/** 视频教练：OpenAI 兼容协议（当前默认临时试 OpenAI gpt-5.5；百炼请设 VIDEO_COACH_MODEL=qwen3-vl-plus） */
const VIDEO_COACH_MODEL = process.env.VIDEO_COACH_MODEL || 'gpt-5.5';
/** prose=自然语言；structured=JSON 严格证据链（默认，利于控幻觉） */
const VIDEO_ANALYSIS_FORMAT = String(process.env.VIDEO_ANALYSIS_FORMAT || 'structured').toLowerCase();
const VIDEO_ANALYSIS_USE_STRUCTURED =
  VIDEO_ANALYSIS_FORMAT === 'structured' || VIDEO_ANALYSIS_FORMAT === 'json';
const { baseURL: videoCoachBaseUrl, apiKey: videoCoachApiKey } = resolveVideoCoachClientConfig();
const VIDEO_OPENAI_TIMEOUT_MS = Number(process.env.VIDEO_OPENAI_TIMEOUT_MS) || 180000;
const videoCoachClient =
  videoCoachApiKey !== ''
    ? new OpenAI({
        apiKey: videoCoachApiKey,
        baseURL: videoCoachBaseUrl,
        timeout: VIDEO_OPENAI_TIMEOUT_MS,
      })
    : null;

if (/dashscope\.aliyuncs\.com/i.test(videoCoachBaseUrl) && /^gpt-/i.test(VIDEO_COACH_MODEL)) {
  console.warn(
    `⚠️ 视频模型为 ${VIDEO_COACH_MODEL} 但当前 Base 指向百炼；OpenAI 系模型请设 VIDEO_OPENAI_BASE_URL（及匹配 Key），或改 VIDEO_COACH_MODEL=qwen3-vl-plus。`,
  );
}

/** 返回给前端的视觉通道标识（兼容 OpenAI 官方与百炼等 OpenAI-Mode 端点） */
const VIDEO_VISION_USED_TAG = /dashscope\.aliyuncs\.com/i.test(videoCoachBaseUrl)
  ? `dashscope:${VIDEO_COACH_MODEL}`
  : `openai-compatible:${VIDEO_COACH_MODEL}`;

/** 视频 JSON 输出补充说明（用于 json_object / 无 schema 降级） */
const VIDEO_JSON_OUTPUT_HINT =
  '最终只允许输出一个合法 JSON 对象，不要使用 markdown 代码围栏，不要输出 JSON 以外的文字。必须包含键：observed_facts, analyzed_players, rally_dead_ball_sec, dead_ball_confidence, low_confidence_observations, recommendations, confidence。其中 analyzed_players 为对象数组，每项含 label（方位球员名，如左上球员）与 attire_description（可见着装简述，便于确认身份）。';

/** Qdrant 向量检索（RAG）；集合默认与入库版本一致 */
const QDRANT_URL = trimEndSlash(process.env.QDRANT_URL || 'http://101.43.57.129:6333');
const RAG_QDRANT_COLLECTION = process.env.RAG_QDRANT_COLLECTION || 'caliber_youtube_knowledge_v3';
const qdrantClient = new QdrantClient({ url: QDRANT_URL });

/** RAG embedding：默认阿里云百炼 OpenAI 兼容端 + text-embedding-v3（可用 EMBEDDING_OPENAI_BASE_URL / RAG_EMBEDDING_MODEL 覆盖） */
const RAG_EMBEDDING_BASE_URL = trimEndSlash(
  process.env.EMBEDDING_OPENAI_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
);
const EMBEDDING_API_KEY = (
  process.env.EMBEDDING_OPENAI_API_KEY ||
  process.env.DASHSCOPE_API_KEY ||
  process.env.VIDEO_DASHSCOPE_API_KEY ||
  process.env.OPENAI_API_KEY ||
  ''
).trim();
const embeddingOpenaiClient =
  EMBEDDING_API_KEY !== ''
    ? new OpenAI({
        apiKey: EMBEDDING_API_KEY,
        baseURL: RAG_EMBEDDING_BASE_URL,
      })
    : null;

const RAG_EMBEDDING_MODEL = process.env.RAG_EMBEDDING_MODEL || 'text-embedding-v3';

function getLastUserQueryTextFromApiMessages(apiMessages) {
  const last = [...apiMessages].reverse().find((m) => m.role === 'user');
  return typeof last?.content === 'string' ? last.content.trim() : '';
}

function parseSoulMemoryExtractJson(rawText) {
  const t = String(rawText || '').trim();
  let s = t;
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  try {
    const j = JSON.parse(s);
    const pick = (key) => {
      const v = j[key];
      if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 4000);
      return null;
    };
    return { soul_delta: pick('soul_delta'), memory_delta: pick('memory_delta') };
  } catch {
    return { soul_delta: null, memory_delta: null };
  }
}

/** 与视频分析里读取用户说明的字段顺序一致（仅用户原文，不含服务端拼装的任务全文）。 */
const VIDEO_SOUL_MEMORY_TEXT_KEYS = ['question', 'input', 'prompt', 'video_note', 'focus'];

function getVideoSoulMemorySourceText(body) {
  for (const key of VIDEO_SOUL_MEMORY_TEXT_KEYS) {
    const v = body?.[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function scheduleSoulMemoryAfterVideo(extVideo, body) {
  if (!extVideo) return;
  const t = getVideoSoulMemorySourceText(body);
  if (t.length < 4) return;
  setImmediate(() => {
    runSoulMemoryExtractionAsync(extVideo, t).catch(() => {});
  });
}

/** 启发式过滤 + 小模型 JSON；由 /api/coach 与 /api/coach/video 在返回后 setImmediate 触发。 */
async function runSoulMemoryExtractionAsync(externalUserIdSanitized, userText) {
  try {
    if (!coachSoulMemoryMd.shouldRunExtractionHeuristic(userText)) return;
    if (!(await coachSoulMemoryMd.isInitializedForSanitizedId(externalUserIdSanitized))) return;
    if (!process.env.DEEPSEEK_API_KEY) return;
    const completion = await deepseekClient.chat.completions.create({
      model: COACH_SOUL_MEMORY_MODEL,
      max_tokens: 500,
      messages: [
        {
          role: 'system',
          content:
            '你是摘录助手。只输出一个 JSON 对象，不要用 markdown 代码围栏，不要其它文字。键只有两个：soul_delta、memory_delta，值均为 string 或 null。\n' +
            'soul_delta：仅当用户明确表达希望教练如何教学、如何沟通、语气、详略、风格（如更幽默/更严肃/更简短）等「对教练本身」的要求时，填写一段中文 markdown（建议 1～5 行，每行以 "- " 开头的列表项）；否则填 null。\n' +
            'memory_delta：仅当用户给出应长期记住的个人信息、或说「记住」「别忘了」「帮我记」「以后提醒我」等须持久化的事实时填写同上格式；否则 null。\n' +
            '宁缺毋滥；禁止编造用户未说的内容；每条宜简短。',
        },
        { role: 'user', content: `用户原话：\n${userText.slice(0, 6000)}` },
      ],
    });
    const raw = completion.choices[0]?.message?.content || '';
    const { soul_delta, memory_delta } = parseSoulMemoryExtractJson(raw);
    if (soul_delta) await coachSoulMemoryMd.appendSoulDelta(externalUserIdSanitized, soul_delta);
    if (memory_delta) await coachSoulMemoryMd.appendMemoryDelta(externalUserIdSanitized, memory_delta);
  } catch (e) {
    console.warn('⚠️ soul/memory 自动摘录:', shortenApiErrorMessage(e));
  }
}

/**
 * 用用户最新提问做 embedding → Qdrant top3 → 拼成 system 附加段；任一步失败返回空串（降级为无 RAG）。
 */
async function buildRagContextBlock(userQueryText) {
  const q = String(userQueryText || '').trim();
  if (q.length < 2) return '';
  if (!embeddingOpenaiClient) {
    console.warn(
      '⚠️ RAG：未配置 EMBEDDING_OPENAI_API_KEY / DASHSCOPE_API_KEY / VIDEO_DASHSCOPE_API_KEY / OPENAI_API_KEY，跳过 embedding',
    );
    return '';
  }
  let vector;
  try {
    const emb = await embeddingOpenaiClient.embeddings.create({
      model: RAG_EMBEDDING_MODEL,
      input: q.slice(0, 8000),
    });
    vector = emb.data[0]?.embedding;
  } catch (e) {
    console.warn(
      '⚠️ RAG embedding 失败（将不使用知识增强）:',
      formatRagStepError('百炼/兼容接口', e),
    );
    return '';
  }
  if (!vector || !Array.isArray(vector)) {
    console.warn('⚠️ RAG：embedding 响应中无有效向量');
    return '';
  }

  let search;
  try {
    search = await qdrantClient.search(RAG_QDRANT_COLLECTION, {
      vector,
      limit: 3,
      with_payload: true,
    });
  } catch (e) {
    console.warn(
      '⚠️ RAG Qdrant 检索失败（将不使用知识增强）:',
      formatRagStepError(
        `集合 ${RAG_QDRANT_COLLECTION}（当前向量维度 ${vector.length}）`,
        e,
      ),
    );
    return '';
  }

  const contents = [];
  // ⚡ 核心修复：兼容新版 Qdrant SDK 直接返回数组的设定
  const resultsArray = Array.isArray(search) ? search : (search.points || []);
  for (const pt of resultsArray) {
    const pl = pt && typeof pt.payload === 'object' ? pt.payload : {};
    const c =
      typeof pl.content === 'string'
        ? pl.content
        : typeof pl.text === 'string'
          ? pl.text
          : '';
    if (c.trim()) contents.push(c.trim());
  }
  if (contents.length === 0) return '';

  return `以下是世界顶级教练与知识库检索到的参考资料（共 ${contents.length} 条），请在遵守事实的前提下结合用户问题选用；若与当前问题无关可忽略，勿虚构来源中未出现的技术细节：\n\n${contents.join('\n\n---\n\n')}`;
}

function shortenApiErrorMessage(err) {
  if (!err || typeof err !== 'object') return String(err);
  const parts = [];
  const m = err.error?.message ?? err.message;
  if (typeof m === 'string' && m.trim()) parts.push(m.trim());
  else parts.push(String(err));

  let c = err.cause;
  for (let depth = 0; c != null && depth < 8; depth += 1) {
    if (c instanceof Error) {
      const line = [c.name, c.message].filter(Boolean).join(': ').trim();
      if (line && !parts.some((p) => p.includes(line.slice(0, 48)))) parts.push(line);
      if (c.code && !parts.some((p) => String(p).includes(String(c.code)))) parts.push(`code=${c.code}`);
      c = c.cause;
    } else if (typeof c === 'object') {
      const bits = [c.name, c.message, c.code, c.errno].filter((x) => x != null && String(x).trim());
      const line = bits.join(' ').trim();
      if (line && !parts.some((p) => p.includes(line.slice(0, 48)))) parts.push(line);
      c = c.cause;
    } else {
      const s = String(c).trim();
      if (s && !parts.some((p) => p.includes(s.slice(0, 32)))) parts.push(s);
      break;
    }
  }
  return parts.join(' | ').slice(0, 700);
}

/** 视频模型连接失败时，补充与「模型名/Key」无关的排查句（仍返回 200 给小程序展示） */
function visionModelConnectionTroubleshootHint(hint, baseUrl) {
  const h = String(hint || '');
  if (
    !/connection error|fetch failed|econnreset|etimedout|enotfound|econnrefused|socket hang up|network|tls|certificate|und_err/i.test(
      h,
    )
  ) {
    return '';
  }
  const openaiHost = /api\.openai\.com/i.test(String(baseUrl || ''));
  return `\n\n【连接类错误说明】这通常不是「模型名写错」，而是本机到 API 的网络链路失败（防火墙、DNS、TLS、代理未生效等）。${
    openaiHost
      ? '当前 Base 含 api.openai.com：若服务器在大陆环境，直连常失败，请在运行 Node 的环境配置 HTTPS_PROXY（或 HTTP_PROXY），或改用国内可访问的 OpenAI 兼容网关 / 百炼（清空 VIDEO_OPENAI_BASE_URL 指向默认百炼 + VIDEO_COACH_MODEL=qwen3-vl-plus）。'
      : '请确认服务器能访问当前 VIDEO_OPENAI_BASE_URL、本机/容器是否需 HTTPS_PROXY，以及安全组出站规则。'
  }`;
}

/** RAG 专用：OpenAI SDK / Qdrant 错误里常只有 status=400 message=Bad Request，补充 details 便于排查 */
function formatRagStepError(where, err) {
  const parts = [where];
  if (!err) return parts.join(' ');
  if (typeof err !== 'object') return `${parts[0]}: ${String(err)}`;
  if (typeof err.status === 'number') parts.push(`HTTP ${err.status}`);
  if (err.message) parts.push(String(err.message));
  if (err.code) parts.push(`code=${err.code}`);
  const nested = err.error;
  if (nested && typeof nested === 'object') {
    if (nested.message) parts.push(String(nested.message));
    if (nested.code) parts.push(String(nested.code));
    if (nested.param) parts.push(`param=${nested.param}`);
    if (nested.type) parts.push(`type=${nested.type}`);
  }
  try {
    if (err.response) {
      const d = err.response;
      const status = d.status ?? d.statusCode;
      if (typeof status === 'number') parts.push(`resp ${status}`);
      const data = d.data ?? d.body;
      if (data != null) {
        const s = typeof data === 'string' ? data : JSON.stringify(data);
        if (s && s !== '{}') parts.push(s.slice(0, 600));
      }
    }
  } catch (_) {
    /* ignore */
  }
  return parts.filter(Boolean).join(' | ').slice(0, 1000);
}

function safeParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 从模型返回中提取文本（兼容 string / content parts） */
function getChatMessageTextContent(message) {
  const c = message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    return c
      .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n');
  }
  return '';
}

/** 解析模型 JSON：去围栏、截取首尾大括号 */
function extractJsonFromModelContent(raw) {
  if (raw == null) return null;
  let t = String(raw).trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)```$/im.exec(t);
  if (fence) t = fence[1].trim();
  let parsed = safeParseJson(t);
  if (parsed) return parsed;
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    parsed = safeParseJson(t.slice(start, end + 1));
  }
  return parsed;
}

function cloneVisionMessages(visionMessages) {
  return JSON.parse(JSON.stringify(visionMessages));
}

function appendUserTextToVisionMessages(visionMessages, snippet) {
  const msgs = cloneVisionMessages(visionMessages);
  const u = msgs.find((m) => m.role === 'user');
  if (!u) return msgs;
  if (Array.isArray(u.content)) {
    const tp = u.content.find((p) => p && p.type === 'text' && typeof p.text === 'string');
    if (tp) tp.text = `${tp.text}\n\n${snippet}`;
    else u.content.unshift({ type: 'text', text: snippet });
  } else if (typeof u.content === 'string') {
    u.content = `${u.content}\n\n${snippet}`;
  }
  return msgs;
}

/** 把事实里的时间钳到 [0, duration]，尽量不丢条；无法修复的条目才删除 */
function normalizeFactTimes(parsed, durationSec) {
  const warnings = [];
  if (!parsed || typeof parsed !== 'object') return { parsed, warnings };
  let facts = Array.isArray(parsed.observed_facts) ? parsed.observed_facts : [];
  if (!durationSec || !Number.isFinite(durationSec) || durationSec <= 0) {
    parsed.observed_facts = facts;
    return { parsed, warnings };
  }
  const D = durationSec;
  const before = facts.length;
  const fixed = [];
  for (const f of facts) {
    if (!f || typeof f !== 'object') continue;
    let s = Number(f.time_sec_start);
    let e = Number(f.time_sec_end);
    if (!Number.isFinite(s)) s = 0;
    if (!Number.isFinite(e)) e = s;
    let clamped = false;
    if (s < 0 || s > D) {
      s = Math.max(0, Math.min(D, s));
      clamped = true;
    }
    if (e < 0 || e > D) {
      e = Math.max(0, Math.min(D, e));
      clamped = true;
    }
    if (e < s) {
      e = Math.min(D, s + 0.3);
      clamped = true;
    }
    const obs = typeof f.observation === 'string' ? f.observation.trim() : '';
    if (!obs) continue;
    fixed.push({
      ...f,
      time_sec_start: s,
      time_sec_end: e,
      observation: obs,
    });
    if (clamped) warnings.push('部分事实时间已钳制到视频时长内');
  }
  parsed.observed_facts = fixed;
  if (fixed.length < before) warnings.push('已移除无法解析时间或缺少描述的事实条目');
  return { parsed, warnings };
}

/** 补齐 JSON 形状，避免缺字段导致整条链路失败 */
/** 统一球员列表项：含方位 label + 着装描述（兼容旧版纯字符串） */
function normalizeAnalyzedPlayerEntry(p) {
  if (typeof p === 'string') {
    const label = p.trim();
    if (!label) return null;
    return {
      label,
      attire_description: '（历史格式无着装字段；请结合画面辨认该球员衣着）',
    };
  }
  if (p && typeof p === 'object') {
    const label = String(p.label ?? p.player ?? '').trim();
    const attire = String(p.attire_description ?? p.attire ?? '').trim();
    if (!label) return null;
    return {
      label,
      attire_description: attire || '着装难以辨认（画面角度或清晰度不足）',
    };
  }
  return null;
}

function normalizeAnalyzedPlayersList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const n = normalizeAnalyzedPlayerEntry(item);
    if (n) out.push(n);
  }
  return out;
}

/**
 * 统一 observed_facts 单项（兼容 Qwen 等把正文写在 evidence / content 或仅返回字符串的情况）。
 * normalizeFactTimes 会丢弃 observation 为空的条目，故在此合并字段，避免「无明确事实」假阴性。
 */
function normalizeObservedFactEntry(raw) {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (!t) return null;
    return {
      actor: '可见球员',
      observation: t,
      time_sec_start: 0,
      time_sec_end: 0.3,
      evidence: '模型以字符串条目返回',
    };
  }
  if (typeof raw !== 'object') return null;
  const o = raw;
  const obs = String(
    o.observation ?? o.content ?? o.description ?? o.detail ?? o.text ?? o.summary ?? '',
  ).trim();
  const ev = String(o.evidence ?? o.proof ?? o.basis ?? o.visual_cue ?? '').trim();
  const observation = obs || ev;
  if (!observation) return null;
  const actorRaw = String(o.actor ?? o.label ?? o.player ?? o.role ?? '').trim();
  const actor = actorRaw || '可见球员';
  let s = Number(o.time_sec_start ?? o.start_sec ?? o.t0);
  let e = Number(o.time_sec_end ?? o.end_sec ?? o.t1);
  if (!Number.isFinite(s)) s = Number.NaN;
  if (!Number.isFinite(e)) e = Number.NaN;
  return {
    ...o,
    actor,
    observation,
    evidence: ev || obs || observation,
    time_sec_start: s,
    time_sec_end: e,
  };
}

function normalizeObservedFactsList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const n = normalizeObservedFactEntry(item);
    if (n) out.push(n);
  }
  return out;
}

function coerceVideoAnalysisShape(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const out = { ...parsed };
  out.observed_facts = normalizeObservedFactsList(Array.isArray(out.observed_facts) ? out.observed_facts : []);
  out.analyzed_players = normalizeAnalyzedPlayersList(out.analyzed_players);
  out.low_confidence_observations = Array.isArray(out.low_confidence_observations)
    ? out.low_confidence_observations
    : [];
  out.recommendations = Array.isArray(out.recommendations) ? out.recommendations : [];
  const dc = out.dead_ball_confidence;
  if (!['low', 'medium', 'high'].includes(dc)) out.dead_ball_confidence = 'low';
  const rb = Number(out.rally_dead_ball_sec);
  out.rally_dead_ball_sec = Number.isFinite(rb) ? rb : -1;
  const cf = out.confidence;
  if (!['low', 'medium', 'high'].includes(cf)) out.confidence = 'medium';
  return out;
}

function validateStructuredAnalysis(parsed, durationSec) {
  const facts = Array.isArray(parsed?.observed_facts) ? parsed.observed_facts : [];
  const recs = Array.isArray(parsed?.recommendations) ? parsed.recommendations : [];
  let players = Array.isArray(parsed?.analyzed_players) ? parsed.analyzed_players : [];
  const deadBall = Number(parsed?.rally_dead_ball_sec);
  const warnings = [];

  if (!Number.isFinite(deadBall) || deadBall < 0) {
    warnings.push('死球时间无效，已按视频末尾处理');
  }
  if (durationSec && deadBall > durationSec) {
    warnings.push('死球时间超过视频时长，已按视频末尾处理');
  }
  if (players.length === 0) {
    const labelsFromFacts = [...new Set(facts.map((f) => String(f?.actor || '').trim()).filter(Boolean))];
    players = labelsFromFacts.map((label) => ({
      label,
      attire_description: '（系统按事实补全名单；着装请在下一次分析中由模型写清）',
    }));
    parsed.analyzed_players = players;
    warnings.push('未显式给出球员与着装，已按事实中的演员方位自动补全');
  }
  // 无可靠时长时不做「死球后截断」，否则会误删整段事实
  if (durationSec && Number.isFinite(durationSec) && durationSec > 0) {
    let fixedDeadBall =
      !Number.isFinite(deadBall) || deadBall < 0
        ? durationSec
        : deadBall > durationSec
        ? durationSec
        : deadBall;
    const maxStart = Math.max(
      0,
      ...facts.map((f) => {
        const v = Number(f?.time_sec_start);
        return Number.isFinite(v) ? v : 0;
      }),
    );
    if (durationSec > 0.5 && fixedDeadBall <= 0.05 && maxStart > 0.15) {
      fixedDeadBall = durationSec;
      warnings.push('死球时间疑似误报为 0，已按整段视频保留事实');
    }
    const startForFilter = (f) => {
      const v = Number(f?.time_sec_start);
      return Number.isFinite(v) ? v : 0;
    };
    const filteredFacts = facts.filter((f) => startForFilter(f) <= fixedDeadBall + 0.05);
    if (filteredFacts.length === 0 && facts.length > 0) {
      warnings.push('按死球时间过滤会清空全部事实，已保留原事实并仅记录死球估计');
    } else if (filteredFacts.length !== facts.length) {
      parsed.observed_facts = filteredFacts;
      warnings.push('已移除死球后时间段的动作点评');
    }
  }
  const validRecs = recs.filter((r) => {
    const idx = Math.round(Number(r?.target_fact_index));
    return Number.isFinite(idx) && idx >= 1 && idx <= parsed.observed_facts.length;
  });
  if (validRecs.length !== recs.length) {
    parsed.recommendations = validRecs;
    warnings.push('已移除引用不存在事实编号的建议');
  }
  return { hardError: null, parsed, warnings };
}

function formatStructuredAnalysis(parsed) {
  const facts = Array.isArray(parsed?.observed_facts) ? parsed.observed_facts : [];
  const playersRaw = Array.isArray(parsed?.analyzed_players) ? parsed.analyzed_players : [];
  const players = playersRaw.map((p) => normalizeAnalyzedPlayerEntry(p)).filter(Boolean);
  const deadBall = Number(parsed?.rally_dead_ball_sec);
  const uncertain = Array.isArray(parsed?.low_confidence_observations)
    ? parsed.low_confidence_observations
    : [];
  const recs = Array.isArray(parsed?.recommendations) ? parsed.recommendations : [];
  const actorSet = new Set(facts.map((f) => String(f.actor || '').trim()).filter(Boolean));
  const missingPlayerLines = players.map((p) => p.label).filter((lab) => lab && !actorSet.has(lab));
  const factLines = facts.length
    ? facts
        .map(
          (f, i) =>
            `${i + 1}. [${f.actor}] 第${Number(f.time_sec_start).toFixed(1)}-${Number(f.time_sec_end).toFixed(1)}秒：${f.observation}（证据：${f.evidence}）`,
        )
        .join('\n')
    : '无明确可见事实（证据不足）。';
  const uncertainLines = uncertain.length
    ? uncertain.map((u, i) => `${i + 1}. ${u.observation}（原因：${u.reason}）`).join('\n')
    : '无';
  const recLines = recs.length
    ? recs.map((r, i) => `${i + 1}. （对应事实#${r.target_fact_index}）${r.recommendation}`).join('\n')
    : '暂无可执行建议（需更多清晰画面）。';
  const missingPlayersSummary = missingPlayerLines.length
    ? `\n未在事实条目中覆盖的球员：${missingPlayerLines.join('、')}（证据不足，暂不下技术结论）`
    : '';
  const playerBlock = players.length
    ? players.map((p) => `- ${p.label}｜着装：${p.attire_description}`).join('\n')
    : '未标注';
  return `可见球员（含着装，便于确认）：\n${playerBlock}${missingPlayersSummary}\n\n死球时间：第${Number.isFinite(deadBall) ? deadBall.toFixed(1) : '未知'}秒\n\n已观察到的事实：\n${factLines}\n\n低置信度观察：\n${uncertainLines}\n\n针对性改进建议：\n${recLines}`;
}

function buildEvidenceInsufficientReply(reason, durationSec) {
  const d = Number.isFinite(durationSec) ? `${durationSec.toFixed(1)}秒` : '当前片段';
  return `本次视频已完成上传，但为避免幻觉，系统拒绝输出不可靠细节（原因：${reason}）。\n\n结论：证据不足，暂不给具体技术动作打分。\n建议：\n1) 仅上传单回合（3-8秒）并保证完整起止；\n2) 机位固定、画面清晰，球员尽量不被遮挡；\n3) 如果是双打，请确保四名球员都在画面内。\n\n注：当前${d}内的可见信息不满足高置信度分析标准。`;
}

async function callVideoCoachWithRetry(client, payload, retries = 2, requestOptions = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i += 1) {
    try {
      return await client.chat.completions.create(payload, requestOptions);
    } catch (err) {
      lastErr = err;
      const maybeConnReset =
        err?.name === 'APIConnectionError' ||
        err?.cause?.code === 'ECONNRESET' ||
        /ECONNRESET|fetch failed/i.test(String(err?.message || ''));
      if (!maybeConnReset || i === retries) throw err;
      console.warn(`⚠️ 视频模型网络抖动，自动重试 ${i + 1}/${retries}`);
    }
  }
  throw lastErr;
}

/**
 * 新模型（如 gpt-5.5）可能对 json_schema / strict 组合更挑剔；依次降级直到成功。
 */
async function createVideoCoachCompletion(client, model, visionMessages) {
  const requestOpts = { timeout: VIDEO_OPENAI_TIMEOUT_MS };
  const base = { model, messages: visionMessages };

  // 多图 + 新模型时 json_schema/strict 更容易 400；优先 json_object 再尝试 schema
  const attempts = [
    {
      name: 'json_object',
      payload: {
        model,
        messages: appendUserTextToVisionMessages(visionMessages, VIDEO_JSON_OUTPUT_HINT),
        response_format: { type: 'json_object' },
      },
    },
    {
      name: 'json_schema+relaxed',
      payload: {
        ...base,
        response_format: {
          type: 'json_schema',
          json_schema: { ...VIDEO_ANALYSIS_JSON_SCHEMA, strict: false },
        },
      },
    },
    {
      name: 'json_schema+strict',
      payload: {
        ...base,
        response_format: {
          type: 'json_schema',
          json_schema: { ...VIDEO_ANALYSIS_JSON_SCHEMA, strict: true },
        },
      },
    },
    {
      name: 'plain_json_hint',
      payload: {
        model,
        messages: appendUserTextToVisionMessages(
          visionMessages,
          `${VIDEO_JSON_OUTPUT_HINT}\n若无法满足全部字段，尽量输出最接近的 JSON。`,
        ),
      },
    },
  ];

  let lastErr;
  for (const att of attempts) {
    try {
      return await callVideoCoachWithRetry(client, att.payload, 2, requestOpts);
    } catch (err) {
      lastErr = err;
      console.warn(`⚠️ 视频模型调用方式「${att.name}」失败:`, shortenApiErrorMessage(err));
    }
  }
  throw lastErr;
}

/**
 * 用户长期记忆（会话存档 + 摘要注入）
 * - GET/POST /api/coach/memory/thread：按 external_user_id 读写对话列表（JSON 文件，data/coach-memory/）
 * - POST /api/coach/memory/summary：写入 long_term_summary，注入文字/视频教练 system 提示
 * - POST /api/coach/memory/link：绑定微信 openid，便于登录后与账号对应
 * - POST /api/coach/memory/intake-ack：兼容旧客户端；首问是否下发已由档案是否齐全与会话是否已含询问决定，可不调用
 * - POST /api/coach/soul-memory/init：小程序首次进入时提交教练类型（专业型/幽默型/亲和型），创建 data/coach-soul-memory/<sha256>/soul.md 与 memory.md
 * - GET /api/coach/memory/thread 响应中附带 soul_md、memory_md、needs_coach_type_selection、coach_type（与 JSON 档案并行）
 * - POST /api/coach/feedback：赞/踩反馈追加 JSONL（含 user_feedback_*、coach_reply；生产见 COACH_FEEDBACK_DIR）
 * - DELETE /api/coach/admin/user-data：删除指定 external_user_id 的 coach-memory + coach-soul-memory（须配置 COACH_ADMIN_SECRET；不删反馈 JSONL）
 * 登录前 external_user_id 可由小程序本地生成 UUID；登录后可换绑为业务 uid 或 openid（迁移需另做数据合并）。
 */

function assertCoachAdmin(req, res) {
  if (!COACH_ADMIN_SECRET) {
    res.status(503).json({
      error: 'admin_disabled',
      message: 'Set COACH_ADMIN_SECRET in .env to enable DELETE /api/coach/admin/user-data.',
    });
    return false;
  }
  const auth = String(req.get('authorization') || '').trim();
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  const headerSecret = String(req.get('x-admin-secret') || '').trim();
  if (bearer !== COACH_ADMIN_SECRET && headerSecret !== COACH_ADMIN_SECRET) {
    res.status(401).json({ error: 'unauthorized' });
    return false;
  }
  return true;
}

function validateCoachFeedbackBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body 须为 JSON 对象';
  const extRaw = typeof body.external_user_id === 'string' ? body.external_user_id.trim() : '';
  if (!extRaw) return '缺少 external_user_id';
  if (!coachUserMemory.sanitizeExternalUserId(extRaw)) return 'external_user_id 格式不合法';
  const mid = typeof body.message_id === 'string' ? body.message_id.trim() : '';
  if (!mid || mid.length > 256) return 'message_id 须为非空字符串且不超过 256 字符';
  if (body.rating !== 'up' && body.rating !== 'down') return 'rating 须为 up 或 down';
  if (typeof body.message_content !== 'string') return 'message_content 须为字符串';
  if (body.client_ts !== undefined && body.client_ts !== null) {
    if (typeof body.client_ts !== 'number' && typeof body.client_ts !== 'string') {
      return 'client_ts 须为数字';
    }
    if (!Number.isFinite(Number(body.client_ts))) return 'client_ts 须为数字';
  }
  return '';
}

app.post('/api/coach/feedback', async (req, res) => {
  try {
    const msg = validateCoachFeedbackBody(req.body);
    if (msg) {
      return res.status(400).json({ error: 'invalid_feedback', message: msg });
    }
    const b = req.body;
    const ext = coachUserMemory.sanitizeExternalUserId(b.external_user_id);
    let content = String(b.message_content);
    if (content.length > COACH_FEEDBACK_MESSAGE_CONTENT_MAX) {
      content = content.slice(0, COACH_FEEDBACK_MESSAGE_CONTENT_MAX);
    }
    const clientTs =
      b.client_ts !== undefined && b.client_ts !== null && Number.isFinite(Number(b.client_ts))
        ? Number(b.client_ts)
        : undefined;
    /** JSONL 每行：先标用户对教练这条回复的态度，再附完整教练正文（与入参 message_content 同源） */
    const record = {
      external_user_id: ext,
      message_id: String(b.message_id).trim(),
      user_feedback_rating: b.rating,
      user_feedback_zh: b.rating === 'up' ? '赞' : '踩',
      rating: b.rating,
      coach_reply: content,
      message_content: content,
      ...(clientTs !== undefined ? { client_ts: clientTs } : {}),
      server_received_at: new Date().toISOString(),
    };
    await fsp.mkdir(path.dirname(COACH_FEEDBACK_JSONL), { recursive: true });
    await fsp.appendFile(COACH_FEEDBACK_JSONL, `${JSON.stringify(record)}\n`, 'utf8');
    res.json({ ok: true });
  } catch (e) {
    console.error('❌ coach feedback:', e);
    res.status(500).json({
      error: 'feedback_write_failed',
      message: String(e?.message || e),
    });
  }
});

app.get('/api/coach/memory/thread', async (req, res) => {
  try {
    const data = await coachUserMemory.getThreadForClient(req.query.external_user_id, {
      language: req.query.language,
    });
    res.json(data);
  } catch (e) {
    console.error('❌ memory thread read:', e);
    res.status(500).json({ error: 'memory_read_failed' });
  }
});

app.delete('/api/coach/admin/user-data', async (req, res) => {
  if (!assertCoachAdmin(req, res)) return;
  try {
    const q = typeof req.query.external_user_id === 'string' ? req.query.external_user_id.trim() : '';
    const b =
      req.body && typeof req.body === 'object' && typeof req.body.external_user_id === 'string'
        ? req.body.external_user_id.trim()
        : '';
    const extRaw = q || b;
    const ext = coachUserMemory.sanitizeExternalUserId(extRaw);
    if (!ext) {
      return res.status(400).json({ error: 'invalid_external_user_id', message: 'Pass external_user_id in query or JSON body.' });
    }
    const mem = await coachUserMemory.deleteCoachMemoryForUser(ext);
    const soul = await coachSoulMemoryMd.deleteSoulMemoryForUser(ext);
    console.log(`🗑️ admin user-data deleted external_user_id=${ext} coach_memory_removed=${mem.removed} soul_memory_removed=${soul.removed}`);
    res.json({
      ok: true,
      external_user_id: ext,
      coach_memory: mem,
      soul_memory: soul,
      note: 'Feedback JSONL lines are not removed; edit coach-feedback.jsonl manually if needed.',
    });
  } catch (e) {
    console.error('❌ admin user-data delete:', e);
    res.status(500).json({ error: 'admin_delete_failed', message: String(e?.message || e) });
  }
});

app.post('/api/coach/memory/thread', async (req, res) => {
  try {
    const { external_user_id, messages } = req.body || {};
    const r = await coachUserMemory.saveThreadFromClient(external_user_id, messages);
    if (!r.ok) {
      return res.status(400).json({ error: r.error || 'invalid_request' });
    }
    res.json({ ok: true, saved: r.count });
  } catch (e) {
    console.error('❌ memory thread write:', e);
    res.status(500).json({ error: 'memory_write_failed' });
  }
});

app.post('/api/coach/memory/summary', async (req, res) => {
  try {
    const { external_user_id, long_term_summary } = req.body || {};
    await coachUserMemory.setLongTermSummary(external_user_id, long_term_summary);
    res.json({ ok: true });
  } catch (e) {
    console.error('❌ memory summary:', e);
    res.status(400).json({ error: String(e?.message || e) });
  }
});

app.post('/api/coach/memory/link', async (req, res) => {
  try {
    const { external_user_id, wechat_openid } = req.body || {};
    await coachUserMemory.linkWechatOpenId(external_user_id, wechat_openid);
    res.json({ ok: true });
  } catch (e) {
    console.error('❌ memory link:', e);
    res.status(400).json({ error: String(e?.message || e) });
  }
});

app.post('/api/coach/memory/intake-ack', async (req, res) => {
  try {
    const { external_user_id, intake_prompt_version } = req.body || {};
    await coachUserMemory.ackIntakePrompt(external_user_id, intake_prompt_version);
    res.json({ ok: true });
  } catch (e) {
    console.error('❌ memory intake-ack:', e);
    res.status(400).json({ error: String(e?.message || e) });
  }
});

/** 微信小程序：首次选择教练性格后调用，落盘 soul.md / memory.md / meta.json */
app.post('/api/coach/soul-memory/init', async (req, res) => {
  try {
    const { external_user_id, coach_type, force } = req.body || {};
    const r = await coachSoulMemoryMd.initCoachType(external_user_id, coach_type, {
      force: Boolean(force),
    });
    res.json(r);
  } catch (e) {
    console.error('❌ soul-memory init:', e);
    res.status(400).json({ error: String(e?.message || e) });
  }
});

// 处理前端发来的请求
app.post('/api/coach', async (req, res) => {
  console.log('👉 前端发来的完整 body:', JSON.stringify(req.body, null, 2));

  try {
    const apiMessages = buildCoachMessages(req.body);
    if (apiMessages.length === 0) {
      return res.status(400).json({
        reply:
          '请求缺少问题内容。请传 messages/history（数组），或传 question/text/prompt/input（字符串）。',
      });
    }

    const hasUserTurn = apiMessages.some((m) => m.role === 'user');
    if (!hasUserTurn) {
      console.warn(
        '⚠️ 本次请求的对话中没有 user 消息（可能前端 content 格式异常或未传入用户发言），模型回答可能泛泛而谈。',
      );
    }

    console.log('📤 规范化后发给模型的 messages:', JSON.stringify(apiMessages, null, 2));

    const extMem = coachUserMemory.sanitizeExternalUserId(req.body?.external_user_id);
    let systemContent = COACH_CHAT_BASE_SYSTEM_PROMPT;
    if (extMem) {
      // 须在调用模型前合并；须一次 I/O 处理全部 user，避免长 history 时逐条写盘导致极慢、小程序超时（表现为「网络异常」）。
      await coachUserMemory
        .mergeAndPersistProfileFromApiUserTurns(extMem, apiMessages)
        .catch((e) => console.warn('⚠️ 球员档案合并:', e));
      const prof = await coachUserMemory.readProfileSafe(extMem);
      systemContent = coachUserMemory.buildCoachSystemPromptWithProfile(COACH_CHAT_BASE_SYSTEM_PROMPT, prof);
      const soulMdBlock = await coachSoulMemoryMd.buildSystemAppendForUser(extMem);
      if (soulMdBlock) {
        systemContent = `${systemContent}\n\n${soulMdBlock}`;
      }
    }

    const lastUserQuery = getLastUserQueryTextFromApiMessages(apiMessages);
    const ragBlock = await buildRagContextBlock(lastUserQuery);
    if (ragBlock) {
      systemContent = `${systemContent}\n\n${ragBlock}`;
    }

    // ================= 核心新增：中英文输出控制 (双保险版) =================
    // 1. 提取前端传来的 language 参数（如果没有传，默认保底为中文）
    const reqLang = req.body?.language || 'zh';
    const targetLang = reqLang === 'en' ? 'English' : 'Chinese (Simplified)';
    
    // 2. 第一层保险：拼在 System Prompt 的最后面
    systemContent = `${systemContent}\n\n[IMPORTANT LANGUAGE INSTRUCTION] You MUST strictly reply to the user in ${targetLang}. Do not mix languages unless specifically requested by the user.`;

    // 2b. 文字通道禁令（置于 system 最末，避免被长球拍附录冲淡）
    systemContent = `${systemContent}\n\n${COACH_TEXT_CHANNEL_SYSTEM_FINAL_REMINDER}`;

    // 3. 第二层保险（终极杀招）：直接把指令绑在用户的最后一条消息末尾！
    const langInstruction = `\n\n[SYSTEM CRITICAL INSTRUCTION: You MUST generate your ENTIRE reply in ${targetLang}. Ignore previous language contexts.]`;
    const textCoachHardRule =
      reqLang === 'en'
        ? '\n\n[Text coach] This request is text-only. If prior assistant messages already contain a long video-style analysis, you MUST NOT claim "video pixels were not sent to me" or "the video was not parsed"—use that prior text as ground truth and revise/extend. Only if no such analysis exists in messages, you may briefly say to use in-app video upload for pixels.'
        : '\n\n【文字教练铁律】本条请求只有文本 messages。若上文已有教练长篇视频类分析，你**禁止**再说「无法接收视频像素」「视频没传给我」「没有视觉输入」「qwen/视频模型没调用、模块没打开」等；必须在那段文字基础上纠错与延伸。禁止编造服务器配置或后端是否调用某模型——你看不到日志。仅当 messages 里确实没有此类教练长文时，才可简短提示用户使用小程序「上传视频」。';
    
    if (apiMessages.length > 0) {
      const lastMessage = apiMessages[apiMessages.length - 1];
      if (lastMessage.role === 'user') {
          if (typeof lastMessage.content === 'string') {
              lastMessage.content += langInstruction + textCoachHardRule;
          } else if (Array.isArray(lastMessage.content)) {
              // 兼容如果内容是数组格式（比如带了图片）
              lastMessage.content.push({ type: 'text', text: langInstruction + textCoachHardRule });
          }
      }
    }
    // =====================================================================

    if (COACH_DEBUG_RAG) {
      if (ragBlock) {
        console.log(
          `[COACH_DEBUG_RAG] 已附加 RAG，共 ${ragBlock.length} 字符；预览前 800 字:\n${ragBlock.slice(0, 800)}`,
        );
      } else {
        console.log(
          '[COACH_DEBUG_RAG] 本轮未附加 RAG（用户问题过短 / 未配 embedding / 检索失败 / 无命中片段）',
        );
      }
    }
    if (COACH_DEBUG_SYSTEM) {
      console.log(
        `[COACH_DEBUG_SYSTEM] system 总长 ${systemContent.length}；前 1200 字:\n${systemContent.slice(0, 1200)}…`,
      );
    }

    const response = await deepseekClient.chat.completions.create({
      model: COACH_CHAT_MODEL,
      messages: [{ role: 'system', content: systemContent }, ...apiMessages],
    });

    // 提取真实的回复内容
    const replyContent = response.choices[0].message.content;
    console.log('✅ 模型回复成功:', replyContent);

    // 返回给小程序
    res.json({ reply: replyContent });
    if (extMem && lastUserQuery) {
      setImmediate(() => {
        runSoulMemoryExtractionAsync(extMem, lastUserQuery).catch(() => {});
      });
    }
  } catch (error) {
    console.error('❌ 调用大模型出错:', error);
    res.status(500).json({ reply: '抱歉，教练大脑（API）连接超时或报错，请检查终端日志。' });
  }
});

/**
 * 上传球员视频：multipart/form-data
 * - 字段 video: 视频文件
 * - 可选 question / input / prompt
 * 固定走 OpenAI 兼容协议视觉接口（默认百炼 qwen3-vl-plus + DashScope Base）。
 * 分析形态：默认 prose（自然语言）；设 VIDEO_ANALYSIS_FORMAT=structured 则走 JSON 证据链。
 * 可选表单字段 input / question / prompt / video_note / focus：用户说明要重点分析哪位球员；三者皆空则对全体可见球员做较短分析，且须在回复开头列出各球员方位与着装。
 * 若带 external_user_id 且上述字段有实质用户文字，返回后异步触发与 POST /api/coach 相同的 soul.md / memory.md 摘录（启发式 + 小模型）。
 */
app.post('/api/coach/video', (req, res) => {
  videoUpload(req, res, async (err) => {
    try {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            reply: `视频请控制在 ${Math.floor(MAX_VIDEO_BYTES / 1024 / 1024)}MB 以内。`,
          });
        }
        console.error('❌ 视频上传处理失败:', err);
        return res.status(400).json({ reply: err.message || '上传失败，请重试。' });
      }
      if (!req.file) {
        return res.status(400).json({
          reply: '请使用 multipart/form-data，字段名为 video 上传视频文件。',
        });
      }

      const sessionDir = req._coachSessionDir;
      const videoPath = req.file.path;
      const framesDir = path.join(sessionDir, 'frames');
      const durationSec = await getVideoDurationSeconds(videoPath).catch(() => null);

      await extractFrames(videoPath, framesDir, VIDEO_FRAME_COUNT);
      const imageUrls = await readFrameDataUrls(framesDir, VIDEO_FRAME_COUNT);
      if (imageUrls.length === 0) {
        return res.status(400).json({
          reply: '无法从视频中截取画面，请尝试常见编码的 mp4/mov，或缩短视频后再试。',
        });
      }

      const extVideo = coachUserMemory.sanitizeExternalUserId(req.body?.external_user_id);

      let coachFocus = '';
      for (const key of VIDEO_SOUL_MEMORY_TEXT_KEYS) {
        const v = req.body?.[key];
        if (typeof v === 'string' && v.trim()) {
          coachFocus = v.trim();
          break;
        }
      }
      const question = coachFocus
        ? buildVideoUserTaskWithFocus(coachFocus)
        : VIDEO_USER_TASK_ALL_PLAYERS_BRIEF;

      if (!videoCoachClient) {
        return res.status(503).json({
          code: 'VISION_BACKEND_NOT_CONFIGURED',
          reply: `无法分析视频画面：请在 .env 中填写视频用 API Key（推荐 VIDEO_DASHSCOPE_API_KEY，或 DASHSCOPE_API_KEY；若仍走 OpenAI 官方则填 OPENAI_API_KEY）。百炼兼容 Base 默认 ${DASHSCOPE_COMPAT_VIDEO_BASE_DEFAULT}，可用 VIDEO_OPENAI_BASE_URL 覆盖。当前视频模型：${VIDEO_COACH_MODEL}。`,
        });
      }

      const userContent = [
        {
          type: 'text',
          text: `【从用户视频中均匀抽取 ${imageUrls.length} 帧，按时间先后】\n视频总时长（秒）: ${
            durationSec ? durationSec.toFixed(2) : '未知'
          }\n注意：你输出的所有时间必须不超过该时长。\n${question}`,
        },
        ...imageUrls.map((url) => ({ type: 'image_url', image_url: { url } })),
      ];

      let systemPrompt = VIDEO_ANALYSIS_USE_STRUCTURED
        ? COACH_VIDEO_SYSTEM_PROMPT_STRUCTURED
        : COACH_VIDEO_SYSTEM_PROMPT;
      if (extVideo) {
        const prof = await coachUserMemory.readProfileSafe(extVideo);
        systemPrompt = coachUserMemory.buildCoachSystemPromptWithProfile(systemPrompt, prof);
        const soulMdBlock = await coachSoulMemoryMd.buildSystemAppendForUser(extVideo);
        if (soulMdBlock) {
          systemPrompt = `${systemPrompt}\n\n${soulMdBlock}`;
        }
      }

      // ================= 核心新增：中英文输出控制 (双保险版) =================
      // 1. 从 FormData 中提取语言参数（如果没有传，默认保底为中文）
      const reqLang = req.body?.language || 'zh';
      const targetLang = reqLang === 'en' ? 'English' : 'Chinese (Simplified)';
      
      // 2. 第一层保险：拼在 System Prompt 的最后面
      systemPrompt = `${systemPrompt}\n\n[IMPORTANT LANGUAGE INSTRUCTION] You MUST strictly reply to the user in ${targetLang}. Do not mix languages unless specifically requested by the user. If instructed to output JSON, ensure all text values within the JSON are translated to ${targetLang}.`;

      // 3. 第二层保险（终极杀招）：把指令挂在发给视觉模型的最后面
      const langInstruction = `\n\n[SYSTEM CRITICAL INSTRUCTION: You MUST generate your ENTIRE reply in ${targetLang}. Ignore previous language contexts and focus ONLY on responding in ${targetLang}.]`;
      
      if (Array.isArray(userContent)) {
          // 视频内容通常是数组（包含文字提示和多张图片），我们把指令作为最后一条文字追加进去
          userContent.push({ type: 'text', text: langInstruction });
      } else if (typeof userContent === 'string') {
          userContent += langInstruction;
      }
      // =====================================================================

      const visionMessages = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ];

      console.log(
        `🎬 视频分析: ${imageUrls.length} 帧, format=${VIDEO_ANALYSIS_USE_STRUCTURED ? 'structured' : 'prose'}, lang=${targetLang}`,
      );

      console.log(`   → 视频教练模型: ${VIDEO_COACH_MODEL}`);

      if (!VIDEO_ANALYSIS_USE_STRUCTURED) {
        const response = await callVideoCoachWithRetry(
          videoCoachClient,
          { model: VIDEO_COACH_MODEL, messages: visionMessages },
          2,
          { timeout: VIDEO_OPENAI_TIMEOUT_MS },
        );
        const rawText = getChatMessageTextContent(response.choices[0].message);
        const prose = String(rawText || '').trim();
        if (prose.length < 40) {
          console.warn('⚠️ 视频分析 prose 返回过短。');
          scheduleSoulMemoryAfterVideo(extVideo, req.body);
          return res.status(200).json({
            code: 'VISION_EVIDENCE_INSUFFICIENT',
            reply: buildEvidenceInsufficientReply('模型返回过短', durationSec),
            visionModelUsed: VIDEO_VISION_USED_TAG,
            analysisFormat: 'prose',
          });
        }
        console.log(`✅ 视频分析完成 prose (used=${VIDEO_VISION_USED_TAG})`);
        scheduleSoulMemoryAfterVideo(extVideo, req.body);
        return res.json({
          reply: prose,
          visionModelUsed: VIDEO_VISION_USED_TAG,
          analysisFormat: 'prose',
        });
      }

      const response = await createVideoCoachCompletion(
        videoCoachClient,
        VIDEO_COACH_MODEL,
        visionMessages,
      );

      const rawText = getChatMessageTextContent(response.choices[0].message);
      let parsed = extractJsonFromModelContent(rawText);
      if (!parsed) {
        const prose = String(rawText || '').trim();
        if (prose.length > 20) {
          console.warn('⚠️ 视频分析未得到 JSON，改用模型原文输出（已放宽）。');
          scheduleSoulMemoryAfterVideo(extVideo, req.body);
          return res.status(200).json({
            code: 'VISION_FALLBACK_PROSE',
            reply:
              `【说明】模型未按约定返回 JSON，以下为原文分析（请自行辨别细节是否可靠）：\n\n${prose}`,
            visionModelUsed: VIDEO_VISION_USED_TAG,
            analysisFormat: 'structured',
          });
        }
        console.warn('⚠️ 视频分析结构化输出失败且无可用原文。');
        scheduleSoulMemoryAfterVideo(extVideo, req.body);
        return res.status(200).json({
          code: 'VISION_EVIDENCE_INSUFFICIENT',
          reply: buildEvidenceInsufficientReply('结构化输出异常', durationSec),
          visionModelUsed: VIDEO_VISION_USED_TAG,
          analysisFormat: 'structured',
        });
      }
      parsed = coerceVideoAnalysisShape(parsed);
      const timeNorm = normalizeFactTimes(parsed, durationSec);
      parsed = timeNorm.parsed;
      const validation = validateStructuredAnalysis(parsed, durationSec);
      const allWarnings = [...timeNorm.warnings, ...validation.warnings];
      if (allWarnings.length) {
        console.warn(`⚠️ 视频分析已自动修正: ${allWarnings.join('；')}`);
      }
      const replyContent = formatStructuredAnalysis(validation.parsed);
      console.log(`✅ 视频分析完成 structured (used=${VIDEO_VISION_USED_TAG})`);
      scheduleSoulMemoryAfterVideo(extVideo, req.body);
      res.json({
        reply: replyContent,
        visionModelUsed: VIDEO_VISION_USED_TAG,
        analysisFormat: 'structured',
      });
    } catch (error) {
      console.error('❌ 视频分析出错:', error);
      const hint = shortenApiErrorMessage(error);
      scheduleSoulMemoryAfterVideo(
        coachUserMemory.sanitizeExternalUserId(req.body?.external_user_id),
        req.body,
      );
      // 小程序常把非 2xx 统一提示为「上传失败」；视频已落盘时改为 200，便于前端展示具体原因
      res.status(200).json({
        code: 'VISION_MODEL_ERROR',
        reply: `视频已成功上传，但模型分析未完成（${hint}）。请检查：1) VIDEO_COACH_MODEL 是否与平台一致（OpenAI 视觉常用 gpt-5.5；百炼常用 qwen3-vl-plus）；2) VIDEO_DASHSCOPE_API_KEY / DASHSCOPE_API_KEY（或 OPENAI_API_KEY）与余额；3) VIDEO_OPENAI_BASE_URL（百炼兼容一般为 ${DASHSCOPE_COMPAT_VIDEO_BASE_DEFAULT}）；4) 适当增大 VIDEO_OPENAI_TIMEOUT_MS（当前 ${VIDEO_OPENAI_TIMEOUT_MS}ms）；5) 网络/代理。${visionModelConnectionTroubleshootHint(hint, videoCoachBaseUrl)}`,
        visionModelUsed: VIDEO_VISION_USED_TAG,
      });
    } finally {
      if (req._coachSessionDir) {
        await fsp.rm(req._coachSessionDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  });
});

/** 网页版静态资源（/coach；/api 仍由上方路由处理） */
const WEB_PUBLIC_DIR = path.join(__dirname, 'public');
const COACH_WEB_BASE = '/coach';
const coachIndexPath = path.join(WEB_PUBLIC_DIR, 'index.html');
app.get('/', (_req, res) => {
  res.redirect(302, `${COACH_WEB_BASE}/`);
});
app.get(/^\/coach$/i, (_req, res) => {
  res.redirect(302, `${COACH_WEB_BASE}/`);
});
app.use(COACH_WEB_BASE, (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const sub = req.url.split('?')[0];
  if (sub === '/' || sub === '') return res.sendFile(coachIndexPath);
  next();
});
app.use(
  COACH_WEB_BASE,
  express.static(WEB_PUBLIC_DIR, { index: false, extensions: ['html'], redirect: false }),
);

// 启动服务器
app.listen(3000, () => {
  console.log('🚀 Caliber 后端中枢已启动，监听端口 3000');
  console.log(`   GET ${COACH_WEB_BASE}/  网页版 → ${WEB_PUBLIC_DIR}/index.html`);
  console.log(`   GET /  → 302 ${COACH_WEB_BASE}/`);
  const _rCat = loadCaliberRacketCatalog();
  const _rN = (_rCat.series?.length || 0) + (_rCat.models?.length || 0);
  console.log(
    `   球拍目录 data/caliber-racket-catalog.json：${_rN > 0 ? `已加载 ${_rN} 条系列/型号引用` : '暂无市售条目（推荐走参数化口径）'}`,
  );
  console.log(`   用户记忆目录 ${coachUserMemory.DATA_DIR}（external_user_id → JSON）`);
  console.log(
    `   小程序 soul/memory 目录 ${coachSoulMemoryMd.DATA_DIR}（每用户 soul.md + memory.md；POST /api/coach/soul-memory/init）`,
  );
  console.log(
    `   POST /api/coach       文字 coach，模型=${COACH_CHAT_MODEL}，HTTP 超时=${COACH_CHAT_TIMEOUT_MS}ms（可用 COACH_CHAT_TIMEOUT_MS 覆盖）`,
  );
  if (COACH_DEBUG_RAG || COACH_DEBUG_SYSTEM) {
    console.log(
      '   调试日志：COACH_DEBUG_RAG=1 看 RAG 是否注入；COACH_DEBUG_SYSTEM=1 看 system 开头（勿长期开启）',
    );
  }
  const ragEmb = embeddingOpenaiClient ? '已配置 embedding' : '未配置 embedding Key（跳过 RAG）';
  console.log(
    `   RAG：embedding=${RAG_EMBEDDING_BASE_URL}，模型=${RAG_EMBEDDING_MODEL}；Qdrant=${QDRANT_URL}，集合=${RAG_QDRANT_COLLECTION}；${ragEmb}`,
  );
  console.log(
    `   POST /api/coach/video 视频 coach，模型=${VIDEO_COACH_MODEL}，Base=${videoCoachBaseUrl}，分析格式=${VIDEO_ANALYSIS_USE_STRUCTURED ? 'structured' : 'prose'}`,
  );
  console.log(
    `   POST /api/coach/feedback  反馈 JSONL → ${COACH_FEEDBACK_JSONL}（生产：101.43.57.129 同路径；覆盖目录用 COACH_FEEDBACK_DIR）`,
  );
  if (COACH_ADMIN_SECRET) {
    console.log('   DELETE /api/coach/admin/user-data  已启用（COACH_ADMIN_SECRET 已配置）');
  } else {
    console.log('   DELETE /api/coach/admin/user-data  未启用（需在 .env 设置 COACH_ADMIN_SECRET）');
  }
});
