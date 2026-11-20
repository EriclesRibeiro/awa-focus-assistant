/* AWA New Concept Builder — plugin local de desenvolvimento.
 * Roda na página "AWA — New Concept" do arquivo AWA Focus Assistant - Concept.
 * Não usa rede, não consome MCP e não toca na Page 1 do modelo antigo.
 */

(async () => {
  try {
    const F = {
      regular: { family: 'Inter', style: 'Regular' },
      medium: { family: 'Inter', style: 'Medium' },
      semibold: { family: 'Inter', style: 'Semi Bold' },
      bold: { family: 'Inter', style: 'Bold' },
      mono: { family: 'JetBrains Mono', style: 'Regular' },
      monoMedium: { family: 'JetBrains Mono', style: 'Medium' },
    };
    const H = {
      page: '#080B0F', surface: '#0F141A', raised: '#141B23', overlay: '#1B2430',
      input: '#0B1016', row: '#10161D', selected: '#10222F',
      borderSubtle: '#222D39', borderStrong: '#334251', selectedBorder: '#2F5F7F',
      textPrimary: '#F4F7FA', textSecondary: '#A7B2BE', textTertiary: '#6E7B88',
      accent: '#7CC7FF', accentStrong: '#4FA8F0', accentDark: '#07131D',
      success: '#6FD3A2', warning: '#F2C36B', danger: '#FF8E8E',
      warningBg: '#1E1A12', warningBorder: '#5A4520', dangerBg: '#2A1517', dangerBorder: '#6B2A2E',
    };
    const SVG = {
      warning: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2.5L14 13H2L8 2.5Z" stroke="#F2C36B" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6v3.2" stroke="#F2C36B" stroke-width="1.4" stroke-linecap="round"/><circle cx="8" cy="11.2" r="0.8" fill="#F2C36B"/></svg>',
      close: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 4l8 8M12 4l-8 8" stroke="#A7B2BE" stroke-width="1.5" stroke-linecap="round"/></svg>',
      lock: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="3.2" y="7" width="9.6" height="6" rx="1.5" stroke="#6E7B88" stroke-width="1.3"/><path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" stroke="#6E7B88" stroke-width="1.3" stroke-linecap="round"/></svg>',
    };
    const rgb = (hex) => ({
      r: parseInt(hex.slice(1, 3), 16) / 255,
      g: parseInt(hex.slice(3, 5), 16) / 255,
      b: parseInt(hex.slice(5, 7), 16) / 255,
    });
    const paint = (hex) => ({ type: 'SOLID', color: rgb(hex) });
    const fill = (node, hex) => { node.fills = [paint(hex)]; return node; };
    const stroke = (node, hex) => { node.strokes = [paint(hex)]; node.strokeWeight = 1; return node; };

    await Promise.all(Object.values(F).map((f) => figma.loadFontAsync(f)));

    const page = figma.root.children.find((p) => p.name === 'AWA — New Concept');
    if (!page) throw new Error('Página "AWA — New Concept" não encontrada. Abra a página e rode o plugin de novo.');
    if (typeof figma.setCurrentPageAsync === 'function') await figma.setCurrentPageAsync(page);
    else figma.currentPage = page;

    const txt = (parent, name, chars, font, size, line, color, x, y, width, opts = {}) => {
      const t = figma.createText();
      t.name = name;
      t.fontName = font;
      t.fontSize = size;
      t.lineHeight = { unit: 'PIXELS', value: line };
      t.characters = chars;
      fill(t, color);
      if (width) {
        t.textAutoResize = 'HEIGHT';
        t.resize(width, Math.max(t.height, size));
      }
      if (opts.upper) t.textCase = 'UPPER';
      if (opts.ls) t.letterSpacing = { unit: 'PERCENT', value: opts.ls };
      if (opts.align) t.textAlignHorizontal = opts.align;
      t.x = x;
      t.y = y;
      parent.appendChild(t);
      return t;
    };

    const frame = (parent, name, x, y, w, h, bg, border, radius, shadow = false) => {
      const f = figma.createFrame();
      f.name = name;
      f.x = x;
      f.y = y;
      f.resize(w, h);
      if (bg) fill(f, bg);
      if (border) stroke(f, border);
      f.cornerRadius = radius || 0;
      f.clipsContent = true;
      if (shadow) {
        f.effects = [{
          type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.55 },
          offset: { x: 0, y: 16 }, radius: 40, spread: 0, visible: true, blendMode: 'NORMAL',
        }];
      }
      parent.appendChild(f);
      return f;
    };

    const section = (parent, label, x, y) =>
      txt(parent, label, label, F.semibold, 11, 14, H.textTertiary, x, y, 300, { upper: true, ls: 8 });

    const divider = (parent, x, y, w) => frame(parent, 'Divider', x, y, w, 1, H.borderSubtle, null, 0);

    const iconAt = (parent, svg, x, y) => {
      const n = figma.createNodeFromSvg(svg);
      n.x = x;
      n.y = y;
      parent.appendChild(n);
      return n;
    };

    const closeButton = (parent, x, y) => {
      const f = frame(parent, 'CloseButton', x, y, 28, 28, null, null, 8);
      iconAt(f, SVG.close, 6, 6);
      return f;
    };

    const ToggleTab = (parent, x, y, label, selected) => {
      const t = txt(parent, 'Tab ' + label, label, selected ? F.semibold : F.medium, 12, 16,
        selected ? H.textPrimary : H.textTertiary, x, y, null);
      if (selected) frame(parent, 'Tab Underline', x, y + 20, t.width, 2, H.accent, null, 1);
      return t;
    };

    const findComp = (name) => {
      const c = page.findOne((n) => n.type === 'COMPONENT' && n.name === name);
      if (!c) throw new Error('Componente ausente: ' + name);
      return c;
    };

    const instance = (parent, name, x, y) => {
      const inst = findComp(name).createInstance();
      parent.appendChild(inst);
      inst.x = x;
      inst.y = y;
      return inst;
    };

    const setText = (inst, name, chars, color) => {
      const t = inst.findOne((n) => n.name === name);
      if (t && 'characters' in t) {
        t.characters = chars;
        if (color) fill(t, color);
      }
      return t;
    };
    const setFill = (inst, name, hex) => {
      const n = inst.findOne((n) => n.name === name);
      if (n) fill(n, hex);
      return n;
    };
    const hide = (inst, name) => {
      const n = inst.findOne((n) => n.name === name);
      if (n) n.visible = false;
    };

    const barInstance = (parent, x, y, opts) => {
      const bar = instance(parent, 'AWA/Bar', x, y);
      setText(bar, 'Title', opts.title || 'Refatorar fluxo de autenticação');
      setText(bar, 'Meta', opts.meta || '#4821 · Em andamento');
      if (opts.timer === false) hide(bar, 'Timer');
      else setText(bar, 'Timer', opts.timer || '24:32');
      if (opts.empty) {
        setFill(bar, 'MetaDot', H.textTertiary);
        setFill(bar, 'Accent', H.borderStrong);
      }
      if (opts.offline) {
        setFill(bar, 'Timer', H.textSecondary);
        iconAt(parent, SVG.warning, x + 296, y + 20);
      }
      return bar;
    };

    const taskRow = (parent, x, y, opts) => {
      const row = instance(parent, opts.focused ? 'AWA/TaskRowFocused' : 'AWA/TaskRow', x, y);
      setText(row, 'Title', opts.title);
      setText(row, 'Meta', opts.meta);
      setText(row, 'Total', opts.total);
      setFill(row, 'Dot', opts.dot || (opts.focused ? H.accent : H.textTertiary));
      return row;
    };

    const field = (parent, x, y, label, value, opts = {}) => {
      const f = instance(parent, 'AWA/Field', x, y);
      setText(f, 'Label', label);
      setText(f, 'Value', value, opts.placeholder ? H.textTertiary : undefined);
      return f;
    };

    const button = (parent, x, y, kind, label) => {
      const b = instance(parent, 'AWA/Button/' + kind, x, y);
      setText(b, 'Label', label);
      return b;
    };

    const banner = (parent, x, y, kind, message, action) => {
      const b = instance(parent, 'AWA/Banner/' + kind, x, y);
      setText(b, 'Message', message);
      setText(b, 'Action', action);
      return b;
    };

    const dot = (parent, x, y, color) => {
      const d = instance(parent, 'AWA/StatusDot', x, y);
      fill(d, color);
      return d;
    };

    const removeIf = (name) => {
      const n = page.findOne((x) => x.name === name && (x.type === 'FRAME' || x.type === 'SECTION'));
      if (n) n.remove();
    };

    // 1. Correções nos componentes existentes
    for (const name of ['AWA/Banner/Warning', 'AWA/Banner/Danger']) {
      const b = findComp(name);
      const msg = b.findOne((n) => n.name === 'Message');
      const act = b.findOne((n) => n.name === 'Action');
      if (msg) msg.resize(230, Math.max(msg.height, 32));
      if (act) act.resize(104, Math.max(act.height, 16));
    }
    for (const name of ['AWA/TaskRow', 'AWA/TaskRowFocused']) {
      const r = findComp(name);
      const total = r.findOne((n) => n.name === 'Total');
      if (total) total.resize(62, Math.max(total.height, 16));
    }

    // 2. Board de componentes corrigido
    removeIf('01 / Components');
    const board = frame(page, '01 / Components', 1020, 0, 960, 720, H.page, null, 0);
    txt(board, 'Title', 'Components', F.semibold, 26, 32, H.textPrimary, 40, 40, 600);
    txt(board, 'Subtitle', 'Peças-base do kit: barra, botões, campos, linhas, banners e toggle',
      F.regular, 14, 20, H.textSecondary, 40, 78, 800);

    section(board, 'Barra', 40, 120);
    barInstance(board, 40, 146, { title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', timer: '24:32' });
    barInstance(board, 40, 214, { title: 'Nenhuma task em foco', meta: 'Conecte-se para começar', timer: false, empty: true });
    barInstance(board, 40, 282, { title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', timer: '24:32', offline: true });

    section(board, 'Botões', 40, 372);
    button(board, 40, 398, 'Primary', 'Conectar');
    button(board, 160, 398, 'Secondary', 'Renovar PAT');
    button(board, 290, 398, 'Ghost', 'Cancelar');

    section(board, 'Campo', 40, 468);
    field(board, 40, 494, 'ORGANIZAÇÃO', 'technocloud');

    section(board, 'Linhas de task', 40, 570);
    taskRow(board, 40, 596, { title: 'Corrigir timeout de sessão', meta: '#4822 · Em andamento', total: '1:24:10', dot: H.accent });
    taskRow(board, 40, 660, { title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', total: '3:12:04', focused: true, dot: H.accent });

    section(board, 'Status', 520, 120);
    const dots = [[H.accent, 'Em andamento'], [H.textTertiary, 'Proposto'], [H.warning, 'Resolvido'], [H.success, 'Concluído'], [H.danger, 'Removido']];
    dots.forEach(([color, label], i) => {
      dot(board, 520, 150 + i * 26, color);
      txt(board, 'DotLabel', label, F.regular, 12, 16, H.textSecondary, 540, 146 + i * 26, 120);
    });

    section(board, 'Banners', 520, 300);
    banner(board, 520, 326, 'Warning', 'Sem conexão. Exibindo a última lista carregada.', 'Tentar novamente');
    banner(board, 520, 394, 'Danger', 'PAT expirado. Renove para atualizar.', 'Renovar PAT');

    section(board, 'Toggle', 520, 478);
    instance(board, 'AWA/Toggle', 520, 504);
    txt(board, 'ToggleLabel', 'Automação ativa', F.regular, 12, 16, H.textSecondary, 568, 500, 160);

    // 3. Barras
    removeIf('02 / Bar — Empty');
    removeIf('03 / Bar — Focused');
    removeIf('04 / Bar — Offline');

    const barEmptyFrame = frame(page, '02 / Bar — Empty', 0, 800, 480, 96, H.page, null, 0);
    barInstance(barEmptyFrame, 10, 20, { title: 'Nenhuma task em foco', meta: 'Conecte-se para começar', timer: false, empty: true });

    const barFocusedFrame = frame(page, '03 / Bar — Focused', 0, 920, 480, 96, H.page, null, 0);
    barInstance(barFocusedFrame, 10, 20, { title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', timer: '24:32' });

    const barOfflineFrame = frame(page, '04 / Bar — Offline', 0, 1040, 480, 96, H.page, null, 0);
    barInstance(barOfflineFrame, 10, 20, { title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', timer: '24:32', offline: true });

    // 4. Painéis
    removeIf('05 / Panel — Tasks');
    removeIf('06 / Panel — Details');
    removeIf('07 / Panel — Warning');

    const panelBase = (screen) => frame(screen, 'Panel', 10, 84, 460, 520, H.surface, H.borderSubtle, 16, true);

    const panelHeader = (panel, title, subtitle) => {
      txt(panel, 'PanelTitle', title, F.semibold, 22, 28, H.textPrimary, 16, 16, 360);
      txt(panel, 'PanelSubtitle', subtitle, F.regular, 12, 16, H.textSecondary, 16, 44, 380);
      closeButton(panel, 416, 16);
    };

    const panelTabs = (panel, selected) => {
      ToggleTab(panel, 16, 72, 'Tasks', selected === 'tasks');
      ToggleTab(panel, 80, 72, 'Detalhes', selected === 'details');
      divider(panel, 16, 104, 428);
    };

    const panelFooter = (panel, text, color) => {
      txt(panel, 'FooterLink', 'Abrir no Azure DevOps', F.medium, 12, 16, H.accent, 16, 484, 170);
      dot(panel, 360, 488, color);
      txt(panel, 'FooterStatus', text, F.regular, 12, 16, H.textTertiary, 370, 484, 80);
    };

    // Tasks
    const tasksScreen = frame(page, '05 / Panel — Tasks', 560, 800, 480, 620, H.page, null, 0);
    barInstance(tasksScreen, 10, 20, { title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', timer: '24:32' });
    const tasksPanel = panelBase(tasksScreen);
    panelHeader(tasksPanel, 'Tasks', 'TechnoCloud · Portal');
    panelTabs(tasksPanel, 'tasks');
    section(tasksPanel, 'Em foco', 16, 120);
    taskRow(tasksPanel, 16, 140, { focused: true, title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', total: '3:12:04', dot: H.accent });
    section(tasksPanel, 'Outras tasks', 16, 212);
    taskRow(tasksPanel, 16, 232, { title: 'Corrigir timeout de sessão', meta: '#4822 · Em andamento', total: '1:24:10', dot: H.accent });
    taskRow(tasksPanel, 16, 296, { title: 'Atualizar tratamento de erros da API', meta: '#4823 · Proposto', total: '0:48:22', dot: H.textTertiary });
    taskRow(tasksPanel, 16, 360, { title: 'Cobrir fluxo de login com testes', meta: '#4824 · Proposto', total: '2:05:00', dot: H.textTertiary });
    panelFooter(tasksPanel, 'Conectado', H.success);

    // Details
    const detailsScreen = frame(page, '06 / Panel — Details', 560, 1444, 480, 620, H.page, null, 0);
    barInstance(detailsScreen, 10, 20, { title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', timer: '24:32' });
    const detailsPanel = panelBase(detailsScreen);
    panelHeader(detailsPanel, 'Detalhes', '#4821 · Em andamento');
    panelTabs(detailsPanel, 'details');
    section(detailsPanel, 'Descrição', 16, 120);
    txt(detailsPanel, 'Description', 'O fluxo atual não renova a sessão antes do vencimento. O usuário é levado de volta ao login no meio de uma edição.',
      F.regular, 14, 20, H.textPrimary, 16, 140, 428);
    section(detailsPanel, 'Critérios de aceite', 16, 220);
    txt(detailsPanel, 'Acceptance', '• Renovar a sessão antes do vencimento.\n• Exibir erro claro quando o refresh falhar.\n• Cobrir o fluxo com testes de integração.',
      F.regular, 14, 20, H.textPrimary, 16, 240, 428);
    txt(detailsPanel, 'SessionMeta', 'Sessão atual 24:32 · Total 3:12:04', F.regular, 12, 16, H.textSecondary, 16, 330, 428);
    button(detailsPanel, 16, 420, 'Primary', 'Abrir no Azure DevOps');
    button(detailsPanel, 180, 420, 'Ghost', 'Recolher');

    // Warning
    const warningScreen = frame(page, '07 / Panel — Warning', 560, 2088, 480, 620, H.page, null, 0);
    barInstance(warningScreen, 10, 20, { title: 'Refatorar fluxo de autenticação', meta: '#4821 · Em andamento', timer: '24:32', offline: true });
    const warningPanel = panelBase(warningScreen);
    panelHeader(warningPanel, 'Tasks', 'TechnoCloud · Portal');
    panelTabs(warningPanel, 'tasks');
    banner(warningPanel, 16, 112, 'Danger', 'PAT expirado. Renove para atualizar.', 'Renovar PAT');
    section(warningPanel, 'Outras tasks', 16, 184);
    taskRow(warningPanel, 16, 204, { title: 'Corrigir timeout de sessão', meta: '#4822 · Em andamento', total: '1:24:10', dot: H.textTertiary });
    taskRow(warningPanel, 16, 268, { title: 'Atualizar tratamento de erros da API', meta: '#4823 · Proposto', total: '0:48:22', dot: H.textTertiary });
    taskRow(warningPanel, 16, 332, { title: 'Cobrir fluxo de login com testes', meta: '#4824 · Proposto', total: '2:05:00', dot: H.textTertiary });
    panelFooter(warningPanel, 'Offline', H.danger);

    // 5. Settings
    removeIf('08 / Settings — Connection');
    removeIf('09 / Settings — Connected');
    removeIf('10 / Settings — Preferences');

    const settingsBase = (screen) => frame(screen, 'Panel', 20, 20, 480, 560, H.surface, H.borderSubtle, 16, true);

    const settingsHeader = (panel, selected) => {
      txt(panel, 'PanelTitle', 'Configurações', F.semibold, 22, 28, H.textPrimary, 24, 24, 360);
      closeButton(panel, 428, 24);
      ToggleTab(panel, 24, 68, 'Conexão', selected === 'connection');
      ToggleTab(panel, 110, 68, 'Preferências', selected === 'preferences');
      divider(panel, 24, 100, 432);
    };

    const settingsFooter = (panel, text, color) => {
      dot(panel, 24, 514, color);
      txt(panel, 'FooterStatus', text, F.regular, 12, 16, H.textTertiary, 36, 510, 220);
      txt(panel, 'Version', 'AWA 0.1 · Windows', F.regular, 12, 16, H.textTertiary, 360, 510, 100, { align: 'RIGHT' });
    };

    // Connection
    const connectionScreen = frame(page, '08 / Settings — Connection', 0, 1180, 520, 600, H.page, null, 0);
    const connectionPanel = settingsBase(connectionScreen);
    settingsHeader(connectionPanel, 'connection');
    field(connectionPanel, 24, 120, 'ORGANIZAÇÃO', 'technocloud');
    field(connectionPanel, 24, 198, 'PROJETO', 'Portal');
    field(connectionPanel, 24, 276, 'PERSONAL ACCESS TOKEN', 'Cole seu token', { placeholder: true });
    iconAt(connectionPanel, SVG.lock, 24, 348);
    txt(connectionPanel, 'Helper', 'Armazenado com segurança neste dispositivo.', F.regular, 12, 16, H.textTertiary, 44, 348, 380);
    button(connectionPanel, 24, 390, 'Primary', 'Conectar');
    button(connectionPanel, 130, 390, 'Ghost', 'Cancelar');
    txt(connectionPanel, 'Hint', 'A validação acontece antes de salvar o PAT.', F.regular, 12, 16, H.textTertiary, 24, 440, 432);
    settingsFooter(connectionPanel, 'Não conectado', H.textTertiary);

    // Connected
    const connectedScreen = frame(page, '09 / Settings — Connected', 0, 1804, 520, 600, H.page, null, 0);
    const connectedPanel = settingsBase(connectedScreen);
    settingsHeader(connectedPanel, 'connection');
    const statusCard = frame(connectedPanel, 'StatusCard', 24, 120, 432, 64, H.raised, H.borderSubtle, 10);
    dot(statusCard, 12, 24, H.success);
    txt(statusCard, 'StatusTitle', 'Conectado', F.semibold, 14, 20, H.textPrimary, 28, 12, 300);
    txt(statusCard, 'StatusSub', 'Última atualização há 2 min', F.regular, 12, 16, H.textSecondary, 28, 34, 300);
    section(connectedPanel, 'Conta', 24, 204);
    txt(connectedPanel, 'OrgLabel', 'ORGANIZAÇÃO', F.semibold, 11, 14, H.textTertiary, 24, 224, 432, { upper: true, ls: 8 });
    txt(connectedPanel, 'OrgValue', 'technocloud', F.regular, 14, 20, H.textPrimary, 24, 240, 432);
    txt(connectedPanel, 'ProjLabel', 'PROJETO', F.semibold, 11, 14, H.textTertiary, 24, 268, 432, { upper: true, ls: 8 });
    txt(connectedPanel, 'ProjValue', 'Portal', F.regular, 14, 20, H.textPrimary, 24, 284, 432);
    txt(connectedPanel, 'PatLabel', 'PERSONAL ACCESS TOKEN', F.semibold, 11, 14, H.textTertiary, 24, 312, 432, { upper: true, ls: 8 });
    txt(connectedPanel, 'PatValue', 'Configurado', F.regular, 14, 20, H.success, 24, 328, 432);
    button(connectedPanel, 24, 372, 'Secondary', 'Renovar PAT');
    button(connectedPanel, 150, 372, 'Ghost', 'Trocar projeto');
    txt(connectedPanel, 'ChangeOrg', 'Trocar organização', F.medium, 12, 16, H.danger, 24, 420, 200);
    txt(connectedPanel, 'ChangeOrgHint', 'Trocar a organização remove o histórico local.', F.regular, 12, 16, H.textTertiary, 24, 444, 432);
    settingsFooter(connectedPanel, 'Conectado', H.success);

    // Preferences
    const prefsScreen = frame(page, '10 / Settings — Preferences', 0, 2428, 520, 600, H.page, null, 0);
    const prefsPanel = settingsBase(prefsScreen);
    settingsHeader(prefsPanel, 'preferences');
    section(prefsPanel, 'Automação', 24, 120);
    txt(prefsPanel, 'AutomationLabel', 'Mover para Em andamento ao fixar', F.regular, 14, 20, H.textPrimary, 24, 140, 380);
    txt(prefsPanel, 'AutomationHint', 'A transição é feita uma vez, sem reverter.', F.regular, 12, 16, H.textSecondary, 24, 164, 380);
    instance(prefsPanel, 'AWA/Toggle', 420, 140);
    section(prefsPanel, 'Atalho global', 24, 210);
    const recorder = frame(prefsPanel, 'ShortcutRecorder', 24, 232, 432, 44, H.input, H.borderSubtle, 8);
    txt(recorder, 'ShortcutValue', 'Ctrl + Alt + A', F.monoMedium, 14, 20, H.textPrimary, 12, 12, 300);
    txt(prefsPanel, 'ShortcutHint', 'Clique e pressione a combinação para trocar.', F.regular, 12, 16, H.textTertiary, 24, 286, 432);
    button(prefsPanel, 24, 330, 'Ghost', 'Redefinir');
    button(prefsPanel, 130, 330, 'Primary', 'Salvar preferências');
    divider(prefsPanel, 24, 390, 432);
    dot(prefsPanel, 24, 414, H.success);
    txt(prefsPanel, 'PrefsStatus', 'Conectado · Última atualização há 2 min', F.regular, 12, 16, H.textTertiary, 36, 410, 400);
    txt(prefsPanel, 'PrefsNote', 'As preferências são salvas neste dispositivo.', F.regular, 12, 16, H.textTertiary, 24, 440, 432);
    settingsFooter(prefsPanel, 'Conectado', H.success);

    figma.viewport.scrollAndZoomIntoView([tasksScreen]);
    figma.closePlugin('AWA: novo conceito atualizado.');
  } catch (e) {
    figma.notify('AWA: ' + (e && e.message ? e.message : String(e)), { error: true, timeout: 12000 });
    figma.closePlugin();
  }
})();
