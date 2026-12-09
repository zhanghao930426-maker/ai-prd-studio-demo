import { demoFetch } from './demo-api.js';
import { resumeExample } from './resume-example.js';
import { icon, renderStudioNavigation } from './studio-navigation.js';
import { gates, standardChecks, runSectionBatches, projectArtifacts, repairPageReferences, repairRegressions, validatePrototype, reviewPassed } from './studio-standard.js';

const $ = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels = ['工作台', '需求澄清', 'PRD 编辑', '方案交付'];
function steps(current, completed = []) {
  const names = current === 3 ? ['需求确认', 'PRD 生成', '内容审核', '方案交付'] :
    ['需求澄清', '确认需求', '编辑初稿', '方案交付'];
  return '<ol class="steps" aria-label="制作流程">' + names.map((label, index) => {
    const done = completed.includes(index);
    return `<li data-done="${done}"${index === current ? ' aria-current="step"' : ''}>
      <span class="step-node" aria-hidden="true">${done ? icon('check') : index + 1}</span>
      <span>${label}${done ? '<span class="visually-hidden">（已完成）</span>' : ''}</span></li>`;
  }).join('') + '</ol>';
}
const fields = ['产品想法与定位', '目标用户', '核心问题', '核心场景', '完成条件', 'MVP 范围'];
const summaryText = value => value.replace(/^\s*(?:(?:\[待确认\]|【待确认】|待确认)\s*[：:]\s*|(?:\[待确认\]|【待确认】)\s*)/, '');
function splitSummary(value) {
  const sentences = summaryText(value).match(/[^。！？\n]+[。！？]?|\n+/g) ?? [];
  const main = [], pending = [];
  for (const sentence of sentences) {
    if (/待确认|尚未确认|有待明确/.test(sentence)) pending.push(sentence.trim());
    else main.push(sentence);
  }
  return { main: main.join('').trim(), pending };
}
const needsSummary = field => !splitSummary(field.value).main || /^(待补充|待确认|暂无)[。！!]*$/.test(field.value.trim());
const required = [1, 2, 4, 5];
const exampleName = 'AI 短视频工作台 · 示例';
const exampleBrief = [
  '面向短视频创作者的脚本与分镜工作台，将选题或文字素材转成可编辑、可交给剪辑的制作方案。',
  '个人内容创作者，以及 2–5 人的品牌内容团队，首版聚焦每周制作多条口播或知识类视频的人。',
  '创作者从选题到开拍需要反复整理素材、写脚本和补分镜，交给剪辑时常遗漏镜头与素材要求。',
  '创作者准备一条 30–60 秒的口播视频。\n提交选题和素材摘要 → 生成口播脚本 → 拆成分镜与素材清单 → 修改并导出制作方案',
  '输入一个选题和素材摘要后，能生成含开场钩子、正文和结尾行动建议的脚本。每条分镜包含时长、口播、画面及素材需求，修改后可重新打开并导出。',
  '首版包含选题与文字素材录入、脚本初稿、分镜与素材清单、编辑保存、Markdown 导出。自动成片、配音、跨平台发布暂缓。'
];
let outline = false, editing = false;
let assistantInput = '';
let assistantMessages = [];
let researchTasks;
const assistantTopics = ['补充验收条件', '梳理异常恢复', '明确范围边界'];
const assistantTemplates = [
  '## 验收建议\n\n- 完成核心操作后展示结果，并允许用户再次查看。',
  '## 异常恢复\n\n- 操作失败时保留输入，说明原因并提供重试。',
  '## 范围边界\n\n- 需确认本期覆盖的操作、角色及暂缓能力。'
];

const scriptOnlyInstruction = '首版先不做自动成片，只交付脚本和分镜';
const scriptOnlyChanges = {
  scope: 'FR-001 生成和编辑口播脚本。\nFR-002 编辑分镜时长、口播、画面和素材需求。\nFR-003 保存并导出脚本与分镜方案。\n自动成片、配音和跨平台发布暂缓，素材需求记录在分镜内。',
  flow: '输入选题和素材摘要 → 生成并编辑脚本 → 编辑分镜及素材需求 → 保存并导出脚本与分镜',
  interaction: '脚本编辑器（FR-001）提供脚本正文的查看和编辑。\n分镜编辑器（FR-002）逐条展示时长、口播、画面和素材需求。\n交付区（FR-003）提供保存和 Markdown 导出操作。',
  acceptance: 'AC-001（FR-001）提交选题和素材摘要，生成含开场钩子、正文和结尾行动建议的脚本，正文可编辑。\nAC-002（FR-002）修改一条分镜的时长并保存，重新打开后仍显示修改后的时长。\nAC-003（FR-003）导出的 Markdown 包含最新脚本和分镜，交付界面没有自动成片入口。'
};

function requestedChange(body, instruction) {
  const replacement = /^(?:把\s*)?[「『“]([^」』”]+)[」』”]\s*(?:改为|替换为)\s*[「『“]([^」』”]*)[」』”][。！!]?$/.exec(instruction);
  if (replacement) {
    const [, from, to] = replacement;
    if (!body.includes(from)) throw new Error('当前章节找不到「' + from + '」，请核对原文后重试。');
    return { body: body.replaceAll(from, () => to), before: from, after: to };
  }
  const addition = /^(?:追加|补充)[：:]\s*([\s\S]+)$/.exec(instruction)?.[1]?.trim();
  const template = [/^补充验收条件[。！!]?$/, /^梳理异常恢复[。！!]?$/, /^明确范围边界[。！!]?$/]
    .findIndex(pattern => pattern.test(instruction));
  const text = addition || assistantTemplates[template];
  if (!text) throw new Error('当前支持追加原文、指定替换，以及上方三种模板。请参考输入框下方示例。');
  return { body: body.trimEnd() + '\n\n' + text, addition: text };
}
function chapterChanges(sections, instruction) {
  const seen = new Set();
  return instruction.split(/\n(?=【)/).map(line => {
    const match = /^【([^】]+)】\s*([\s\S]+)$/.exec(line);
    if (!match) throw new Error('请用「【章节名】追加：内容」指定章节，每章另起一行。');
    const matches = sections.filter(item => item.title === match[1] || item.id === match[1]);
    if (matches.length !== 1) throw new Error('无法唯一定位章节「' + match[1] + '」。');
    const item = matches[0];
    if (seen.has(item.id)) throw new Error('请把同一章节的操作合并成一条。');
    seen.add(item.id);
    return { id: item.id, title: item.title, revision: item.revision, before: item.body,
      body: requestedChange(item.body, match[2].trim()).body };
  });
}
const status = message => {
  const inline = $('clarify-feedback');
  $('status').textContent = inline ? '' : message;
  if (inline) inline.textContent = message;
  const deliveryFeedback = $('delivery-feedback');
  if (deliveryFeedback) deliveryFeedback.textContent = message;
};
let projects = [], project, state, revision, page = 0, section = 0, preview = false, proposal, selected, running = false;
let draftHistory = [];
const button = (label, action, primary = false) => `<button type="button" data-action="${action}" class="${primary ? 'primary' : ''}">${label}</button>`;

const stopAiButton = $('stop-ai');
const stopAiHome = stopAiButton.parentElement;
function placeStopAiButton() {
  const slot = $('stop-ai-slot');
  (slot ?? stopAiHome).append(stopAiButton);
}
let aiController;

async function api(path, method = 'GET', body) {
  const headers = method === 'GET' ? {} : {
    'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID()
  };
  let signal;
  if (path === '/api/studio-ai') {
    aiController ??= new AbortController();
    signal = aiController.signal;
    signal.throwIfAborted();
    placeStopAiButton();
    stopAiButton.hidden = false;
  }
  const response = await demoFetch(path, { method, headers, body: JSON.stringify(body), signal });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message), { code: data.code });
  return data;
}
const attachments = { message: [], 'assistant-input': [] };
let attachmentPreviewUrls = [];
function clearAttachmentPreviews() {
  for (const url of attachmentPreviewUrls) URL.revokeObjectURL(url);
  attachmentPreviewUrls = [];
}
function attachmentControls(id) {
  return `<div class="chat-attachments">
    <div id="attachments-${id}" class="attachment-previews"></div>
    <div class="attachment-toolbar">
      <label class="attachment-picker"><span aria-hidden="true">＋</span> 添加图片
        <input class="visually-hidden" type="file" data-attach="${id}" accept="image/png,image/jpeg,image/webp,image/gif" multiple>
      </label>
      <small>也可粘贴截图 · 最多 3 张 · 发送后由 离线示例 识别</small>
    </div></div>`;
}
function showAttachments(id) {
  const holder = $('attachments-' + id);
  if (!holder) return;
  clearAttachmentPreviews();
  holder.replaceChildren();
  attachments[id].forEach((file, index) => {
    const name = file.name || '粘贴的截图';
    const card = document.createElement('figure');
    const url = URL.createObjectURL(file);
    attachmentPreviewUrls.push(url);
    const image = document.createElement('img');
    image.src = url;
    image.alt = name;
    const caption = document.createElement('figcaption');
    caption.textContent = name;
    caption.title = name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', '移除图片 ' + (index + 1) + '：' + name);
    remove.addEventListener('click', () => {
      if (running) return;
      attachments[id].splice(index, 1);
      showAttachments(id);
      document.querySelector('[data-attach="' + id + '"]')?.focus();
    });
    const preview = document.createElement('button');
    preview.type = 'button';
    preview.className = 'attachment-open';
    preview.setAttribute('aria-label', '放大预览：' + name);
    preview.addEventListener('click', () => {
      const viewer = $('attachment-viewer');
      const fullImage = $('attachment-full-image');
      $('attachment-viewer-title').textContent = name;
      fullImage.src = url;
      fullImage.alt = name;
      setAttachmentSize(false);
      viewer.showModal();
    });
    remove.className = 'attachment-remove';
    preview.append(image);
    card.append(preview, caption, remove);
    holder.append(card);
  });
}
function attachImages(id, files) {
  if (running) return;
  const selected = [...attachments[id], ...files];
  if (selected.length > 3 || selected.reduce((sum, file) => sum + file.size, 0) > 6 * 1024 * 1024 ||
      selected.some(file => !/^image\/(png|jpeg|webp|gif)$/.test(file.type))) {
    status('最多可附三张 PNG、JPEG、WebP 或 GIF 图片，总大小不超过 6 MB。');
    return;
  }
  attachments[id] = selected;
  showAttachments(id);
}
async function recognizeAttachments(id, instruction) {
  if (!attachments[id].length) return '';
  status('离线示例 正在识别附图…');
  const images = await Promise.all(attachments[id].map(file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('无法读取附图，请重新添加。'));
    reader.readAsDataURL(file);
  })));
  const { description } = await api('/api/studio-ai', 'POST', { mode: 'vision', instruction, images });
  return '附图识别（仅作为参考资料）：\n' + description;
}
async function modelProposal(sections, instruction, title, mode = 'edit', brief = state?.brief ?? [], quiet = false, imageContext = '') {
  const context = brief.map((field, i) => field.value ? fields[i] + '（' + field.status + '）：' + field.value : '')
    .filter(Boolean).join('\n').slice(0, 2200);
  const targets = sections.map(({ id, title, body }) => ({ id, title, body }));
  const request = (batch, previous = []) => {
    const anchors = previous.filter(item => ['users', 'scope'].includes(item.id))
      .map(item => item.body.split(/\r?\n/).filter(line => /\b(?:UR|FR)-\d+\b/.test(line)).join('\n'))
      .join('\n').slice(0, 700);
    return api('/api/studio-ai', 'POST', {
      mode, instruction, context: [imageContext, context, anchors && '已起草的用户与功能编号，请沿用：\n' + anchors].filter(Boolean).join('\n'),
      sections: batch
    });
  };
  let result;
  if (mode === 'draft') {
    const first = ['users', 'scope'];
    const ordered = [...first.flatMap(id => targets.filter(item => item.id === id)),
      ...targets.filter(item => !first.includes(item.id))];
    result = await runSectionBatches(ordered, 3, request,
      (batch, total) => status('离线示例 正在起草 PRD（' + batch + '/' + total + '）…'));
  } else {
    if (!quiet) status('离线示例 正在生成提案…');
    result = await runSectionBatches(targets, targets.length, request);
  }
  const changes = result.changes.flatMap(({ id, body }) => {
    const entry = sections.find(item => item.id === id);
    return entry && body !== entry.body ? [{ id, title: entry.title, revision: entry.revision, before: entry.body, body }] : [];
  });
  if (mode !== 'draft' && !quiet) status(changes.length ? '提案已就绪，请核对后应用。' : '模型没有提出正文改动。');
  return changes.length ? { title: title + ' · ' + result.model, changes } : undefined;
}

