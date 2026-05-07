const fs = require('fs');
const path = require('path');

const CATALOG_PATH = path.join(__dirname, '..', 'data', 'caliber-racket-catalog.json');

function loadCaliberRacketCatalog() {
  try {
    const raw = fs.readFileSync(CATALOG_PATH, 'utf8');
    const j = JSON.parse(raw);
    if (!j || typeof j !== 'object') {
      return { series: [], models: [], note: '', version: 0 };
    }
    return {
      version: Number(j.version) || 1,
      updatedAt: j.updatedAt != null ? String(j.updatedAt) : '',
      note: typeof j.note === 'string' ? j.note : '',
      series: Array.isArray(j.series) ? j.series : [],
      models: Array.isArray(j.models) ? j.models : [],
    };
  } catch {
    return { series: [], models: [], note: '', version: 0 };
  }
}

/**
 * 供 system prompt 拼接：无市售数据时约束防幻觉；有数据时仅允许引用清单内名称。
 */
function formatCaliberRacketCatalogForPrompt(catalog) {
  const series = catalog.series || [];
  const models = catalog.models || [];
  const hasSeries = series.some((s) => s && typeof s.name === 'string' && s.name.trim());
  const hasModels = models.some((m) => m && typeof m.name === 'string' && m.name.trim());

  const header = '【Caliber 球拍推荐数据口径】';

  if (!hasSeries && !hasModels) {
    return `${header}
- Caliber 目前**尚无已商业化的具体系列或市售 SKU** 录入本仓库；禁止编造任何 Caliber「系列名」「产品线代号」「具体型号」或发售信息（均属幻觉）。
- 仍可自然提及 **Caliber 品牌**与材料/设计理念层面的方向；做选购建议时以**通用球拍参数**为主：重量、平衡点、柄围、拍面形状与尺寸、厚度、芯材/面层材质、硬度与反馈、挥重与操控性等，并结合打法、水平与伤病史映射到参数区间与取舍理由。
- 若用户追问「买哪支 Caliber」，说明在官方 SKU 写入本数据仓库之前，只能给出**参数画像与类型建议**，勿捏造价格、渠道或上市时间。
- **未来**：仅当 \`data/caliber-racket-catalog.json\` 中 \`series\` / \`models\` 有经核实的条目时，你才可以点名推荐其中的具体系列或型号；未出现在清单中的名称一律不得当作真实市售产品输出。`;
  }

  const seriesLines = series
    .filter((s) => s && typeof s.name === 'string' && s.name.trim())
    .slice(0, 24)
    .map((s) => {
      const bits = [s.name.trim()];
      if (typeof s.summary === 'string' && s.summary.trim()) bits.push(s.summary.trim());
      if (typeof s.id === 'string' && s.id.trim()) bits.push(`id:${s.id.trim()}`);
      return `- 系列：${bits.join('｜')}`;
    });

  const modelLines = models
    .filter((m) => m && typeof m.name === 'string' && m.name.trim())
    .slice(0, 36)
    .map((m) => {
      const parts = [m.name.trim()];
      if (m.weightOz != null && String(m.weightOz).trim()) parts.push(`${m.weightOz} oz`);
      if (typeof m.shape === 'string' && m.shape.trim()) parts.push(m.shape.trim());
      if (typeof m.notes === 'string' && m.notes.trim()) parts.push(m.notes.trim());
      return `- 型号：${parts.join('，')}`;
    });

  return `${header}
以下为经产品侧维护、**允许在推荐中直接点名的 Caliber 市售信息**；仅可使用其中出现的系列名与型号名，禁止补充清单外的新系列/新型号或虚构规格。
${seriesLines.join('\n')}
${modelLines.join('\n')}
若用户需求超出清单覆盖范围，在清单外仍只能给出参数化建议，不得臆造 Caliber SKU。`;
}

module.exports = {
  CATALOG_PATH,
  loadCaliberRacketCatalog,
  formatCaliberRacketCatalogForPrompt,
};
