import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import connectMongoDB from "../../../backend/db";
import { sendPageViewed } from "../../../backend/openaiAds";
import VisitSession from "../../../backend/models/VisitSession";
import {
  clientIpFromRequest,
  lookupIpLite,
  saveVisitorCompanyLog,
} from "../../../backend/ipinfoLite";
import VisitorCompanyLog from "../../../backend/models/VisitorCompanyLog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_DURATION_MS = 2 * 60 * 60 * 1000;
const MAX_PAGES = 100;

function authorized(request) {
  const secret = process.env.ANALYTICS_SECRET || "";
  const key = request.headers.get("x-analytics-key") || "";
  const expected = Buffer.from(secret);
  const given = Buffer.from(key);
  if (expected.length < 16 || expected.length !== given.length) return false;
  return timingSafeEqual(expected, given);
}

function formatDuration(ms) {
  const totalSeconds = Math.round(Math.max(0, ms) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export async function POST(request) {
  try {
    const ua = request.headers.get("user-agent") || "";
    if (/bot|crawl|spider|slurp|headless/i.test(ua)) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    const body = await request.json();
    const sessionId = String(body.sessionId || "");
    const path = String(body.path || "");
    const durationMs = Math.max(
      0,
      Math.min(Number(body.durationMs) || 0, MAX_DURATION_MS)
    );
    const pageView = Boolean(body.pageView);

    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
      return NextResponse.json({ message: "Invalid session" }, { status: 400 });
    }
    if (!path.startsWith("/") || path.length > 300 || path.startsWith("/api")) {
      return NextResponse.json({ message: "Invalid path" }, { status: 400 });
    }

    if (pageView) {
      try {
        await sendPageViewed({ request, path });
      } catch (error) {
        console.error("OpenAI ads page_viewed failed:", error.message);
      }
    }

    await connectMongoDB();

    const ip = clientIpFromRequest(request);
    let session = await VisitSession.findOne({ sessionId });
    if (!session) {
      session = new VisitSession({
        sessionId,
        ip,
        pages: [],
        pageCount: 0,
        totalDurationMs: 0,
        firstSeenAt: new Date(),
      });
    }

    const previousIp = session.ip;
    session.ip = ip;
    session.lastSeenAt = new Date();

    if (pageView) {
      const company =
        session.orgName && previousIp === ip
          ? {
              asn: session.asn,
              orgName: session.orgName,
              domain: session.domain,
              country: session.country,
              countryCode: session.countryCode,
            }
          : await lookupIpLite(ip);
      if (company) {
        session.asn = company.asn;
        session.orgName = company.orgName;
        session.domain = company.domain;
        session.country = company.country;
        session.countryCode = company.countryCode;
      }
      await saveVisitorCompanyLog({
        sessionId,
        ip,
        path,
        info: company || {
          asn: session.asn,
          orgName: session.orgName,
          domain: session.domain,
          country: session.country,
          countryCode: session.countryCode,
        },
      });
    }
    session.totalDurationMs += durationMs;

    let page = session.pages.find((item) => item.path === path);
    if (!page) {
      if (session.pages.length >= MAX_PAGES) {
        return NextResponse.json({ ok: true, capped: true });
      }
      session.pages.push({ path, views: 0, durationMs: 0 });
      page = session.pages[session.pages.length - 1];
    }
    page.durationMs += durationMs;
    if (pageView) {
      page.views += 1;
      session.pageCount += 1;
    }

    await session.save();
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("POST /api/analytics error:", error);
    return NextResponse.json({ message: "Failed to save visit" }, { status: 500 });
  }
}

export async function GET(request) {
  try {
    if (!authorized(request)) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const limit = Math.max(1, Math.min(Number(searchParams.get("limit")) || 50, 200));

    await connectMongoDB();
    const [sessions, companyLogs] = await Promise.all([
      VisitSession.find().sort({ lastSeenAt: -1 }).limit(limit).lean(),
      VisitorCompanyLog.find().sort({ timestamp: -1 }).limit(limit).lean(),
    ]);

    const visits = sessions.map((session) => ({
      ip: session.ip,
      asn: session.asn || "",
      orgName: session.orgName || "",
      domain: session.domain || "",
      country: session.country || "",
      countryCode: session.countryCode || "",
      pageCount: session.pageCount,
      totalDurationMs: session.totalDurationMs,
      timeSpent: formatDuration(session.totalDurationMs),
      pages: (session.pages || []).map((page) => ({
        path: page.path,
        views: page.views,
        durationMs: page.durationMs,
        timeSpent: formatDuration(page.durationMs),
      })),
      firstSeenAt: session.firstSeenAt,
      lastSeenAt: session.lastSeenAt,
    }));

    const companies = companyLogs.map((row) => ({
      timestamp: row.timestamp,
      ip: row.ip,
      path: row.path,
      asn: row.asn || "",
      orgName: row.orgName || "",
      domain: row.domain || "",
      country: row.country || "",
      countryCode: row.countryCode || "",
    }));

    return NextResponse.json({ visits, companies });
  } catch (error) {
    console.error("GET /api/analytics error:", error);
    return NextResponse.json({ message: "Failed to fetch visits" }, { status: 500 });
  }
}
