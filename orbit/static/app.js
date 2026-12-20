(() => {
  'use strict';

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const state = {
    user: null, csrf: '', workspaces: [], workspaceId: null, page: 'dashboard',
    authMode: 'login', language: localStorage.getItem('orbit-language') || 'en',
    theme: localStorage.getItem('orbit-theme') || 'dark', conversationId: null,
    chatMode: 'assistant', settings: null, repositories: [], generated: '', selectedStudio: 'writing',
    selectedSettingsTab: 'ai', projectId: null
  };

  const translations = {
    en: {overview:'Overview',assistant:'AI Assistant',studio:'Studio',code:'Code & GitHub',mind:'Mind',agents:'AI Agents',automations:'Automations',labs:'Labs',teams:'Teams',connect:'Connect',settings:'Settings',welcome:'Welcome back',subtitle:'Here is what is happening across your workspace.',projects:'Projects',notes:'Notes',automationsCount:'Active automations',openTasks:'Open tasks',recentProjects:'Recent projects',viewAll:'View all',quickActions:'Quick actions',newProject:'New project',newNote:'New note',askOrbit:'Ask ORBIT',createPlan:'Create a plan',noProjects:'Your workspace is ready for its first project',noProjectsDesc:'Create a project to bring your ideas, milestones and work into one place.',noNotes:'Your knowledge space is empty',noNotesDesc:'Capture ideas, decisions and useful context in searchable notes.',newConversation:'New conversation',typeMessage:'Message ORBIT…',send:'Send',aiDisclosure:'AI responses can be inaccurate. Review important information before acting.',generate:'Generate',create:'Create',cancel:'Cancel',save:'Save changes',run:'Run now',copy:'Copy',delete:'Delete',connectGitHub:'Connect GitHub',connected:'Connected',notConnected:'Not connected',noWorkflows:'No automations yet',noWorkflowsDesc:'Create a reusable instruction and run it whenever you need.',noTeams:'No shared workspaces yet',noTeamsDesc:'Create a team workspace or join one with an invitation code.'},
    ar: {overview:'نظرة عامة',assistant:'المساعد الذكي',studio:'الاستوديو',code:'البرمجة وGitHub',mind:'الذاكرة',agents:'الوكلاء الذكيون',automations:'الأتمتة',labs:'المختبر',teams:'الفرق',connect:'التكاملات',settings:'الإعدادات',welcome:'مرحباً بعودتك',subtitle:'إليك ملخص ما يحدث في مساحة عملك.',projects:'المشاريع',notes:'الملاحظات',automationsCount:'الأتمتة النشطة',openTasks:'المهام المفتوحة',recentProjects:'أحدث المشاريع',viewAll:'عرض الكل',quickActions:'إجراءات سريعة',newProject:'مشروع جديد',newNote:'ملاحظة جديدة',askOrbit:'اسأل ORBIT',createPlan:'إنشاء خطة',noProjects:'مساحة عملك جاهزة لأول مشروع',noProjectsDesc:'أنشئ مشروعاً لتجميع أفكارك ومراحل عملك في مكان واحد.',noNotes:'مساحة معرفتك فارغة',noNotesDesc:'احفظ الأفكار والقرارات والسياق المفيد في ملاحظات قابلة للبحث.',newConversation:'محادثة جديدة',typeMessage:'اكتب إلى ORBIT…',send:'إرسال',aiDisclosure:'قد تخطئ إجابات الذكاء الاصطناعي. تحقّق من المعلومات المهمة قبل العمل بها.',generate:'إنشاء',create:'إنشاء',cancel:'إلغاء',save:'حفظ التغييرات',run:'تشغيل الآن',copy:'نسخ',delete:'حذف',connectGitHub:'ربط GitHub',connected:'متصل',notConnected:'غير متصل',noWorkflows:'لا توجد أتمتة بعد',noWorkflowsDesc:'أنشئ تعليمات قابلة لإعادة الاستخدام وشغّلها عند الحاجة.',noTeams:'لا توجد مساحات مشتركة بعد',noTeamsDesc:'أنشئ مساحة فريق أو انضم باستخدام رمز دعوة.'}
  };
  const t = key => (translations[state.language] || translations.en)[key] || key;
  const pageNames = {dashboard:'overview',projects:'projects',assistant:'assistant',studio:'studio',code:'code',mind:'mind',agents:'agents',automations:'automations',labs:'labs',teams:'teams',connect:'connect',settings:'settings'};
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const shortDate = value => { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(state.language === 'ar' ? 'ar' : undefined, {month:'short',day:'numeric'}); };
  const initials = name => String(name || 'U').trim().split(/\s+/).slice(0,2).map(part => part[0] || '').join('').toUpperCase();

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
    if (state.csrf && !['GET','HEAD'].includes((options.method || 'GET').toUpperCase())) headers.set('X-CSRF-Token', state.csrf);
    if (state.workspaceId) headers.set('X-Workspace-ID', String(state.workspaceId));
    const response = await fetch(path, {...options, headers, credentials:'same-origin'});
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && !path.includes('/auth/')) showAuth();
      throw new Error(data.error || `Request failed (${response.status})`);
    }
    return data;
  }

  function toast(message, type = 'success') {
    const node = document.createElement('div');
    node.className = `toast ${type}`; node.textContent = message;
    $('#toast-region').appendChild(node);
    setTimeout(() => node.remove(), 3600);
  }
  function showAuth() { $('#app-shell').classList.add('hidden'); $('#auth-screen').classList.remove('hidden'); }
  function showApp() { $('#auth-screen').classList.add('hidden'); $('#app-shell').classList.remove('hidden'); }
  function applyTheme() { document.body.classList.toggle('light', state.theme === 'light'); }
  function applyLanguage() {
    const language = state.language === 'ar' ? 'ar' : 'en';
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';

    const labels = {
      en: {
        workspace: 'Workspace', nav_workspace: 'WORKSPACE', nav_overview: 'Overview',
        nav_projects: 'Projects', nav_assistant: 'AI Assistant', nav_studio: 'Studio',
        nav_code: 'Code & GitHub', nav_mind: 'Mind', nav_intelligence: 'INTELLIGENCE',
        nav_agents: 'AI Agents', nav_automations: 'Automations', nav_labs: 'Labs',
        nav_collaboration: 'COLLABORATION', nav_teams: 'Teams', nav_connect: 'Connect',
        nav_settings: 'Settings', system_status: 'All systems operational',
        search_placeholder: 'Search your workspace…', search_label: 'Search workspace',
        sign_out: 'Sign out', change_language: 'Change language', toggle_theme: 'Toggle theme',
        account: 'Account', open_menu: 'Open menu', close_menu: 'Close menu',
        footer_tagline: 'Beyond Intelligence', footer_description: 'Independent workspace platform'
      },
      ar: {
        workspace: 'مساحة العمل', nav_workspace: 'مساحة العمل', nav_overview: 'نظرة عامة',
        nav_projects: 'المشاريع', nav_assistant: 'المساعد الذكي', nav_studio: 'الاستوديو',
        nav_code: 'البرمجة وGitHub', nav_mind: 'الملاحظات والمعرفة', nav_intelligence: 'الذكاء',
        nav_agents: 'الوكلاء الذكيون', nav_automations: 'الأتمتة', nav_labs: 'المختبر',
        nav_collaboration: 'التعاون', nav_teams: 'الفِرق', nav_connect: 'التكاملات',
        nav_settings: 'الإعدادات', system_status: 'جميع الأنظمة تعمل',
        search_placeholder: 'ابحث في مساحة عملك…', search_label: 'البحث في مساحة العمل',
        sign_out: 'تسجيل الخروج', change_language: 'تغيير اللغة', toggle_theme: 'تغيير المظهر',
        account: 'الحساب', open_menu: 'فتح القائمة', close_menu: 'إغلاق القائمة',
        footer_tagline: 'ما وراء الذكاء', footer_description: 'منصة مساحة عمل مستقلة'
      }
    }[language];

    document.querySelectorAll('[data-i18n]').forEach(element => {
      const key = element.dataset.i18n;
      if (labels[key]) element.textContent = labels[key];
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(element => {
      const key = element.dataset.i18nPlaceholder;
      if (labels[key]) element.setAttribute('placeholder', labels[key]);
    });
    document.querySelectorAll('[data-i18n-title]').forEach(element => {
      const key = element.dataset.i18nTitle;
      if (labels[key]) element.setAttribute('title', labels[key]);
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(element => {
      const key = element.dataset.i18nAria;
      if (labels[key]) element.setAttribute('aria-label', labels[key]);
    });

    $('#language-toggle').textContent = language.toUpperCase();
  }

  async function boot() {
    applyTheme(); applyLanguage();
    $('#auth-switch').addEventListener('click', () => setAuthMode(state.authMode === 'login' ? 'register' : 'login'));
    $('#auth-form').addEventListener('submit', handleAuth);
    $('#logout-btn').addEventListener('click', logout);
    $('#mobile-menu').addEventListener('click', () => $('#sidebar').classList.add('open'));
    $('#sidebar-close').addEventListener('click', () => $('#sidebar').classList.remove('open'));
    $('#workspace-switcher').addEventListener('click', () => $('#workspace-menu').classList.toggle('hidden'));
    $('#theme-toggle').addEventListener('click', () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('orbit-theme', state.theme); applyTheme(); });
    $('#language-toggle').addEventListener('click', () => { state.language = state.language === 'en' ? 'ar' : 'en'; localStorage.setItem('orbit-language', state.language); applyLanguage(); render(); });
    $('#profile-button').addEventListener('click', () => location.hash = '#settings');
    $('#global-search').addEventListener('input', debounce(searchWorkspace, 250));
    $('#global-search').addEventListener('keydown', e => { if (e.key === 'Escape') $('#search-results').classList.add('hidden'); });
    document.addEventListener('click', handleGlobalClick);
    document.addEventListener('submit', handleDynamicSubmit);
    window.addEventListener('hashchange', () => { state.page = (location.hash || '#dashboard').slice(1); render(); });
    document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#global-search').focus(); } });
    try {
      const me = await api('/api/me');
      state.user = me.user; state.csrf = me.csrf_token; state.workspaces = me.workspaces || [];
      state.workspaceId = state.workspaces[0]?.id || null;
      showApp(); hydrateShell(); state.page = (location.hash || '#dashboard').slice(1); render();
    } catch (error) { showAuth(); }
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const registering = mode === 'register';
    $('#auth-title').textContent = registering ? 'Create your workspace' : 'Welcome back';
    $('#auth-eyebrow').textContent = registering ? 'A CLEAR SPACE TO BUILD' : 'YOUR WORKSPACE AWAITS';
    $('#auth-subtitle').textContent = registering ? 'Start with a personal workspace. Invite your team when you are ready.' : 'Sign in to continue to your workspace.';
    $('#auth-name-wrap').classList.toggle('hidden', !registering);
    $('#auth-name').required = registering;
    $('#auth-password').autocomplete = registering ? 'new-password' : 'current-password';
    $('#auth-password').placeholder = registering ? 'At least 10 characters' : 'Your password';
    $('#auth-submit').innerHTML = registering ? 'Create account <span>→</span>' : 'Sign in <span>→</span>';
    $('#auth-switch-copy').textContent = registering ? 'Already have an account?' : 'New to ORBIT?';
    $('#auth-switch').textContent = registering ? 'Sign in' : 'Create an account';
  }

  async function handleAuth(event) {
    event.preventDefault();
    const registering = state.authMode === 'register';
    const button = $('#auth-submit'); button.disabled = true; button.innerHTML = '<span class="spinner"></span> Please wait';
    const payload = {email:$('#auth-email').value.trim(), password:$('#auth-password').value};
    if (registering) payload.display_name = $('#auth-name').value.trim();
    try {
      const data = await api(`/api/auth/${registering ? 'register' : 'login'}`, {method:'POST', body:JSON.stringify(payload)});
      state.user = data.user; state.csrf = data.csrf_token;
      const me = await api('/api/me'); state.workspaces = me.workspaces || []; state.workspaceId = state.workspaces[0]?.id || null;
      showApp(); hydrateShell(); location.hash = '#dashboard'; state.page = 'dashboard'; render(); toast(registering ? 'Your ORBIT workspace is ready.' : 'Welcome back.');
    } catch (error) { toast(error.message, 'error'); }
    finally { button.disabled = false; setAuthMode(state.authMode); }
  }

  async function logout() {
    try { await api('/api/auth/logout', {method:'POST', body:'{}'}); } catch (_) {}
    state.user = null; state.csrf = ''; state.workspaces = []; state.workspaceId = null; state.conversationId = null; showAuth();
  }

  function hydrateShell() {
    if (!state.user) return;
    $('#user-name').textContent = state.user.display_name; $('#user-email').textContent = state.user.email;
    $('#user-avatar').textContent = initials(state.user.display_name); $('#profile-button').textContent = initials(state.user.display_name);
    updateWorkspaceLabel(); renderWorkspaceMenu();
  }
  function updateWorkspaceLabel() {
    const current = state.workspaces.find(w => Number(w.id) === Number(state.workspaceId));
    $('#workspace-name').textContent = current?.name || 'My workspace';
    $('.workspace-avatar').textContent = initials(current?.name || 'O').slice(0,1);
  }
  function renderWorkspaceMenu() {
    $('#workspace-menu').innerHTML = `${state.workspaces.map(w => `<button data-action="switch-workspace" data-id="${w.id}">${escapeHTML(w.name)} <small>· ${escapeHTML(w.role || 'member')}</small></button>`).join('')}<button data-action="create-workspace" class="workspace-create">＋ Create workspace</button>`;
  }

  function render() {
    if (!state.user) return;
    if (!pageNames[state.page]) state.page = 'dashboard';
    $$('.nav-item[data-page]').forEach(el => el.classList.toggle('active', el.dataset.page === state.page));
    $('#current-section').textContent = t(pageNames[state.page]);
    $('#sidebar').classList.remove('open');
    updateWorkspaceLabel();
    const renderer = ({dashboard:renderDashboard,projects:renderProjects,assistant:renderAssistant,studio:renderStudio,code:renderCode,mind:renderMind,agents:renderAgents,automations:renderAutomations,labs:renderLabs,teams:renderTeams,connect:renderConnect,settings:renderSettings})[state.page];
    $('#page-content').innerHTML = '<div class="empty-state"><div class="spinner" style="margin:auto"></div><p>Preparing your workspace…</p></div>';
    renderer().catch(error => { $('#page-content').innerHTML = `<div class="empty-state"><b>Something went wrong</b><p>${escapeHTML(error.message)}</p><button class="btn" data-action="reload-page">Try again</button></div>`; });
  }
  function head(kicker,title,description,action='') { return `<div class="page-head"><div><div class="page-kicker">${escapeHTML(kicker)}</div><h1>${escapeHTML(title)}</h1><p>${escapeHTML(description)}</p></div>${action}</div>`; }
  function empty(icon,title,description,action='') { return `<div class="empty-state"><div class="empty-icon">${icon}</div><b>${escapeHTML(title)}</b><p>${escapeHTML(description)}</p>${action}</div>`; }
  function stat(label,value,icon,caption) { return `<div class="stat-card"><div class="stat-top"><span>${escapeHTML(label)}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-caption">${escapeHTML(caption)}</div></div>`; }

  async function renderDashboard() {
    const data = await api('/api/dashboard');
    const projects = data.projects || [];
    const counts = data.counts || {};
    const guideText = state.language === 'ar' ? {
      eyebrow: 'دليل البداية',
      title: 'كل عملك المهم يبدأ من مساحة واحدة',
      description: 'ابدأ بمشروع، احفظ أفكارك في الملاحظات، ثم اربط خدماتك عندما تحتاج إليها.',
      projectTitle: 'أنشئ مشروعك',
      projectDescription: 'قسّم هدفك إلى مهام وتابع التقدم بوضوح.',
      projectAction: 'إنشاء مشروع',
      noteTitle: 'احفظ أفكارك',
      noteDescription: 'احتفظ بالملاحظات والقرارات لتجدها وقت الحاجة.',
      noteAction: 'إضافة ملاحظة',
      settingsTitle: 'جهّز أدواتك',
      settingsDescription: 'اربط مزود الذكاء الاصطناعي أو GitHub بشكل اختياري.',
      settingsAction: 'فتح الإعدادات',
      complete: 'مكتمل'
    } : {
      eyebrow: 'GETTING STARTED',
      title: 'Everything important starts in one workspace',
      description: 'Create a project, keep useful ideas in notes, then connect services whenever you need them.',
      projectTitle: 'Create a project',
      projectDescription: 'Turn a goal into tasks and track progress clearly.',
      projectAction: 'Create project',
      noteTitle: 'Capture your ideas',
      noteDescription: 'Keep decisions and useful context easy to find.',
      noteAction: 'Add a note',
      settingsTitle: 'Set up your tools',
      settingsDescription: 'Optionally connect an AI provider or GitHub.',
      settingsAction: 'Open settings',
      complete: 'Completed'
    };
    const projectReady = Number(counts.projects || 0) > 0;
    const noteReady = Number(counts.notes || 0) > 0;
    const guideMarkup = (!projectReady || !noteReady) ? `
      <section class="getting-started panel" aria-labelledby="getting-started-title">
        <div class="getting-started-copy">
          <div class="eyebrow">${guideText.eyebrow}</div>
          <h2 id="getting-started-title">${guideText.title}</h2>
          <p>${guideText.description}</p>
        </div>
        <div class="guide-steps">
          <article class="guide-step ${projectReady ? 'done' : ''}">
            <span class="guide-step-number">01</span>
            <b>${guideText.projectTitle}</b>
            <p>${guideText.projectDescription}</p>
            ${projectReady ? `<span class="guide-complete">✓ ${guideText.complete}</span>` : `<button type="button" data-action="new-project">${guideText.projectAction} →</button>`}
          </article>
          <article class="guide-step ${noteReady ? 'done' : ''}">
            <span class="guide-step-number">02</span>
            <b>${guideText.noteTitle}</b>
            <p>${guideText.noteDescription}</p>
            ${noteReady ? `<span class="guide-complete">✓ ${guideText.complete}</span>` : `<button type="button" data-action="new-note">${guideText.noteAction} →</button>`}
          </article>
          <article class="guide-step">
            <span class="guide-step-number">03</span>
            <b>${guideText.settingsTitle}</b>
            <p>${guideText.settingsDescription}</p>
            <a href="#settings">${guideText.settingsAction} →</a>
          </article>
        </div>
      </section>` : '';
    $('#page-content').innerHTML = `${head('YOUR COMMAND CENTER',t('welcome') + ', ' + state.user.display_name.split(' ')[0],t('subtitle'),`<button class="btn btn-primary" data-action="new-project">＋ ${t('newProject')}</button>`)}
      <div class="grid stats-grid">${stat(t('projects'),counts.projects,'▦','Across this workspace')}${stat(t('notes'),counts.notes,'▤','Ideas captured')}${stat(t('automationsCount'),counts.automations,'⤳','Ready to run')}${stat(t('openTasks'),counts.tasks_open,'◷','Across all projects')}</div>
      ${guideMarkup}
      <div class="grid dashboard-grid"><div><div class="section-row"><h3>${t('recentProjects')}</h3><a href="#projects" data-nav="projects">${t('viewAll')} →</a></div><div class="project-list">${projects.length ? projects.map(projectRow).join('') : empty('◈',t('noProjects'),t('noProjectsDesc'),`<button class="btn btn-primary btn-sm" data-action="new-project">＋ ${t('newProject')}</button>`)}</div>
      <div class="section-row"><h3>Latest notes</h3><a href="#mind">${t('viewAll')} →</a></div><div class="panel"><div class="activity-list">${data.notes?.length ? data.notes.map(n=>`<div class="activity-item"><span class="activity-point"></span><div><b>${escapeHTML(n.title)}</b><small>Updated ${shortDate(n.updated_at)}</small></div></div>`).join('') : `<div class="muted" style="font-size:10px">Your saved ideas will appear here.</div>`}</div></div></div>
      <div><div class="section-row"><h3>${t('quickActions')}</h3></div><div class="panel"><div class="quick-actions"><button class="quick-action" data-action="new-project"><span>▦</span><b>${t('newProject')}</b><small>Organize a new idea</small></button><button class="quick-action" data-action="new-note"><span>▤</span><b>${t('newNote')}</b><small>Capture a thought</small></button><button class="quick-action" data-action="go-assistant"><span>✳</span><b>${t('askOrbit')}</b><small>Think it through</small></button><button class="quick-action" data-action="go-studio"><span>✧</span><b>${t('createPlan')}</b><small>Turn intent into action</small></button></div></div>
      <div class="section-row"><h3>Build status</h3></div><div class="panel"><div class="activity-list"><div class="activity-item"><span class="activity-point"></span><div><b>Workspace database</b><small>Connected and persistent</small></div><span class="status-chip completed">Online</span></div><div class="activity-item"><span class="activity-point"></span><div><b>AI provider</b><small>${state.settings?.ai_configured ? 'Credentials configured' : 'Connect a provider in Settings'}</small></div><span class="status-chip ${state.settings?.ai_configured?'completed':''}">${state.settings?.ai_configured?'Ready':'Setup'}</span></div><div class="activity-item"><span class="activity-point"></span><div><b>GitHub</b><small>${state.settings?.github_configured?'Account connected':'Optional integration'}</small></div><span class="status-chip ${state.settings?.github_configured?'completed':''}">${state.settings?.github_configured?'Ready':'Optional'}</span></div></div><a href="#settings" class="text-link" style="display:inline-block;margin-top:16px">Configure integrations →</a></div></div></div>`;
    try { state.settings = await api('/api/settings'); } catch (_) {}
  }

  async function renderProjects() {
    const data = await api('/api/projects');
    const projects = data.projects || [];
    $('#page-content').innerHTML = `${head('PLAN · TRACK · DELIVER','Projects','A clear view of the work you are moving forward.',`<button class="btn btn-primary" data-action="new-project">＋ ${t('newProject')}</button>`)}<div class="section-row" style="margin-top:0"><span class="muted" style="font-size:10px">${projects.length} projects in this workspace</span></div><div class="grid list-grid">${projects.length ? projects.map(p=>`<article class="project-card"><div class="card-top"><span class="card-icon">◈</span><span class="status-chip ${escapeHTML(p.status)}">${escapeHTML(p.status)}</span></div><h3>${escapeHTML(p.name)}</h3><p>${escapeHTML(p.description || 'No description added.')}</p><div class="progress"><span style="width:${Math.max(0,Math.min(100,Number(p.progress)||0))}%"></span></div><div class="card-footer"><span>${Number(p.task_done)||0}/${Number(p.task_count)||0} tasks · ${Number(p.progress)||0}%</span><button class="inline-action" data-action="open-project" data-id="${p.id}">Manage →</button></div></article>`).join('') : empty('◈',t('noProjects'),t('noProjectsDesc'),`<button class="btn btn-primary btn-sm" data-action="new-project">＋ ${t('newProject')}</button>`)}</div>`;
  }

  function projectRow(p) { return `<div class="project-row"><div class="project-mark">◈</div><div class="project-row-main"><b>${escapeHTML(p.name)}</b><small>${escapeHTML(p.description || 'No description yet')}</small><div class="progress"><span style="width:${Math.max(0,Math.min(100,Number(p.progress)||0))}%"></span></div></div><div class="project-percent">${Number(p.progress)||0}%</div><button class="inline-action" data-action="open-project" data-id="${p.id}">Open</button></div>`; }

  async function renderAssistant() {
    const [history, settings] = await Promise.all([api('/api/conversations'),api('/api/settings')]); state.settings = settings;
    $('#page-content').innerHTML = `${head('THINK WITH ORBIT','AI Assistant','A focused thinking partner for planning, building, writing and analysis.')}<div class="assistant-layout"><aside class="panel chat-history"><button class="btn btn-primary" data-action="new-chat">＋ ${t('newConversation')}</button><div class="history-label">RECENT CONVERSATIONS</div><div id="conversation-list">${(history.conversations||[]).map(c=>`<button class="history-item ${Number(c.id)===Number(state.conversationId)?'active':''}" data-action="load-chat" data-id="${c.id}">${escapeHTML(c.title)}</button>`).join('') || '<small class="muted">No conversations yet.</small>'}</div></aside><section class="panel chat-panel"><div class="chat-toolbar"><div><strong>ORBIT / ${state.chatMode.toUpperCase()}</strong><small>${settings.ai_configured ? 'AI provider connected' : 'Connect an AI provider in Settings to begin'}</small></div><span class="status-chip ${settings.ai_configured?'completed':''}">${settings.ai_configured?'Ready':'Setup required'}</span></div><div id="chat-messages" class="chat-messages">${chatWelcome()}</div><form id="chat-form" class="chat-composer"><div class="composer-box"><textarea id="chat-input" rows="2" placeholder="${t('typeMessage')}" required></textarea><div class="composer-bottom"><select id="chat-mode" aria-label="Assistant mode">${[['assistant','General assistant'],['plan','Planning'],['code','Code'],['research','Research'],['write','Writing'],['analyze','Analysis']].map(([v,l])=>`<option value="${v}" ${v===state.chatMode?'selected':''}>${l}</option>`).join('')}</select><button class="btn btn-primary" type="submit" id="chat-send">${t('send')} ↗</button></div></div><div class="chat-disclaimer">${t('aiDisclosure')}</div></form></section></div>`;
    if (state.conversationId) await loadConversation(state.conversationId, false);
    $('#chat-mode').addEventListener('change', e => state.chatMode = e.target.value);
    $('#chat-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chat-form').requestSubmit(); } });
  }
  function chatWelcome() { return `<div class="chat-welcome"><div class="chat-orb">✳</div><h2>What are we working on?</h2><p>Start with a question, a rough idea or a complex challenge. ORBIT will help you shape it.</p><div class="suggestions"><button class="suggestion" data-action="chat-suggestion" data-value="Help me turn an idea into a practical project plan.">Build a project plan</button><button class="suggestion" data-action="chat-suggestion" data-value="Review this code and suggest improvements for quality and security.">Review my code</button><button class="suggestion" data-action="chat-suggestion" data-value="Help me think through a difficult decision. Show options and trade-offs.">Think through a decision</button></div></div>`; }
  async function loadConversation(id, rerender = true) {
    state.conversationId = Number(id);
    const data = await api(`/api/conversations/${id}`);
    const area = $('#chat-messages'); if (!area) return;
    area.innerHTML = data.messages.length ? data.messages.map(m=>`<div class="message ${m.role==='user'?'user':'assistant'}"><div class="message-meta">${m.role==='user'?'YOU':'ORBIT'} · ${shortDate(m.created_at)}</div><div class="message-body">${escapeHTML(m.content)}</div></div>`).join('') : chatWelcome();
    area.scrollTop = area.scrollHeight;
    $$('.history-item').forEach(el => el.classList.toggle('active', Number(el.dataset.id)===state.conversationId));
  }
  async function handleChat(event) {
    if (event.target.id !== 'chat-form') return;
    event.preventDefault();
    const input = $('#chat-input'); const button = $('#chat-send'); const message = input.value.trim(); if (!message) return;
    const mode = $('#chat-mode').value; state.chatMode = mode;
    input.value = ''; button.disabled = true; button.innerHTML = '<span class="spinner"></span>';
    const area = $('#chat-messages'); if (!state.conversationId) area.innerHTML = '';
    area.insertAdjacentHTML('beforeend', `<div class="message user"><div class="message-meta">YOU</div><div class="message-body">${escapeHTML(message)}</div></div><div class="message assistant"><div class="message-meta">ORBIT</div><div class="message-body"><span class="spinner" style="display:inline-block;vertical-align:middle"></span> Thinking…</div></div>`); area.scrollTop = area.scrollHeight;
    try { const result = await api('/api/chat',{method:'POST',body:JSON.stringify({conversation_id:state.conversationId,message,mode})}); state.conversationId=result.conversation_id; await loadConversation(state.conversationId); const history=await api('/api/conversations'); $('#conversation-list').innerHTML=(history.conversations||[]).map(c=>`<button class="history-item ${Number(c.id)===Number(state.conversationId)?'active':''}" data-action="load-chat" data-id="${c.id}">${escapeHTML(c.title)}</button>`).join(''); }
    catch(error) { toast(error.message,'error'); const last=$$('.message.assistant',area).at(-1); if(last) last.querySelector('.message-body').textContent=error.message; }
    finally { button.disabled=false; button.textContent=`${t('send')} ↗`; }
  }

  async function renderStudio() {
    $('#page-content').innerHTML = `${head('MAKE SOMETHING USEFUL','Studio','Turn a prompt into a draft, plan, idea or code artifact.')}<div class="studio-layout"><section class="panel"><div class="panel-heading"><h3>Creation brief</h3><span class="badge-soft">AI powered</span></div><form id="studio-form"><div class="field"><label>What are we creating?</label><textarea id="studio-prompt" required placeholder="Describe the outcome, audience, constraints and tone…" style="min-height:170px"></textarea></div><div class="field"><label>Creation type</label><select id="studio-kind"><option value="writing">Writing & content</option><option value="code">Code & technical</option><option value="plan">Project plan</option><option value="ideas">Ideas & concepts</option></select></div><button class="btn btn-primary btn-full" id="studio-generate">✧ ${t('generate')}</button></form><div class="section-row"><h3>Start with a direction</h3></div><div class="template-grid"><button class="template" data-action="studio-template" data-value="Write a concise, high-quality product launch announcement for a new AI productivity app. Include headline, benefits and call to action."><b>Launch copy</b><small>Product announcement</small></button><button class="template" data-action="studio-template" data-value="Create a detailed 30-day launch plan for a new digital product. Include weekly milestones, deliverables, dependencies and risks."><b>Launch plan</b><small>Milestones & delivery</small></button><button class="template" data-action="studio-template" data-value="Design a clean, secure REST API in Python for a team task manager. Include endpoints, data models and tests."><b>API blueprint</b><small>Technical design</small></button><button class="template" data-action="studio-template" data-value="Generate ten original product ideas for a small team, with target audience, problem solved and a simple MVP scope."><b>Idea sprint</b><small>Explore new directions</small></button></div></section><section class="panel studio-output"><div class="output-toolbar"><div><h3 style="font-size:12px;margin:0">Your creation</h3><small id="studio-output-meta">Your generated result will appear here.</small></div><button class="btn btn-sm" data-action="copy-output">▣ ${t('copy')}</button></div><div id="studio-output" class="output-placeholder"><div><div class="chat-orb">✧</div><b>Space for the next big idea</b><p>Write a brief and let ORBIT shape a first draft.</p></div></div></section></div>`;
  }
  async function handleStudio(event) {
    if (event.target.id !== 'studio-form') return;
    event.preventDefault(); const prompt=$('#studio-prompt').value.trim(); const kind=$('#studio-kind').value; const button=$('#studio-generate');
    button.disabled=true; button.innerHTML='<span class="spinner"></span> Creating…';
    $('#studio-output').innerHTML='<div class="output-placeholder"><span class="spinner"></span></div>';
    try { const data=await api('/api/studio/generate',{method:'POST',body:JSON.stringify({prompt,kind})}); state.generated=data.output; $('#studio-output').className='output-content'; $('#studio-output').textContent=data.output; $('#studio-output-meta').textContent=`Generated · ${kind}`; }
    catch(error){ $('#studio-output').className='output-placeholder'; $('#studio-output').textContent=error.message; toast(error.message,'error'); }
    finally{button.disabled=false;button.textContent=`✧ ${t('generate')}`;}
  }

  async function renderCode() {
    const settings=await api('/api/settings'); state.settings=settings;
    $('#page-content').innerHTML = `${head('SHIP WITH CONFIDENCE','Code & GitHub','A lightweight bridge between your ideas and your repositories.')}<div class="grid connect-grid"><div class="integration-card"><div class="integration-logo">⌘</div><div class="integration-copy"><h3>GitHub integration</h3><p>${settings.github_configured?'Your GitHub token is stored securely and ready to use.':'Connect a personal access token with repository access to browse repositories and commit files.'}</p><span class="status-chip ${settings.github_configured?'completed':''}">${settings.github_configured?'Connected':'Not connected'}</span> <a href="#settings" class="text-link">Configure →</a></div></div><div class="integration-card"><div class="integration-logo">⌁</div><div class="integration-copy"><h3>Code workspace</h3><p>Commit a text file directly to a repository. Use your own editor for full local development and review changes before committing.</p><span class="status-chip">GitHub Contents API</span></div></div></div><div class="section-row"><h3>Your repositories</h3><button class="btn btn-sm" data-action="load-repos">↻ Refresh repositories</button></div><div id="repo-list" class="repo-list">${settings.github_configured?'<div class="repo-empty">Select “Refresh repositories” to load your GitHub repositories.</div>':'<div class="repo-empty">Connect GitHub in Settings to see your repositories here.</div>'}</div><div class="section-row"><h3>Commit a file</h3></div><section class="panel"><form id="github-file-form" class="form-grid"><div class="field"><label>Repository (owner/name)</label><input id="github-repo" required placeholder="your-account/project"></div><div class="field"><label>File path</label><input id="github-path" required value="README.md" placeholder="src/example.py"></div><div class="field form-span"><label>File content</label><textarea id="github-content" class="code-editor" placeholder="# Add your content" required></textarea><div class="hint">Creates the file or updates it if it already exists. The change is committed immediately.</div></div><div class="field form-span"><label>Commit message</label><input id="github-message" value="Add file with ORBIT"></div><div class="form-span" style="display:flex;justify-content:flex-end"><button class="btn btn-primary">Commit file ↗</button></div></form></section>`;
  }
  async function loadRepos() {
    const host=$('#repo-list'); if(host)host.innerHTML='<div class="repo-empty"><span class="spinner" style="display:inline-block"></span> Loading repositories…</div>';
    try { const data=await api('/api/github/repos'); state.repositories=data.repositories||[]; if(!host)return; host.innerHTML=state.repositories.length?state.repositories.map(r=>`<div class="repo-row"><span>◈</span><div><b>${escapeHTML(r.full_name)}</b><small>${escapeHTML(r.description|| (r.private?'Private repository':'Public repository'))}</small></div><span class="badge-soft">${r.private?'Private':'Public'}</span><a href="${escapeHTML(r.html_url)}" target="_blank" rel="noopener">Open ↗</a></div>`).join(''):'<div class="repo-empty">No repositories were returned for this token.</div>'; }
    catch(error){if(host)host.textContent=error.message;toast(error.message,'error');}
  }
  async function handleGithubFile(event) {
    if(event.target.id!=='github-file-form')return;event.preventDefault();const button=event.target.querySelector('button[type="submit"]')||event.target.querySelector('button');button.disabled=true;button.textContent='Committing…';
    try{const data=await api('/api/github/file',{method:'POST',body:JSON.stringify({repository:$('#github-repo').value.trim(),path:$('#github-path').value.trim(),content:$('#github-content').value,message:$('#github-message').value.trim()})});toast('File committed to GitHub.');if(data.commit)window.open(data.commit,'_blank','noopener');}
    catch(error){toast(error.message,'error');}finally{button.disabled=false;button.textContent='Commit file ↗';}
  }

  async function renderMind() {
    const data=await api('/api/notes');
    $('#page-content').innerHTML=`${head('YOUR EXTERNAL MEMORY','Mind','Capture context once. Find it when it matters.')}<div class="section-row" style="margin-top:0"><span class="muted" style="font-size:10px">${data.notes.length} saved notes</span><button class="btn btn-primary" data-action="new-note">＋ ${t('newNote')}</button></div><div class="grid list-grid">${data.notes.length?data.notes.map(n=>`<article class="note-card"><div class="card-top"><span class="card-icon">▤</span><span class="status-chip">${shortDate(n.updated_at)}</span></div><h3>${escapeHTML(n.title)}</h3><p class="note-body-preview">${escapeHTML(n.body)}</p><div class="note-tags">${escapeHTML(n.tags||'NO TAGS')}</div><div class="card-footer"><span>Saved note</span><div class="card-actions"><button class="inline-action" data-action="view-note" data-id="${n.id}">Open</button><button class="inline-action" data-action="delete-note" data-id="${n.id}">${t('delete')}</button></div></div></article>`).join(''):empty('▤',t('noNotes'),t('noNotesDesc'),`<button class="btn btn-primary btn-sm" data-action="new-note">＋ ${t('newNote')}</button>`)}</div>`;
    state.notes=data.notes;
  }

  async function renderAgents() {
    const agents=[['strategist','◎','Strategist','Turn ambiguous goals into a sharp direction, milestones and clear decisions.','plan'],['developer','‹›','Developer','Design, debug and review software with secure engineering practices.','code'],['researcher','⌕','Researcher','Structure a research question and separate evidence from assumptions.','research'],['writer','✧','Writer','Create thoughtful, polished content for any audience or channel.','write'],['analyst','▥','Analyst','Compare options, inspect data and explain trade-offs clearly.','analyze'],['generalist','✳','Orbit Core','A versatile collaborator for questions, ideas and complex work.','assistant']];
    $('#page-content').innerHTML=`${head('SPECIALIZED INTELLIGENCE','AI Agents','Choose a focused working mode. Agents use the AI provider you configure.')}<div class="grid agent-grid">${agents.map(a=>`<article class="agent-card"><div class="agent-symbol">${a[1]}</div><h3>${a[2]}</h3><p>${a[3]}</p><button class="btn btn-sm" data-action="agent-start" data-mode="${a[4]}" data-name="${a[2]}">Start session ↗</button></article>`).join('')}</div><div class="section-row"><h3>How agents work</h3></div><div class="panel"><p class="muted" style="font-size:10px;margin:0">Agents are specialized instruction modes in your configured AI model. They do not run in the background, access private data, browse the web or execute code unless a corresponding integration and permission are explicitly provided. Their outputs are suggestions until you take action.</p></div>`;
  }

  async function renderAutomations() {
    const data=await api('/api/workflows');
    $('#page-content').innerHTML=`${head('REPEATABLE WORKFLOWS','Automations','Save useful instructions and run them on demand.')}<div class="section-row" style="margin-top:0"><span class="muted" style="font-size:10px">${data.workflows.length} workflows</span><button class="btn btn-primary" data-action="new-workflow">＋ Create workflow</button></div><div class="grid list-grid">${data.workflows.length?data.workflows.map(w=>`<article class="workflow-card"><div class="card-top"><span class="card-icon">⤳</span><span class="status-chip ${w.enabled?'completed':''}">${w.enabled?'Enabled':'Paused'}</span></div><h3>${escapeHTML(w.name)}</h3><p>${escapeHTML(w.description||'No description added.')}</p><div class="workflow-prompt">${escapeHTML(w.prompt)}</div><div class="card-footer"><span>Last run ${shortDate(w.last_run_at)}</span><div class="card-actions"><button class="inline-action" data-action="toggle-workflow" data-id="${w.id}" data-enabled="${w.enabled?0:1}">${w.enabled?'Pause':'Enable'}</button><button class="inline-action" data-action="delete-workflow" data-id="${w.id}">Delete</button><button class="btn btn-sm btn-primary" data-action="run-workflow" data-id="${w.id}" ${w.enabled?'':'disabled'}>▶ ${t('run')}</button></div></div></article>`).join(''):empty('⤳',t('noWorkflows'),t('noWorkflowsDesc'),`<button class="btn btn-primary btn-sm" data-action="new-workflow">＋ Create workflow</button>`)}</div>`;
  }

  async function renderLabs() {
    const settings=await api('/api/settings'); state.settings=settings;
    $('#page-content').innerHTML=`${head('EXPERIMENTATION SPACE','Labs','Try prompts, evaluate approaches and explore new workflows.')}<div class="grid dashboard-grid"><section class="panel"><div class="panel-heading"><h3>Prompt laboratory</h3><span class="status-chip">Interactive</span></div><form id="labs-form"><div class="field"><label>Experiment prompt</label><textarea id="labs-prompt" required placeholder="Ask a question, test an instruction or compare two approaches…" style="min-height:220px"></textarea></div><div class="field"><label>Temperature</label><select id="labs-temperature"><option value="0.2">0.2 · Precise</option><option value="0.5" selected>0.5 · Balanced</option><option value="0.8">0.8 · Exploratory</option></select><div class="hint">The default workspace model settings are used. Temperature control is descriptive in this release; provider-level temperature is currently fixed for safe consistency.</div></div><button class="btn btn-primary btn-full">Run experiment ↗</button></form></section><section class="panel"><div class="panel-heading"><h3>Experiment output</h3><span class="badge-soft">Live</span></div><div id="labs-output" class="output-placeholder"><div><div class="chat-orb">⌬</div><b>Test a hypothesis</b><p>Run an experiment to see the model response here.</p></div></div></section></div><div class="section-row"><h3>Environment status</h3></div><div class="grid stats-grid">${stat('AI provider',settings.ai_configured?'Ready':'Not configured','✳',settings.ai_model)}${stat('GitHub',settings.github_configured?'Connected':'Optional','⌘','Repository integration')}${stat('Workspace storage','Online','▤','SQLite persistence')}${stat('Runtime','Python / Flask','⌬','Single-service deployment')}</div>`;
  }
  async function handleLabs(event) {
    if(event.target.id!=='labs-form')return;event.preventDefault();const output=$('#labs-output');output.innerHTML='<div class="output-placeholder"><span class="spinner"></span></div>';
    try{const data=await api('/api/studio/generate',{method:'POST',body:JSON.stringify({kind:'ideas',prompt:$('#labs-prompt').value.trim()})});output.className='output-content';output.textContent=data.output;}
    catch(error){output.textContent=error.message;toast(error.message,'error');}
  }

  async function renderTeams() {
    const data=await api('/api/workspaces');
    $('#page-content').innerHTML=`${head('WORK BETTER TOGETHER','Teams','Shared spaces for projects, notes and repeatable workflows.')}<div class="grid dashboard-grid"><section class="panel"><div class="panel-heading"><h3>Your workspaces</h3><button class="btn btn-sm btn-primary" data-action="create-workspace">＋ New team</button></div><div class="activity-list">${data.workspaces.map(w=>`<div class="team-row"><div class="workspace-avatar">${escapeHTML(initials(w.name).slice(0,1))}</div><div class="team-row-main"><b>${escapeHTML(w.name)}</b><small>${w.members} member${w.members===1?'':'s'} · ${escapeHTML(w.role)}</small></div>${w.invite_code?`<button class="inline-action" data-action="copy-invite" data-code="${escapeHTML(w.invite_code)}">Copy invite</button>`:''}</div>`).join('')}</div></section><section class="panel"><div class="panel-heading"><h3>Join a workspace</h3></div><form id="join-team-form"><div class="field"><label>Invitation code</label><input id="team-code" required placeholder="Paste a workspace invite code"></div><button class="btn btn-primary btn-full">Join workspace ↗</button></form><div class="settings-section" style="margin-top:20px"><h4>How invitations work</h4><p>Share the generated invite code with people you trust. Anyone with the code can join, so treat it like a password and rotate it by creating a new workspace if it is exposed.</p></div></section></div>`;
  }

  async function renderConnect() {
    const s=await api('/api/settings');state.settings=s;
    $('#page-content').innerHTML=`${head('YOUR TOOL ECOSYSTEM','Connect','Bring your existing tools into ORBIT. Integrations remain optional and permission-scoped.')}<div class="grid connect-grid"><article class="integration-card"><div class="integration-logo">⌘</div><div class="integration-copy"><h3>GitHub</h3><p>Browse repositories and create or update files through GitHub’s Contents API.</p><span class="status-chip ${s.github_configured?'completed':''}">${s.github_configured?t('connected'):t('notConnected')}</span><div style="margin-top:12px"><a href="#settings" class="btn btn-sm">Manage connection</a></div></div></article><article class="integration-card"><div class="integration-logo">✳</div><div class="integration-copy"><h3>OpenAI-compatible AI provider</h3><p>Use an API endpoint and key you control. Supports the Chat Completions-compatible interface.</p><span class="status-chip ${s.ai_configured?'completed':''}">${s.ai_configured?t('connected'):t('notConnected')}</span><div style="margin-top:12px"><a href="#settings" class="btn btn-sm">Manage provider</a></div></div></article><article class="integration-card"><div class="integration-logo">▤</div><div class="integration-copy"><h3>ORBIT database</h3><p>Projects, conversations, notes, workflows and account settings are stored in your local SQLite database.</p><span class="status-chip completed">Connected</span></div></article><article class="integration-card"><div class="integration-logo">⇄</div><div class="integration-copy"><h3>API-first architecture</h3><p>Use the documented REST API as the foundation for future integrations and custom clients.</p><span class="status-chip">Available</span><a href="/api/health" target="_blank" rel="noopener" class="text-link" style="display:block;margin-top:9px">View health endpoint ↗</a></div></article></div><div class="section-row"><h3>Integration security</h3></div><div class="panel"><p class="muted" style="font-size:10px;margin:0">Credentials are encrypted before being stored in the database. ORBIT never returns saved tokens to the browser. Use least-privilege tokens, keep your deployment secret key stable, and revoke credentials from their provider if they are compromised.</p></div>`;
  }

  async function renderSettings() {
    const s=await api('/api/settings'); state.settings=s;
    $('#page-content').innerHTML=`${head('CONTROL YOUR ENVIRONMENT','Settings','Configure the services that power your workspace.')}<div class="settings-layout"><aside class="panel settings-tabs"><button class="${state.selectedSettingsTab==='ai'?'active':''}" data-action="settings-tab" data-tab="ai">✳ AI provider</button><button class="${state.selectedSettingsTab==='github'?'active':''}" data-action="settings-tab" data-tab="github">⌘ GitHub</button><button class="${state.selectedSettingsTab==='account'?'active':''}" data-action="settings-tab" data-tab="account">◉ Account</button></aside><section class="panel settings-content">${settingsTabHTML(s)}</section></div>`;
  }
  function settingsTabHTML(s) {
    if(state.selectedSettingsTab==='github')return `<h3>GitHub connection</h3><p>Connect a personal access token to access repositories you are authorized to use.</p><form id="github-settings-form"><div class="settings-section"><h4>Personal access token</h4><p>Use a fine-grained token with access only to the repositories you need. Contents: read and write is required to commit files.</p><div class="field"><label>GitHub token</label><input id="github-token" type="password" autocomplete="new-password" placeholder="${s.github_configured?'Token saved · enter a new token to replace it':'Paste your GitHub token'}"></div><div style="display:flex;gap:8px;align-items:center"><button class="btn btn-primary">Save connection</button><button class="btn btn-quiet" type="button" data-action="clear-github">Disconnect</button><span class="status-chip ${s.github_configured?'completed':''}">${s.github_configured?'Connected':'Not connected'}</span></div></div></form><div class="settings-section"><h4>Security note</h4><p>Your token is encrypted at rest and never displayed again. ORBIT uses it only for repository operations you initiate.</p></div>`;
    if(state.selectedSettingsTab==='account')return `<h3>Your account</h3><p>Basic account details and workspace preferences.</p><div class="settings-section"><h4>Profile</h4><div class="field"><label>Display name</label><input value="${escapeHTML(state.user.display_name)}" disabled></div><div class="field"><label>Email address</label><input value="${escapeHTML(state.user.email)}" disabled></div><p>Account profile editing and password recovery require a verified email workflow and are not included in this first release.</p></div><div class="settings-section"><h4>Appearance</h4><p>Choose a comfortable workspace theme.</p><button class="btn" data-action="toggle-theme">Toggle light / dark theme</button> <button class="btn" data-action="toggle-language">English / العربية</button></div><div class="settings-section"><h4>Data ownership</h4><p>Your workspace database is stored on the server where ORBIT runs. Back up the configured SQLite file and protect your deployment encryption secret.</p></div>`;
    return `<h3>AI provider</h3><p>Use an OpenAI-compatible endpoint. API usage and billing are managed by your provider account.</p><form id="ai-settings-form"><div class="settings-section"><h4>Provider endpoint</h4><div class="field"><label>Base URL</label><input id="ai-base-url" type="url" value="${escapeHTML(s.ai_base_url)}" required placeholder="https://api.openai.com/v1"><div class="hint">Public HTTPS endpoint only. Do not enter private or local network addresses.</div></div><div class="field"><label>Model identifier</label><input id="ai-model" value="${escapeHTML(s.ai_model)}" required placeholder="gpt-4o-mini"></div></div><div class="settings-section"><h4>API credentials</h4><div class="field"><label>API key</label><input id="ai-api-key" type="password" autocomplete="new-password" placeholder="${s.ai_configured?'Key saved · enter a new key to replace it':'Paste your provider API key'}"></div><p>${s.ai_configured?'An API key is configured. Leave the field empty to keep the existing key.':'No account API key is saved. You can also configure OPENAI_API_KEY on the server.'}</p><label style="display:flex;gap:8px;align-items:center;font-size:10px;color:var(--muted)"><input type="checkbox" id="ai-clear-key"> Remove the saved API key</label></div><div style="display:flex;align-items:center;gap:10px"><button class="btn btn-primary">${t('save')}</button><span class="status-chip ${s.ai_configured?'completed':''}">${s.ai_configured?'Provider configured':'Setup required'}</span></div></form><div class="settings-section" style="margin-top:20px"><h4>Compatibility</h4><p>ORBIT currently sends requests to <code>/chat/completions</code>. The provider must support this interface and the selected model.</p></div>`;
  }

  function openModal(title, content) {
    $('#modal-root').innerHTML=`<div class="modal-backdrop" data-action="backdrop-close"><div class="modal" role="dialog" aria-modal="true"><div class="modal-head"><h3>${escapeHTML(title)}</h3><button class="modal-close" data-action="close-modal">×</button></div>${content}</div></div>`;
  }
  function closeModal(){ $('#modal-root').innerHTML=''; }
  function newProjectModal(){openModal('Create a project',`<form id="project-form"><div class="field"><label>Project name</label><input id="project-name" required maxlength="100" placeholder="A new idea worth building"></div><div class="field"><label>Description</label><textarea id="project-description" maxlength="1200" placeholder="What are you trying to achieve?"></textarea></div><div class="modal-actions"><button type="button" class="btn" data-action="close-modal">${t('cancel')}</button><button class="btn btn-primary">Create project</button></div></form>`);}
  function newNoteModal(){openModal('Capture a note',`<form id="note-form"><div class="field"><label>Title</label><input id="note-title" required maxlength="140" placeholder="A thought to remember"></div><div class="field"><label>Note</label><textarea id="note-body" maxlength="20000" required placeholder="Write down the context…" style="min-height:150px"></textarea></div><div class="field"><label>Tags</label><input id="note-tags" maxlength="300" placeholder="product, idea, research"></div><div class="modal-actions"><button type="button" class="btn" data-action="close-modal">${t('cancel')}</button><button class="btn btn-primary">Save note</button></div></form>`);}
  function newWorkflowModal(){openModal('Create an automation',`<form id="workflow-form"><div class="field"><label>Workflow name</label><input id="workflow-name" required maxlength="100" placeholder="Weekly project review"></div><div class="field"><label>Description</label><input id="workflow-description" maxlength="500" placeholder="A short explanation"></div><div class="field"><label>Instruction for ORBIT</label><textarea id="workflow-prompt" required maxlength="5000" style="min-height:140px" placeholder="Review the following project context and produce a concise action summary…"></textarea><div class="hint">Workflows run when you press Run now; they do not run on a schedule in this release.</div></div><div class="modal-actions"><button type="button" class="btn" data-action="close-modal">${t('cancel')}</button><button class="btn btn-primary">Create workflow</button></div></form>`);}
  function newWorkspaceModal(){openModal('Create a team workspace',`<form id="workspace-form"><div class="field"><label>Workspace name</label><input id="workspace-new-name" required maxlength="70" placeholder="Product team"></div><div class="modal-actions"><button type="button" class="btn" data-action="close-modal">${t('cancel')}</button><button class="btn btn-primary">Create workspace</button></div></form>`);}
  async function projectModal(id){try{const data=await api(`/api/projects/${id}/tasks`);const projects=await api('/api/projects');const project=projects.projects.find(p=>Number(p.id)===Number(id));if(!project)return;state.projectId=id;openModal(project.name,`<form id="project-edit-form" data-id="${id}" class="form-grid"><div class="field form-span"><label>Project name</label><input id="project-edit-name" required maxlength="100" value="${escapeHTML(project.name)}"></div><div class="field form-span"><label>Description</label><textarea id="project-edit-description" maxlength="1200">${escapeHTML(project.description||'')}</textarea></div><div class="field"><label>Status</label><select id="project-edit-status"><option value="active" ${project.status==='active'?'selected':''}>Active</option><option value="paused" ${project.status==='paused'?'selected':''}>Paused</option><option value="completed" ${project.status==='completed'?'selected':''}>Completed</option></select></div><div class="field"><label>Progress (%)</label><input id="project-edit-progress" type="number" min="0" max="100" value="${Number(project.progress)||0}"></div><div class="form-span" style="display:flex;justify-content:flex-end"><button class="btn btn-primary btn-sm">Save project details</button></div></form><div class="section-row"><h3>Tasks</h3><span class="badge-soft">${data.tasks.filter(x=>x.done).length}/${data.tasks.length} done</span></div><div id="task-list" class="activity-list">${data.tasks.map(task=>`<label class="activity-item"><input type="checkbox" data-action="toggle-task" data-id="${task.id}" ${task.done?'checked':''}><span style="font-size:10px;${task.done?'text-decoration:line-through;color:var(--muted)':''}">${escapeHTML(task.title)}</span></label>`).join('')||'<small class="muted">No tasks yet.</small>'}</div><form id="task-form" style="display:flex;gap:8px;margin-top:17px"><input id="task-title" class="input-control" required placeholder="Add a task…"><button class="btn btn-primary">＋</button></form><div class="modal-actions"><button class="btn btn-danger" data-action="delete-project" data-id="${id}">Delete project</button><button class="btn" data-action="close-modal">Close</button></div>`);}catch(error){toast(error.message,'error');}}
  async function viewNote(id){const data=await api('/api/notes');const note=data.notes.find(n=>Number(n.id)===Number(id));if(!note)return;openModal('Edit note',`<form id="note-edit-form" data-id="${id}"><div class="field"><label>Title</label><input id="note-edit-title" required maxlength="140" value="${escapeHTML(note.title)}"></div><div class="field"><label>Note</label><textarea id="note-edit-body" maxlength="20000" required style="min-height:170px">${escapeHTML(note.body)}</textarea></div><div class="field"><label>Tags</label><input id="note-edit-tags" maxlength="300" value="${escapeHTML(note.tags||'')}"></div><div class="modal-actions"><button type="button" class="btn btn-danger" data-action="delete-note" data-id="${id}">Delete note</button><button type="button" class="btn" data-action="close-modal">${t('cancel')}</button><button class="btn btn-primary">Save note</button></div></form>`);}

  async function handleDynamicSubmit(event) {
    const forms={
      'chat-form':handleChat,'studio-form':handleStudio,'github-file-form':handleGithubFile,'labs-form':handleLabs
    };
    if(forms[event.target.id]) { await forms[event.target.id](event); return; }
    if(event.target.id==='project-form'){event.preventDefault();try{await api('/api/projects',{method:'POST',body:JSON.stringify({name:$('#project-name').value,description:$('#project-description').value})});closeModal();toast('Project created.');render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='note-form'){event.preventDefault();try{await api('/api/notes',{method:'POST',body:JSON.stringify({title:$('#note-title').value,body:$('#note-body').value,tags:$('#note-tags').value})});closeModal();toast('Note saved.');render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='note-edit-form'){event.preventDefault();try{await api(`/api/notes/${event.target.dataset.id}`,{method:'PATCH',body:JSON.stringify({title:$('#note-edit-title').value,body:$('#note-edit-body').value,tags:$('#note-edit-tags').value})});closeModal();toast('Note updated.');render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='project-edit-form'){event.preventDefault();try{await api(`/api/projects/${event.target.dataset.id}`,{method:'PATCH',body:JSON.stringify({name:$('#project-edit-name').value,description:$('#project-edit-description').value,status:$('#project-edit-status').value,progress:$('#project-edit-progress').value})});toast('Project updated.');await projectModal(event.target.dataset.id);render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='workflow-form'){event.preventDefault();try{await api('/api/workflows',{method:'POST',body:JSON.stringify({name:$('#workflow-name').value,description:$('#workflow-description').value,prompt:$('#workflow-prompt').value})});closeModal();toast('Workflow created.');render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='workspace-form'){event.preventDefault();try{const data=await api('/api/workspaces',{method:'POST',body:JSON.stringify({name:$('#workspace-new-name').value})});state.workspaceId=data.id;const me=await api('/api/workspaces');state.workspaces=me.workspaces;closeModal();hydrateShell();toast('Workspace created.');render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='join-team-form'){event.preventDefault();try{const data=await api('/api/workspaces/join',{method:'POST',body:JSON.stringify({invite_code:$('#team-code').value.trim()})});const list=await api('/api/workspaces');state.workspaces=list.workspaces;state.workspaceId=data.id;hydrateShell();toast(`Joined ${data.name}.`);render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='ai-settings-form'){event.preventDefault();try{const apiKey=$('#ai-api-key').value;await api('/api/settings/ai',{method:'PUT',body:JSON.stringify({base_url:$('#ai-base-url').value,model:$('#ai-model').value,api_key:apiKey,clear_key:$('#ai-clear-key').checked})});state.settings=await api('/api/settings');toast('AI provider settings saved.');render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='github-settings-form'){event.preventDefault();try{await api('/api/settings/github',{method:'PUT',body:JSON.stringify({token:$('#github-token').value})});toast('GitHub connection saved.');render();}catch(e){toast(e.message,'error');}}
    if(event.target.id==='task-form'){event.preventDefault();try{await api(`/api/projects/${state.projectId}/tasks`,{method:'POST',body:JSON.stringify({title:$('#task-title').value})});await projectModal(state.projectId);}catch(e){toast(e.message,'error');}}
  }

  async function handleGlobalClick(event) {
    const nav=event.target.closest('[data-nav]'); if(nav){event.preventDefault();location.hash=`#${nav.dataset.nav}`;return;}
    const actionEl=event.target.closest('[data-action]'); if(!actionEl)return;
    const {action,id}=actionEl.dataset;
    try {
      switch(action){
        case 'close-modal': closeModal(); break;
        case 'backdrop-close': if(event.target===actionEl)closeModal(); break;
        case 'new-project': newProjectModal(); break;
        case 'new-note': newNoteModal(); break;
        case 'new-workflow': newWorkflowModal(); break;
        case 'create-workspace': newWorkspaceModal(); break;
        case 'go-assistant': location.hash='#assistant'; break;
        case 'go-studio': location.hash='#studio'; break;
        case 'reload-page': render(); break;
        case 'new-chat': state.conversationId=null; state.chatMode='assistant'; renderAssistant(); break;
        case 'load-chat': await loadConversation(id); break;
        case 'chat-suggestion': $('#chat-input').value=actionEl.dataset.value; $('#chat-input').focus(); break;
        case 'agent-start': state.chatMode=actionEl.dataset.mode; location.hash='#assistant'; setTimeout(()=>{const select=$('#chat-mode');if(select)select.value=state.chatMode;const input=$('#chat-input');if(input){input.value=`Act as my ${actionEl.dataset.name}. Help me with: `;input.focus();}},100); break;
        case 'studio-template': $('#studio-prompt').value=actionEl.dataset.value; $$('.template').forEach(el=>el.classList.toggle('selected',el===actionEl)); break;
        case 'copy-output': if(state.generated){await navigator.clipboard.writeText(state.generated);toast('Copied to clipboard.');}else toast('There is no generated output yet.','error');break;
        case 'open-project': await projectModal(id);break;
        case 'delete-project': if(confirm('Delete this project and all its tasks?')){await api(`/api/projects/${id}`,{method:'DELETE',body:'{}'});closeModal();toast('Project deleted.');render();}break;
        case 'delete-note': if(confirm('Delete this note?')){await api(`/api/notes/${id}`,{method:'DELETE',body:'{}'});closeModal();toast('Note deleted.');render();}break;
        case 'view-note': await viewNote(id);break;
        case 'run-workflow': {actionEl.disabled=true;actionEl.textContent='Running…';try{const data=await api(`/api/workflows/${id}/run`,{method:'POST',body:'{}'});openModal('Workflow result',`<div class="output-content">${escapeHTML(data.output)}</div><div class="modal-actions"><button class="btn btn-primary" data-action="close-modal">Done</button></div>`);}finally{actionEl.disabled=false;actionEl.textContent=`▶ ${t('run')}`;}break;}
        case 'toggle-workflow': await api(`/api/workflows/${id}`,{method:'PATCH',body:JSON.stringify({enabled:actionEl.dataset.enabled==='1'})});toast(actionEl.dataset.enabled==='1'?'Workflow enabled.':'Workflow paused.');render();break;
        case 'delete-workflow': if(confirm('Delete this workflow and its run history?')){await api(`/api/workflows/${id}`,{method:'DELETE',body:'{}'});toast('Workflow deleted.');render();}break;
        case 'load-repos': await loadRepos();break;
        case 'copy-invite': await navigator.clipboard.writeText(actionEl.dataset.code);toast('Invitation code copied.');break;
        case 'settings-tab':state.selectedSettingsTab=actionEl.dataset.tab;renderSettings();break;
        case 'clear-github': if(confirm('Disconnect GitHub and remove the saved token?')){await api('/api/settings/github',{method:'PUT',body:JSON.stringify({clear_token:true})});toast('GitHub disconnected.');renderSettings();}break;
        case 'toggle-theme':state.theme=state.theme==='dark'?'light':'dark';localStorage.setItem('orbit-theme',state.theme);applyTheme();break;
        case 'toggle-language':state.language=state.language==='en'?'ar':'en';localStorage.setItem('orbit-language',state.language);applyLanguage();render();break;
        case 'switch-workspace':state.workspaceId=Number(id);$('#workspace-menu').classList.add('hidden');updateWorkspaceLabel();render();break;
        default: break;
      }
    } catch(error){toast(error.message,'error');}
  }

  async function searchWorkspace() {
    const query=$('#global-search').value.trim(); const host=$('#search-results');
    if(query.length<2){host.classList.add('hidden');return;}
    try{const data=await api(`/api/search?q=${encodeURIComponent(query)}`);const matches=[...(data.projects||[]).map(x=>({type:'Project',id:x.id,title:x.name,detail:x.description})),...(data.notes||[]).map(x=>({type:'Note',id:x.id,title:x.title,detail:x.body}))];host.innerHTML=matches.length?matches.map(x=>`<button data-action="search-result" data-type="${x.type}" data-id="${x.id}"><b>${escapeHTML(x.title)}</b><small>${x.type} · ${escapeHTML((x.detail||'').slice(0,100))}</small></button>`).join(''):'<div class="muted" style="padding:12px;font-size:10px">No matching projects or notes.</div>';host.classList.remove('hidden');}
    catch(_){host.classList.add('hidden');}
  }
  function debounce(fn,delay){let timer;return(...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),delay);};}

  document.addEventListener('click', event => {
    const result=event.target.closest('[data-action="search-result"]');
    if(result){$('#search-results').classList.add('hidden');$('#global-search').value='';if(result.dataset.type==='Project')projectModal(result.dataset.id);else viewNote(result.dataset.id);}
  });
  document.addEventListener('change',async event=>{
    if(event.target.matches('[data-action="toggle-task"]')){try{await api(`/api/tasks/${event.target.dataset.id}`,{method:'PATCH',body:JSON.stringify({done:event.target.checked})});await projectModal(state.projectId);}catch(e){toast(e.message,'error');}}
  });

  boot();
})();
