/**
 * OpenCode Go limits — browser half.
 *
 * One entry in `conversation.composer.dock`, beside the shipped activity and
 * usage pills. It shows the 5-hour, weekly and monthly OpenCode Go allowance
 * percentages at a glance; clicking opens a detailed panel with progress,
 * remaining shares, reset countdowns and a manual refresh. The Host resolves
 * the account key and performs the upstream request; this module only reads
 * the plugin's authenticated, same-origin snapshot route.
 */

window.__ModuleLoader__.load({
  id: 'dsh-opencode-go-limits',
  factory(require) {
    const React = require('react');
    const { createPortal } = require('react-dom');
    const h = React.createElement;

    const NS = 'opencode-go-limits';
    const API_USAGE = '/opencode-go-limits/api/usage';
    const POLL_MS = 60000;
    // The Host allows up to 30 seconds for the entire OpenCode request.
    const HOST_TIMEOUT_MS = 35000;
    const CLOCK_TICK_MS = 30000;
    const WINDOWS = ['rolling', 'weekly', 'monthly'];

    // Set in apply so the component can subscribe to locale changes and format
    // dates in the active language without importing any Harness Client package.
    let localeService = null;

    const EN = {
      'pill.brand': 'Go',
      'pill.loading': 'loading limits…',
      'pill.error': 'limits unavailable',
      'pill.aria': 'OpenCode Go. {windows}. {hint}',
      'pill.hint.open': 'Press to open details.',
      'pill.hint.openStale': 'Data may be out of date. Press to open details.',
      'pill.stale': 'stale',
      'panel.title': 'OpenCode Go',
      'panel.subtitle': 'Subscription limits',
      'panel.refresh': 'Refresh',
      'panel.refreshing': 'Refreshing…',
      'panel.retry': 'Try again',
      'panel.loading': 'Fetching limits from OpenCode…',
      'panel.used': 'used',
      'panel.usedShort': 'used',
      'panel.remaining': 'Remaining {percent}%',
      'panel.resetIn': 'Resets in {time}',
      'panel.resetSoon': 'Waiting for updated limits',
      'panel.resetUnknown': 'Reset time unavailable',
      'panel.updated': 'Updated: {time}',
      'panel.autoRefresh': 'Auto-refresh every minute',
      'panel.footer': 'Source: OpenCode API · key {ref}',
      'panel.sourceShort': 'API OpenCode',
      'panel.staleTitle': 'Data may be out of date',
      'panel.staleBody': 'Showing values from {time}. {reason}.',
      'status.ok': 'OK',
      'status.warn': 'Limit close',
      'status.error': 'Exhausted',
      'status.stale': 'Stale',
      'status.rateLimited': 'Limit reached',
      'status.unknown': 'No data',
      'window.rolling.short': '5h',
      'window.weekly.short': 'wk',
      'window.monthly.short': 'mo',
      'window.rolling.full': '5 hours',
      'window.weekly.full': 'Week',
      'window.monthly.full': 'Month',
      'error.missingKey.title': 'OpenCode Go key not found',
      'error.missingKey.body': 'The DSH credential store has no active key for {refs}. Add your OpenCode Go key in model settings or set apiKeyRef to another stored name.',
      'error.keyRejected.title': 'OpenCode rejected the key',
      'error.keyRejected.body': 'Check your OpenCode Go key in DSH settings. The API replied with status {status}.',
      'error.noAccess.title': 'This key cannot access OpenCode Go',
      'error.noAccess.body': 'Check the Go subscription and workspace for this key. The API returned 403.',
      'error.rateLimited.title': 'OpenCode is temporarily rate limiting requests',
      'error.rateLimited.body': 'The service replied with status 429. Try again in a minute.',
      'error.upstream.title': 'OpenCode returned an error {status}',
      'error.upstream.body': 'The service is temporarily unavailable. Try again later.',
      'error.timeout.title': 'OpenCode did not respond in time',
      'error.timeout.body': 'Check your internet connection and try again.',
      'error.network.title': 'Cannot reach OpenCode',
      'error.network.body': 'Check your internet connection and try again.',
      'error.invalid.title': 'Unexpected response from OpenCode',
      'error.invalid.body': 'The API returned data in an unknown format. Try again later.',
      'error.unavailable.title': 'Limits API unavailable',
      'error.unavailable.body': 'No working OpenCode API address answered. Try again later.',
      'error.internal.title': 'Plugin internal error',
      'error.internal.body': 'The API reply could not be processed. Reload the page or try again later.',
      'error.host.title': 'Local plugin API is unavailable',
      'error.host.body': 'Reload the page or make sure the plugin is enabled in Plugins.',
      'error.generic.title': 'Could not fetch limits',
      'error.generic.body': 'Try again a little later.',
    };

    const RU = {
      'pill.brand': 'Go',
      'pill.loading': 'загрузка лимитов…',
      'pill.error': 'лимиты недоступны',
      'pill.aria': 'OpenCode Go. {windows}. {hint}',
      'pill.hint.open': 'Нажмите, чтобы открыть подробности.',
      'pill.hint.openStale': 'Данные могут быть устаревшими. Нажмите, чтобы открыть подробности.',
      'pill.stale': 'устарело',
      'panel.title': 'OpenCode Go',
      'panel.subtitle': 'Лимиты подписки',
      'panel.refresh': 'Обновить',
      'panel.refreshing': 'Обновление…',
      'panel.retry': 'Повторить',
      'panel.loading': 'Запрашиваю лимиты у OpenCode…',
      'panel.used': 'использовано',
      'panel.usedShort': 'использовано',
      'panel.remaining': 'Осталось {percent}%',
      'panel.resetIn': 'Сброс через {time}',
      'panel.resetSoon': 'Ждём обновления лимитов',
      'panel.resetUnknown': 'Время сброса не указано',
      'panel.updated': 'Обновлено: {time}',
      'panel.autoRefresh': 'Автообновление раз в минуту',
      'panel.footer': 'Источник: API OpenCode · ключ {ref}',
      'panel.sourceShort': 'API OpenCode',
      'panel.staleTitle': 'Данные могут быть устаревшими',
      'panel.staleBody': 'Показаны значения от {time}. {reason}.',
      'status.ok': 'В норме',
      'status.warn': 'Лимит близко',
      'status.error': 'Исчерпан',
      'status.stale': 'Устарело',
      'status.rateLimited': 'Лимит исчерпан',
      'status.unknown': 'Нет данных',
      'window.rolling.short': '5ч',
      'window.weekly.short': 'нед.',
      'window.monthly.short': 'мес.',
      'window.rolling.full': '5 часов',
      'window.weekly.full': 'Неделя',
      'window.monthly.full': 'Месяц',
      'error.missingKey.title': 'Ключ OpenCode Go не найден',
      'error.missingKey.body': 'В хранилище DSH нет действующего ключа для {refs}. Добавьте ключ OpenCode Go в настройках моделей или укажите имя другой записи в параметре apiKeyRef.',
      'error.keyRejected.title': 'OpenCode отклонил ключ',
      'error.keyRejected.body': 'Проверьте ключ OpenCode Go в настройках DSH. API ответил кодом {status}.',
      'error.noAccess.title': 'У ключа нет доступа к OpenCode Go',
      'error.noAccess.body': 'Проверьте подписку Go и рабочее пространство, к которому относится ключ. API вернул код 403.',
      'error.rateLimited.title': 'OpenCode временно ограничил запросы',
      'error.rateLimited.body': 'Сервис ответил кодом 429. Повторите обновление через минуту.',
      'error.upstream.title': 'OpenCode вернул ошибку {status}',
      'error.upstream.body': 'Сервис временно недоступен. Повторите попытку позже.',
      'error.timeout.title': 'OpenCode не ответил вовремя',
      'error.timeout.body': 'Проверьте подключение к интернету и повторите попытку.',
      'error.network.title': 'Нет связи с OpenCode',
      'error.network.body': 'Проверьте подключение к интернету и повторите попытку.',
      'error.invalid.title': 'Неожиданный ответ OpenCode',
      'error.invalid.body': 'API вернул данные в неизвестном формате. Повторите попытку позже.',
      'error.unavailable.title': 'API лимитов недоступно',
      'error.unavailable.body': 'Не удалось найти рабочий адрес API OpenCode. Повторите попытку позже.',
      'error.internal.title': 'Внутренняя ошибка плагина',
      'error.internal.body': 'Не удалось обработать ответ API. Перезагрузите страницу или повторите попытку позже.',
      'error.host.title': 'Локальный API плагина недоступен',
      'error.host.body': 'Перезагрузите страницу или проверьте, что плагин включён в разделе «Плагины».',
      'error.generic.title': 'Не удалось получить лимиты',
      'error.generic.body': 'Повторите попытку чуть позже.',
    };

    const CSS = `
.ogm-anchor{display:inline-flex;min-width:0;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));}
.ogm-pill{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;max-width:100%;min-width:0;padding:1px 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;cursor:pointer;transition:background-color 120ms ease,color 120ms ease;}
@media (hover:hover){.ogm-pill:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);}}
.ogm-pill[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);}
.ogm-pill:focus-visible,.ogm-iconBtn:focus-visible,.ogm-retry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}
.ogm-pill svg{width:14px;height:14px;flex:none;}
.ogm-pillText{min-width:0;overflow:hidden;text-overflow:ellipsis;}
.ogm-panel{position:fixed;z-index:1100;box-sizing:border-box;width:min(368px,calc(100vw - 24px));max-height:calc(100dvh - 12px - max(12px,var(--dsh-frame-overlay-top,12px)));overflow-x:hidden;overflow-y:auto;padding:16px;border:0;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;line-height:18px;text-align:left;cursor:default;overscroll-behavior:contain;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);}
.ogm-panel *{box-sizing:border-box;}
.ogm-panel:focus{outline:none;}
.ogm-header{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:8px;color:var(--dsw-alias-label-primary);font-weight:500;}
.ogm-titleLabel{display:inline-flex;align-items:center;gap:6px;min-width:0;font-weight:500;white-space:nowrap;}
.ogm-titleLabel svg{width:14px;height:14px;flex:none;}
.ogm-headerActions{display:inline-flex;align-items:center;gap:6px;flex:none;}
.ogm-statusText{font-variant-numeric:tabular-nums;font-weight:500;white-space:nowrap;color:var(--dsw-alias-label-primary);}
.ogm-statusText--idle{color:var(--dsw-alias-label-secondary);}
.ogm-iconBtn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;padding:0;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:background-color 120ms ease,color 120ms ease;}
@media (hover:hover){.ogm-iconBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);}}
.ogm-iconBtn:disabled{opacity:.55;cursor:default;}
.ogm-titleRule{margin-bottom:10px;border-top:0.5px solid var(--dsw-alias-border-l2);}
.ogm-body{min-width:0;}
.ogm-notice{display:flex;gap:6px;align-items:flex-start;margin-bottom:10px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;}
.ogm-noticeIcon{display:inline-flex;flex:none;margin-top:1px;color:var(--dsw-alias-state-warn-primary);}
.ogm-noticeTitle{display:block;color:var(--dsw-alias-label-primary);font-weight:500;}
.ogm-noticeBody{display:block;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;}
.ogm-windows{display:flex;flex-direction:column;gap:14px;}
.ogm-window{min-width:0;}
.ogm-windowHead{display:flex;align-items:baseline;justify-content:space-between;gap:12px;}
.ogm-windowName{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;}
.ogm-windowFigures{display:inline-flex;align-items:baseline;gap:6px;margin-left:auto;white-space:nowrap;font-variant-numeric:tabular-nums;}
.ogm-percent{color:var(--dsw-alias-label-primary);font-weight:500;}
.ogm-percent--idle{color:var(--dsw-alias-label-secondary);}
.ogm-usedCaption{color:var(--dsw-alias-label-secondary);}
.ogm-bar{display:flex;height:4px;margin-top:6px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);overflow:hidden;}
.ogm-barFill{height:100%;border-radius:inherit;background:var(--dsw-alias-label-tertiary);transition:width 300ms ease;}
.ogm-bar--warn .ogm-barFill{background:var(--dsw-alias-state-warn-primary);}
.ogm-bar--error .ogm-barFill{background:var(--dsw-alias-state-error-primary);}
.ogm-windowFoot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 10px;margin-top:5px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;}
.ogm-remaining{min-width:0;}
.ogm-remaining--error{color:var(--dsw-alias-label-primary);font-weight:500;}
.ogm-reset{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;margin-left:auto;}
.ogm-reset svg{flex:none;}
.ogm-resetAt{white-space:nowrap;}
.ogm-footer{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;margin-top:12px;padding-top:10px;border-top:0.5px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;}
.ogm-footerItem{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;}
.ogm-footerDot{opacity:.65;}
.ogm-srOnly{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;}
.ogm-loading{display:flex;align-items:center;gap:8px;min-height:36px;padding:2px 0 4px;color:var(--dsw-alias-label-secondary);}
.ogm-spinner{display:inline-block;flex:none;width:14px;height:14px;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-label-secondary);border-radius:50%;animation:ogm-spin 800ms linear infinite;}
.ogm-spin{transform-origin:center;animation:ogm-spin 800ms linear infinite;}
@keyframes ogm-spin{to{transform:rotate(360deg);}}
.ogm-error{display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:2px 0 0;}
.ogm-errorHead{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-primary);}
.ogm-errorIcon{display:inline-flex;flex:none;color:var(--dsw-alias-state-error-primary);}
.ogm-errorIcon svg{width:14px;height:14px;}
.ogm-errorTitle{color:var(--dsw-alias-label-primary);font-weight:500;line-height:18px;}
.ogm-errorBody{color:var(--dsw-alias-label-secondary);line-height:18px;overflow-wrap:anywhere;}
.ogm-retry{display:inline-flex;align-items:center;gap:6px;margin:2px 0 0 -8px;padding:2px 8px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-weight:500;line-height:20px;cursor:pointer;transition:background-color 120ms ease;}
@media (hover:hover){.ogm-retry:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);}}
.ogm-retry:disabled{opacity:.6;cursor:default;}
.ogm-retry .ogm-spinner{width:12px;height:12px;border-width:1.5px;}
@media (prefers-reduced-motion:reduce){.ogm-spin,.ogm-spinner{animation:none;}.ogm-pill,.ogm-iconBtn,.ogm-retry,.ogm-barFill{transition:none;}}
`;

    function cx(...parts) {
      return parts.filter(Boolean).join(' ');
    }

    function interpolate(template, vars) {
      if (vars === undefined || vars === null) return template;
      return String(template).replace(/\{(\w+)\}/g, (match, name) => (
        Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
      ));
    }

    function makeTranslator(t, dict) {
      return (key, vars) => {
        let text;
        if (typeof t === 'function') {
          const translated = t(key, vars);
          if (typeof translated === 'string' && translated !== key) text = translated;
        }
        if (text === undefined) text = dict[key] ?? EN[key] ?? key;
        return interpolate(text, vars);
      };
    }

    const percentFormats = {
      en: new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }),
      ru: new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }),
    };

    function formatPercent(value, lang) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
      const format = percentFormats[lang].format;
      if (value > 0 && value < 0.01) return `<${format(0.01)}`;
      if (value < 100 && value > 99.99) return `>${format(99.99)}`;
      return format(value);
    }

    function formatCountdown(diffMs, lang) {
      const totalMin = Math.max(1, Math.ceil(diffMs / 60000));
      const days = Math.floor(totalMin / 1440);
      const hours = Math.floor((totalMin % 1440) / 60);
      const mins = totalMin % 60;
      if (lang === 'ru') {
        if (days > 0) return hours > 0 ? `${days} д ${hours} ч` : `${days} д`;
        if (hours > 0) return mins > 0 ? `${hours} ч ${mins} мин` : `${hours} ч`;
        return `${mins} мин`;
      }
      if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
      if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
      return `${mins}m`;
    }

    function formatDateTime(ms, lang, withSeconds) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
      const tag = lang === 'ru' ? 'ru-RU' : 'en-US';
      const options = withSeconds
        ? { hour: '2-digit', minute: '2-digit', second: '2-digit' }
        : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
      try {
        return new Intl.DateTimeFormat(tag, options).format(new Date(ms));
      } catch {
        return new Date(ms).toISOString();
      }
    }

    function formatUpdated(ms, now, lang) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
      let sameDay = false;
      try {
        sameDay = new Date(ms).toDateString() === new Date(now).toDateString();
      } catch {
        sameDay = false;
      }
      return formatDateTime(ms, lang, sameDay);
    }

    function toneOf(entry) {
      if (entry === null || entry === undefined) return 'idle';
      if (entry.status === 'rate-limited') return 'error';
      if (typeof entry.percent !== 'number' || !Number.isFinite(entry.percent)) return 'idle';
      if (entry.percent >= 100) return 'error';
      if (entry.percent >= 80) return 'warn';
      return 'ok';
    }

    function worstTone(tones) {
      let hasOk = false;
      let hasWarn = false;
      let hasError = false;
      for (const tone of tones) {
        if (tone === 'error') hasError = true;
        else if (tone === 'warn') hasWarn = true;
        else if (tone === 'ok') hasOk = true;
      }
      if (hasError) return 'error';
      if (hasWarn) return 'warn';
      return hasOk ? 'ok' : 'idle';
    }

    function errorCopy(payload, tr) {
      const code = payload?.code ?? 'generic';
      const status = payload?.upstreamStatus ?? '—';
      const refs = Array.isArray(payload?.refs) && payload.refs.length > 0
        ? payload.refs.join(', ')
        : 'OPENCODE_API_KEY';
      switch (code) {
        case 'missing-key':
          return { title: tr('error.missingKey.title'), body: tr('error.missingKey.body', { refs }) };
        case 'key-rejected':
          if (status === 403) return { title: tr('error.noAccess.title'), body: tr('error.noAccess.body') };
          return { title: tr('error.keyRejected.title'), body: tr('error.keyRejected.body', { status }) };
        case 'rate-limited':
          return { title: tr('error.rateLimited.title'), body: tr('error.rateLimited.body') };
        case 'upstream-error':
          return { title: tr('error.upstream.title', { status }), body: tr('error.upstream.body') };
        case 'timeout':
          return { title: tr('error.timeout.title'), body: tr('error.timeout.body') };
        case 'network-error':
          return { title: tr('error.network.title'), body: tr('error.network.body') };
        case 'invalid-response':
          return { title: tr('error.invalid.title'), body: tr('error.invalid.body') };
        case 'unavailable':
          return { title: tr('error.unavailable.title'), body: tr('error.unavailable.body') };
        case 'internal-error':
          return { title: tr('error.internal.title'), body: tr('error.internal.body') };
        case 'host-unreachable':
          return { title: tr('error.host.title'), body: tr('error.host.body') };
        default:
          return { title: tr('error.generic.title'), body: tr('error.generic.body') };
      }
    }

    function effectiveView(state) {
      const data = state.data;
      if (data && data.ok === true) {
        if (state.transportError) {
          return { kind: 'stale', data: { ...data, stale: true, code: 'host-unreachable', upstreamStatus: null } };
        }
        return data.stale === true ? { kind: 'stale', data } : { kind: 'ok', data };
      }
      if (state.transportError) {
        return {
          kind: 'error',
          error: { ok: false, stale: false, code: 'host-unreachable', upstreamStatus: state.httpStatus ?? null, windows: null, fetchedAt: null },
        };
      }
      if (data && data.ok === false) return { kind: 'error', error: data };
      return { kind: 'loading' };
    }

    function useLocaleSnapshot() {
      const subscribe = React.useCallback((listener) => {
        if (localeService && typeof localeService.subscribe === 'function') return localeService.subscribe(listener);
        return () => {};
      }, []);
      const getSnapshot = React.useCallback(() => {
        if (localeService && typeof localeService.getLocale === 'function') return localeService.getLocale();
        return null;
      }, []);
      return React.useSyncExternalStore(subscribe, getSnapshot, () => null);
    }

    function useNow(open) {
      const [, tick] = React.useReducer(n => n + 1, 0);
      React.useEffect(() => {
        if (!open) return;
        const id = setInterval(tick, CLOCK_TICK_MS);
        document.addEventListener('visibilitychange', tick);
        return () => {
          clearInterval(id);
          document.removeEventListener('visibilitychange', tick);
        };
      }, [open]);
      return Date.now();
    }

    function nextPollAt(data) {
      const now = Date.now();
      let next = now + POLL_MS;
      if (data?.ok && !data.stale) {
        for (const key of WINDOWS) {
          const reset = Date.parse(data.windows[key]?.resetsAt);
          if (reset > now) next = Math.min(next, reset);
        }
      }
      return next;
    }

    function isSnapshot(data) {
      if (data?.ok === false) return typeof data.code === 'string';
      if (data?.ok !== true || !Number.isFinite(data.fetchedAt)
        || !Number.isFinite(new Date(data.fetchedAt).getTime())) return false;
      const entries = WINDOWS.map(key => data.windows?.[key]).filter(entry => entry != null);
      return entries.length > 0 && entries.every(entry =>
        (entry.status === 'ok' || entry.status === 'rate-limited')
        && (entry.percent === null || (Number.isFinite(entry.percent) && entry.percent >= 0 && entry.percent <= 100)));
    }

    function useUsage() {
      const [state, setState] = React.useState({
        data: null, busy: false, manualBusy: false, manualCompletedAt: null,
        transportError: false, httpStatus: null, nextPollAt: 0,
      });
      const pending = React.useRef(null);

      const load = React.useCallback(async (force) => {
        if (pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        const timeout = setTimeout(() => controller.abort(), HOST_TIMEOUT_MS);
        setState(previous => ({ ...previous, busy: true, manualBusy: force }));
        let status = null;
        let data = null;
        try {
          const response = await fetch(`${API_USAGE}${force ? '?refresh=1' : ''}`, {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { accept: 'application/json' },
            signal: controller.signal,
          });
          status = response.status;
          if (response.ok) {
            const payload = await response.json();
            if (isSnapshot(payload)) data = payload;
          }
        } catch {
          // A network error, an abort or invalid JSON all mean the Host failed.
        } finally {
          clearTimeout(timeout);
        }
        if (pending.current !== controller) return;
        pending.current = null;
        const next = nextPollAt(data);
        setState(previous => ({
          // Never keep a previous user's usage after losing DSH admission.
          data: data ?? (status === 401 || status === 403 ? null : previous.data),
          busy: false,
          manualBusy: false,
          manualCompletedAt: force && data?.ok && !data.stale ? data.fetchedAt : null,
          transportError: data === null,
          httpStatus: status,
          nextPollAt: next,
        }));
      }, []);

      React.useEffect(() => () => {
        pending.current?.abort();
        pending.current = null;
      }, []);

      React.useEffect(() => {
        if (state.busy) return;
        let timer;
        const schedule = () => {
          clearTimeout(timer);
          if (document.visibilityState === 'hidden') return;
          const delay = state.nextPollAt - Date.now();
          if (delay <= 0) void load(false);
          else timer = setTimeout(() => void load(false), delay);
        };
        document.addEventListener('visibilitychange', schedule);
        schedule();
        return () => {
          clearTimeout(timer);
          document.removeEventListener('visibilitychange', schedule);
        };
      }, [load, state.busy, state.nextPollAt]);

      const refresh = React.useCallback(() => { void load(true); }, [load]);
      return { ...state, refresh };
    }

    function useDismiss(open, setOpen, rootRef, panelRef, restoreFocusRef) {
      React.useEffect(() => {
        if (!open) return undefined;
        const isInside = target => {
          if (!(target instanceof Node)) return false;
          return rootRef.current?.contains(target) === true || panelRef.current?.contains(target) === true;
        };
        const closeOutside = () => {
          restoreFocusRef.current = false;
          setOpen(false);
        };
        const onPointerDown = event => { if (!isInside(event.target)) closeOutside(); };
        const onClick = event => { if (!isInside(event.target)) closeOutside(); };
        const onKeyDown = event => {
          if (event.key === 'Escape') {
            restoreFocusRef.current = true;
            setOpen(false);
            return;
          }
          if (event.key !== 'Tab') return;
          const panel = panelRef.current;
          if (!panel) return;
          const focusables = Array.from(panel.querySelectorAll(
            'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
          )).filter(element => element instanceof HTMLElement && element.getClientRects().length > 0);
          const active = document.activeElement;
          if (focusables.length === 0) {
            event.preventDefault();
            panel.focus({ preventScroll: true });
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey) {
            if (active === first || active === panel || !panel.contains(active)) {
              event.preventDefault();
              last.focus({ preventScroll: true });
            }
          } else if (active === last || !panel.contains(active)) {
            event.preventDefault();
            first.focus({ preventScroll: true });
          }
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('click', onClick, true);
        document.addEventListener('keydown', onKeyDown);
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true);
          document.removeEventListener('click', onClick, true);
          document.removeEventListener('keydown', onKeyDown);
        };
      }, [open, setOpen, rootRef, panelRef, restoreFocusRef]);
    }

    function usePanelPosition(open, buttonRef, panelRef) {
      const [position, setPosition] = React.useState(null);
      const recalc = React.useCallback(() => {
        if (!open) return;
        const trigger = buttonRef.current;
        const panel = panelRef.current;
        if (!trigger || !panel) return;
        const rect = trigger.getBoundingClientRect();
        const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
        const margin = 12;
        let topInset = margin;
        try {
          const raw = getComputedStyle(document.documentElement).getPropertyValue('--dsh-frame-overlay-top');
          const parsed = parseFloat(raw);
          if (Number.isFinite(parsed)) topInset = Math.max(margin, parsed);
        } catch {
          topInset = margin;
        }
        const gap = 8;
        const panelWidth = panel.offsetWidth;
        const panelHeight = panel.offsetHeight;
        let left = rect.left + rect.width / 2 - panelWidth / 2;
        left = Math.min(Math.max(left, margin), Math.max(margin, viewportWidth - margin - panelWidth));
        let top = rect.top - gap - panelHeight;
        if (top < topInset) {
          const below = rect.bottom + gap;
          if (below + panelHeight <= viewportHeight - margin) top = below;
          else top = Math.max(topInset, viewportHeight - margin - panelHeight);
        }
        if (top < topInset) top = topInset;
        const nextTop = Math.round(top);
        const nextLeft = Math.round(left);
        setPosition(previous => (
          previous !== null && Math.abs(previous.top - nextTop) < 1 && Math.abs(previous.left - nextLeft) < 1
            ? previous
            : { top: nextTop, left: nextLeft }
        ));
      }, [open, buttonRef, panelRef]);

      React.useLayoutEffect(() => {
        if (!open) {
          setPosition(null);
          return undefined;
        }
        let frame = 0;
        const schedule = () => {
          if (frame !== 0) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            recalc();
          });
        };
        recalc();
        const panel = panelRef.current;
        let observer = null;
        if (typeof ResizeObserver !== 'undefined' && panel) {
          observer = new ResizeObserver(schedule);
          observer.observe(panel);
        }
        window.addEventListener('resize', schedule);
        window.addEventListener('scroll', schedule, true);
        return () => {
          if (frame !== 0) cancelAnimationFrame(frame);
          if (observer) observer.disconnect();
          window.removeEventListener('resize', schedule);
          window.removeEventListener('scroll', schedule, true);
        };
      }, [open, recalc, panelRef]);

      // Re-anchor when content changes the element without changing its size
      // (for example, the composer's other pills appearing beside the trigger).
      React.useLayoutEffect(() => {
        if (open) recalc();
      });

      return position;
    }

    function GaugeIcon({ size }) {
      return h('svg', {
        viewBox: '0 0 24 24', width: size ?? 16, height: size ?? 16, fill: 'none',
        'aria-hidden': 'true', focusable: 'false',
      },
      h('path', {
        d: 'M4.5 16.5a8 8 0 1 1 15 0',
        stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round',
      }),
      h('path', {
        d: 'M12 14.5l4-6',
        stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round',
      }),
      h('circle', { cx: '12', cy: '14.5', r: '1.8', fill: 'currentColor' }));
    }

    function RefreshIcon({ size, spinning }) {
      return h('svg', {
        viewBox: '0 0 24 24', width: size ?? 15, height: size ?? 15, fill: 'none',
        'aria-hidden': 'true', focusable: 'false', className: spinning ? 'ogm-spin' : undefined,
      },
      h('path', { d: 'M20 11a8 8 0 0 0-14.3-4.9L4 8', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M4 4v4h4', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M4 13a8 8 0 0 0 14.3 4.9L20 16', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M20 20v-4h-4', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' }));
    }

    function ClockIcon() {
      return h('svg', { viewBox: '0 0 16 16', width: '12', height: '12', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('circle', { cx: '8', cy: '8', r: '5.8', stroke: 'currentColor', strokeWidth: '1.4' }),
        h('path', { d: 'M8 4.9V8l2.1 1.3', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round' }));
    }

    function AlertIcon() {
      return h('svg', { viewBox: '0 0 24 24', width: '14', height: '14', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('path', { d: 'M12 4.5l8.2 14.2H3.8L12 4.5z', stroke: 'currentColor', strokeWidth: '1.8', strokeLinejoin: 'round' }),
        h('path', { d: 'M12 9.6v4.1', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }),
        h('circle', { cx: '12', cy: '16.2', r: '0.95', fill: 'currentColor' }));
    }

    function ErrorCircleIcon() {
      return h('svg', { viewBox: '0 0 24 24', width: '18', height: '18', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('circle', { cx: '12', cy: '12', r: '8.5', stroke: 'currentColor', strokeWidth: '1.8' }),
        h('path', { d: 'M12 7.5v5.2', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round' }),
        h('circle', { cx: '12', cy: '16', r: '1', fill: 'currentColor' }));
    }

    function renderHeader(tr, status, busy, onRefresh) {
      const refreshLabel = busy ? tr('panel.refreshing') : tr('panel.refresh');
      return h('div', { className: 'ogm-header' },
        h('span', { className: 'ogm-titleLabel' },
          h(GaugeIcon, { size: 14 }),
          h('span', null, tr('panel.title'))),
        h('span', { className: 'ogm-headerActions' },
          status !== null
            ? h('span', {
              className: status.tone === 'idle' ? 'ogm-statusText ogm-statusText--idle' : 'ogm-statusText',
            }, status.label)
            : null,
          h('button', {
            type: 'button', className: 'ogm-iconBtn', onClick: onRefresh, disabled: busy,
            'aria-label': refreshLabel, title: refreshLabel,
          }, h(RefreshIcon, { size: 14, spinning: busy }))));
    }

    function renderLoading(tr) {
      return h('div', { className: 'ogm-loading', role: 'status' },
        h('span', { className: 'ogm-spinner', role: 'progressbar', 'aria-label': tr('panel.loading') }),
        h('span', null, tr('panel.loading')));
    }

    function renderError(error, busy, onRefresh, tr) {
      const copy = errorCopy(error, tr);
      return h('div', { className: 'ogm-error', role: 'alert' },
        h('span', { className: 'ogm-errorHead' },
          h('span', { className: 'ogm-errorIcon' }, h(ErrorCircleIcon)),
          h('span', { className: 'ogm-errorTitle' }, copy.title)),
        h('span', { className: 'ogm-errorBody' }, copy.body),
        h('button', { type: 'button', className: 'ogm-retry', onClick: onRefresh, disabled: busy },
          busy ? h('span', { className: 'ogm-spinner', 'aria-hidden': 'true' }) : null,
          busy ? tr('panel.refreshing') : tr('panel.retry')));
    }

    function renderWindow(key, entry, tone, now, lang, tr) {
      const percent = entry && typeof entry.percent === 'number' && Number.isFinite(entry.percent)
        ? Math.min(100, Math.max(0, entry.percent))
        : null;
      const percentText = percent === null ? '—' : `${formatPercent(percent, lang)}%`;
      const remaining = percent === null ? null : Math.max(0, 100 - percent);
      const limitReached = tone === 'error';
      const remainingText = limitReached
        ? tr('status.rateLimited')
        : remaining === null ? '—' : tr('panel.remaining', { percent: formatPercent(remaining, lang) });
      const percentClass = cx(
        'ogm-percent',
        tone === 'idle' && 'ogm-percent--idle',
      );
      const barClass = cx(
        'ogm-bar',
        tone === 'warn' && 'ogm-bar--warn',
        tone === 'error' && 'ogm-bar--error',
      );

      let resetText = tr('panel.resetUnknown');
      let resetAt = '';
      if (entry && typeof entry.resetsAt === 'string') {
        const resetMs = Date.parse(entry.resetsAt);
        if (Number.isFinite(resetMs)) {
          resetAt = formatDateTime(resetMs, lang, false);
          resetText = resetMs <= now
            ? tr('panel.resetSoon')
            : tr('panel.resetIn', { time: formatCountdown(resetMs - now, lang) });
        }
      }

      return h('div', { key, className: 'ogm-window' },
        h('div', { className: 'ogm-windowHead' },
          h('span', { className: 'ogm-windowName' }, tr(`window.${key}.full`)),
          h('span', { className: 'ogm-windowFigures' },
            h('span', { className: percentClass }, percentText),
            h('span', { className: 'ogm-usedCaption' }, tr('panel.used')))),
        h('div', {
          className: barClass, role: 'progressbar', 'aria-label': tr(`window.${key}.full`),
          'aria-valuemin': 0, 'aria-valuemax': 100,
          ...(percent === null ? {} : { 'aria-valuenow': percent }),
          'aria-valuetext': percentText,
        }, h('div', { className: 'ogm-barFill', style: { width: `${percent ?? 0}%` } })),
        h('div', { className: 'ogm-windowFoot' },
          h('span', { className: cx('ogm-remaining', limitReached && 'ogm-remaining--error') }, remainingText),
          h('span', { className: 'ogm-reset' },
            h(ClockIcon),
            h('span', null, resetText),
            resetAt !== '' ? h('span', { className: 'ogm-resetAt' }, `· ${resetAt}`) : null)));
    }

    function renderSuccess(data, stale, now, lang, tr, manualBusy, manualCompletedAt) {
      const windows = data.windows ?? {};
      const tones = WINDOWS.map(key => toneOf(windows[key]));
      const reason = errorCopy({ code: data.code, upstreamStatus: data.upstreamStatus, refs: data.refs }, tr).title;
      const manualAnnouncement = manualBusy
        ? tr('panel.refreshing')
        : typeof manualCompletedAt === 'number'
          ? tr('panel.updated', { time: formatUpdated(manualCompletedAt, now, lang) })
          : '';
      const alert = stale
        ? h('div', { key: 'alert', className: 'ogm-notice', role: 'status' },
          h('span', { className: 'ogm-noticeIcon' }, h(AlertIcon)),
          h('span', null,
            h('span', { className: 'ogm-noticeTitle' }, tr('panel.staleTitle')),
            h('span', { className: 'ogm-noticeBody' }, tr('panel.staleBody', {
              time: formatUpdated(data.fetchedAt, now, lang),
              reason,
            }))))
        : null;
      return [
        h('span', {
          key: 'manual-status', className: 'ogm-srOnly', role: 'status',
          'aria-live': 'polite', 'aria-atomic': 'true',
        }, manualAnnouncement),
        alert,
        h('div', { key: 'windows', className: 'ogm-windows' },
          WINDOWS.map((key, index) => renderWindow(key, windows[key] ?? null, tones[index], now, lang, tr))),
        h('div', {
          key: 'footer', className: 'ogm-footer',
          title: tr('panel.footer', { ref: data.keyRef ?? '—' }),
        },
        h('span', null,
          manualBusy ? tr('panel.refreshing') : tr('panel.updated', { time: formatUpdated(data.fetchedAt, now, lang) })),
        h('span', { className: 'ogm-footerItem' },
          h('span', { className: 'ogm-footerDot', 'aria-hidden': 'true' }, '·'),
          h('span', null, tr('panel.autoRefresh'))),
        h('span', { className: 'ogm-footerItem' },
          h('span', { className: 'ogm-footerDot', 'aria-hidden': 'true' }, '·'),
          h('span', null, tr('panel.sourceShort')))),
      ];
    }

    function LimitsPill(props) {
      const snapshot = useLocaleSnapshot();
      const active = String(snapshot?.active ?? '').toLowerCase();
      const lang = active === 'ru' || active.startsWith('ru-') || active.startsWith('ru_') ? 'ru' : 'en';
      const dict = lang === 'ru' ? RU : EN;
      const tr = makeTranslator(props.t, dict);
      const usage = useUsage();
      const [open, setOpen] = React.useState(false);
      const now = useNow(open);
      const rootRef = React.useRef(null);
      const buttonRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const restoreFocusRef = React.useRef(false);
      const panelId = `ogm-panel-${String(React.useId()).replace(/[^a-zA-Z0-9_-]/g, '')}`;

      useDismiss(open, setOpen, rootRef, panelRef, restoreFocusRef);
      const position = usePanelPosition(open, buttonRef, panelRef);
      const panelVisible = open && position !== null;

      React.useEffect(() => {
        if (!panelVisible) return undefined;
        const panel = panelRef.current;
        if (panel && typeof panel.focus === 'function') panel.focus({ preventScroll: true });
        return () => {
          if (!restoreFocusRef.current) return;
          restoreFocusRef.current = false;
          const trigger = buttonRef.current;
          if (trigger && typeof trigger.focus === 'function') trigger.focus({ preventScroll: true });
        };
      }, [panelVisible]);

      const view = effectiveView(usage);
      const windows = view.kind === 'ok' || view.kind === 'stale' ? (view.data.windows ?? {}) : null;
      const tones = WINDOWS.map(key => toneOf(windows?.[key]));
      const worst = worstTone(tones);
      const stale = view.kind === 'stale';

      let pillText;
      let pillAriaLabel;
      if (view.kind === 'loading') {
        pillAriaLabel = `OpenCode Go — ${tr('pill.loading')}. ${tr('pill.hint.open')}`;
        pillText = `${tr('pill.brand')} · ${tr('pill.loading')}`;
      } else if (view.kind === 'error') {
        pillAriaLabel = `OpenCode Go — ${tr('pill.error')}. ${tr('pill.hint.open')}`;
        pillText = `${tr('pill.brand')} · ${tr('pill.error')}`;
      } else {
        const summary = WINDOWS.map(key => {
          const entry = windows?.[key] ?? null;
          const label = tr(`window.${key}.full`);
          if (entry === null || typeof entry.percent !== 'number') return `${label}: —`;
          return `${label}: ${formatPercent(entry.percent, lang)}% ${tr('panel.usedShort')}`;
        }).join('; ');
        pillAriaLabel = tr('pill.aria', {
          windows: summary,
          hint: tr(stale ? 'pill.hint.openStale' : 'pill.hint.open'),
        });
        const compact = WINDOWS.map(key => {
          const entry = windows?.[key] ?? null;
          const value = entry !== null && typeof entry.percent === 'number'
            ? `${formatPercent(entry.percent, lang)}%`
            : '—';
          return `${tr(`window.${key}.short`)} ${value}`;
        }).join(' · ');
        pillText = `${tr('pill.brand')} · ${compact}${stale ? ` · ${tr('pill.stale')}` : ''}`;
      }

      let panel = null;
      if (open) {
        let status = null;
        if (stale) status = { tone: 'warn', label: tr('status.stale') };
        else if (view.kind === 'ok') {
          status = worst === 'error'
            ? { tone: 'error', label: tr('status.error') }
            : worst === 'warn'
              ? { tone: 'warn', label: tr('status.warn') }
              : worst === 'ok'
                ? { tone: 'ok', label: tr('status.ok') }
                : { tone: 'idle', label: tr('status.unknown') };
        }
        let body;
        if (view.kind === 'loading') body = renderLoading(tr);
        else if (view.kind === 'error') body = renderError(view.error, usage.busy, usage.refresh, tr);
        else body = renderSuccess(view.data, stale, now, lang, tr, usage.manualBusy, usage.manualCompletedAt);

        panel = createPortal(
          h('div', {
            ref: panelRef, id: panelId, className: 'ogm-panel', role: 'dialog',
            tabIndex: -1,
            'aria-label': `${tr('panel.title')} — ${tr('panel.subtitle')}`,
            'aria-busy': usage.busy ? 'true' : undefined,
            style: position === null
              ? { top: '0px', left: '0px', visibility: 'hidden' }
              : { top: `${position.top}px`, left: `${position.left}px`, visibility: 'visible' },
          },
          renderHeader(tr, status, usage.busy, usage.refresh),
          h('div', { className: 'ogm-titleRule', 'aria-hidden': 'true' }),
          h('div', { className: 'ogm-body' }, body)),
          document.body,
        );
      }

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('span', { ref: rootRef, className: 'ogm-anchor' },
          h('button', {
            ref: buttonRef, type: 'button', className: 'ogm-pill',
            'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-controls': panelId,
            'aria-label': pillAriaLabel, title: pillAriaLabel,
            onClick: () => {
              if (open) restoreFocusRef.current = true;
              setOpen(value => !value);
            },
          },
          h(GaugeIcon, { size: 14 }),
          h('span', { className: 'ogm-pillText' }, pillText)),
          panel));
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        localeService = ctx.get('locale') ?? ctx.locale ?? null;
        if (localeService && typeof localeService.register === 'function') {
          ctx.effect(() => {
            try {
              const dispose = localeService.register(NS, { en: EN, ru: RU });
              return typeof dispose === 'function' ? dispose : () => {};
            } catch {
              // A reloaded live copy may already own this namespace; the
              // built-in English fallback dictionary still renders the pill.
              return () => {};
            }
          }, 'opencode-go-limits: dictionaries');
        }
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'opencode-go-limits',
          order: 2,
          locale: NS,
        }, LimitsPill));
      },
    };
  },
});
