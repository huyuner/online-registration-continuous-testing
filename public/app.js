/* 在线培训报名系统 V2.3.0 · 前端公共模块 */
(function () {
  'use strict';

  // 第十四至十六讲：从服务端读取 CT_VARIANT（baseline / seeded），供前端校验使用。
  window.__ctVariant = 'baseline';
  window.__ctVariantLoaded = false;
  fetch('/api/health', { credentials: 'same-origin' })
    .then((response) => response.json())
    .then((data) => {
      if (data && data.features && data.features.ctVariant) {
        window.__ctVariant = data.features.ctVariant;
      }
      window.__ctVariantLoaded = true;
    })
    .catch(() => { window.__ctVariantLoaded = true; });

  const WEEKDAYS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  async function api(path, options) {
    const opts = options || {};
    const init = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: Object.assign({}, opts.headers || {})
    };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }

    const response = await fetch(path, init);
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { success: false, message: text || '响应格式错误' };
    }

    if (!response.ok || data.success === false) {
      const error = new Error(data.message || `请求失败（HTTP ${response.status}）`);
      error.status = response.status;
      error.code = data.code;
      error.data = data;
      throw error;
    }
    return data;
  }

  async function me() {
    try {
      const data = await api('/api/auth/me');
      return data.user;
    } catch {
      return null;
    }
  }

  function homeFor(role) {
    if (role === 'admin') return '/admin.html';
    if (role === 'teacher') return '/teacher.html';
    return '/courses.html';
  }

  async function requireUser(role) {
    const user = await me();
    if (!user) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.replace(`/index.html?next=${next}`);
      return null;
    }
    if (role && user.role !== role) {
      location.replace(homeFor(user.role));
      return null;
    }
    return user;
  }

  function renderHeader(user, active) {
    const mount = document.getElementById('topbar');
    if (!mount) return;

    const isAdmin = user.role === 'admin';
    const isTeacher = user.role === 'teacher';
    let items;
    if (isAdmin) {
      items = [
        { key: 'admin', href: '/admin.html', label: '管理后台' },
        { key: 'courses', href: '/courses.html', label: '课程预览' }
      ];
    } else if (isTeacher) {
      items = [
        { key: 'teacher', href: '/teacher.html', label: '教师工作台' },
        { key: 'courses', href: '/courses.html', label: '课程预览' }
      ];
    } else {
      items = [
        { key: 'courses', href: '/courses.html', label: '课程中心' },
        { key: 'my', href: '/my.html', label: '我的报名' },
        { key: 'notifications', href: '/my.html?tab=notifications', label: '通知' }
      ];
    }

    mount.className = 'topbar';
    mount.innerHTML = `
      <div class="wrap topbar-inner">
        <a class="brand brand-link" href="${homeFor(user.role)}">
          <span class="brand-mark">R</span>
          <span class="brand-text">
            <strong>在线培训报名系统</strong>
            <small>在线培训报名系统 · V2.3.0</small>
          </span>
        </a>
        <nav class="nav-links" aria-label="主导航">
          ${items.map((item) => `
            <a href="${item.href}" class="${active === item.key ? 'active' : ''}">${item.label}</a>
          `).join('')}
        </nav>
        <div class="user-area">
          <span class="avatar" aria-hidden="true">${escapeHtml(initials(user.name))}</span>
          <span class="user-meta">
            <strong>${escapeHtml(user.name)}</strong>
            <small>${escapeHtml(user.studentNo)}${isAdmin ? ' · 管理员' : isTeacher ? ' · 教师' : ''}</small>
          </span>
          <button type="button" class="btn-logout" id="logoutButton">退出</button>
        </div>
      </div>
    `;

    const logout = document.getElementById('logoutButton');
    if (logout) {
      logout.addEventListener('click', async () => {
        try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* 忽略 */ }
        location.href = '/index.html';
      });
    }
  }

  function initials(name) {
    const value = String(name || '').trim();
    return value ? value.slice(0, 1) : 'U';
  }

  function weekdayText(value) {
    return WEEKDAYS[Number(value)] || '';
  }

  function formatDateTime(value) {
    if (!value) return '--';
    return String(value).replace('T', ' ').slice(0, 16);
  }

  function toast(message, type) {
    let stack = document.getElementById('toastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'toastStack';
      stack.className = 'toast-stack';
      document.body.appendChild(stack);
    }
    const item = document.createElement('div');
    item.className = `toast ${type === 'error' ? 'toast-error' : 'toast-success'}`;
    item.innerHTML = `<span class="toast-dot"></span><span>${escapeHtml(message)}</span>`;
    stack.appendChild(item);
    requestAnimationFrame(() => item.classList.add('show'));
    setTimeout(() => {
      item.classList.remove('show');
      setTimeout(() => item.remove(), 220);
    }, 3200);
  }

  function queryParam(name) {
    return new URLSearchParams(location.search).get(name);
  }

  window.App = {
    WEEKDAYS,
    api,
    me,
    requireUser,
    renderHeader,
    escapeHtml,
    initials,
    weekdayText,
    formatDateTime,
    toast,
    queryParam
  };
})();
