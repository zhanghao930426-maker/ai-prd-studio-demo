import { resumeExample } from './resume-example.js';

const storageKey = 'ai-prd-studio-demo-v1';
const stamp = () => new Date().toISOString();
const data = JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? { projects: [], workspaces: {} };
const save = () => localStorage.setItem(storageKey, JSON.stringify(data));
if (!data.resumeExampleAdded) {
  data.projects.unshift(structuredClone(resumeExample.project));
  data.workspaces[resumeExample.project.id] = { revision: 1, state: structuredClone(resumeExample.state) };
  data.resumeExampleAdded = true;
  save();
}
const json = (value, status = 200) => Response.json(value, { status });
const brief = ['','团队中的产品与运营人员。','减少重复整理和交接成本。','录入内容、检查结果并导出。','完成一条完整流程并取得可读的结果。','首版实现单任务输入、预览和导出。'];
const draft = {
  scope: '| 功能编号 | 功能名称 | 优先级 | 页面 |\n|---|---|---|---|\n| FR-001 | 录入并预览任务 | P0 | P-001 |',
  interaction: '### P-001 任务编辑（FR-001）\n填写任务名称，检查预览，提交后显示结果。',
  flow: '### FL-001 任务主流程（FR-001）\n录入任务 → 检查内容 → 提交。\n\x60\x60\x60mermaid\nflowchart TD\nA[录入任务] --> B[检查并提交]\n\x60\x60\x60',
  acceptance: '### TC-001 完成任务（FR-001）\n输入名称并提交，预期看到成功提示。'
};
export async function demoFetch(path, { method = 'GET', body, signal } = {}) {
  signal?.throwIfAborted();
  const input = body ? JSON.parse(body) : {};
  const url = new URL(path, location.href);
  if (url.pathname === '/api/projects') {
    if (method === 'GET') return json({ items: data.projects });
    const project = { id: crypto.randomUUID(), name: input.name, updated_at: stamp(), row_version: 1, studio_stage: 1 };
    data.projects.push(project);
    save();
    return json(project);
  }
  const projectPath = /^\/api\/projects\/([^/]+)$/.exec(url.pathname);
  if (projectPath && method === 'DELETE') {
    data.projects = data.projects.filter(project => project.id !== projectPath[1]);
    delete data.workspaces[projectPath[1]];
    save();
    return json({});
  }
  if (url.pathname === '/api/tasks') return json({ items: [] });
  if (url.pathname === '/api/studio-ai') {
    const { mode, sections = [] } = input;
    if (mode === 'vision') return json({ message: '体验版仅支持文字输入。' }, 400);
    const changes = sections.map(section => {
      let body = section.body;
      if (mode === 'brief') body = brief[Number(section.id.split('-')[1])] || body || '基于示例目标完成首版流程。';
      if (mode === 'draft') body = draft[section.id] ?? ('演示说明：' + section.title + '围绕任务的录入、预览和导出展开。');
      if (mode === 'review') body = '待补充\n演示评审：请核对目标、边界和验收规则。此结论来自示例数据。';
      if (mode === 'prototype') body = JSON.stringify({ layout: 'editor', fields: [], actions: [{ label: '提交', kind: 'feedback', feedback: '已完成示例操作' }] });
      if (['edit','expand','repair'].includes(mode)) body += '\n\n演示建议：为本章补充可直接验证的预期结果。';
      return { id: section.id, body };
    });
    return json({ model: '离线演示', changes });
  }
  const workspacePath = /^\/api\/studio\/([^/]+)$/.exec(url.pathname);
  if (workspacePath) {
    const id = decodeURIComponent(workspacePath[1]);
    const current = data.workspaces[id] ?? { revision: 0, state: null };
    if (method === 'GET') return json(current);
    if (input.revision !== current.revision) return json({ message: '此浏览器中的工作稿已变更，请刷新。' }, 409);
    const savedAt = stamp();
    const next = { revision: current.revision + 1, state: { ...input.state, savedAt } };
    data.workspaces[id] = next;
    const project = data.projects.find(item => item.id === id);
    if (project) Object.assign(project, { studio_saved_at: savedAt, studio_stage: next.state.review ? 3 : next.state.sections.length ? 2 : 1 });
    save();
    return json({ revision: next.revision, savedAt });
  }
  const download = /^\/api\/studio\/([^/]+)\/draft\.md$/.exec(url.pathname);
  if (download) {
    const state = data.workspaces[download[1]]?.state;
    if (state?.sections.length) return new Response(state.sections.map(section => '## ' + section.title + '\n\n' + section.body).join('\n\n'));
  }
  return json({ message: '此功能在体验版中暂不可用。' }, 404);
}
