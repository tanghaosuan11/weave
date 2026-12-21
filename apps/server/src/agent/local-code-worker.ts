/**
 * Fixed, read-only worker script executed in an isolated Node child process.
 * It only accepts JSON over stdin/stdout and exposes list/read filesystem
 * operations under a previously approved canonical root. It never runs shell
 * commands, writes files, follows symlinks outside the root, or reads env
 * credentials (the parent launches it with an empty environment).
 */
export const LOCAL_CODE_WORKER_SOURCE = String.raw`
import { createHash } from "node:crypto";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";

const MAX_SCAN_ENTRIES = 5000;
const DEFAULT_MAX_BYTES = 512 * 1024;
const DEFAULT_MAX_CHARS = 20000;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function clampInt(value, min, max, fallback) {
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function parseLineNumber(value, label) {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 1 || value > 10000000) {
    fail("INVALID_LINE_RANGE", label + " must be a positive integer");
  }
  return value;
}

function splitTextLines(text) {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.map((line) =>
    line.endsWith("\r") ? line.slice(0, -1) : line,
  );
}

function normalizeRelative(value, label) {
  if (typeof value !== "string") fail("INVALID_INPUT", label + " must be a string");
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === ".") return "";
  if (
    trimmed.startsWith("/") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    fail("INVALID_PATH", label + " is invalid");
  }
  const segments = trimmed.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    fail("INVALID_PATH", label + " escapes workspace scope");
  }
  return segments.join("/");
}

function isInside(root, candidate) {
  return candidate === root || candidate.startsWith(root + path.sep);
}

async function resolveRoot(root) {
  if (typeof root !== "string" || !path.isAbsolute(root)) {
    fail("INVALID_ROOT", "Workspace root must be absolute");
  }
  let canonical;
  try {
    canonical = await realpath(root);
  } catch {
    fail("ROOT_NOT_FOUND", "Workspace root does not exist");
  }
  if (canonical !== root) {
    fail("ROOT_CHANGED", "Workspace root changed since Run approval");
  }
  let info;
  try {
    info = await lstat(canonical);
  } catch {
    fail("ROOT_NOT_FOUND", "Workspace root does not exist");
  }
  if (!info.isDirectory()) {
    fail("ROOT_NOT_DIRECTORY", "Workspace root is not a directory");
  }
  return canonical;
}

async function handleRead(job) {
  const root = await resolveRoot(job.root);
  const relative = normalizeRelative(job.path, "path");
  if (!relative) fail("INVALID_PATH", "File path is required");
  const candidate = path.resolve(root, ...relative.split("/"));
  if (!isInside(root, candidate)) {
    fail("PATH_OUTSIDE_SCOPE", "File path escapes workspace scope");
  }
  let linkInfo;
  try {
    linkInfo = await lstat(candidate);
  } catch {
    fail("NOT_FOUND", "File not found");
  }
  if (linkInfo.isSymbolicLink()) {
    fail("SYMLINK_BLOCKED", "Symbolic links are not readable");
  }
  let realTarget;
  try {
    realTarget = await realpath(candidate);
  } catch {
    fail("NOT_FOUND", "File not found");
  }
  if (!isInside(root, realTarget)) {
    fail("PATH_OUTSIDE_SCOPE", "File path escapes workspace scope");
  }
  const info = await lstat(realTarget);
  if (!info.isFile()) fail("NOT_A_FILE", "Path is not a regular file");
  const maxBytes = clampInt(job.maxBytes, 1024, 2 * 1024 * 1024, DEFAULT_MAX_BYTES);
  if (info.size > maxBytes) {
    fail("FILE_TOO_LARGE", "File exceeds the local read size limit");
  }
  const bytes = await readFile(realTarget);
  if (bytes.includes(0)) {
    fail("BINARY_FILE", "Binary files are not supported");
  }
  const maxChars = clampInt(job.maxChars, 1000, 100000, DEFAULT_MAX_CHARS);
  const requestedStart = parseLineNumber(job.startLine, "startLine");
  const requestedEnd = parseLineNumber(job.endLine, "endLine");
  if (
    requestedStart !== undefined &&
    requestedEnd !== undefined &&
    requestedEnd < requestedStart
  ) {
    fail("INVALID_LINE_RANGE", "endLine must not be before startLine");
  }
  const text = bytes.toString("utf8");
  const lines = splitTextLines(text);
  const totalLines = lines.length;
  let content;
  let startLine;
  let endLine;
  if (requestedStart === undefined && requestedEnd === undefined) {
    content = text;
    startLine = totalLines > 0 ? 1 : 0;
    endLine = totalLines;
  } else {
    startLine = requestedStart ?? 1;
    if (startLine > totalLines) {
      fail(
        "LINE_OUT_OF_RANGE",
        "startLine exceeds the file line count (" + totalLines + ")",
      );
    }
    endLine = Math.min(requestedEnd ?? totalLines, totalLines);
    if (endLine < startLine) {
      fail("INVALID_LINE_RANGE", "endLine must not be before startLine");
    }
    content = lines.slice(startLine - 1, endLine).join("\n");
  }
  let truncated = false;
  if (content.length > maxChars) {
    content = content.slice(0, maxChars);
    truncated = true;
  }
  const relativePath = path.relative(root, realTarget).split(path.sep).join("/");
  const contentSha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    path: relativePath,
    sizeBytes: bytes.length,
    content,
    truncated,
    contentSha256,
    startLine,
    endLine,
    totalLines,
  };
}

function matchesPrefix(relative, prefixes) {
  if (prefixes.length === 0) return true;
  return prefixes.some(
    (prefix) =>
      relative === prefix ||
      relative.startsWith(prefix + "/") ||
      prefix.startsWith(relative + "/"),
  );
}

function includedByPrefix(relative, prefixes) {
  if (prefixes.length === 0) return true;
  return prefixes.some(
    (prefix) => relative === prefix || relative.startsWith(prefix + "/"),
  );
}

async function handleList(job) {
  const root = await resolveRoot(job.root);
  const prefixes = (Array.isArray(job.pathPrefixes) ? job.pathPrefixes : [])
    .map((prefix) => normalizeRelative(prefix, "path"))
    .filter(Boolean);
  const offset = clampInt(job.offset, 0, 1000000, 0);
  const limit = clampInt(job.limit, 1, 500, 100);
  const entries = [];
  let scanTruncated = false;

  async function walk(absDir, relDir) {
    if (entries.length >= MAX_SCAN_ENTRIES) {
      scanTruncated = true;
      return;
    }
    let dirents;
    try {
      dirents = await readdir(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    dirents.sort((left, right) => left.name.localeCompare(right.name));
    for (const dirent of dirents) {
      if (entries.length >= MAX_SCAN_ENTRIES) {
        scanTruncated = true;
        return;
      }
      const relative = relDir ? relDir + "/" + dirent.name : dirent.name;
      if (!matchesPrefix(relative, prefixes)) continue;
      if (dirent.isSymbolicLink()) continue;
      if (dirent.isDirectory()) {
        if (includedByPrefix(relative, prefixes)) {
          entries.push({ path: relative, type: "tree" });
        }
        await walk(path.join(absDir, dirent.name), relative);
      } else if (dirent.isFile() && includedByPrefix(relative, prefixes)) {
        let size;
        try {
          size = (await lstat(path.join(absDir, dirent.name))).size;
        } catch {
          size = undefined;
        }
        entries.push({
          path: relative,
          type: "blob",
          ...(size !== undefined ? { size } : {}),
        });
      }
    }
  }

  await walk(root, "");
  entries.sort((left, right) => left.path.localeCompare(right.path));
  const totalEntries = entries.length;
  const page = entries.slice(offset, offset + limit);
  const nextOffset =
    offset + page.length < totalEntries ? offset + page.length : undefined;
  return {
    entries: page,
    offset,
    limit,
    totalEntries,
    ...(nextOffset !== undefined ? { nextOffset } : {}),
    truncated: scanTruncated || nextOffset !== undefined,
  };
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  input += chunk;
  if (input.length > 20000) process.exit(2);
});
process.stdin.on("end", async () => {
  try {
    const job = JSON.parse(input);
    let data;
    if (job.op === "list") data = await handleList(job);
    else if (job.op === "read") data = await handleRead(job);
    else fail("UNSUPPORTED_OPERATION", "Unsupported local code operation");
    process.stdout.write(JSON.stringify({ ok: true, data }));
  } catch (error) {
    const rawCode = error && typeof error.code === "string" ? error.code : "";
    const code = /^[A-Z_]+$/.test(rawCode) ? rawCode : "WORKER_FAILED";
    const message = error instanceof Error ? error.message : "Worker failed";
    process.stdout.write(JSON.stringify({ ok: false, code, message }));
  }
});
`;
