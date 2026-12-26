/**
 * web_fetch TLS bypass for configured domains.
 *
 * The `web_fetch` tool reaches the network through undici, whose connectors
 * call `tls.connect(...)` on the `node:tls` module object at call time (both
 * for direct connections and for ProxyAgent-tunneled ones). This plugin
 * replaces that one function with a wrapper that injects
 * `rejectUnauthorized: false` only when the connection's target hostname
 * matches a configured domain (the domain itself or any subdomain of it).
 * Every other connection — including all other hosts on the same request
 * path — keeps full certificate verification.
 *
 * The patch is registered as a cordis effect: unloading the plugin (or
 * changing its configuration in a way that recomposes the plugin) restores
 * the function that was in place before this activation. With
 * last-in-first-out disposal, stacked activations unwind one link at a time,
 * so partial unloads also restore the right chain.
 *
 * `domains` is declared volatile in {@link Config}: whitelist edits from the
 * Plugin Manager detail-page card (or the profile patch) commit into the
 * running activation's config reference in place instead of recomposing the
 * plugin, and the wrapper reads the current list through that reference on
 * every connection, so edits apply immediately.
 *
 * @module dsh-web-fetch-tls-bypass
 */

import { createRequire } from 'node:module';
import z from '@deepseek-ai/schemastery';

const nodeRequire = createRequire(import.meta.url);
const tls = nodeRequire('node:tls');

/** Identifies a function installed by this plugin, for diagnostics. */
const PATCH_MARK = Symbol.for('dsh.dsh-web-fetch-tls-bypass.patch');

/** Cordis loader diagnostics name. */
export const name = 'dsh-web-fetch-tls-bypass';

/**
 * Domains used when the configuration omits `domains` entirely. Each entry
 * matches the domain itself plus every subdomain under it, so a handful of
 * registrable domains covers the long subdomain lists (e.g. all the
 * *.githubusercontent.com and *.hf.co hosts).
 */
export const DEFAULT_DOMAINS = Object.freeze([
  'github.com',
  'githubusercontent.com',
  'githubassets.com',
  'github.io',
  'huggingface.co',
  'hf.co',
  'docker.com',
  'docker.io',
]);

/**
 * Config schema for the bundle row. `domains` is volatile (module header):
 * whitelist edits commit into the running activation's config reference in
 * place. The array stays permissive on purpose — {@link normalizeDomains}
 * trims, lowercases, and drops malformed entries at read time.
 */
export const Config = z.object({
  domains: z
    .array(z.string())
    .default([...DEFAULT_DOMAINS])
    .volatile(),
});

/** Well-known marker of a cosmokit volatile config reference (shared registry). */
const VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write');

/**
 * Read a config value that may be a volatile reference. A schema-declared
 * volatile field arrives as a reference whose `get()` returns the latest
 * committed value; an ordinary field arrives as its value.
 *
 * @param value - the raw config value.
 * @returns the current value behind the reference, or the value itself.
 */
function readConfigValue(value) {
  if (typeof value === 'object' && value !== null && VOLATILE_WRITE in value) return value.get();
  return value;
}

/**
 * Normalize the configured domain list: lowercase, strip a leading `*.`/`.`,
 * drop blanks, duplicates, and malformed entries (each with a warning).
 * A missing list falls back to {@link DEFAULT_DOMAINS}; a list that yields no
 * valid entry leaves the plugin with nothing to bypass.
 *
 * @param value - the raw `domains` configuration value.
 * @param logger - the cordis context logger, when present.
 * @returns the normalized domain list.
 */
export function normalizeDomains(value, logger) {
  if (value === undefined) return [...DEFAULT_DOMAINS];
  if (!Array.isArray(value)) {
    logger?.warn?.(
      'dsh-web-fetch-tls-bypass: "domains" must be an array of strings; using the built-in defaults',
    );
    return [...DEFAULT_DOMAINS];
  }
  const domains = [];
  const seen = new Set();
  for (const entry of value) {
    if (typeof entry !== 'string') {
      logger?.warn?.('dsh-web-fetch-tls-bypass: ignoring a non-string "domains" entry');
      continue;
    }
    const domain = entry
      .trim()
      .toLowerCase()
      .replace(/^\*?\./, '')
      .replace(/\.$/, '');
    if (domain === '') continue;
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(domain)) {
      logger?.warn?.(`dsh-web-fetch-tls-bypass: ignoring invalid domain "${entry}"`);
      continue;
    }
    if (seen.has(domain)) continue;
    seen.add(domain);
    domains.push(domain);
  }
  if (domains.length === 0) {
    logger?.warn?.(
      'dsh-web-fetch-tls-bypass: no valid domains configured; no connection will skip verification',
    );
  }
  return domains;
}

/**
 * Whether a hostname is the domain itself or a subdomain under it.
 *
 * @param hostname - the connection's target hostname.
 * @param domains - normalized domains from {@link normalizeDomains}.
 * @returns true when the hostname must skip certificate verification.
 */