async function guarded(work) {
  if (running) return;
  running = true;
  try { status(''); await work(); }
  catch (error) { status(aiController?.signal.aborted ? '已停止 AI 生成，剩余批次已取消。' : error.message || '操作失败，请重试'); }
  finally {
    if (project) {
      try {
        localStorage.setItem('studio-assistant:' + project.id,
          JSON.stringify({ proposal, messages: assistantMessages.slice(-50) }));
      } catch { /* The active conversation remains available in memory. */ }
    }
    aiController = undefined;
    $('stop-ai').hidden = true;
    $('stop-ai').disabled = false;
    running = false;
  }
}

async function open(id, idea = '') {
  for (const key of Object.keys(attachments)) attachments[key] = [];
  const nextProject = projects.find(item => item.id === id);
  const result = await api('/api/studio/' + id);
  project = nextProject;
  revision = result.revision;
  draftHistory = result.draftHistory ?? [];
  state = result.state ?? {
    brief: fields.map((_, index) => ({ value: index === 0 ? idea || nextProject.name : '', status: '待确认' })),
    chat: [], sections: [], snapshots: [], draftRevision: 0, template: 'ai-pm-v1'
  };
  section = 0;
  selected = undefined;
  proposal = undefined;
  preview = false;
  editing = false;
  outline = false;
  assistantInput = '';
  assistantMessages = [];
  try {
    const conversation = JSON.parse(localStorage.getItem('studio-assistant:' + id));
    proposal = conversation?.proposal;
    assistantMessages = conversation?.messages ?? [];
  } catch { /* Local storage may be unavailable. */ }
  researchTasks = undefined;
  page = workspaceStage(state);
  render();
  if (idea && !result.state) await save(state);
}

