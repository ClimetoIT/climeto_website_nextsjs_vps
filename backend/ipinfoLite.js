import { isIP } from "net";
import connectMongoDB from "./db";
import IpLookupCache from "./models/IpLookupCache";
import VisitorCompanyLog from "./models/VisitorCompanyLog";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const LOOKUP_TIMEOUT_MS = 3000;

function normalizeIp(rawIp) {
  return String(rawIp || "")
    .trim()
    .replace(/^::ffff:/i, "")
    .slice(0, 64);
}

function isPrivateOrLocalIp(ip) {
  if (!ip || ip === "unknown" || !isIP(ip)) return true;
  if (ip === "::1" || ip === "127.0.0.1") return true;
  if (
    ip.startsWith("10.") ||
    ip.startsWith("127.") ||
    ip.startsWith("192.168.") ||
    ip.startsWith("169.254.") ||
    ip.startsWith("fc") ||
    ip.startsWith("fd") ||
    ip.startsWith("fe80:")
  ) {
    return true;
  }
  return /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip);
}

function firstHeaderIp(value) {
  if (!value) return "";
  return normalizeIp(String(value).split(",")[0]);
}

export function clientIpFromRequest(request) {
  // Vercel sets these automatically. No Nginx config is required.
  const candidates = [
    request.headers.get("x-vercel-forwarded-for"),
    request.headers.get("x-forwarded-for"),
    request.headers.get("x-real-ip"),
    request.ip,
  ];

  for (const candidate of candidates) {
    const ip = firstHeaderIp(candidate);
    if (ip) return ip;
  }
  return "unknown";
}

function toCompany(doc, fallbackIp) {
  if (!doc) return null;
  return {
    ip: doc.ip || fallbackIp,
    asn: doc.asn || "",
    orgName: doc.orgName || "",
    domain: doc.domain || "",
    country: doc.country || "",
    countryCode: doc.countryCode || "",
  };
}

export async function lookupIpLite(ip) {
  const token = process.env.IPINFO_TOKEN || "";
  const cleanIp = normalizeIp(ip);
  if (!token || isPrivateOrLocalIp(cleanIp)) return null;

  await connectMongoDB();
  const cached = await IpLookupCache.findOne({ ip: cleanIp }).lean();
  if (cached && Date.now() - new Date(cached.lookedUpAt).getTime() < CACHE_TTL_MS) {
    return toCompany(cached, cleanIp);
  }

  try {
    const response = await fetch(
      `https://api.ipinfo.io/lite/${encodeURIComponent(cleanIp)}?token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) }
    );
    if (!response.ok) return cached ? toCompany(cached, cleanIp) : null;

    const payload = await response.json();
    const data = {
      ip: cleanIp,
      asn: payload.asn || "",
      orgName: payload.as_name || "",
      domain: payload.as_domain || "",
      country: payload.country || "",
      countryCode: payload.country_code || "",
    };

    await IpLookupCache.findOneAndUpdate(
      { ip: cleanIp },
      { ...data, lookedUpAt: new Date() },
      { upsert: true, new: true }
    );
    return data;
  } catch (error) {
    console.error("IPinfo Lite lookup failed:", error.message);
    return cached ? toCompany(cached, cleanIp) : null;
  }
}

export async function saveVisitorCompanyLog({ sessionId, ip, path, info }) {
  const cleanIp = normalizeIp(ip);
  if (isPrivateOrLocalIp(cleanIp)) return;

  try {
    await connectMongoDB();
    await VisitorCompanyLog.create({
      timestamp: new Date(),
      sessionId: sessionId || "",
      ip: cleanIp,
      path: path || "",
      asn: info?.asn || "",
      orgName: info?.orgName || "",
      domain: info?.domain || "",
      country: info?.country || "",
      countryCode: info?.countryCode || "",
    });
  } catch (error) {
    console.error("Visitor company log save failed:", error.message);
  }
}
