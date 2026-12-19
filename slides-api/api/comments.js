import { put, list, del } from "@vercel/blob";
import crypto from "node:crypto";

const MAX_SLIDE_BY_VERSION = { v1: 15, psycho_internal: 15 };
const VALID_VERSIONS = new Set(Object.keys(MAX_SLIDE_BY_VERSION));
const COMMENT_PATH_RE = /^comments\/([a-z0-9_]+)\/slide-(\d{2})\/\d+-[a-f0-9]{8}\.json$/;

function isValidCommentPath(pathname) {
  const m = COMMENT_PATH_RE.exec(pathname);
  if (!m || !VALID_VERSIONS.has(m[1])) return false;
  const slide = Number(m[2]);
  return slide >= 1 && slide <= MAX_SLIDE_BY_VERSION[m[1]];
}

function sendJson(res, status, data) {
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json(data);
}

export default async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const version = typeof req.query.version === "string" ? req.query.version : "";
      if (!VALID_VERSIONS.has(version)) {
        return sendJson(res, 400, { error: "Invalid version" });
      }
      const prefix = `comments/${version}/`;
      const { blobs } = await list({ prefix, limit: 1000 });
      const fetched = (await Promise.all(
        blobs
          .filter(b => isValidCommentPath(b.pathname))
          .map(async b => {
            const r = await fetch(b.url, { cache: "no-store" });
            if (r.status === 404) return null;
            if (!r.ok) throw new Error(`Failed reading blob ${b.pathname}: ${r.status}`);
            const item = await r.json();
            return { ...item, pathname: b.pathname };
          })
      )).filter(Boolean);
      fetched.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      return sendJson(res, 200, { comments: fetched });
    }

    if (req.method === "POST") {
      let body;
      try {
        const raw = req.body;
        body = typeof raw === "string" ? JSON.parse(raw) : raw;
      } catch {
        return sendJson(res, 400, { error: "Invalid JSON body" });
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return sendJson(res, 400, { error: "Body must be a JSON object" });
      }

      const version = typeof body.version === "string" ? body.version : "";
      const slide = body.slide;
      const author = typeof body.author === "string" ? body.author.trim() : "";
      const text = typeof body.text === "string" ? body.text.trim() : "";

      if (!VALID_VERSIONS.has(version)) return sendJson(res, 400, { error: "Invalid version" });
      const maxSlide = MAX_SLIDE_BY_VERSION[version];
      if (typeof slide !== "number" || !Number.isInteger(slide) || slide < 1 || slide > maxSlide) {
        return sendJson(res, 400, { error: `Slide must be an integer 1..${maxSlide}` });
      }
      if (author.length < 1 || author.length > 40) return sendJson(res, 400, { error: "Author must be 1..40 chars" });
      if (text.length < 1 || text.length > 1000) return sendJson(res, 400, { error: "Comment must be 1..1000 chars" });

      const id = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
      const pathname = `comments/${version}/slide-${String(slide).padStart(2, "0")}/${id}.json`;
      const comment = {
        id,
        pathname,
        version,
        slide,
        author,
        text,
        createdAt: new Date().toISOString()
      };

      await put(pathname, JSON.stringify(comment), {
        access: "public",
        addRandomSuffix: false,
        contentType: "application/json"
      });
      return sendJson(res, 201, { comment });
    }

    if (req.method === "DELETE") {
      const pathname = typeof req.query.pathname === "string" ? req.query.pathname : "";
      if (!isValidCommentPath(pathname)) {
        return sendJson(res, 400, { error: "Invalid comment pathname" });
      }
      const { blobs } = await list({ prefix: pathname, limit: 1 });
      const match = blobs.find(b => b.pathname === pathname);
      if (!match) return sendJson(res, 404, { error: "Comment not found" });
      await del(match.url);
      return sendJson(res, 200, { deleted: pathname });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return sendJson(res, 405, { error: "Method not allowed" });
  } catch (err) {
    console.error("Comments API error:", err);
    return sendJson(res, 500, { error: "Internal server error" });
  }
}
