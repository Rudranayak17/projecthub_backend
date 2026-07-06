const GITHUB_PATTERN = /^https?:\/\/(www\.)?github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?(?:\/[A-Za-z0-9._-]+)?\/?$/i;
const LINKEDIN_PATTERN = /^https?:\/\/(www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]{3,100}\/?$/i;

export function normalizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function isValidGithubUrl(url: string): boolean {
  return GITHUB_PATTERN.test(normalizeUrl(url));
}

export function isValidLinkedinUrl(url: string): boolean {
  return LINKEDIN_PATTERN.test(normalizeUrl(url));
}

export async function verifyUrlReachable(url: string): Promise<{ ok: boolean; reason?: string }> {
  const normalized = normalizeUrl(url);
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(normalized, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; FlexHire/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    clearTimeout(timeout);

    if (res.status >= 200 && res.status < 400) {
      return { ok: true };
    }
    if (res.status === 404) {
      return { ok: false, reason: 'Profile not found. Check your URL.' };
    }
    return { ok: false, reason: `URL returned status ${res.status}` };
  } catch {
    return { ok: false, reason: 'Could not reach URL. Check the link and try again.' };
  }
}

/**
 * LinkedIn blocks automated requests with HTTP 999. We validate URL format and
 * treat 999 (and unreachable responses) as verified when the slug is valid.
 */
export async function verifyLinkedinProfile(url: string): Promise<{ ok: boolean; reason?: string }> {
  const normalized = normalizeUrl(url);
  if (!isValidLinkedinUrl(normalized)) {
    return { ok: false, reason: 'Invalid LinkedIn URL. Use: https://linkedin.com/in/your-name' };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(normalized, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    clearTimeout(timeout);

    if (res.status === 404) {
      return { ok: false, reason: 'LinkedIn profile not found. Check your URL.' };
    }
    // 999 = LinkedIn anti-bot block — profile format already validated
    if (res.status === 999 || (res.status >= 200 && res.status < 400)) {
      return { ok: true };
    }
    // LinkedIn often blocks servers; accept valid-format URLs
    return { ok: true };
  } catch {
    return { ok: true };
  }
}