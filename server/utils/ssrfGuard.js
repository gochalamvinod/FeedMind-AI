const net = require('net');
const dns = require('dns').promises;

function stripIpv6BracketsAndZone(host) {
  let clean = String(host || '').trim().toLowerCase();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx !== -1) {
    clean = clean.slice(0, zoneIdx);
  }
  return clean;
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8 ("this host")
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function extractMappedIpv4FromIpv6(cleanIp) {
  const dottedMatch = cleanIp.match(/^(?:::ffff:|0:0:0:0:0:ffff:)(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (dottedMatch) {
    return dottedMatch[1];
  }
  const hexMatch = cleanIp.match(/^(?:::ffff:|0:0:0:0:0:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

function isPrivateIp(rawIp) {
  const clean = stripIpv6BracketsAndZone(rawIp);
  if (!clean) return true;

  if (net.isIPv4(clean)) {
    return isPrivateIpv4(clean);
  }

  if (net.isIPv6(clean)) {
    const mappedV4 = extractMappedIpv4FromIpv6(clean);
    if (mappedV4) {
      return isPrivateIpv4(mappedV4);
    }
    const normalized = clean.toLowerCase();
    if (normalized === '::' || normalized === '::1' || normalized === '0:0:0:0:0:0:0:1' || normalized === '0:0:0:0:0:0:0:0') {
      return true;
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true; // ULA fc00::/7
    }
    if (/^fe[89ab]/.test(normalized)) {
      return true; // Link-local fe80::/10
    }
    if (normalized.startsWith('ff')) {
      return true; // Multicast ff00::/8
    }
    return false;
  }

  return false;
}

function isPrivateOrLocalHostname(hostname) {
  const host = stripIpv6BracketsAndZone(hostname);
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain')
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isPrivateIp(host);
  }
  return false;
}

/**
 * Validate URL scheme, hostname, and DNS resolution against SSRF private/internal targets.
 */
async function assertSafePublicUrl(rawUrl, { allowLocal = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    const err = new Error('Invalid URL format');
    err.statusCode = 400;
    throw err;
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    const err = new Error('Only http and https URLs are supported');
    err.statusCode = 400;
    throw err;
  }

  if (allowLocal) {
    return parsed;
  }

  const host = stripIpv6BracketsAndZone(parsed.hostname);
  if (isPrivateOrLocalHostname(host)) {
    const err = new Error('Private or localhost URLs are blocked');
    err.statusCode = 400;
    throw err;
  }

  if (!net.isIP(host)) {
    try {
      const records = await dns.lookup(host, { all: true });
      if (Array.isArray(records) && records.some((r) => isPrivateIp(r.address))) {
        const err = new Error('Private or localhost URLs are blocked');
        err.statusCode = 400;
        throw err;
      }
    } catch (dnsErr) {
      if (dnsErr.statusCode === 400) {
        throw dnsErr;
      }
      // Allow downstream HTTP client to report DNS/network errors cleanly
    }
  }

  return parsed;
}

module.exports = {
  isPrivateIp,
  isPrivateOrLocalHostname,
  assertSafePublicUrl,
};
