const iconPaths = {
  home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/>',
  chat: '<path d="M4 4h16v13H9l-5 4z"/><path d="M8 9h8m-8 4h5"/>',
  edit: '<path d="m4 16 11-11 4 4L8 20H4zM13 7l4 4M4 21h16"/>',
  document: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h4M9 12h6m-6 4h6"/>',
  package: '<path d="m3 8 9-5 9 5v9l-9 5-9-5z"/><path d="m3 8 9 5 9-5m-9 5v9M7.5 5.5l9 5"/>',
  research: '<path d="M3 6h7l2 2h9v11H3z"/><path d="M8 13h8"/>',
  history: '<path d="M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7"/><path d="M12 7v5l3 2"/>',
  shield: '<path d="m12 3 8 4v5c0 4-3 7-8 9-5-2-8-5-8-9V7z"/><path d="m9 12 2 2 4-4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M5 16v5h14v-5"/>'
};
export const icon = name => '<svg class="studio-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  iconPaths[name] + '</svg>';

const entries = [['工作台','home'], ['需求澄清','chat'], ['PRD 编辑','document'], ['方案交付','package']];

export function renderStudioNavigation(nav, { page, projectId, screen } = {}) {
  const open = page > 0 || nav.querySelector('details')?.open;
  const query = stage => './?' + new URLSearchParams({ project: projectId, stage });
  const stageLink = ([label, name], stage) => {
    const content = icon(name) + '<span>' + label + '</span>';
    return screen
      ? '<a href="' + (stage && projectId ? query(stage) : './' + (stage ? '#recent-projects' : '')) + '">' + content + '</a>'
      : '<button type="button" data-action="page-' + stage + '"' +
        (page === stage ? ' class="primary" aria-current="page"' : '') + '>' + content + '</button>';
  };
  const researchLink = (label, name, href, active) => '<a href="' + href + '"' +
    (active ? ' aria-current="page"' : '') + '>' + icon(name) + '<span>' + label + '</span></a>';
  nav.innerHTML = stageLink(entries[0], 0) +
    '<details class="project-navigation"' + (open ? ' open' : '') + '><summary>' + icon('research') +
    '<span>项目管理</span></summary><div class="project-navigation-items">' +
    entries.slice(1).map((entry, index) => stageLink(entry, index + 1)).join('') +
    '</div></details><div class="studio-research-links">' +
    researchLink('研究项目', 'research', './', screen === 'dashboard' || screen === 'create') +
    researchLink('历史任务', 'history', './#recent-projects', screen === 'history') + '</div>';
}