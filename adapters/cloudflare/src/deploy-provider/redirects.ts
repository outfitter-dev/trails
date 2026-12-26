const REDIRECT_STATUSES = new Set(['301', '302', '303', '307', '308']);

interface RedirectRule {
  readonly from: string;
  readonly status: string;
  readonly to: string;
}

const parseRule = (line: string): RedirectRule | undefined => {
  const [from, to, status = '302', ...extra] = line
    .trim()
    .replace(/\s+#.*$/, '')
    .split(/\s+/);
  if (
    from === undefined ||
    to === undefined ||
    extra.length > 0 ||
    from.startsWith('#') ||
    from.startsWith('https://')
  ) {
    return undefined;
  }
  return { from: from.startsWith('/') ? from : `/${from}`, status, to };
};

/** Cloudflare skips a rule it cannot read, or one that would redirect forever. */
const isApplied = (
  { from, status, to }: RedirectRule,
  htmlHandling: string | undefined
): boolean => {
  const isRelative = to.startsWith('/');
  const isRewrite = status === '200' && isRelative;
  if (
    !isRewrite &&
    !(
      REDIRECT_STATUSES.has(status) &&
      (isRelative || to.startsWith('https://'))
    )
  ) {
    return false;
  }
  const loops =
    isRelative &&
    /\/index(?:\.html)?$/.test(to) &&
    (from.endsWith('/*') || (from.endsWith('/') && htmlHandling !== 'none'));
  return !loops;
};

/** `*` matches any run of characters, and `:name` matches one path segment. */
const matchesRule = (from: string, path: string): boolean => {
  const { pathname } = new URL(`https://assets.invalid${from}`);
  const pattern = pathname
    .split(/(\*|:[A-Za-z]\w*)/)
    .map((part, index) => {
      if (index % 2 === 0) {
        return RegExp.escape(part);
      }
      return part === '*' ? '.*' : '[^/]+';
    })
    .join('');
  return new RegExp(`^${pattern}$`).test(path);
};

/**
 * Whether a `_redirects` file answers a path. A rewrite counts too: Cloudflare
 * answers 404 when its target is missing, and does not run the Worker.
 *
 * @see https://developers.cloudflare.com/workers/static-assets/redirects/
 */
export const matchesRedirect = (
  redirects: string,
  path: string,
  htmlHandling?: string | undefined
): boolean =>
  redirects
    .split('\n')
    .map(parseRule)
    .some(
      (rule) =>
        rule !== undefined &&
        isApplied(rule, htmlHandling) &&
        matchesRule(rule.from, path)
    );