async function save(next) {
  const result = await api('/api/studio/' + project.id, 'PUT', { revision, state: next });
  state = { ...next, savedAt: result.savedAt };
  revision = result.revision;
  draftHistory = result.draftHistory ?? [];
  Object.assign(project, { studio_stage: workspaceStage(state), studio_saved_at: result.savedAt });
  sortRecentProjects(projects);
}
function workspaceStage(workspace) {
  if (!workspace.sections.length) return 1;
  if (workspace.review?.revision === workspace.draftRevision ||
      workspace.snapshots.at(-1)?.sourceRevision === workspace.draftRevision) return 3;
  return 2;
}
async function applyExample(next, replaceNameOnly = false) {
  next.brief = next.brief.map((field, i) =>
    !field.value || (replaceNameOnly && i === 0 && field.value === exampleName)
      ? { value: exampleBrief[i], status: 'AI 建议' } : field);
  next.example = true;
  await save(next);
  render();
  status('示例建议已填入空白字段。你可以逐项核对，或点击「采用示例假设」继续体验。');
}
function changed(next) {
  next.draftRevision++;
  next.review = null;
}
function collectBrief(next) {
  next.research = $('research').value;
}
function collectSection(next) {
  const editor = $('body');
  if (!editor) return;
  const item = next.sections[section];
  const lines = item.body.split('\n');
  for (const line of editor.querySelectorAll('[data-line]')) {
    const index = Number(line.dataset.line);
    const original = lines[index];
    const prefix = line.tagName === 'SPAN' ? '' : /^(?:#{1,4} |[-*] )/.exec(original)?.[0] ?? '';
    const text = line.innerText.replaceAll('\u00a0', ' ');
    if (text !== original.slice(prefix.length).replace(/\*\*([^*]+)\*\*/g, '$1'))
      lines[index] = prefix + text;
  }
  const body = lines.join('\n');
  const refs = $('refs').value.split(/[\s,，]+/).filter(Boolean);
  if (item.body === body && JSON.stringify(item.refs) === JSON.stringify(refs)) return;
  next.sections[section] = { ...item, body, refs, revision: item.revision + 1 };
  changed(next);
}
const standardSections = [
  {"body":"### 0.1 修订记录\n| 版本 | 日期 | 修改人 | 修改内容 | 影响范围 |\n|---|---|---|---|---|\n| V1.0 | | | 初稿 | |\n\n### 0.2 评审记录\n| 角色 | 评审人 | 结论 | 遗留问题 | 日期 |\n|---|---|---|---|---|\n| 业务 | | | | |\n| 产品 | | | | |\n| 设计 | | | | |\n| 技术 | | | | |\n| 测试 | | | | |\n\n### 0.3 关联文档\n- 产品机会/研究材料：\n- 业务流程图：\n- 系统流程图：\n- 原型文件：\n- 技术方案：\n- API 文档：\n- 测试计划：","title":"文档控制","id":"control"},
  {"body":"### 1.1 背景与问题\n- 业务背景：\n- 目标用户当前做法：\n- 核心痛点及证据：\n- 为什么现在解决：\n\n### 1.2 产品定位\n- 一句话定义：\n- 目标用户：\n- 核心价值：\n- 与替代方案的差异：\n\n### 1.3 产品目标与成功指标\n| 目标 | 指标定义 | 基线 | 目标值 | 统计周期 | 数据来源 |\n|---|---|---:|---:|---|---|\n| 用户价值 | | | | | |\n| 业务价值 | | | | | |\n| AI 质量 | | | | | |\n| 成本/效率 | | | | | |\n\n指标必须说明分子、分母、统计口径、排除条件，避免只写“提升体验”。\n\n### 1.4 产品范围\n**本期包含**\n- \n\n**本期不包含**\n- \n\n**后续候选**\n- \n\n### 1.5 关键假设与约束\n| 编号 | 假设/约束 | 验证方式 | 负责人 | 截止日期 | 状态 |\n|---|---|---|---|---|---|","title":"产品概述","id":"overview"},
  {"body":"### 2.1 用户角色与权限\n| 角色 | 目标 | 可查看 | 可创建/编辑 | 可删除/管理 |\n|---|---|---|---|---|\n\n### 2.2 核心使用场景\n| 场景编号 | 触发背景 | 用户目标 | 使用频率 | 成功结果 |\n|---|---|---|---|---|\n\n### 2.3 用户故事\n格式：作为[角色]，我希望[完成某事]，以便[获得价值]。\n- US-001：","title":"用户、角色与场景","id":"users"},
  {"body":"### 3.1 信息架构\n[插入信息架构图或链接]\n\n### 3.2 模块清单\n| 模块编号 | 模块 | 主要职责 | 本期优先级 | 关联页面 |\n|---|---|---|---|---|","title":"产品结构与导航","id":"interaction"},
  {"body":"| 功能编号 | 功能名称 | 用户价值 | 优先级 | 版本 | 状态 | 流程编号 | 页面编号 |\n|---|---|---|---|---|---|---|---|\n| FR-001 | | | P0/P1/P2 | | | FL-001 | P-001 |","title":"功能需求总表","id":"scope"},
  {"body":"> 每个可独立开发、测试和验收的功能单元建立一节。不要把多个独立功能塞进一段描述。\n\n### 5.X [功能名称]\n**功能编号：** FR-XXX  \n**需求来源：** UR-XXX / US-XXX  \n**优先级：** P0 / P1 / P2  \n**功能目标：**  \n**适用角色：**  \n**前置条件：**  \n**触发方式：**  \n\n#### 输入定义\n| 字段 | 类型 | 必填 | 默认值 | 校验规则 | 示例/说明 |\n|---|---|---|---|---|---|\n\n#### 主流程\n1. \n2. \n3. \n\n#### 业务规则\n| 规则编号 | 条件 | 系统行为 | 优先级 |\n|---|---|---|---|\n\n#### 输出定义\n| 字段 | 类型 | 输出位置/方式 | 是否可编辑 | 说明 |\n|---|---|---|---|---|\n\n#### 交互与状态\n| 状态 | 触发条件 | 页面表现 | 用户可执行操作 |\n|---|---|---|---|\n| 初始 | | | |\n| 处理中 | | | |\n| 成功 | | | |\n| 失败 | | | |\n| 空状态 | | | |\n| 无权限 | | | |\n\n#### 异常与边界\n| 异常编号 | 场景 | 系统处理 | 用户提示 | 是否可重试 |\n|---|---|---|---|---|\n\n#### 权限与审计\n- 权限规则：\n- 是否记录操作日志：\n- 敏感数据处理：\n\n#### 验收标准（Given / When / Then）\n- AC-XXX-01：Given [前置条件]，When [操作]，Then [可观察结果]。\n- AC-XXX-02：\n\n#### 关联交付物\n- 流程：FL-XXX / SF-XXX\n- 页面：P-XXX\n- API：API-XXX\n- 数据字段：DF-XXX\n- 测试：TC-XXX","title":"详细功能需求","id":"requirements"},
  {"body":"### 6.1 AI 能力边界\n- AI 负责：\n- 非 AI 规则逻辑负责：\n- 不允许 AI 决定/执行：\n- 需要人工确认的环节：\n\n### 6.2 模型与服务配置\n| 能力 | 提供商/模型 | 版本 | 输入模态 | 输出模态 | 上下文/限制 | 选择理由 | 备选方案 |\n|---|---|---|---|---|---|---|---|\n\n不得只写“调用大模型”；应明确模型能力、版本、部署/调用方式及替换策略。密钥不得写入 PRD。\n\n### 6.3 AI 输入与上下文\n| 输入项 | 来源 | 格式 | 必填 | 预处理 | 敏感级别 |\n|---|---|---|---|---|---|\n\n- 系统提示词/Prompt 模板编号：\n- 上下文拼装规则：\n- 知识库/RAG 检索策略（如适用）：\n- 工具/函数调用范围（如适用）：\n\n### 6.4 Prompt 与输出约束\n- Prompt 版本与维护人：\n- 输出格式（JSON/Markdown/文本/多模态）：\n- Schema/字段约束：\n- 禁止输出：\n- 输出解析与校验：\n- 格式不合格处理：\n\n### 6.5 AI 质量评估\n| 指标 | 定义/计算口径 | 测试集 | 目标阈值 | 评估方式 | 责任人 |\n|---|---|---|---|---|---|\n| 任务成功率 | | | | | |\n| 事实准确性 | | | | | |\n| 格式合规率 | | | | | |\n| 人工采纳率 | | | | | |\n\n需记录评估集版本、模型版本、Prompt 版本；关键指标应支持回归测试。\n\n### 6.6 AI 失败、重试与人工兜底\n| 场景 | 检测方式 | 自动处理 | 重试上限/间隔 | 人工兜底 | 用户提示 |\n|---|---|---|---|---|---|\n| 超时 | | | | | |\n| 限流/额度不足 | | | | | |\n| 模型不可用 | | | | | |\n| 输出为空/格式错误 | | | | | |\n| 质量不达标 | | | | | |\n\n### 6.7 成本、延迟与容量\n| 指标 | 口径 | 目标/上限 | 监控方式 | 超限策略 |\n|---|---|---|---|---|\n| 单任务成本 | | | | |\n| P50/P95 延迟 | | | | |\n| Token/媒体消耗 | | | | |\n| 并发/队列长度 | | | | |\n\n### 6.8 AI 安全、隐私与风险\n- 用户是否知情并授权：\n- 输入/输出敏感信息处理：\n- 提示词注入与越权防护：\n- 知识来源及引用要求：\n- 内容安全策略：\n- 人工复核条件：\n- 日志保留与脱敏：\n- 数据删除/导出机制：","title":"AI 能力需求（按实际使用填写）","id":"ai"},
  {"body":"### 7.1 数据来源与流向\n[插入数据流图]\n\n### 7.2 数据字典\n| 字段编号 | 字段名 | 类型 | 必填 | 枚举/范围 | 来源 | 存储位置 | 敏感级别 |\n|---|---|---|---|---|---|---|---|\n\n### 7.3 生命周期\n- 创建：\n- 更新：\n- 归档：\n- 删除：\n- 保留期限：\n- 备份/恢复：","title":"数据需求","id":"data"},
  {"body":"| 接口编号 | 服务/系统 | 用途 | 请求方式 | 鉴权 | 超时 | 限流/重试 | 负责人 |\n|---|---|---|---|---|---|---|---|\n\n接口详细定义链接：\n- 请求/响应 Schema：\n- 错误码：\n- 幂等要求：\n- 回调/Webhook：\n- 沙箱与联调方式：","title":"外部接口与集成","id":"apis"},
  {"body":"| 类别 | 需求 | 量化指标/验证方法 |\n|---|---|---|\n| 性能 | | |\n| 可用性 | | |\n| 并发 | | |\n| 安全 | | |\n| 隐私 | | |\n| 兼容性 | | |\n| 可观测性 | | |\n| 可维护性 | | |\n| 可访问性 | | |","title":"非功能需求","id":"nonfunctional"},
  {"body":"| 事件编号 | 事件名 | 触发时机 | 属性 | 用途 |\n|---|---|---|---|---|","title":"埋点与运营分析","id":"analytics"},
  {"body":"- 功能测试范围：\n- 异常/边界测试：\n- AI 评估与回归：\n- 安全与隐私测试：\n- 性能测试：\n- 灰度/回滚条件：\n- 上线观察指标：","title":"测试与验收","id":"acceptance"},
  {"body":"| 版本 | 目标 | 功能范围 | 依赖 | 风险 | 计划时间 |\n|---|---|---|---|---|---|","title":"版本与发布计划","id":"release"},
  {"body":"| 编号 | 类型 | 描述 | 影响 | 应对/验证 | 负责人 | 状态 |\n|---|---|---|---|---|---|---|","title":"风险、依赖与待决策事项","id":"decisions"},
  {"body":"- 术语表：\n- 参考资料：\n- 流程图：\n- 原型图：\n- 数据/接口 Schema：\n- 评估集与测试报告：","title":"附录","id":"appendix"}
];
function draftSections(brief, standard = false) {
  const b = brief.map(field => field.value + (field.status === '采用假设' ? '（待验证假设）' : ''));
  if (standard) {
    const hints = {
      interaction: '每页使用 ### P-001 页面名（FR-001），注明入口、布局、交互、校验、权限和适用页面状态。',
      scope: '每条需求另起一行，以 FR-001 等编号起首，填写标题、UR、优先级与状态。',
      data: '每项使用 ### DF-001 字段名，记录定义并引用 FR。',
      apis: '每项使用 ### API-001 接口名，记录接口定义并引用 FR。',
      acceptance: '每项使用 ### TC-001 用例名（FR-001），注明步骤、预期、实际结果与结论。'
    };
    const inputs = { overview: [b[0], b[2], b[5]], users: [b[1], b[3]], acceptance: [b[4]] };
    return [...standardSections, {
      id: 'flow', title: '流程附件',
      body: '使用 ### FL-001、### SF-001 或 ### ST-001 标题，写明名称与关联 FR；正文放置 Mermaid 代码块并记录触发条件、参与者、输入输出与异常路径。'
    }].map(({ id, title, body }) => ({
      id, title, body: [...(inputs[id] ?? []), hints[id], body].filter(Boolean).join('\n\n'),
      revision: 1, refs: []
    }));
  }
  const sections = [
    ['overview', '产品概述', b[0]], ['users', '用户与场景', [b[1], b[2], b[3]].filter(Boolean).join('\n\n')],
    ['scope', 'MVP 与功能', b[5]], ['flow', '业务流程', '根据核心场景补充主路径与异常分支。\n\n' + b[3]],
    ['interaction', '页面与交互', '待补充核心页面、操作反馈和失败恢复路径。'],
    ['acceptance', '验收与开放问题', b[4]],
    ['contract', '字段与服务契约', '待确认字段、输入输出与接口边界。'],
    ['errors', '状态、异常与用例', '待验证失败重试、重复提交和状态恢复。'],
    ['decisions', '产品决定与待验证假设', '记录决定、理由、假设及验证方式。'],
    ['stories', '用户场景与独立验收', '记录场景优先级、需求编号、前置条件、操作和预期结果。'],
    ['tasks', '研发任务与依赖', '记录每项任务的关联需求、涉及模块、依赖及验收条件。']
  ];
  return sections.map(([id, title, body]) => ({ id, title, body, revision: 1, refs: [] }));
}
function fixedOutline(workspace) {
  const template = draftSections(workspace.brief, workspace.template === 'ai-pm-v1');
  const current = new Map(workspace.sections.map(item => [item.id, item]));
  const known = new Set(template.map(item => item.id));
  return [...template.map(item => current.has(item.id) ? { ...current.get(item.id), title: item.title } : item),
    ...workspace.sections.filter(item => !known.has(item.id))];
}

function markdownPreview(body, editable = false) {
  const inline = value => escape(value).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  const edit = index => editable ? ' contenteditable="plaintext-only" data-line="' + index + '"' : '';
  let offset = 0;
  return body.split(/(\n\n+)/).map((block, index) => {
    const line = offset;
    offset += (block.match(/\n/g) ?? []).length;
    if (index % 2) return '';
    const heading = /^(#{1,4}) (.+)$/.exec(block);
    if (heading) {
      const level = Math.min(heading[1].length + 2, 6);
      return `<h${level}${edit(line)}>${inline(heading[2])}</h${level}>`;
    }
    const lines = block.split('\n');
    if (lines.every(value => /^[-*] /.test(value))) {
      return '<ul>' + lines.map((value, i) => '<li' + edit(line + i) + '>' + inline(value.slice(2)) + '</li>').join('') + '</ul>';
    }
    return '<p>' + lines.map((value, i) => editable ? '<span' + edit(line + i) + '>' + (inline(value) || '<br>') + '</span>' : inline(value)).join('<br>') + '</p>';
  }).join('');
}

let projectFilter = 'active';
const homeActions = [
  ['需求梳理', '继续需求摘要', 1], ['生成 PRD', '从确认的摘要起草', 1],
  ['完善优化', '打开 PRD 编辑器', 2], ['方案交付', '查看评审和导出', 3]
];

function render() {
  stopAiHome.append(stopAiButton);
  clearAttachmentPreviews();
  document.body.dataset.page = page;
  $('project').textContent = page ? project.name : '';
  $('title').textContent = page ? labels[page] : '让产品想法，快速变成可落地的 PRD';
  renderStudioNavigation($('nav'), { page, projectId: project?.id });
  const view = $('screen');
  if (page === 0) {
    $('title').innerHTML = '让产品想法，快速<span>变成可落地</span>的 PRD';
    const active = projects.filter(item => !item.archived_at);
    const completed = active.filter(item => item.studio_completed).length;
    const shown = projects.map((item, index) => ({ item, index }))
      .filter(({ item }) => projectFilter === 'archived' ? item.archived_at : !item.archived_at).slice(0, 8);
    view.innerHTML = `<div class="home-layout"><div class="home-main">
      <section class="home-hero" aria-labelledby="home-title">
      <div class="home-hero-copy"><h1 id="home-title">让产品想法，快速<span>变成可落地</span>的 PRD</h1>
      <p>AI 需求梳理 · PRD 生成 · 内容优化 · 方案交付</p></div>
      <div class="prd-art" aria-hidden="true"><b>PRD</b><i></i><i></i><i></i></div>
      <form id="new-project"><div class="idea-bar"><span class="idea-spark" aria-hidden="true">✦</span><input name="idea" aria-label="产品想法" placeholder="描述你的产品想法，例如：做一个 AI 短视频创作工作台…" required maxlength="2000"><button class="primary" type="submit" aria-label="开始需求澄清">→</button></div>
      <details class="name-field"><summary>设置项目名称</summary><label>项目名称<input name="name" maxlength="120" placeholder="默认取产品想法的开头"></label></details></form></section>
      <nav class="quick-grid" aria-label="工作流程">${homeActions.map(([title, summary], index) =>
        button(`<span class="quick-icon">${icon(['chat','document','edit','package'][index])}</span><strong>${title}</strong><small>${summary}</small>`, 'quick-' + index)).join('')}</nav>
      <section id="recent-projects" class="recent stack"><header class="dashboard-heading"><h2>最近项目</h2>
      <div class="row" aria-label="项目筛选">${button('未归档', 'filter-active', projectFilter === 'active')}${button('已归档', 'filter-archived', projectFilter === 'archived')}</div></header>
      ${shown.map(({item, index}) => {
        const stage = item.studio_completed ? '已交付' : labels[item.studio_stage] ?? labels[1];
        const saved = item.studio_saved_at ? '更新 ' + dateLabel(item.studio_saved_at) : '暂无保存时间';
        return `<div class="recent-project">${button(`<span class="project-icon" aria-hidden="true">▤</span><span><strong>${escape(item.name)}</strong><small>${escape(saved)}</small></span><span class="project-stage">${item.archived_at ? '已归档' : escape(stage)}</span>`, 'open-' + index)}
          <button type="button" class="delete-project" data-action="delete-${index}" aria-label="删除项目 ${escape(item.name)}">删除</button></div>`;
      }).join('') || '<p>当前筛选下暂无项目。</p>'}</section></div>
      <aside class="home-aside stack"><section class="panel"><h2>项目概览</h2><div class="metrics"><div><b>${projects.length}</b><small>项目总数</small></div><div><b>${active.length-completed}</b><small>进行中</small></div><div><b>${completed}</b><small>已交付</small></div></div></section>
      <section class="panel"><h2>快速模板</h2><div class="stack">${button('AI PM V1.0 标准模板', 'newidea')}<a href="./?project=demo-resume">AI 简历工作台 · 完整示例</a></div></section>
      <section class="panel"><h2>最近动态</h2><div class="stack">${projects.filter(item => item.studio_saved_at).slice(0, 4).map(item =>
        button(`<strong>${escape(item.name)}</strong><small>${escape(dateLabel(item.studio_saved_at))} 更新工作稿</small>`,
          'open-' + projects.indexOf(item))).join('') || '<p>暂无保存记录。</p>'}</div></section>
      </aside></div>`;
    return;
  }
  if (page === 1) {
    const summary = state.brief.map(field => splitSummary(field.value));
    const pendingCount = summary.reduce((total, field) => total + field.pending.length, 0);
    view.innerHTML = `${steps(0)}<div class="grid clarify"><section class="panel"><h2>需求对话</h2>
      <div class="brief-conversation" role="log" aria-label="需求修改记录">
      <p class="bubble">告诉我想改什么。比如「目标用户改为应届生，首版只支持 PDF 导出」，我会更新右侧摘要。</p>
      ${state.chat.map(message => typeof message === 'string' ? `<p class="bubble answer">${escape(message)}</p>` :
        `<p class="bubble${message.role === 'user' ? ' answer' : ''}">${escape(message.text)}</p>`).join('')}</div>
      <label>修改需求<textarea id="message" maxlength="2000"></textarea></label>${attachmentControls("message")}<div class="row">${button('发送并更新摘要', 'send', true)}
      ${state.brief.slice(1).some(needsSummary) ? button('补全摘要','clarify-ai') : ''}</div>
      <p class="assistant-hint">发送或补全摘要会调用 离线示例。</p><div class="ai-progress-row"><p id="clarify-feedback" class="assistant-hint" role="status"></p><div id="stop-ai-slot"></div></div>
      </section><section class="panel brief-paper"><header><h2>需求摘要</h2><small>${state.brief.slice(1).some(needsSummary) ? '待补全' : state.brief.some(field => field.value && !['已确认','采用假设'].includes(field.status)) ? '待确认' : '已确认'}</small></header>
      <article class="brief-document" aria-label="当前需求摘要">
      ${fields.map((label, i) => {
        const { main, pending } = summary[i];
        return `<section><h3>${label}</h3>${main ? markdownPreview(main) :
          `<p class="assistant-hint">${pending.length ? '见待确认事项' : '待补充'}</p>`}</section>`;
      }).join('')}
      </article>
      ${pendingCount ? `<details class="assistant-disclosure"><summary>待确认事项（${pendingCount}）</summary>
        <ul>${summary.flatMap(({ pending }, i) => pending.map(item => `<li><strong>${fields[i]}</strong> · ${escape(item)}</li>`)).join('')}</ul>
      </details>` : ''}
      <details class="assistant-disclosure"><summary>研究资料与来源</summary><label>可选研究资料<textarea id="research">${escape(state.research)}</textarea></label>${button('保存资料', 'brief')}</details>
      <div class="row">${state.brief.some(field => field.value && !['已确认','采用假设'].includes(field.status)) ? button('确认当前摘要', 'adopt-summary') : ''}
      ${state.sections.length ? button('补齐固定目录', 'generate', true) : button('用 离线示例 起草', 'generate-ai', true) + button('使用空白标准模板', 'generate')}</div>
      ${state.sections.length ? '<p class="assistant-hint">摘要更新后，可在 PRD 编辑页按需修改已有正文。</p>' : ''}</section></div>`;
    showAttachments('message');
    placeStopAiButton();
    return;
  }
  if (page === 2) {
    const item = state.sections[section];
    const outlineFixNeeded = JSON.stringify(fixedOutline(state)) !== JSON.stringify(state.sections);
    view.innerHTML = `<div class="editor-breadcrumb">${button('← 返回','page-1')}<span>/</span><strong>PRD 编辑 · ${escape(project.name)}</strong><small>工作稿 r${state.draftRevision}</small></div>
      <div class="grid editor"><aside class="panel editor-directory"><h2>PRD 目录</h2><div class="stack">
      ${state.sections.map((entry, i) => button(`<span aria-hidden="true">${section === i ? '⌄' : '›'}</span> ${state.template === "ai-pm-v1" ? i : i+1}. ${escape(entry.title)}`, 'section-' + i, section === i)).join('')}</div></aside>
      <section class="panel editor-paper"><div class="row toolbar editor-tabs">${button('正文', 'mode-0', !preview && !outline)}${button('大纲','mode-1',outline)}${button('预览','mode-2',preview)}<span class="toolbar-spacer"></span>${button('保存', 'save')}
      ${state.template !== "ai-pm-v1" ? button("升级到 AI PM V1.0", "upgrade") : ""}${outlineFixNeeded ? button('补齐固定目录', 'fill-outline') : ''}${button('下载工作稿', 'draftmd', true)}${button('提交审核', 'check')}</div>
      ${!outline && !preview ? `<div class="row manuscript-tools">${button(editing ? '查看正文' : '编辑正文', 'edit')}
        <span class="toolbar-spacer"></span><small>${editing ? '直接点击正文修改' : '正文'}</small></div>` : ''}
      <div class="manuscript"><h2>${outline ? '文档大纲' : preview ? escape(project.name) : (state.template === "ai-pm-v1" ? section : section+1)+'. '+escape(item.title)}</h2>
      ${outline ? `<ol class="outline">${state.sections.map((entry,i) => `<li>${button(escape(entry.title),'section-' + i)}</li>`).join('')}</ol>` : preview ? state.sections.map((entry,i) => `<section><h3>${state.template === "ai-pm-v1" ? i : i+1}. ${escape(entry.title)}</h3>${markdownPreview(entry.body)}</section>`).join('') :
        editing ? `<div id="body" class="inline-manuscript" aria-label="可编辑正文">${markdownPreview(item.body, true)}</div>
        <details class="assistant-disclosure"><summary>章节引用</summary><label>章节引用 ID<input id="refs" value="${escape(item.refs.join(', '))}"></label></details>` : markdownPreview(item.body)}</div>
      <footer><small>章节 r${item.revision}</small><small>${[...item.body.trim()].length} 字符</small></footer></section>
      <aside class="panel assistant-panel"><header class="assistant-heading"><h2>AI 助手</h2></header>
      <div class="assistant-thread" id="assistant-review" tabindex="-1" aria-label="修改提案">
      ${proposal ? proposalMarkup() :
      `<p class="assistant-hint">输入修改要求，先预览，再应用到正文。</p>
      ${state.example || project.name === exampleName ? button('预览脚本和分镜首版', 'script-only') : ''}`}
      ${assistantMessages.length && !assistantMessages.at(-1).user ? `<p class="assistant-hint" role="status">${escape(assistantMessages.at(-1).text)}</p>` : ''}
      ${assistantMessages.length ? `<details class="assistant-disclosure"><summary>对话记录</summary><ol>
      ${assistantMessages.map(message => `<li><small>${message.user ? '你' : '助手'}${message.chapter ? ' · ' + escape(message.chapter) : ''}</small><p>${escape(message.text)}</p></li>`).join('')}
      </ol></details>` : ''}
      ${state.research?.trim() ? `<details class="assistant-disclosure"><summary>项目资料与来源</summary><p>${escape(state.research)}</p></details>` : ''}
      <details class="assistant-disclosure"${researchTasks && !proposal ? ' open' : ''}><summary>引用研究记录</summary>
      ${proposal ? '<p>处理当前提案后可选择研究记录。</p>' : researchTasks ? (researchTasks.length ?
        `<label for="research-task">当前项目的研究任务</label><select id="research-task">${researchTasks.map((task, i) =>
          `<option value="${i}">${escape(task.name)}</option>`).join('')}</select>
          <label>研究结论（可选）<textarea id="research-conclusion" rows="3" maxlength="2000" placeholder="粘贴或填写你已核实的研究结论"></textarea></label>${button('预览引用', 'cite-research')}`
        : '<p>当前项目暂无研究任务。</p>') : button('加载当前项目的研究记录', 'load-research')}
      </details>
      </div>
      <form id="assistant-form" class="assistant-composer">
      <p class="assistant-hint">发送或扩写会将需求摘要和相关章节发送给 离线示例，消耗 API 额度。</p>
      <details class="assistant-disclosure"><summary>扩写已有正文</summary><div class="row">${button('扩写本章', 'expand-section')}${button('扩写整份 PRD', 'expand-document')}</div></details>
      <details class="assistant-disclosure assistant-shortcuts"><summary>快捷建议</summary><div class="row assistant-topics">${assistantTopics.map((title, i) => button(title,'suggest-' + i)).join('')}</div></details>
      <details class="assistant-disclosure"><summary>本地批量修改</summary><p>每章另起一行，例如<br>【业务流程】追加：保存失败后保留输入<br>【验收与开放问题】追加：验证失败后可重试</p>${button('按本地指令生成提案','instruct')}</details>
      ${attachmentControls("assistant-input")}
      <div class="assistant-input-row"><textarea id="assistant-input" aria-label="向助手发送修改指令" placeholder="例如：展开 MVP，逐项补充操作和验收条件" rows="2" maxlength="2000">${escape(assistantInput)}</textarea><button class="primary" aria-label="发送给 离线示例">→</button></div>
      <div id="stop-ai-slot" class="assistant-stop-slot"></div></form></aside></div>`;
    showAttachments('assistant-input');
    placeStopAiButton();
    return;
  }
  const snapshot = state.snapshots[selected ?? state.snapshots.length - 1];
  const review = state.review?.revision === state.draftRevision ? state.review : undefined;
  const published = state.snapshots.find(item => item.sourceRevision === state.draftRevision);
  const ready = reviewPassed(review) && !published;
  const aiReview = published?.gateReview ?? review?.aiReview;
  const passedGates = aiReview?.gates.filter(gate => gate.result === '通过').length ?? 0;
  const totalGates = aiReview?.gates.length ?? gates.length;
  view.innerHTML = `<div class="delivery-breadcrumb">${button('← 返回 PRD 编辑', 'page-2')}<span>${escape(project.name)}</span></div>
    ${steps(3, [state.brief.every(field => !field.value || ['已确认', '采用假设'].includes(field.status)) ? 0 : -1,
      state.sections.length ? 1 : -1, (published || ready) ? 2 : -1, published ? 3 : -1])}<div class="grid delivery">
    <section class="panel delivery-hero">
      <div class="delivery-art" aria-hidden="true"><div><b>PRD</b><i></i><i></i><i></i></div></div>
      <h2>生成完整交付方案</h2>
      <p>PRD 文档 · 流程图 · 交互原型 · 研发交接</p>
      ${ready ? button('生成交付快照（含交互原型）', 'publish', true) : ''}
    </section>
    <section class="panel delivery-overview">
      <header class="dashboard-heading"><h2 class="delivery-card-title">${icon("package")}交付内容</h2><small>${snapshot ? '所选快照 ' + escape(snapshot.id) : '当前工作稿'}</small></header>
      <ul class="delivery-list"><li>PRD 文档</li><li>流程与 Mermaid 源码</li>
      <li>${snapshot ? (snapshot.prototype ? '可交互 HTML 原型' : '页面规格') :
        state.prototype?.revision === state.draftRevision ? '可交互 HTML 原型' : '页面规格 · 可另行生成交互原型'}</li>
      <li>研发交接、接口与数据字典、测试及追溯</li><li>评审清单（Markdown）</li></ul>
    </section>
    <section class="panel delivery-versions"><h2 class="delivery-card-title">${icon("history")}版本管理</h2>
    <div class="stack versions">
      ${button(`<strong>当前工作稿</strong><span>r${state.draftRevision}</span><small>未发布稿可导出</small>`, 'draftversion', !snapshot)}
      ${state.snapshots.map((item, index) => button(`<strong>${escape(item.id)}</strong><span>${index === state.snapshots.length-1 ? '当前正式版' : '历史版本'}</span><small>${escape(dateLabel(item.publishedAt))}</small>`, 'version-' + index, snapshot === item)).reverse().join('')}
      ${draftHistory.map(item => `<a class="button" href="./?project=${encodeURIComponent(project.id)}&stage=3#历史工作稿">
        <strong>历史工作稿</strong> <span>r${item.revision}</span> <small>${escape(dateLabel(item.savedAt))}</small></a>`).join('')}
      ${!draftHistory.length && !state.snapshots.length ? '<small>新工作稿修订保存后，上一版会保留在这里。</small>' : ''}
    </div></section>
    <section class="panel delivery-review"><header><h2 class="delivery-card-title">${icon("shield")}审核结果</h2><small>工作稿 r${state.draftRevision}</small></header>
    ${state.template === 'ai-pm-v1' && repairPageReferences(state.sections).repaired.length
      ? button('补齐明确的页面引用', 'linkrefs') : ''}
    <p>${published ? '此工作稿已生成交付快照 ' + escape(published.id) : ready ? '交付稿评审通过，可以生成交付快照。' :
      aiReview ? '现有评审意见可在本页查看，也可在此修复。' :
      '工作稿可直接下载。可按需运行 AI 评审，结果可在本页查看。'}</p>
    ${proposal ? `<details class="review-details" id="delivery-proposal"><summary>查看待处理提案</summary>
      <div id="assistant-review" tabindex="-1">${proposalMarkup()}</div></details>` :
      !published && !ready ? (aiReview ? `<details class="review-details"><summary>统一修复规则</summary>
        <label for="delivery-repair-rules">本轮所有相关章节共用的规则</label>
        <textarea id="delivery-repair-rules" rows="5" maxlength="700" style="width:100%">${escape(state.deliveryRules ?? suggestRepairRules(aiReview))}</textarea>
        ${button('按统一规则起草修复', 'repair', true)}</details>` : button('运行 AI 评审', 'gatecheck', true)) : ''}
    <div class="ai-progress-row"><p id="delivery-feedback" role="status" aria-live="polite"></p><div id="stop-ai-slot"></div></div>
    <div class="delivery-review-body">
      <div class="delivery-ring"><svg viewBox="0 0 108 108" aria-hidden="true">
        <circle cx="54" cy="54" r="47" pathLength="100"></circle>
        <circle cx="54" cy="54" r="47" pathLength="100" stroke-dasharray="${totalGates ? passedGates / totalGates * 100 : 0} 100"></circle>
      </svg><div>
        <strong>${aiReview ? passedGates + ' / ' + totalGates : '—'}</strong><small>AI 评审通过</small>
      </div></div>
      <ul class="delivery-checklist">
      ${(aiReview?.gates ?? []).map(gate => `<li data-state="${gate.result === '通过' ? 'done' : 'pending'}">${escape(gate.name)}<small>${escape(gate.result)}</small></li>`).join('') || '<li>等待 AI 评审</li>'}
      </ul>
    </div>
    <details class="review-details"><summary>规则检查与 AI 评审依据</summary>
    ${review?.checks ? `<h3>规则检查 · ${review.checks.filter(check => !check.issues.length).length} / ${review.checks.length} 通过</h3>` : ''}
    ${review?.checks ? `<ul>${review.checks.map(check => `<li>${escape(check.label)} · ${check.issues.length ? '有待修正项' : '通过'}
      ${check.issues.length ? `<ul>${check.issues.map(issue => `<li>${issue.index == null ? escape(issue.message) : button(escape(issue.message), 'locate-' + issue.index)}${issue.fix ? `<p>${escape(issue.fix)}</p>` : ''}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>` :
      (review?.issues.map(issue => button(escape(issue.message), 'locate-' + issue.index)).join('') ?? '')}
    ${aiReview ? `<section><h3>AI 评审依据 · ${escape(aiReview.evaluator ?? '模型未记录')}</h3><ul>${aiReview.gates.map((gate, index) =>
      `<li><strong>Gate ${index + 1} · ${escape(gate.name)} · ${escape(gate.result)}</strong>
      ${gate.reason ? `<p>${escape(gate.reason)}</p>` : ''}</li>`).join('')}</ul></section>` : ''}
    </details>
    ${ready ? `
      <details class="review-open-details"><summary>添加开放问题（可选）</summary>
        <label>问题<textarea id="review-open" rows="2" maxlength="1000"></textarea></label>
        <div class="review-open-fields"><label>责任方<input id="review-owner" maxlength="120"></label><label>处理日期<input id="review-due" type="date"></label></div>
      </details>` : ''}
    ${state.template === 'ai-pm-v1' && projectArtifacts(state.sections).artifacts.some(item => item.section === 'interaction')
      ? `<div class="row">${button(state.prototype?.revision === state.draftRevision ? '重新生成交互原型' : '生成交互原型', 'prototype')}</div>` : ''}
    ${published ? '' : `<div class="row">${aiReview ? button('重新运行 AI 评审', 'gatecheck') : ''}</div>`}
    </section>
    <section class="downloads delivery-export" aria-label="交付包导出">
      <ul class="package-formats" aria-label="ZIP 内含的 PRD 格式">
        ${[['W','Word','可编辑文档','word'],['PDF','PDF','阅读与打印','pdf'],['M↓','Markdown','PRD 正文','markdown'],['{ }','JSON','结构化数据','json']].map(([icon, title, hint, kind]) =>
          `<li><span class="format-icon ${kind}" aria-hidden="true">${icon}</span><span><strong>${title}</strong><small>${hint}</small></span></li>`).join('')}
      </ul>
      <div class="delivery-export-action">${button(`<strong>${icon("download")} ${snapshot ? '下载正式交付包（ZIP）' : '下载工作稿（Markdown）'}</strong><small>${snapshot ? escape(snapshot.id) + ' · 正式快照' : '无需评审 · r' + state.draftRevision}</small>`, snapshot ? 'zip' : 'draftmd', true)}
      ${project.id === resumeExample.project.id ? '<a href="./resume-example.zip" download>下载示例原始交付包（ZIP）</a>' : ''}</div>
    </section>
</div>`;
}

function proposalMarkup() {
  return proposal?.changes ? `<div class="suggestion proposal"><strong>${escape(proposal.title ?? '多章修改提案')}</strong>
      ${proposal.changes.map((change, i) => {
        const current = state.sections.find(item => item.id === change.id);
        const conflict = current?.revision !== change.revision;
        return `<details${conflict || (proposal.changes.length === 1) ? ' open' : ''}><summary>${escape(change.title)} · ${conflict ? '正文已变化' : 'r' + change.revision}</summary>
      <h4>原文</h4>${markdownPreview(change.before)}<h4>建议稿</h4>${markdownPreview(change.body)}
      ${conflict ? (current ? `<label>合并稿（从当前正文开始）<textarea id="merge-${i}" rows="7">${escape(current.body)}</textarea></label>
      ${button('预览合并稿', 'merge-' + i)}` : '<p>章节已移除，请丢弃提案。</p>') : proposal.repairRules ? '' : button('应用本章', 'apply-' + i)}</details>`;
      }).join('')}
      <div class="row">${button('应用剩余章节', 'apply', true)}${button('丢弃剩余提案', 'discard')}</div></div>` : `<div class="suggestion proposal"><strong>${escape(state.sections.find(entry => entry.id === proposal.id)?.title)} · 提案</strong><p>基于章节 r${proposal.revision}</p>
      ${proposal.before ? `<p>原文：<del>${escape(proposal.before)}</del></p><p>替换为：${escape(proposal.after || '（删除）')}</p>` : markdownPreview(proposal.addition)}
      ${proposal.source ? `<p><a href="${escape(proposal.source)}" target="_blank" rel="noopener">查看原始研究记录</a></p>` : ''}
      <div class="row">${button('应用', 'apply', true)}${button('丢弃', 'discard')}</div></div>`;
}

function suggestRepairRules(review) {
  const evidence = review.gates.filter(gate => gate.result !== '通过').map(gate => gate.reason).join('\n');
  if (!/FL-002/.test(evidence) || !/P-002/.test(evidence) || !/采纳/.test(evidence) || !/忽略/.test(evidence)) return '';
  return [
    '至少明确采纳或忽略一条后即可生成；未处理和失败条目不合并，其对应原文保留。全部明确忽略时生成原文。',
    '返回对照页或生成失败重试时保留已完成的选择。修改选择后，旧结果标为待重新生成，重新生成后才可复制新结果。',
    '对照页显示分析中和失败状态，并提供重试入口。单条分析失败可单条重试，期间保留其他条目的选择。',
    '改写只调整表达，不得新增无原文依据的数字、职责、成果、公司、职称或时间。逐条附证据；缺证时保留原文并提示核对，不自动合并。验收覆盖有证据的润色可采纳、无依据的数字或职责不得合并。同步修订需求、流程、页面和测试，删除冲突旧条款。'
  ].join('\n');
}

function showDeliveryProposal() {
  render();
  const details = $('delivery-proposal');
  if (details) {
    details.open = true;
    details.querySelector('summary').focus();
  }
}

async function generatePrototype(next) {
  const pages = projectArtifacts(next.sections).artifacts.filter(item => item.section === 'interaction');
  if (!pages.length) throw new Error('请先在产品结构与导航章填写编号页面。');
  const navigation = pages.map(item => item.id + ' ' + item.title).join('；').slice(0, 1800);
  const targets = pages.map(({ id, title, content }) => ({ id, title, body: content.slice(0, 2400) }));
  const result = await runSectionBatches(targets, 2, sections => api('/api/studio-ai', 'POST', {
    mode: 'prototype', sections, context: navigation,
    instruction: '按页面规格生成可操作的离线交互原型。每章 body 必须是对象 {layout,fields,actions}。layout 仅 editor（编辑与实时预览）、gallery（选项卡片，候选用 select 表示）、analysis（输入与关键词结果）、export（导出）、form（普通表单）。首个动作应为主操作。fields 项为 {key,label,kind,required,options}，kind 仅 text、textarea、select，select 的 options 为数组；key 用小写英文字母、数字、下划线，并加页面编号前缀防止重复。actions 项为 {label,kind,target,feedback,validate}，kind 仅 navigate、feedback、download、analyze。analyze 用本页岗位或对照文本检查其他页面已填内容。navigate 的目标用页面目录里的 P 编号；feedback 写明确的模拟结果，validate 为 true 时检查本页必填。按实际页面设计控件和按钮，连通核心流程。真实模型、持久化服务和业务接口均用离线演示行为。每个页面都必须返回。'
  }), (batch, total) => status('正在生成交互原型（' + batch + '/' + total + '）…'));
  return validatePrototype(pages, result.changes.map(({ id, body }) => ({
    ...JSON.parse(body.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '')), id
  })));
}

async function evaluateDraft(next, repairRules = next.deliveryRules ?? '') {
  const criteria = [
    '问题、目标用户、首版范围、目标与验证方法是否可用于研发讨论。访谈、实测基线与竞品报告可列为后续验证。',
    '需求、AI 规则和验收条件是否具体且一致',
    '主流程、异常路径和状态变化是否完整',
    '页面结构、交互、状态、权限与需求是否对应',
    '研发能否从现有范围、流程、页面及用例理解目标。记录具体待决策项；只有当前核心路径无法定义时才阻塞。',
    '检查是否描述了适用的验收方法及发布风险。未执行的测试、质量和回滚演练记为后续验证，可通过文档评审。不得给出真实产品已发布或实测通过的结论。'
  ];
  const targets = gates.map((name, index) => ({
    id: 'gate-' + index, title: name,
    body: '评审标准：' + criteria[index] + '\n\n' +
      reviewEvidence[index].map(id => next.sections.find(item => item.id === id)).filter(Boolean)
        .map(item => '### ' + item.title + '\n' + item.body.slice(0, Math.floor(7200 / reviewEvidence[index].length))).join('\n\n')
  }));
  const result = await runSectionBatches(targets, 2, sections => api('/api/studio-ai', 'POST', {
    mode: 'review', sections,
    context: repairRules ? '本轮统一规则供对照。仍须检查正文是否实际采用：\n' + repairRules : '',
    instruction: '逐项评审研发交付草稿。每项都必须返回，body 第一行仅写通过、待补充、阻塞三者之一。理由最多三条，优先写会让核心流程无法实现或验收结果不唯一的冲突，并给出相关编号。正文只要已采用唯一可执行的首版默认值，即可据此评审，不要求另行确认。不因页面路由形态、文件命名、尚未实测的性能或访谈证据等细节降级，除非确实影响核心权限、流程或验收。重复问题仅在最直接负责的评审项完整记录，其他项简要引用。摘录截断不能作为缺失证据。后续验证合并成一句，不编造结果。'
  }), (batch, total) => status('AI 正在评审（' + batch + '/' + total + '）…'));
  const results = new Map(result.changes.map(item => [item.id, item.body]));
  const decisions = targets.map(({ id, title }) => {
    const match = /^(通过|待补充|阻塞)\r?\n([\s\S]+)$/.exec(results.get(id)?.trim() ?? '');
    if (!match) throw new Error('AI 评审结论格式不完整，请重新运行评审。');
    return { name: title, result: match[1], reason: match[2].trim() };
  });
  next.review.aiReview = { evaluator: result.model, reviewedAt: new Date().toISOString(), gates: decisions,
    notes: '评审模型：' + result.model + '。结论适用于交付稿，实际测试与发布验收需以后续证据为准。' };
}

const reviewEvidence = [
  ['overview', 'users', 'scope'],
  ['scope', 'requirements', 'ai', 'acceptance'],
  ['flow', 'requirements'],
  ['interaction', 'users', 'requirements'],
  ['scope', 'requirements', 'flow', 'interaction', 'apis', 'contract', 'data', 'acceptance', 'decisions'],
  ['acceptance', 'release', 'nonfunctional', 'ai']
];

function checkDraft(next) {
    const ids = new Set(next.sections.map(item => item.id));
    const acceptanceBody = next.sections.find(item => item.id === 'acceptance')?.body ?? '';
    const expected = draftSections(next.brief, next.template === 'ai-pm-v1');
    const checks = [
      { label: '必备章节与正文', issues: [
        ...expected.filter(item => !ids.has(item.id)).map(item => ({ message: '缺少「' + item.title + '」，请返回需求澄清补齐章节' })),
        ...next.sections.flatMap((item, index) => item.body.trim() ? [] : [{ index, message: item.title + '缺少正文' }])
      ] },
      { label: '章节引用', issues: next.sections.flatMap((item, index) =>
        item.refs.some(ref => !ids.has(ref)) ? [{ index, message: item.title + '的引用无效' }] : []) },
      { label: '编号需求的验收覆盖', issues: next.sections.flatMap((item, i) =>
        item.id === 'scope' && next.template !== 'ai-pm-v1' ? [...item.body.matchAll(/^(FR-\d+)\s/gm)]
        .filter(([, id]) => !acceptanceBody.split(/\r?\n/).some(line =>
          /^AC-\d+\b/.test(line) && new RegExp('\\b' + id + '\\b').test(line)))
        .map(([, id]) => ({ index: i, message: id + '缺少编号验收条件' })) : []) }
    ];
    if (next.template === 'ai-pm-v1') checks.push(...standardChecks(next.sections));
    next.review = { revision: next.draftRevision, checks, issues: checks.flatMap(check => check.issues) };
  }

async function act(action) {
  const [command, arg] = action.split('-');
  const index = Number(arg);
  if (command === 'filter') {
    projectFilter = arg;
    render();
    return;
  }
  if (command === 'newidea') {
    document.querySelector('#new-project input[name="idea"]')?.focus();
    return;
  }
  if (command === 'quick') {
    const target = homeActions[index]?.[2];
    const eligible = item => item && !item.archived_at && (target === 1 || item.studio_stage >= 2);
    const item = eligible(project) ? project : projects.find(eligible);
    if (!item) {
      document.querySelector('#new-project input[name="idea"]')?.focus();
      status(target === 1 ? '输入产品想法开始需求澄清。' : '请先创建项目并生成 PRD。');
      return;
    }
    await open(item.id);
    page = state.sections.length ? target : 1;
    render();
    return;
  }
  if (command === 'open') { await open(projects[index].id); return; }
  if (command === 'delete') {
    const target = projects[index];
    if (!target || !window.confirm('永久删除「' + target.name + '」？\n该项目的 PRD、发布版本和研究任务也会被删除。')) return;
    await api('/api/projects/' + encodeURIComponent(target.id), 'DELETE', { expectedVersion: target.row_version });
    projects = projects.filter(item => item.id !== target.id);
    if (project?.id === target.id) {
      project = undefined;
      state = undefined;
      proposal = undefined;
      assistantMessages = [];
    }
    try { localStorage.removeItem('studio-assistant:' + target.id); } catch { /* Storage may be unavailable. */ }
    render();
    status('已删除项目「' + target.name + '」。');
    return;
  }
  if (command === 'example' && !arg) {
    let item = projects.find(entry => entry.name === exampleName && !entry.archived_at);
    if (!item) {
      item = await api('/api/projects', 'POST', { name: exampleName });
      await loadProjects();
    }
    await open(item.id);
    if (!state.example && !state.sections.length) await applyExample(structuredClone(state), true);
    return;
  }
  if (!state && !(command === 'page' && index === 0)) throw new Error('请先打开一个项目');
  if (!state) return;
  if (command === 'load' && arg === 'research') {
    const tasks = [];
    let cursor;
    do {
      const params = new URLSearchParams({ projectId: project.id });
      if (cursor) params.set('cursor', cursor);
      const result = await api('/api/tasks?' + params);
      tasks.push(...result.items);
      cursor = result.nextCursor;
    } while (cursor);
    researchTasks = tasks.sort((a, b) => b.created_at.localeCompare(a.created_at));
    const editor = $('body');
    if (editor) {
      const draft = structuredClone(state);
      collectSection(draft);
      if (draft.draftRevision !== state.draftRevision) await save(draft);
    }
    render();
    return;
  }
  const next = structuredClone(state);
  if (['page','section','mode','edit','save','check','apply','suggest','discard','instruct','script','cite'].includes(command) && page === 2) collectSection(next);
  if (['page','send','brief','generate','adopt','example','clarify'].includes(command) && page === 1) collectBrief(next);
  if (command === 'example' && arg === 'fill') return applyExample(next);
  if (command === 'adopt') {
    next.brief = next.brief.map(field => field.value && !['已确认','采用假设'].includes(field.status)
      ? { ...field, status: field.status === 'AI 建议' ? '采用假设' : '已确认' } : field);
  }

  if (command === 'send') {
    const message = $('message').value.trim();
    if (!message && !attachments.message.length) return;
    const instruction = message || '依据附图中明确展示的内容补充需求摘要。';
    const imageContext = await recognizeAttachments('message', instruction);
    status('离线示例 正在更新摘要…');
    const targets = fields.map((title, i) => ({ id: 'field-' + i, title, body: next.brief[i].value }));
    const context = targets.map(item => item.title + '：' + item.body).join('\n').slice(0, 3000);
    const result = await runSectionBatches(targets, 2, (batch, _, retry) => api('/api/studio-ai', 'POST', {
      instruction, mode: 'brief', context: [imageContext, context].filter(Boolean).join('\n').slice(0, 3000), sections: batch, retry
    }), (batch, total) => status('离线示例 正在更新摘要（' + batch + '/' + total + '）…'));
    const updated = [];
    for (const { id, body } of result.changes) {
      const i = Number(id.slice(6));
      if (next.brief[i].value === body.trim()) continue;
      next.brief[i] = { value: body.trim(), status: 'AI 建议' };
      updated.push(fields[i]);
    }
    next.chat.push({ role: 'user', text: instruction + (imageContext ? ' [含图片]' : '') }, { role: 'assistant',
      text: updated.length ? '已更新：' + updated.join('、') + '。请核对右侧建议。' : 'AI 未返回可应用的修改。可以指定一个待确认事项，请它给出具体的首版建议。' });
    await save(next);
    attachments.message = [];
    render();
    document.querySelector('.brief-conversation .bubble:last-child')?.scrollIntoView({ block: 'nearest' });
    status(updated.length ? '摘要已更新并保存。' : '本次未生成摘要修改。');
    return;
  }
  if (command === 'cite' && arg === 'research') {
    if (proposal) throw new Error('请先处理当前提案。');
    const task = researchTasks?.[Number($('research-task').value)];
    if (!task) throw new Error('请选择研究记录。');
    const item = next.sections[section];
    const source = '/history?' + new URLSearchParams({ project: project.id, task: task.id });
    if (item.body.includes(source)) throw new Error('当前章节已引用这条研究记录。');
    const conclusion = $('research-conclusion').value.trim();
    const addition = '研究任务：' + task.name + '\n\n研究目标：' + task.goal +
      (conclusion ? '\n\n研究结论（已核实摘录）：' + conclusion : '') +
      '\n\n来源：' + source;
    if (next.draftRevision !== state.draftRevision) await save(next);
    proposal = { id: item.id, revision: item.revision, source, addition, body: item.body.trimEnd() + '\n\n' + addition };
    assistantMessages.push({ user: true, chapter: item.title, text: '引用研究任务「' + task.name + '」' });
    render();
    $('assistant-review').focus({ preventScroll: true });
    return;
  }
  if (command === 'clarify' || (command === 'generate' && arg === 'ai' && next.brief.slice(1).some(needsSummary))) {
    const blanks = fields.map((_, i) => i).filter(i => i > 0 && needsSummary(next.brief[i]));
    if (!blanks.length) throw new Error('摘要已有内容，请确认各字段后再起草。');
    if (!next.brief[0].value) throw new Error('请先填写产品想法。');
    const context = fields.map((label, i) => next.brief[i].value ? label + '：' + next.brief[i].value : '').filter(Boolean).join('\n');
    status('离线示例 正在补充需求建议…');
    const targets = blanks.map(i => ({ id: 'field-' + i, title: fields[i], body: next.brief[i].value }));
    const result = await runSectionBatches(targets, 2, (sections, _, retry) => api('/api/studio-ai', 'POST', {
      mode: 'brief', sections, context: context.slice(0, 3000), retry,
      instruction: '根据产品想法补齐本批每个目标字段。每项都要返回一条具体、可执行的首版建议，用独立完整句子表达建议；具体待确认事项另起一句。不得虚构数据或研究结论，不要仅写待确认。'
    }), (batch, total) => status('离线示例 正在补全摘要（' + batch + '/' + total + '）…'));
    const suggestions = result.changes.filter(change => !needsSummary({ value: change.body }));
    if (!suggestions.length) throw new Error('离线示例 暂未返回具体需求建议，请点「补全摘要」重试。');
    for (const change of suggestions) next.brief[Number(change.id.slice(6))] = { value: change.body.trim(), status: 'AI 建议' };
    await save(next);
    render();
    status('建议已写入摘要，请核对后点击「确认当前摘要」。');
    return;
  }
  if (command === 'upgrade') {
    collectSection(next);
    if (!window.confirm('同编号章节将保留原文并更新标题，其他旧章节保留在目录末尾。确认升级工作稿？')) return;
    next.template = 'ai-pm-v1';
    next.sections = fixedOutline(next);
    changed(next);
    await save(next);
    section = 0;
    editing = false;
    render();
    return;
  }
  if (command === 'generate' || command === 'fill') {
    if (command === 'fill') collectSection(next);
    const missing = required.find(i => needsSummary(next.brief[i]) || !['已确认','采用假设'].includes(next.brief[i].status));
    if (!state.sections.length && missing !== undefined) {
      throw new Error('请先在左侧补充「' + fields[missing] + '」，并确认当前摘要。');
    }
    const ordered = fixedOutline(next);
    if (JSON.stringify(next.sections) !== JSON.stringify(ordered)) changed(next);
    next.sections = ordered;
    next.depth = 'engineering';
    if (arg === 'ai') {
      if (state.sections.length) throw new Error('已有初稿，请在 PRD 助手中使用 离线示例 改稿。');
      const draft = await modelProposal(next.sections,
        '按章节模板起草所有章节，保留编号和引用格式。每条 FR 至少对应一个 ### TC 编号用例；每个 FL/SF/ST 都在自己的标题下带完整 Mermaid 代码块，ST 使用 stateDiagram-v2。可逆细节给出首版默认取值；必须由用户决定的冲突集中记录一次。实际测试结果留空。', 'PRD 初稿', 'draft', next.brief);
      if (draft?.changes.length !== next.sections.length)
        throw new Error('离线示例 未生成全部章节，需求摘要仍在，请重试起草。');
      const bodies = new Map(draft.changes.map(({ id, body }) => [id, body]));
      for (const item of next.sections) item.body = bodies.get(item.id);
      await save(next);
      proposal = undefined;
    }
  }
  if (command === 'model' || command === 'expand') {
    const instruction = command === 'expand'
      ? '把选中范围内的摘要、提示词和薄弱章节扩写成可评审的 PRD 正文。'
      : assistantInput.trim() || (attachments['assistant-input'].length ? '结合附图修改当前章节。' : '');
    if (!instruction) throw new Error('请先填写修改要求。');
    collectSection(next);
    if (next.draftRevision !== state.draftRevision) await save(next);
    const imageContext = command === 'model' ? await recognizeAttachments('assistant-input', instruction) : '';
    const named = next.sections.filter(item => instruction.includes(item.title));
    const target = command === 'expand' && arg === 'section' ? [next.sections[section]]
      : named.length ? named : imageContext ? [next.sections[section]] : next.sections;
    const modelChange = await modelProposal(target, instruction, command === 'expand' ? '扩写提案' : 'AI 修改提案',
      command === 'expand' ? 'expand' : 'edit', next.brief, false, imageContext);
    if (modelChange) proposal = modelChange;
    assistantMessages.push({ user: true, text: instruction });
    assistantInput = '';
    if (imageContext) attachments['assistant-input'] = [];
    render();
    $('assistant-review').focus({ preventScroll: true });
    return;
  }
  if (command === 'suggest' || command === 'instruct' || command === 'script') {
    const item = next.sections[section];
    const addition = assistantTemplates[index];
    if (JSON.stringify(next) !== JSON.stringify(state)) await save(next);
    const instruction = command === 'script' ? scriptOnlyInstruction : command === 'instruct' ? assistantInput.trim() : assistantTopics[index];
    if (!instruction) return;
    assistantMessages.push({ user: true, chapter: item.title, text: instruction });
    try {
      if ((state.example || project.name === exampleName) && instruction.replace(/[。！!]$/, '') === scriptOnlyInstruction) {
        const changes = next.sections.filter(entry => Object.hasOwn(scriptOnlyChanges, entry.id) && entry.body !== scriptOnlyChanges[entry.id])
          .map(entry => ({ id: entry.id, title: entry.title, revision: entry.revision, before: entry.body, body: scriptOnlyChanges[entry.id] }));
        proposal = changes.length ? { title: '脚本和分镜首版 · 提案', changes } : undefined;
        if (!changes.length) assistantMessages.push({ text: '当前章节已符合该示例方案。' });
      } else if (command === 'instruct' && instruction.startsWith('【')) {
        proposal = { changes: chapterChanges(next.sections, instruction) };
      } else {
        const change = command === 'instruct' ? requestedChange(item.body, instruction) : { addition, body: item.body + '\n\n' + addition };
        proposal = { id: item.id, revision: item.revision, ...change };
      }
    } catch (error) {
      assistantMessages.push({ text: error.message + ' 可以试试「追加：支持复制分镜」或「把『脚本』改为『口播脚本』」。' });
    }
    assistantInput = '';
    render();
    $(proposal ? 'assistant-review' : 'assistant-input').focus({ preventScroll: true });
    return;
  }
  if (command === 'merge') {
    collectSection(next);
    if (next.draftRevision !== state.draftRevision) throw new Error('请先保存正文编辑，再预览合并稿。');
    const change = proposal?.changes?.[index];
    const current = state.sections.find(item => item.id === change?.id);
    const draft = $('merge-' + index);
    if (!current || !draft?.value.trim()) throw new Error('请填写合并后的正文。');
    proposal.changes[index] = { ...change, revision: current.revision, before: current.body, body: draft.value };
    if (page === 3) showDeliveryProposal();
    else { render(); $('assistant-review').focus({ preventScroll: true }); }
    return;
  }
  const repairApply = command === 'apply' && (proposal?.deliveryRepair || (page === 3 && proposal?.changes));
  const applied = command === 'apply' && proposal?.changes
    ? (arg === undefined ? proposal.changes : proposal.changes.slice(index, index + 1))
    : null;
  if (command === 'apply') {
    const changes = applied ?? [proposal];
    const targets = changes.map(change => next.sections.find(item => item.id === change?.id));
    if (!changes.length || targets.some((target, i) => !target || target.revision !== changes[i].revision)) {
      if (applied && next.draftRevision !== state.draftRevision) { await save(next); render(); }
      throw new Error(applied ? '章节正文已变化，请在提案中核对并预览合并稿。' : '提案基准已变化，请先保存编辑，再生成新提案。');
    }
    for (const [i, target] of targets.entries()) {
      const change = changes[i];
      target.body = change.body;
      target.revision++;
    }
    changed(next);
  }
  if (repairApply) {
    const baseline = state.review?.revision === state.draftRevision ? state.review : undefined;
    if (next.template === 'ai-pm-v1') {
      const problems = repairRegressions(state.sections, next.sections);
      if (problems.length) throw new Error('提案需要修正，当前稿已保留：' + problems.slice(0, 4).join('、'));
    }
    checkDraft(next);
    await evaluateDraft(next, proposal.repairRules || next.deliveryRules);
    const regressions = (baseline?.aiReview?.gates ?? []).flatMap(gate => {
      const candidate = next.review.aiReview.gates.find(item => item.name === gate.name);
      return gate.result === '通过' && candidate?.result !== '通过'
        ? [gate.name] : [];
    });
    const previousRules = baseline?.checks?.filter(check => !check.issues.length) ?? [];
    for (const check of next.review.checks ?? []) {
      if (check.issues.length && previousRules.some(item => item.label === check.label))
        regressions.push(check.label);
    }
    if (regressions.length) throw new Error('已保留当前工作稿。复评退步项：' + regressions.join('、') + '。可直接下载工作稿。');
    if (proposal.repairRules) next.deliveryRules = proposal.repairRules;
    await save(next);
    const remaining = proposal.changes.filter(change => !applied.includes(change));
    proposal = remaining.length ? { ...proposal, changes: remaining } : undefined;
    page = 3;
    if (remaining.length) showDeliveryProposal();
    else render();
    status(reviewPassed(next.review) ? '已应用修复，交付稿评审通过。' : '已应用修复并更新评审结果。');
    return;
  }
  if (command === 'linkrefs') {
    const { body, repaired } = repairPageReferences(next.sections);
    if (!repaired.length) throw new Error('没有可从功能需求总表唯一匹配的缺失引用。');
    const section = next.sections.find(item => item.id === 'interaction');
    section.body = body;
    section.revision++;
    const currentPrototype = next.prototype?.revision === next.draftRevision ? next.prototype : undefined;
    changed(next);
    if (currentPrototype) next.prototype = { ...currentPrototype, revision: next.draftRevision };
    checkDraft(next);
    await save(next);
    render();
    status('已补齐 ' + repaired.join('、') + ' 的页面引用，规则检查已更新。AI 评审可按需运行。');
    return;
  }
  if (command === 'repair') {
    if (proposal) {
      showDeliveryProposal();
      status('可在右侧应用或丢弃待处理提案。');
      return;
    }
    const repairRules = $('delivery-repair-rules')?.value.trim() ?? '';
    const sectionIds = new Set(next.sections.map(item => item.id));
    const missingSection = draftSections(next.brief, next.template === 'ai-pm-v1')
      .some(item => !sectionIds.has(item.id));
    const invalidRefs = next.sections.some(item => item.refs.some(ref => !sectionIds.has(ref)));
    if (missingSection || invalidRefs) {
      next.sections = fixedOutline(next);
      const restoredIds = new Set(next.sections.map(item => item.id));
      next.sections = next.sections.map(item => {
        const refs = item.refs.filter(ref => restoredIds.has(ref));
        return refs.length === item.refs.length ? item : { ...item, refs, revision: item.revision + 1 };
      });
      changed(next);
    }
    const issues = [...(state.review?.issues ?? [])];
    const artifacts = projectArtifacts(next.sections).artifacts;
    for (const [index, gate] of (state.review?.aiReview?.gates ?? []).entries()) {
      if (gate.result === '通过') continue;
      const evidence = reviewEvidence[index] ?? [];
      const numbered = new Set(artifacts.filter(item => new RegExp('\\b' + item.id + '\\b').test(gate.reason)).map(item => item.section));
      // AI rules and detailed requirements lack independently indexed artifacts.
      if (/\bFR-\d+\b/.test(gate.reason)) numbered.add('requirements');
      if (/\b6\.\d+\b/.test(gate.reason)) numbered.add('ai');
      const scoped = evidence.filter(id => numbered.has(id));
      for (const id of scoped.length && !repairRules ? scoped : evidence) {
        const target = next.sections.findIndex(item => item.id === id);
        if (target < 0) continue;
        issues.push({ index: target, message: gate.name + '：' + gate.reason,
          fix: '只处理与本章相关的意见。沿用已有决定；可逆细节采用明确的首版默认。缺实际证据时只写验证方式。' });
      }
    }
    const ids = state.sections.map(item => item.id);
    const locatedIssues = issues.flatMap(issue => {
      const index = issue.fix?.startsWith('只处理') ? issue.index :
        next.sections.findIndex(item => item.id === ids[issue.index]);
      return index >= 0 ? [{ ...issue, index }] : [];
    });
    if (next.draftRevision !== state.draftRevision) await save(next);
    const byIndex = new Map();
    for (const issue of locatedIssues) {
      const group = byIndex.get(issue.index) ?? [];
      group.push(issue);
      byIndex.set(issue.index, group);
    }
    if (repairRules) {
      for (const id of ['requirements', 'flow', 'interaction', 'acceptance', 'ai']) {
        const index = next.sections.findIndex(item => item.id === id);
        if (index >= 0 && !byIndex.has(index)) byIndex.set(index, []);
      }
    }
    const scope = next.sections.find(item => item.id === 'scope');
    const repairBrief = [...next.brief];
    repairBrief[5] = { value: scope?.body ?? '', status: '功能需求总表' };
    const chapters = [...byIndex];
    if (!chapters.length) throw new Error('当前评审意见没有可修改的章节，请先补充评审所需材料。');
    const changes = [], failures = [];
    const trigger = document.querySelector('[data-action="repair"]');
    if (trigger) trigger.disabled = true;
    try {
      for (let start = 0; start < chapters.length; start += 3) {
        const batch = chapters.slice(start, start + 3);
        status('正在起草修复，第 ' + (start + 1) + '–' + (start + batch.length) + ' 章，共 ' + chapters.length + ' 章…');
        const results = await Promise.allSettled(batch.map(([index, group]) => {
          const instruction = ['保留无关正文，只修复以下交付问题。实际测试结果留空。',
            repairRules && ('本轮跨章节统一规则，优先于下面的旧评审描述。与本章相关的规则须直接替换旧条款：\n' + repairRules),
            ...group.map(issue => issue.message + '。' + (issue.fix ?? '按现有需求补齐本章。'))].join('\n');
          return modelProposal([next.sections[index]], instruction.slice(0, 2000), '交付修复', 'repair', repairBrief, true);
        }));
        aiController?.signal.throwIfAborted();
        results.forEach((result, index) => {
          if (result.status === 'fulfilled') changes.push(...(result.value?.changes ?? []));
          else failures.push(next.sections[batch[index][0]].title + '：' + result.reason.message);
        });
      }
    } finally {
      if (trigger) trigger.disabled = false;
    }
    if (repairRules && failures.length) throw new Error('统一修复未完成，未应用任何章节。请重试。' + failures.map(item => item.split('：')[0]).join('、'));
    if (!changes.length) throw new Error(failures.length ? '未生成修复提案。' + failures.join('；') :
      'AI 未生成可应用的修复。请按评审意见补充所需材料后复评。');
    proposal = { title: '交付修复提案', changes, deliveryRepair: true, repairRules };
    showDeliveryProposal();
    status(failures.length ? '已生成部分提案。未完成：' + failures.join('；') : '修复提案已生成。应用全部提案后将自动复评。');
    return;
  }
  if (command === 'check') checkDraft(next);
  if (command === 'prototype') {
    const specs = await generatePrototype(next);
    if (next.snapshots.some(item => item.sourceRevision === next.draftRevision)) {
      next.draftRevision++;
      if (next.review) next.review.revision = next.draftRevision;
    }
    next.prototype = { revision: next.draftRevision, pages: specs };
    await save(next);
    render();
    status('交互原型已生成，可在本页查看。');
    return;
  }
  if (command === 'gatecheck') {
    checkDraft(next);
    await evaluateDraft(next);
    await save(next);
    render();
    status(reviewPassed(next.review) ? '交付稿评审通过，可以生成交付快照。' : '评审未通过，请查看意见并起草修复。');
    return;
  }
  if (command === 'publish') {
    if (next.review?.revision !== next.draftRevision || !reviewPassed(next.review)) throw new Error('当前工作稿须通过规则检查和全部 AI 交付稿评审项。');
    const existing = next.snapshots.findIndex(item => item.sourceRevision === next.draftRevision);
    if (existing === -1) {
      if (!next.review.aiReview) throw new Error('请先运行当前工作稿的 AI 评审。');
      const question = $('review-open').value.trim();
      const owner = $('review-owner').value.trim();
      const due = $('review-due').value;
      if (question && (!owner || !due)) throw new Error('请为开放问题填写责任方和处理日期。');
      const gateReview = next.review.aiReview;
      const hasPages = next.template === 'ai-pm-v1' &&
        projectArtifacts(next.sections).artifacts.some(item => item.section === 'interaction');
      if (hasPages && next.prototype?.revision !== next.draftRevision) {
        const pages = await generatePrototype(next);
        next.prototype = { revision: next.draftRevision, pages };
      }
      next.snapshots.push({ id: next.template === 'ai-pm-v1' ? 'v1.' + next.snapshots.filter(item => item.template === next.template).length + '.0' : 'v0.' + (next.snapshots.length + 1), sourceRevision: next.draftRevision,
        projectId: project.id, name: project.name, depth: next.depth, template: next.template, gateReview, ruleChecks: next.review.checks,
        ...(next.deliveryRules ? { deliveryRules: next.deliveryRules } : {}),
        ...(next.prototype?.revision === next.draftRevision ? { prototype: next.prototype.pages } : {}),
        ...(question ? { openQuestion: { question, owner, due } } : {}),
        publishedAt: new Date().toISOString(), sections: structuredClone(next.sections) });
    }
    await save(next);
    selected = existing === -1 ? next.snapshots.length - 1 : existing;
    render();
    return;
  }
  if (command === 'draftmd' && page === 2) {
    collectSection(next);
    if (next.draftRevision !== state.draftRevision) await save(next);
  }
  if (['md','json','docx','pdf','zip','draftmd'].includes(command)) {
    const snapshot = state.snapshots[selected ?? state.snapshots.length - 1];
    const draft = command.startsWith('draft');
    const format = draft ? command.slice(5) : command;
    const version = draft ? 'draft-r' + state.draftRevision : snapshot.id;
    const path = '/api/studio/' + encodeURIComponent(project.id) +
      (draft ? '/draft.' + format : '/exports/' + version + '.' + format);
    const indicator = document.querySelector(`[data-action="${command}"] small`);
    if (indicator) indicator.textContent = '生成中…';
    let file;
    try {
      const response = await demoFetch(path);
      if (!response.ok) throw new Error();
      file = await response.blob();
    } catch {
      if (indicator) indicator.textContent = '生成失败 · 点击重试';
      throw new Error('体验版提供工作稿 Markdown 下载。');
    }
    if (indicator) indicator.textContent = '可下载';
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'prd-' + version + '.' + format;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (command === 'page' && index > 1 && !next.sections.length) throw new Error('请先生成 PRD 初稿');
  if (JSON.stringify(next) !== JSON.stringify(state)) await save(next);
  if (command === 'page') { page = index; preview = false; outline = false; editing = false; }
  if (command === 'generate' || command === 'fill') { page = 2; section = 0; preview = false; outline = false; editing = false; }
  if (command === 'check') page = 3;
  if (command === 'apply' || command === 'discard') {
    assistantMessages.push({ text: command === 'apply'
      ? (applied ? '已应用并保存：' + applied.map(change => change.title).join('、') : '已应用提案并保存章节。')
      : '已丢弃提案。' });
    const remaining = applied && proposal.changes.filter(change => !applied.includes(change));
    proposal = remaining?.length ? { ...proposal, changes: remaining } : undefined;
  }
  if (command === 'mode') { outline = index === 1; preview = index === 2; editing = false; }
  if (command === 'edit') editing = !editing;
  if (command === 'section' || command === 'locate') { page = 2; section = index; preview = false; outline = false; editing = false; assistantInput = ''; }
  if (command === 'version') selected = index;
  if (command === 'draftversion') selected = -1;
  if (command === 'brief' || command === 'save') status('已保存');
  render();
  if (command === 'generate' && arg === 'ai') status('离线示例 已生成并保存完整初稿。');
  if (command === 'adopt') status('摘要已确认。AI 建议会作为待验证假设进入初稿。');
  if (command === 'brief') status('已保存需求摘要。');
}

async function loadProjects() {
  let cursor;
  const items = [];
  do {
    const result = await api('/api/projects' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
    items.push(...result.items);
    cursor = result.nextCursor;
  } while (cursor);
  projects = sortRecentProjects(items);
}

function sortRecentProjects(items) {
  return items.sort((a, b) => (b.studio_saved_at ?? b.updated_at).localeCompare(a.studio_saved_at ?? a.updated_at));
}

function dateLabel(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).format(new Date(value));
}
$('stop-ai').addEventListener('click', () => {
  if (!aiController) return;
  $('stop-ai').disabled = true;
  aiController.abort();
  status('正在停止 AI 生成…');
});
document.addEventListener('click', event => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action) void guarded(() => act(action));
});
function setAttachmentSize(original) {
  $('attachment-viewer').classList.toggle('original-size', original);
  $('attachment-size').textContent = original ? '适应窗口' : '原图大小';
  $('attachment-size').setAttribute('aria-pressed', String(original));
}
$('attachment-size').addEventListener('click', () => {
  setAttachmentSize($('attachment-size').getAttribute('aria-pressed') !== 'true');
});
$('attachment-viewer').addEventListener('close', () => $('attachment-full-image').removeAttribute('src'));
document.addEventListener('change', event => {
  const id = event.target.dataset.attach;
  if (!id) return;
  attachImages(id, event.target.files);
  event.target.value = '';
});
document.addEventListener('paste', event => {
  const id = event.target.id;
  if (!Object.hasOwn(attachments, id)) return;
  const images = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'));
  if (!images.length) return;
  event.preventDefault();
  attachImages(id, images);
});
document.addEventListener('input', event => {
  if (event.target.id === 'assistant-input') assistantInput = event.target.value;
});
document.addEventListener('submit', event => {
  if (event.target.id === 'assistant-form') {
    event.preventDefault();
    void guarded(() => act('model'));
    return;
  }
  if (event.target.id !== 'new-project') return;
  event.preventDefault();
  void guarded(async () => {
    const form = new FormData(event.target);
    const idea = form.get('idea').trim();
    const name = form.get('name').trim() || idea.slice(0, 32);
    if (!idea) throw new Error('请填写产品想法');
    const result = await api('/api/projects', 'POST', { name });
    await loadProjects();
    await open(result.id ?? result.project?.id, idea);
    await save(state);
    await act('clarify-ai');
  });
});
void guarded(async () => {
  await loadProjects();
  const id = new URLSearchParams(location.search).get('project');
  if (projects.some(item => item.id === id)) {
    await open(id);
    const stage = Number(new URLSearchParams(location.search).get('stage'));
    if (stage === 1 || ([2,3].includes(stage) && state.sections.length)) { page = stage; render(); }
  } else render();
});
