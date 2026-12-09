const sources = {
  interaction: 'P', flow: 'FL|SF|ST', apis: 'API', data: 'DF', acceptance: 'TC'
};
const ids = (body, prefix) => [...new Set(body.match(new RegExp('\\b(?:' + prefix + ')-\\d+\\b', 'g')) ?? [])];

export const gates = ['产品定义', '需求评审', '流程评审', '原型评审', '研发就绪', '发布验收'];

export function projectArtifacts(sections) {
  const body = id => sections.find(section => section.id === id)?.body ?? '';
  const rows = [...body('scope').matchAll(/^[ \t]*(?:([-*|])[ \t]*)?(FR-\d+)\b([^\r\n]*)/gm)];
  const tableIds = new Set(rows.filter(([, marker]) => marker === '|').map(([, , id]) => id));
  // A numbered description can elaborate an existing table entry.
  const requirements = rows.filter(([, marker, id]) => marker === '|' || !tableIds.has(id))
    .map(([, , id, text]) => ({ id, text: text.trim(), users: ids(text, 'UR') }));
  const artifacts = Object.entries(sources).flatMap(([section, prefixes]) =>
    [...body(section).matchAll(new RegExp('^### +((?:' + prefixes + ')-\\d+)\\b([^\\n]*)\\n([\\s\\S]*?)(?=^#{1,3} +|(?![\\s\\S]))', 'gm'))]
      .map(([, id, title, content]) => ({
        id, section, title: title.trim(), content: content.trim(),
        requirements: ids(title + '\n' + content, 'FR'),
        mermaid: /\x60{3}mermaid\s*\r?\n([\s\S]*?)\x60{3}/i.exec(content)?.[1]?.trim()
      })));
  const pageIds = new Set(artifacts.filter(item => item.section === 'interaction').map(item => item.id));
  for (const [, id, title, content] of body('interaction').matchAll(/^\s*\|\s*(P-\d+)\s*\|\s*([^|\r\n]+)\|([^\r\n]*)/gm)) {
    if (pageIds.has(id)) continue;
    pageIds.add(id);
    artifacts.push({ id, section: 'interaction', title: title.trim(),
      content: content.split('|').map(cell => cell.trim()).filter(Boolean).join('\n'),
      requirements: ids(title + '\n' + content, 'FR') });
  }
  return { requirements, artifacts };
}

export function standardChecks(sections) {
  const { requirements, artifacts } = projectArtifacts(sections);
  const bySection = id => sections.findIndex(item => item.id === id);
  const acceptedNA = id => /^\s*不适用[：:]\s*\S/.test(sections[bySection(id)]?.body ?? '');
  const issue = (section, message, fix) => ({ index: bySection(section), message, ...(fix ? { fix } : {}) });
  const known = new Set(requirements.map(item => item.id));
  const seen = new Set();
  const duplicates = [...requirements.map(item => ({...item, section: 'scope'})), ...artifacts].flatMap(item => {
    if (seen.has(item.id)) return [issue(item.section, item.id + ' 编号重复',
      '核对 ' + item.id + ' 的重复条目。若描述同一项，合并为一条并保留原编号和有效信息；若是不同事项，先说明冲突与受影响引用，避免擅自重编号。')];
    seen.add(item.id);
    return [];
  });
  return [
    { label: '功能需求与测试覆盖', issues: [
      ...(requirements.length ? [] : [issue('scope', '至少填写一条编号功能需求')]),
      ...requirements.filter(item => !artifacts.some(artifact =>
        artifact.section === 'acceptance' && artifact.requirements.includes(item.id)))
        .map(item => issue('acceptance', item.id + ' 缺少关联测试用例', '在测试与验收章添加三级标题，例如 ### TC-新编号 用例名（' + item.id + '）。填写前置条件、步骤和预期结果，实际结果留空。'))
    ] },
    { label: '流程与页面规格', issues: [
      ...['flow', 'interaction'].filter(id => !acceptedNA(id) && !artifacts.some(item => item.section === id))
        .map(id => issue(id, '填写编号条目，或说明不适用的原因')),
      ...artifacts.filter(item => item.section === 'flow' && !item.mermaid)
        .map(item => issue('flow', item.id + ' 缺少 Mermaid 源码', '在该流程标题下添加 mermaid 代码块，首行使用 ' + (item.id.startsWith('ST-') ? 'stateDiagram-v2' : 'flowchart TD') + '。'))
    ] },
    { label: '交付编号及引用', issues: [
      ...duplicates,
      ...artifacts.flatMap(item => item.requirements.length
        ? item.requirements.filter(id => !known.has(id)).map(id => issue(item.section, item.id + ' 引用了未定义的 ' + id))
        : [issue(item.section, item.id + ' 缺少 FR 引用')])
    ] }
  ];
}

