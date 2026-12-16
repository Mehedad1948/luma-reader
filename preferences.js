const apps = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' };
const labels = {
  configured: ['ثبت شده', 'حذف اتصال'],
  available: ['تنظیم نشده', 'اتصال'],
  outdated: ['مسیر نسخهٔ قبلی', 'به‌روزرسانی'],
  disabled: ['غیرفعال در برنامهٔ مقصد', 'فعال‌سازی'],
  conflict: ['نام luma از قبل استفاده شده', 'تنظیم دستی'],
  unavailable: ['تنظیمات قابل خواندن نیست', 'تنظیم دستی'],
};

export function setupPreferences({ $, node, notify, assistant, index, refresh, drawRows, providers }) {
  let origin = 'shelfView',
    busy = false,
    version = 0;
  const scroll = $('prefScroll');
  const anchors = [...$('prefNav').querySelectorAll('button')];
  function highlight() {
    const atEnd = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 2;
    const active = atEnd
      ? anchors.at(-1)
      : anchors.findLast(
          (b) => $(b.dataset.go).getBoundingClientRect().top <= scroll.getBoundingClientRect().top + 46,
        ) || anchors[0];
    for (const button of anchors) {
      button.classList.toggle('selected', button === active);
      if (button === active) button.setAttribute('aria-current', 'location');
      else button.removeAttribute('aria-current');
    }
  }
  scroll.onscroll = highlight;
  function jump(id) {
    if (id === 'providersPane') scroll.scrollTop = 0;
    else scroll.scrollTop += $(id).getBoundingClientRect().top - scroll.getBoundingClientRect().top + 2;
    highlight();
  }
  for (const button of anchors) button.onclick = () => jump(button.dataset.go);
  function show(view) {
    for (const id of ['shelfView', 'research', 'settings']) $(id).hidden = view !== id;
    $('openResearch').classList.toggle('selected', view === 'research');
    for (const button of $('rail').querySelectorAll('button')) {
      const active = button.dataset.filter
        ? view === 'shelfView' && button.classList.contains('selected')
        : button.id === 'openResearch'
          ? view === 'research'
          : button.id === 'manage' && view === 'settings';
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    $('manage').classList.toggle('selected', view === 'settings');
    $('library').dataset.view = view;
  }
  function exit(to) {
    if (!$('settings').hidden) {
      if ($('account').inert) window.luma.stop();
      assistant.clearKey();
      $('manual').open = false;
      $('library').classList.remove('from-reader');
      if (origin === 'reader') {
        show($('library').dataset.returnView);
        $('library').hidden = true;
        $('reader').hidden = false;
        assistant.resume();
        return;
      }
    }
    show(to);
    if (to === 'research') refresh();
  }
  function back() {
    exit(origin);
    if (origin === 'shelfView') $('manage').focus();
    if (origin === 'research') $('researchQuery').focus({ preventScroll: true });
  }
  function settings(section = 'providersPane', filter = '') {
    if ($('settings').hidden) {
      const inReader = $('assistant').open;
      origin = inReader ? 'reader' : !$('research').hidden ? 'research' : 'shelfView';
      if (inReader) {
        $('library').dataset.returnView = $('research').hidden ? 'shelfView' : 'research';
        $('assistant').close();
        $('reader').hidden = true;
        $('library').classList.add('from-reader');
        $('library').hidden = false;
      }
      show('settings');
      $('sourceFilter').value = filter;
      $('sourceMode').value = 'all';
      refresh();
      drawRows();
      assistant.prepare(inReader).catch((e) => notify(e.message));
      checkClients();
    } else if (
      section === 'sources' &&
      ($('sourceFilter').value !== filter || $('sourceMode').value !== 'all')
    ) {
      $('sourceFilter').value = filter;
      $('sourceMode').value = 'all';
      drawRows();
    }
    jump(section);
  }
  $('leaveSettings').onclick = back;
  $('manage').onclick = $('configure').onclick = () => settings();
  $('goAgents').onclick = $('openMcpTranslationSettings').onclick = $('openMcpSummarySettings').onclick = () => settings('agents');
  $('openMcpSummarySources').onclick = () => settings('sources');
  $('tabSources').onclick = $('pickBooks').onclick = $('moreSources').onclick = () => settings('sources');
  $('settings').addEventListener('servicesChanged', (event) => {
    providers();
    if (origin === 'reader' && !$('settings').hidden && event.detail?.connected) back();
  });
  const list = $('clientList');
  function row(client, status) {
    const name = apps[client],
      [description, action] = labels[status];
    const el = node('div', 'agent-row');
    el.dataset.client = client;
    el.dataset.status = status;
    const icon = node('span', 'app-badge', { codex: '>_', claude: '✳', antigravity: 'A' }[client]);
    icon.dir = 'ltr';
    icon.setAttribute('aria-hidden', 'true');
    const title = node('bdi', '', name);
    const state = node('small', '', description);
    const actionButton = node('button', status === 'configured' ? 'unlink' : 'tint', action);
    actionButton.setAttribute('aria-label', action + ' ' + name);
    el.append(icon, title, state, actionButton);
    actionButton.onclick = async () => {
      if (busy) return;
      if (status === 'unavailable' || status === 'conflict') {
        $('manual').open = true;
        $('mcpClient').value = name;
        $('mcpClient').onchange();
        $('manual').scrollIntoView({ block: 'center' });
        return;
      }
      const remove = status === 'configured';
      if (remove && !confirm('فقط اتصال لوما از تنظیمات ' + name + ' حذف شود؟')) return;
      busy = true;
      version++;
      actionButton.textContent = 'در حال ثبت…';
      list.inert = true;
      $('refreshClients').disabled = true;
      try {
        const next = await index({ action: 'client', client, op: remove ? 'remove' : 'apply' });
        el.replaceWith(row(client, next));
        notify(
          remove
            ? 'اتصال لوما حذف شد. ' + name + ' را دوباره باز کنید.'
            : 'تنظیمات ثبت شد. ' +
                name +
                ' را دوباره باز کنید.' +
                (!$('enableAgents').checked ? ' دسترسی کتابخانه هنوز خاموش است.' : ''),
        );
      } catch (error) {
        actionButton.textContent = action;
        notify(error.message);
      } finally {
        busy = false;
        list.inert = false;
        $('refreshClients').disabled = false;
      }
    };
    return el;
  }
  async function checkClients() {
    if (busy) return;
    const id = ++version;
    $('refreshClients').disabled = true;
    try {
      const data = await index({ action: 'client', op: 'list' });
      if (id === version)
        list.replaceChildren(...Object.keys(apps).map((client) => row(client, data[client])));
    } catch (error) {
      notify(error.message);
    } finally {
      if (id === version) $('refreshClients').disabled = false;
    }
  }
  $('refreshClients').onclick = checkClients;
  return { settings, exit, back };
}
