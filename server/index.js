import express from "express";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = 3311;

// ─── CONFIGURABLE PATHS ─────────────────────────────────────────────
const PATHS = {
  obsidianVault: path.resolve("C:/Users/Me/Documents/niche-research"),
  secondBrain: path.resolve("C:/Users/Me/Documents/githubswarm/choice-mini/clark-backend-automation/SECOND_BRAIN"),
  choiceMini: path.resolve("C:/Users/Me/Documents/githubswarm/choice-mini"),
};

// ─── HELPERS ─────────────────────────────────────────────────────────
async function buildTree(dirPath, basePath = dirPath) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    // Skip hidden dirs/files (like .obsidian, .git, node_modules)
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const fullPath = path.join(dirPath, entry.name);
    const relativePath = path.relative(basePath, fullPath).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      const children = await buildTree(fullPath, basePath);
      result.push({ name: entry.name, type: "folder", path: relativePath, children });
    } else {
      const stat = await fs.stat(fullPath);
      result.push({
        name: entry.name,
        type: "file",
        path: relativePath,
        size: stat.size,
        modified: stat.mtime.toISOString(),
      });
    }
  }
  // Folders first, then files, both alphabetical
  result.sort((a, b) => {
    if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return result;
}

async function safeReadFile(basePath, filePath) {
  const resolved = path.resolve(basePath, filePath);
  // Security: ensure resolved path is within basePath
  if (!resolved.startsWith(path.resolve(basePath))) {
    throw new Error("Path traversal denied");
  }
  return fs.readFile(resolved, "utf-8");
}

// ─── VAULT ENDPOINTS ────────────────────────────────────────────────
app.get("/api/vault/tree", async (req, res) => {
  try {
    const tree = await buildTree(PATHS.obsidianVault);
    res.json({ root: "niche-research", tree });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/vault/file", async (req, res) => {
  try {
    const content = await safeReadFile(PATHS.obsidianVault, req.query.p);
    res.json({ path: req.query.p, content });
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

// ─── RESEARCH / SECOND BRAIN ENDPOINTS ──────────────────────────────
app.get("/api/research/tree", async (req, res) => {
  try {
    const tree = await buildTree(PATHS.secondBrain);
    res.json({ root: "SECOND_BRAIN", tree });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/research/file", async (req, res) => {
  try {
    const content = await safeReadFile(PATHS.secondBrain, req.query.p);
    res.json({ path: req.query.p, content });
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

// ─── SESSIONS / PROJECTS ENDPOINT ───────────────────────────────────
app.get("/api/sessions", async (req, res) => {
  try {
    const choiceMini = PATHS.choiceMini;
    // Scan choice-mini for project directories and their .claude state
    const entries = await fs.readdir(choiceMini, { withFileTypes: true });
    const projects = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const projectPath = path.join(choiceMini, entry.name);

      // Check for CLAUDE.md
      let claudeMd = null;
      try {
        claudeMd = await fs.readFile(path.join(projectPath, "CLAUDE.md"), "utf-8");
      } catch { /* no CLAUDE.md */ }

      // Check for .claude directory (session data)
      let hasClaudeDir = false;
      let worktrees = [];
      try {
        await fs.access(path.join(projectPath, ".claude"));
        hasClaudeDir = true;
        // Check for worktrees
        try {
          const wtDir = path.join(projectPath, ".claude", "worktrees");
          const wtEntries = await fs.readdir(wtDir, { withFileTypes: true });
          worktrees = wtEntries.filter(e => e.isDirectory()).map(e => e.name);
        } catch { /* no worktrees */ }
      } catch { /* no .claude dir */ }

      // Get git status
      let lastCommit = null;
      try {
        const gitLog = await fs.readFile(path.join(projectPath, ".git", "logs", "HEAD"), "utf-8");
        const lines = gitLog.trim().split("\n");
        const last = lines[lines.length - 1];
        const match = last.match(/>\s+(\d+)\s/);
        if (match) lastCommit = new Date(parseInt(match[1]) * 1000).toISOString();
      } catch { /* not a git repo or no logs */ }

      projects.push({
        name: entry.name,
        path: projectPath.replace(/\\/g, "/"),
        hasClaude: hasClaudeDir,
        hasClaudeMd: !!claudeMd,
        claudeMdPreview: claudeMd ? claudeMd.slice(0, 300) : null,
        worktrees,
        lastCommit,
      });
    }

    // Also scan the root .claude directory
    let rootWorktrees = [];
    try {
      const rwDir = path.join(choiceMini, ".claude", "worktrees");
      const rwEntries = await fs.readdir(rwDir, { withFileTypes: true });
      rootWorktrees = rwEntries.filter(e => e.isDirectory()).map(e => e.name);
    } catch { /* no root worktrees */ }

    res.json({ repo: "choice-mini", rootWorktrees, projects });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── START ───────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n  ⚡ Dashboard API running on http://localhost:${PORT}\n`);
  console.log(`  Vault:     ${PATHS.obsidianVault}`);
  console.log(`  Research:  ${PATHS.secondBrain}`);
  console.log(`  Projects:  ${PATHS.choiceMini}\n`);
});
