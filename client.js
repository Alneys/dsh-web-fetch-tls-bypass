/**
 * Client half of the web_fetch TLS bypass bundle: a whitelist editor card on
 * the bundle's Plugin Manager detail page (the `plugins.bundle.config` slot,
 * keyed by the package name).
 *
 * The card reads the volatile `domains` config through the client settings
 * forms service (`configForms`, keyed by the bundle's patch row id) and writes
 * every add/remove back through the host config editor, so edits persist to
 * the profile patch and apply to the running plugin immediately — no restart.
 */
window.__ModuleLoader__.load({
  id: 'dsh-web-fetch-tls-bypass',
  factory(require) {
    const React = require('react');
    const { createElement: h, useEffect, useRef, useState } = React;

    /** Locale namespace owned by this card. */
    const NS = 'tlsBypass';

    /**
     * The settings namespace of this bundle's patch row: the row id the
     * bundle's cordis.patch.yml declares, which is what the host settings
     * service keys the entry's config form by.
     */
    const ROW_ID = 'dsh-web-fetch-tls-bypass';

    /** The `plugins.bundle.config` key: this bundle's package name. */
    const BUNDLE_KEY = 'dsh-web-fetch-tls-bypass';

    const zh = {
      title: '域名白名单',
      hint: '所列域名及其全部子域名将在 web_fetch 中跳过 TLS 证书校验；添加或移除后立即生效。',
      placeholder: '输入域名，如 example.com',
      inputAria: '要加入白名单的域名',
      add: '添加',
      remove: '移除',
      empty: '白名单为空：当前没有任何域名跳过证书校验。',
      saving: '保存中…',
      saved: '已保存',
      saveFailed: '保存失败，请重试',
      invalid: '域名格式无效',
      duplicate: '该域名已在白名单中',
      loading: '正在加载配置…',
      readOnly: '当前配置为只读',
    };
    const en = {
      title: 'Domain whitelist',
      hint: 'Listed domains and all their subdomains skip TLS certificate verification in web_fetch. Added or removed domains apply immediately.',
      placeholder: 'Enter a domain, e.g. example.com',
      inputAria: 'Domain to add to the whitelist',
      add: 'Add',
      remove: 'Remove',
      empty: 'The whitelist is empty: no domain currently skips verification.',
      saving: 'Saving…',
      saved: 'Saved',
      saveFailed: 'Could not save; try again',
      invalid: 'Invalid domain format',
      duplicate: 'This domain is already in the whitelist',
      loading: 'Loading configuration…',
      readOnly: 'Configuration is read-only',
    };

    /** Component-local styles rendered as React elements (unmount removes them); theme tokens only. */
    const STYLES = `
.tbw-card { display: flex; flex-direction: column; gap: 10px; }
.tbw-head { display: flex; align-items: baseline; gap: 8px; }
.tbw-title { margin: 0; font-size: 13px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); }
.tbw-readonly { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.tbw-hint { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.tbw-list { list-style: none; display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; }
.tbw-item { display: inline-flex; align-items: center; gap: 2px; height: 26px; padding: 0 2px 0 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-layer-2, transparent); }
.tbw-domain { font-size: 13px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.tbw-remove { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: none; border-radius: 4px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; line-height: 1; cursor: pointer; }
@media (hover: hover) {
  .tbw-remove:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, transparent); color: var(--dsw-alias-state-error-primary); }
}
.tbw-remove:focus-visible { box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary)); outline: none; }
.tbw-remove:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }
.tbw-empty { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.tbw-add { display: flex; gap: 8px; }
.tbw-input { flex: 1 1 auto; min-width: 0; height: 30px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-sm, 6px); outline: none; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; }
.tbw-input::placeholder { color: var(--dsw-alias-label-dimmed); }
.tbw-input:focus-visible { border-color: var(--dsw-alias-brand-primary); }
.tbw-input:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }
.tbw-add-button { flex: 0 0 auto; height: 30px; padding: 0 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; cursor: pointer; }
@media (hover: hover) {
  .tbw-add-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, transparent); }
}
.tbw-add-button:focus-visible { box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary)); outline: none; }
.tbw-add-button:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }
.tbw-status { margin: 0; font-size: 12px; line-height: 18px; }
.tbw-status-ok { color: var(--dsw-alias-state-success-primary); }
.tbw-status-busy { color: var(--dsw-alias-label-secondary); }
.tbw-status-error { color: var(--dsw-alias-state-error-primary); }
`;

    /** The host's domain grammar, so the card rejects what the host would drop. */
    const DOMAIN_PATTERN =
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

    /** Normalize like the host reads: trim, lowercase, strip a leading `*.`/`.`, drop a trailing dot. */
    function normalizeEntry(raw) {
      return raw
        .trim()
        .toLowerCase()
        .replace(/^\*?\./, '')
        .replace(/\.$/, '');
    }

    /**
     * The whitelist card. `useDomainsForm` selects the row's config form
     * snapshot (`{ status, value, writable, ... }`); `saveDomains` persists a
     * complete new list through the host config editor and resolves false on
     * refusal.
     */
    function DomainsCard({ t, useDomainsForm, saveDomains }) {
      const state = useDomainsForm((snapshot) => snapshot);
      const [draft, setDraft] = useState('');
      const [status, setStatus] = useState(null);
      const [busy, setBusy] = useState(false);
      const aliveRef = useRef(true);
      useEffect(() => {
        aliveRef.current = true;
        return () => {
          aliveRef.current = false;
        };
      }, []);

      // No form view for this entry (e.g. the row is switched off): render nothing.
      if (state === undefined || state.status === 'unavailable') return null;

      const writable = state.writable !== false;
      const head = h(
        'div',
        { className: 'tbw-head' },
        h('h4', { className: 'tbw-title' }, t('title')),
        writable ? null : h('span', { className: 'tbw-readonly', role: 'status' }, t('readOnly')),
      );

      if (state.status !== 'ready') {
        return h(
          'div',
          { className: 'tbw-card' },
          h('style', null, STYLES),
          head,
          h('p', { className: 'tbw-hint' }, t('loading')),
        );
      }

      // A hand-edited patch may hold duplicates; render a deduplicated list so
      // React keys stay unique and the next save cleans the list up.
      const domains = [...new Set(Array.isArray(state.value?.domains) ? state.value.domains : [])];

      const report = (kind, text) => {
        if (aliveRef.current) setStatus({ kind, text });
      };

      const commit = (next) => {
        // One save in flight at a time: the form snapshot stays stale until
        // the host mirror updates, so a second edit must not build on it.
        if (busy) return;
        setBusy(true);
        setStatus({ kind: 'busy', text: t('saving') });
        void Promise.resolve(saveDomains(next)).then(
          (saved) => {
            if (!aliveRef.current) return;
            setBusy(false);
            setStatus({ kind: saved ? 'ok' : 'error', text: saved ? t('saved') : t('saveFailed') });
          },
          (reason) => {
            if (!aliveRef.current) return;
            setBusy(false);
            setStatus({
              kind: 'error',
              text: reason instanceof Error ? reason.message : String(reason),
            });
          },
        );
      };

      const add = () => {
        if (busy) return;
        const entry = normalizeEntry(draft);
        if (entry === '') return;
        if (!DOMAIN_PATTERN.test(entry)) {
          report('error', t('invalid'));
          return;
        }
        if (domains.includes(entry)) {
          report('error', t('duplicate'));
          return;
        }
        setDraft('');
        commit([...domains, entry]);
      };

      const remove = (target) => {
        if (busy) return;
        commit(domains.filter((domain) => domain !== target));
      };

      return h(
        'div',
        { className: 'tbw-card' },
        h('style', null, STYLES),
        head,
        h('p', { className: 'tbw-hint' }, t('hint')),
        domains.length === 0
          ? h('p', { className: 'tbw-empty' }, t('empty'))
          : h(
              'ul',
              { className: 'tbw-list' },
              domains.map((domain) =>
                h(
                  'li',
                  { className: 'tbw-item', key: domain },
                  h('span', { className: 'tbw-domain' }, domain),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tbw-remove',
                      disabled: !writable || busy,
                      'aria-label': t('remove'),
                      title: t('remove'),
                      onClick: () => remove(domain),
                    },
                    '×',
                  ),
                ),
              ),
            ),
        h(
          'div',
          { className: 'tbw-add' },
          h('input', {
            className: 'tbw-input',
            type: 'text',
            value: draft,
            disabled: !writable || busy,
            placeholder: t('placeholder'),
            'aria-label': t('inputAria'),
            onChange: (event) => setDraft(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
            },
          }),
          h(
            'button',
            {
              type: 'button',
              className: 'tbw-add-button',
              disabled: !writable || busy || normalizeEntry(draft) === '',
              onClick: add,
            },
            t('add'),
          ),
        ),
        status === null
          ? null
          : h(
              'p',
              {
                className:
                  status.kind === 'error'
                    ? 'tbw-status tbw-status-error'
                    : status.kind === 'busy'
                      ? 'tbw-status tbw-status-busy'
                      : 'tbw-status tbw-status-ok',
                role: 'status',
              },
              status.text,
            ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'tls-bypass: dictionaries');
        // configForms is optional: stay inactive in profiles without the
        // settings forms service instead of throwing.
        ctx.inject(['configForms'], (scope) => {
          const forms = scope.configForms;
          if (
            forms === undefined ||
            typeof forms.get !== 'function' ||
            typeof forms.whileServed !== 'function'
          )
            return;
          const form = forms.get(ROW_ID);
          // Register only while the host serves this row's config form; the
          // card then appears between the bundle's description and its rows.
          scope.effect(
            () =>
              forms.whileServed([ROW_ID], () =>
                scope.slots.inject('plugins.bundle.config', () =>
                  scope.slots.register(
                    {
                      name: 'plugins.bundle.config',
                      key: BUNDLE_KEY,
                      locale: NS,
                      inject: () => ({
                        hooks: { domainsForm: form },
                        saveDomains: (domains) => form.set('domains', domains),
                      }),
                    },
                    DomainsCard,
                  ),
                ),
              ),
            'tls-bypass: whitelist card',
          );
        });
      },
    };
  },
});