export function repairPageReferences(sections) {
  const { requirements, artifacts } = projectArtifacts(sections);
  const interaction = sections.find(section => section.id === 'interaction');
  if (!interaction) return { body: '', repaired: [] };
  const repaired = [];
  let body = interaction.body;
  for (const page of artifacts.filter(item => item.section === 'interaction' && !item.requirements.length)) {
    const refs = requirements.filter(item => ids(item.text, 'P').includes(page.id)).map(item => item.id);
    if (refs.length !== 1) continue;
    const pattern = new RegExp('^(?:### +|[ \\t]*\\|[ \\t]*)' + page.id + '\\b[^\\r\\n]*', 'gm');
    const matches = [...body.matchAll(pattern)];
    if (matches.length !== 1) continue;
    body = body.replace(pattern, line => line.startsWith('###')
      ? line + '（' + refs[0] + '）'
      : line.replace(/^(\s*\|[^|]+\|[^|]+)(\|)/, '$1（' + refs[0] + '）$2'));
    repaired.push(page.id);
  }
  return { body, repaired };
}

export function repairRegressions(before, after) {
  const prior = projectArtifacts(before);
  const candidate = projectArtifacts(after);
  const keys = project => new Set([
    ...project.requirements.map(item => 'scope/' + item.id),
    ...project.artifacts.map(item => item.section + '/' + item.id)
  ]);
  const remaining = keys(candidate);
  const missing = [...keys(prior)].filter(key => !remaining.has(key)).map(key => '移除编号 ' + key.split('/')[1]);
  const issues = sections => standardChecks(sections).flatMap(check => check.issues.map(issue => issue.message));
  const baseline = new Set(issues(before));
  return [...new Set([...missing, ...issues(after).filter(message => !baseline.has(message))])];
}

export async function runSectionBatches(sections, batchSize, request, onBatch = () => {}) {
  const changes = [];
  let model;
  async function run(batch, retry = false) {
    try {
      const result = await request(batch, changes, retry);
      model = result.model;
      changes.push(...result.changes);
    } catch (error) {
      if (error.code === 'MODEL_INVALID_CHANGES' && batch.length === 1 && !retry) {
        await run(batch, true);
        return;
      }
      if (!['MODEL_OUTPUT_TRUNCATED', 'MODEL_INVALID_CHANGES'].includes(error.code) || batch.length < 2) throw error;
      const middle = Math.ceil(batch.length / 2);
      await run(batch.slice(0, middle));
      await run(batch.slice(middle));
    }
  }
  for (let start = 0; start < sections.length; start += batchSize) {
    onBatch(start / batchSize + 1, Math.ceil(sections.length / batchSize));
    await run(sections.slice(start, start + batchSize));
  }
  return { model, changes };
}

export function validatePrototype(pages, generated) {
  const pageIds = new Set(pages.map(page => page.id));
  const fieldIds = new Set();
  const kinds = ['text', 'textarea', 'select'];
  const label = value => typeof value === 'string' && value.trim() && value.length <= 240;
  if (!Array.isArray(generated) || generated.length !== pageIds.size)
    throw new Error('部分页面缺少交互规格。');
  return generated.map(page => {
    if (!page || !pageIds.delete(page.id) || !Array.isArray(page.fields) || page.fields.length > 16 ||
        !Array.isArray(page.actions) || !page.actions.length || page.actions.length > 8)
      throw new Error('页面交互规格不完整，请重试。');
    const fields = page.fields.map(field => {
      if (!field || !/^[a-z][a-z0-9_]{0,39}$/.test(field.key) || fieldIds.has(field.key) ||
          !label(field.label) || !kinds.includes(field.kind) || (field.kind === 'select' &&
          (!Array.isArray(field.options) || !field.options.length || field.options.length > 12 || !field.options.every(label))))
        throw new Error(page.id + ' 的表单字段无效，请重试。');
      fieldIds.add(field.key);
      return { key: field.key, label: field.label, kind: field.kind, required: field.required === true,
        ...(field.kind === 'select' ? { options: field.options } : {}) };
    });
    const actions = page.actions.map(action => {
      if (!action || !label(action.label) || !['navigate', 'feedback', 'download', 'analyze'].includes(action.kind) ||
          (action.kind === 'navigate' && !pages.some(item => item.id === action.target)) ||
          (action.kind === 'feedback' && !label(action.feedback)))
        throw new Error(page.id + ' 的按钮行为无效，请重试。');
      return { label: action.label, kind: action.kind, target: action.target, feedback: action.feedback,
        validate: action.validate === true };
    });
    const layout = page.layout ?? 'form';
    if (!['form', 'editor', 'gallery', 'analysis', 'export'].includes(layout))
      throw new Error(page.id + ' 的页面布局无效，请重试。');
    return { id: page.id, fields, actions, layout };
  });
}

export function reviewPassed(review) {
  return review?.issues?.length === 0 && review.aiReview?.gates?.length === gates.length &&
    review.aiReview.gates.every((gate, index) => gate.name === gates[index] && gate.result === '通过');
}