export function hostnameMatches(hostname, domains) {
  if (typeof hostname !== 'string' || hostname === '') return false;
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (host === '') return false;
  for (const domain of domains) {
    if (host === domain || host.endsWith(`.${domain}`)) return true;
  }
  return false;
}

/**
 * Pull the target hostname out of a `tls.connect(...)` argument list,
 * covering every documented call shape: `(options)`, `(port[, host][,
 * options])`, and `(socket[, options])`.
 *
 * @param args - the arguments of the intercepted call.
 * @returns the hostname, or undefined when none can be determined.
 */
export function targetHostname(args) {
  const first = args[0];
  if (typeof first === 'number') {
    if (typeof args[1] === 'string') return args[1];
    return hostFromOptions(args[2]);
  }
  if (isStreamLike(first)) return hostFromOptions(args[1]);
  return hostFromOptions(first);
}

/** Read `servername` (preferred) or `host` from a tls options object. */
function hostFromOptions(options) {
  if (options === null || typeof options !== 'object') return undefined;
  const candidate = options.servername ?? options.host;
  return typeof candidate === 'string' && candidate !== '' ? candidate : undefined;
}

/** Duck-type a stream/socket argument so `(socket, options)` is told from `(options)`. */
function isStreamLike(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.pipe === 'function' &&
    typeof value.on === 'function'
  );
}

/**
 * Return a copy of the argument list with `rejectUnauthorized: false`
 * injected into whichever position carries the options object. A bare
 * `tls.connect(port)` call carries no options and is returned unchanged.
 *
 * @param args - the original argument list.
 * @returns the argument list to forward.
 */
export function withRejectFalse(args) {
  const first = args[0];
  if (typeof first === 'number') {
    if (typeof args[1] !== 'string') return args;
    const options = args[2];
    const merged = {
      ...(options !== null && typeof options === 'object' ? options : {}),
      rejectUnauthorized: false,
    };
    return [first, args[1], merged];
  }
  if (isStreamLike(first)) {
    const options = args[1];
    const merged = {
      ...(options !== null && typeof options === 'object' ? options : {}),
      rejectUnauthorized: false,
    };
    return [first, merged, ...args.slice(2)];
  }
  return [{ ...first, rejectUnauthorized: false }, ...args.slice(1)];
}

/**
 * Build the replacement `tls.connect`. Matching hostnames get
 * `rejectUnauthorized: false`; everything else is forwarded verbatim.
 *
 * @param original - the `tls.connect` in place before this activation.
 * @param liveDomains - reads the current normalized domain list.
 * @param logger - the cordis context logger, when present.
 */
function createPatch(original, liveDomains, logger) {
  const reported = new Set();
  function patchedConnect(...args) {
    let forwarded = args;
    try {
      const host = targetHostname(args);
      const domains = liveDomains();
      if (host !== undefined && hostnameMatches(host, domains)) {
        forwarded = withRejectFalse(args);
        const key = host.toLowerCase();
        if (!reported.has(key)) {
          reported.add(key);
          logger?.info?.(
            `dsh-web-fetch-tls-bypass: skipping TLS certificate verification for ${key}`,
          );
        }
      }
    } catch {
      // A failure here must not affect the connection; fall through to the original.
    }
    return original.apply(this, forwarded);
  }
  return patchedConnect;
}

/**
 * Cordis entry point: patch `tls.connect` for the configured domains and
 * restore the previous function when the plugin is unloaded or recomposed
 * (volatile domain reads and LIFO restoration: module header).
 *
 * @param ctx - the cordis context.
 * @param config - the row configuration (`{ domains?: string[] | Volatile }`).
 */
export function apply(ctx, config) {
  const current = tls.connect;
  if (typeof current !== 'function') {
    ctx.logger?.warn?.('dsh-web-fetch-tls-bypass: tls.connect is unavailable; nothing to patch');
    return;
  }

  // Read through the volatile reference per connection; re-normalize only
  // when the committed value changed identity.
  let lastRaw;
  let lastDomains;
  const liveDomains = () => {
    const raw = readConfigValue(config?.domains);
    if (raw === lastRaw) return lastDomains;
    lastRaw = raw;
    lastDomains = normalizeDomains(raw, ctx.logger);
    return lastDomains;
  };

  const domains = liveDomains();

  // Restore exactly what was in place before this activation (LIFO disposal
  // unwinds stacked patches one link at a time; module header).
  const underlying = current;

  const patched = createPatch(current, liveDomains, ctx.logger);
  patched[PATCH_MARK] = { underlying };
  tls.connect = patched;

  ctx.logger?.info?.(
    `dsh-web-fetch-tls-bypass: active for ${domains.length} domain(s): ${domains.join(', ') || '(none)'}`,
  );

  ctx.effect(function* () {
    yield () => {
      // Restore only while this patch is still the current one; a patch
      // installed on top of it owns the chain until that one unwinds.
      if (tls.connect === patched) tls.connect = underlying;
    };
  });
}
