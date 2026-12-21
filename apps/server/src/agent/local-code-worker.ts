/**
 * Fixed, read-only worker script executed in an isolated Node child process.
 * It only accepts JSON over stdin/stdout and exposes list/read filesystem
 * operations under a previously approved canonical root. It never runs shell
 * commands, writes files, follows symlinks outside the root, or reads env
 * credentials (the parent launches it with an empty environment).
 */
export const LOCAL_CODE_WORKER_SOURCE = String.raw`
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";

const MAX_SCAN_ENTRIES = 5000;
const MAX_STREAM_BYTES = 32 * 1024 * 1024;
const DEFAULT_MAX_BYTES = 512 * 1024;
const DEFAULT_MAX_CHARS = 20000;
const EXCLUDED_DIRECTORY_NAMES = new Set([".git", "node_modules"]);
const SENSITIVE_DIRECTORY_NAMES = new Set([
  ".ssh",
  ".aws",
  ".gnupg",
  ".kube",
  ".azure",
]);
const SAFE_ENV_FILE_NAMES = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
]);
const SENSITIVE_BASENAME_PATTERNS = [
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.|$)/,
  /\.(?:pem|key|p12|pfx|jks|keystore)$/,
  /^(?:credentials?|secrets?)(?:\.[a-z0-9]+)*$/,
  /^service[-_]?account(?:[-_.].*)?\.json$/,
];

function isExcludedDirectoryName(name) {
  return EXCLUDED_DIRECTORY_NAMES.has(String(name).toLowerCase());
}

function isSensitiveDirectoryName(name) {
  return SENSITIVE_DIRECTORY_NAMES.has(String(name).toLowerCase());
}

function isSensitiveBasename(name) {
  const lower = String(name).toLowerCase();
  if (lower === ".git") return true;
  if (lower === ".env") return true;
  if (lower.startsWith(".env.") && !SAFE_ENV_FILE_NAMES.has(lower)) {
    return true;
  }
  if (
    lower === ".npmrc" ||
    lower === ".pypirc" ||
    lower === ".netrc" ||
    lower === ".git-credentials" ||
    lower === ".htpasswd"
  ) {
    return true;
  }
  return SENSITIVE_BASENAME_PATTERNS.some((pattern) => pattern.test(lower));
}

function assertReadableRelativePath(relative) {
  const segments = relative.split("/").map((segment) => segment.toLowerCase());
  if (segments.slice(0, -1).some(isExcludedDirectoryName)) {
    fail("PATH_EXCLUDED", "Path is inside an excluded workspace directory");
  }
  if (
    segments.slice(0, -1).some(isSensitiveDirectoryName) ||
    isSensitiveBasename(segments[segments.length - 1] ?? "")
  ) {
    fail(
      "SENSITIVE_PATH_BLOCKED",
      "Access to sensitive credential or secret paths is blocked by default",
    );
  }
}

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

async function streamLineRange(
  realTarget,
  root,
  fileSize,
  requestedStart,
  requestedEnd,
  maxChars,
) {
  if (fileSize > MAX_STREAM_BYTES) {
    fail("FILE_TOO_LARGE", "File exceeds the local streaming read limit");
  }
  const hash = createHash("sha256");
  const decoder = new StringDecoder("utf8");
  const start = requestedStart ?? 1;
  const endLimit = requestedEnd ?? Number.MAX_SAFE_INTEGER;
  let lineNumber = 0;
  let currentLine = "";
  let selected = "";
  let selectedChars = 0;
  let truncated = false;
  let totalBytes = 0;

  function processLine(rawLine) {
    lineNumber += 1;
    if (lineNumber < start || lineNumber > endLimit || truncated) return;
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const separator = selected.length > 0 ? "\n" : "";
    const needed = separator.length + line.length;
    if (selectedChars + needed <= maxChars) {
      selected += separator + line;
      selectedChars += needed;
      return;
    }
    const remaining = maxChars - selectedChars;
    if (remaining > 0) {
      selected += (separator + line).slice(0, remaining);
      selectedChars = maxChars;
    }
    truncated = true;
  }

  function consumeText(text, flush) {
    currentLine += text;
    let index = currentLine.indexOf("\n");
    while (index !== -1) {
      processLine(currentLine.slice(0, index));
      currentLine = currentLine.slice(index + 1);
      index = currentLine.indexOf("\n");
    }
    if (flush && currentLine.length > 0) {
      processLine(currentLine);
      currentLine = "";
    }
  }

  for await (const chunk of createReadStream(realTarget)) {
    totalBytes += chunk.length;
    if (chunk.includes(0)) fail("BINARY_FILE", "Binary files are not supported");
    hash.update(chunk);
    consumeText(decoder.write(chunk), false);
  }
  consumeText(decoder.end(), true);
  if (start > lineNumber) {
    fail(
      "LINE_OUT_OF_RANGE",
      "startLine exceeds the file line count (" + lineNumber + ")",
    );
  }
  const endLine = Math.min(requestedEnd ?? lineNumber, lineNumber);
  return {
    path: path.relative(root, realTarget).split(path.sep).join("/"),
    sizeBytes: totalBytes,
    content: selected,
    truncated,
    contentSha256: hash.digest("hex"),
    startLine: start,
    endLine,
    totalLines: lineNumber,
  };
}

async function handleRead(job) {
  const root = await resolveRoot(job.root);
  const relative = normalizeRelative(job.path, "path");
  if (!relative) fail("INVALID_PATH", "File path is required");
  assertReadableRelativePath(relative);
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
  const hasLineRange =
    requestedStart !== undefined || requestedEnd !== undefined;
  if (info.size > maxBytes) {
    if (hasLineRange) {
      return streamLineRange(
        realTarget,
        root,
        info.size,
        requestedStart,
        requestedEnd,
        maxChars,
      );
    }
    fail("FILE_TOO_LARGE", "File exceeds the local read size limit");
  }
  const bytes = await readFile(realTarget);
  if (bytes.includes(0)) {
    fail("BINARY_FILE", "Binary files are not supported");
  }
  const text = bytes.toString("utf8");
  const lines = splitTextLines(text);
  const totalLines = lines.length;
  let content;
  let startLine;
  let endLine;
  if (!hasLineRange) {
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
        if (
          isExcludedDirectoryName(dirent.name) ||
          isSensitiveDirectoryName(dirent.name)
        ) {
          continue;
        }
        if (includedByPrefix(relative, prefixes)) {
          entries.push({ path: relative, type: "tree" });
        }
        await walk(path.join(absDir, dirent.name), relative);
      } else if (
        dirent.isFile() &&
        !isSensitiveBasename(dirent.name) &&
        includedByPrefix(relative, prefixes)
      ) {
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

const MAX_SEARCH_FILES = 300;
const MAX_SEARCH_FILE_BYTES = 512 * 1024;
const MAX_SEARCH_TOTAL_BYTES = 4 * 1024 * 1024;
const MAX_SEARCH_MATCHES = 50;
const MAX_SEARCH_EXCERPT_CHARS = 300;

function excerptAround(line, matchIndex) {
  if (line.length <= MAX_SEARCH_EXCERPT_CHARS) return line.trim();
  const start = Math.max(
    0,
    Math.min(line.length - MAX_SEARCH_EXCERPT_CHARS, matchIndex - 80),
  );
  const end = start + MAX_SEARCH_EXCERPT_CHARS;
  return (
    (start > 0 ? "..." : "") +
    line.slice(start, end) +
    (end < line.length ? "..." : "")
  );
}

async function handleSearch(job) {
  const root = await resolveRoot(job.root);
  const query = typeof job.query === "string" ? job.query.trim() : "";
  if (query.length === 0 || query.length > 200) {
    fail("INVALID_QUERY", "Search query must be 1-200 characters");
  }
  const caseSensitive = job.caseSensitive === true;
  const needle = caseSensitive ? query : query.toLowerCase();
  const limit = clampInt(job.limit, 1, MAX_SEARCH_MATCHES, 20);
  const prefixes = (Array.isArray(job.pathPrefixes) ? job.pathPrefixes : [])
    .map((prefix) => normalizeRelative(prefix, "path"))
    .filter(Boolean);
  const matches = [];
  let scannedFiles = 0;
  let scannedBytes = 0;
  let truncated = false;
  let stop = false;
  let skippedLargeFiles = 0;
  let skippedBinaryFiles = 0;
  let skippedSymlinks = 0;
  let skippedExcludedDirectories = 0;
  let skippedSensitiveFiles = 0;

  async function walk(absDir, relDir) {
    if (stop) return;
    let dirents;
    try {
      dirents = await readdir(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    dirents.sort((left, right) => left.name.localeCompare(right.name));
    for (const dirent of dirents) {
      if (stop) return;
      const relative = relDir ? relDir + "/" + dirent.name : dirent.name;
      if (!matchesPrefix(relative, prefixes)) continue;
      if (dirent.isSymbolicLink()) {
        skippedSymlinks += 1;
        continue;
      }
      if (dirent.isDirectory()) {
        if (
          isExcludedDirectoryName(dirent.name) ||
          isSensitiveDirectoryName(dirent.name)
        ) {
          skippedExcludedDirectories += 1;
          continue;
        }
        await walk(path.join(absDir, dirent.name), relative);
        continue;
      }
      if (!dirent.isFile() || !includedByPrefix(relative, prefixes)) continue;
      if (isSensitiveBasename(dirent.name)) {
        skippedSensitiveFiles += 1;
        continue;
      }
      if (scannedFiles >= MAX_SEARCH_FILES) {
        truncated = true;
        stop = true;
        return;
      }
      let info;
      try {
        info = await lstat(path.join(absDir, dirent.name));
      } catch {
        continue;
      }
      if (!info.isFile()) continue;
      if (info.size > MAX_SEARCH_FILE_BYTES) {
        skippedLargeFiles += 1;
        continue;
      }
      if (scannedBytes + info.size > MAX_SEARCH_TOTAL_BYTES) {
        truncated = true;
        stop = true;
        return;
      }
      scannedFiles += 1;
      const bytes = await readFile(path.join(absDir, dirent.name));
      scannedBytes += bytes.length;
      if (bytes.includes(0)) {
        skippedBinaryFiles += 1;
        continue;
      }
      const lines = bytes.toString("utf8").split("\n");
      for (let index = 0; index < lines.length; index += 1) {
        let line = lines[index];
        if (line.endsWith("\r")) line = line.slice(0, -1);
        const haystack = caseSensitive ? line : line.toLowerCase();
        const matchIndex = haystack.indexOf(needle);
        if (matchIndex < 0) continue;
        matches.push({
          path: relative,
          line: index + 1,
          column: matchIndex + 1,
          excerpt: excerptAround(line, matchIndex),
        });
        if (matches.length >= limit) {
          truncated = true;
          stop = true;
          return;
        }
      }
    }
  }

  await walk(root, "");
  return {
    matches,
    scannedFiles,
    scannedBytes,
    truncated: truncated || skippedLargeFiles > 0,
    skippedLargeFiles,
    skippedBinaryFiles,
    skippedSymlinks,
    skippedExcludedDirectories,
    skippedSensitiveFiles,
  };
}

let buffer = "";
let processing = Promise.resolve();

function writeLine(payload) {
  process.stdout.write(JSON.stringify(payload) + "\n");
}

function enqueueLine(line) {
  if (!line.trim()) return;
  processing = processing.then(async () => {
    let job;
    try {
      job = JSON.parse(line);
    } catch {
      writeLine({
        ok: false,
        code: "INVALID_INPUT",
        message: "Invalid worker request",
      });
      return;
    }
    try {
      let data;
      if (job.op === "list") data = await handleList(job);
      else if (job.op === "read") data = await handleRead(job);
      else if (job.op === "search") data = await handleSearch(job);
      else fail("UNSUPPORTED_OPERATION", "Unsupported local code operation");
      writeLine({ id: job.id, ok: true, data });
    } catch (error) {
      const rawCode = error && typeof error.code === "string" ? error.code : "";
      const code = /^[A-Z_]+$/.test(rawCode) ? rawCode : "WORKER_FAILED";
      const message = error instanceof Error ? error.message : "Worker failed";
      writeLine({ id: job.id, ok: false, code, message });
    }
  });
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  if (buffer.length > 200000) {
    writeLine({
      ok: false,
      code: "INVALID_INPUT",
      message: "Worker request too large",
    });
    buffer = "";
    return;
  }
  let newlineIndex;
  while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, newlineIndex);
    buffer = buffer.slice(newlineIndex + 1);
    enqueueLine(line);
  }
});
process.stdin.on("end", () => {
  processing.finally(() => process.exit(0));
});
`;
