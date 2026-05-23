import express from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs/promises";
import { existsSync, createReadStream } from "node:fs";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const WORK_DIR = process.env.WORK_DIR || path.join(__dirname, "jobs");
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

const STYLE_PROMPTS = {
  trashline:
    "첨부한 이미지를 개발새발 세상에서 제일 하찮은 선으로 그려줘. 배경은 흰색, 그림판에서 마우스로 그린것 같은 맞는듯 아닌듯 비슷한듯 아닌듯 아리까리하게 픽셀단위의 그림으로 하찮음을 제대로 뽐내줘. 야 됐고 그냥 니맘대로 그려.",
  toddlerCrayon:
    "내가 첨부한 이미지를 이제 갓 세네살 된 아기가 크레파스로 뭘 그리려고 한건지 알듯모를듯 하게 못그리고 엉망인 그림체로 그린 그림으로 바꿔줘. 묘사와 구도가 너무 어른스러우면 안되고 아이가 인식하듯 엉뚱하면 좋겠어."
};

const app = express();
await fs.mkdir(WORK_DIR, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype?.startsWith("image/")) {
      cb(new Error("이미지 파일만 업로드할 수 있습니다."));
      return;
    }
    cb(null, true);
  }
});

app.use(express.static(PUBLIC_DIR));

app.get("/api/health", async (_req, res) => {
  const status = await runCommand("bash", [
    "-lc",
    "export NVM_DIR=\"$HOME/.nvm\"; [ -s \"$NVM_DIR/nvm.sh\" ] && . \"$NVM_DIR/nvm.sh\"; codex --version && codex login status"
  ], __dirname, 30_000).catch((error) => ({ ok: false, stdout: "", stderr: error.message }));

  res.json({
    ok: status.ok,
    codex: `${status.stdout}\n${status.stderr}`.trim()
  });
});

app.post("/api/transform", upload.single("image"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "이미지 파일을 첨부해주세요." });
    return;
  }

  const jobId = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const jobDir = path.join(WORK_DIR, jobId);
  await fs.mkdir(jobDir, { recursive: true });

  const style = typeof req.body?.style === "string" ? req.body.style : "trashline";
  const selectedPrompt = STYLE_PROMPTS[style] || STYLE_PROMPTS.trashline;

  const inputExt = extensionFromMime(req.file.mimetype);
  const inputPath = path.join(jobDir, `input${inputExt}`);
  const outputPath = path.join(jobDir, "output.png");
  const logPath = path.join(jobDir, "codex.log");

  await fs.writeFile(inputPath, req.file.buffer);

  const prompt = [
    "Use the imagegen skill to transform the attached image.",
    `Image transformation prompt, in Korean: ${selectedPrompt}`,
    "",
    "Important output contract:",
    `1. Save the final transformed image as exactly this file path: ${outputPath}`,
    "2. Follow the selected style prompt strongly. Keep the result intentionally awkward, naive, and non-polished.",
    "3. Do not ask for confirmation.",
    "4. When finished, reply with only: OUTPUT: output.png"
  ].join("\n");

  try {
    const result = await runCodexExec({ jobDir, inputPath, prompt, timeoutMs: 8 * 60_000 });
    await fs.writeFile(logPath, `${result.stdout}\n\n--- STDERR ---\n${result.stderr}`);

    const finalPath = await findOutputImage(jobDir, outputPath);
    if (!finalPath) {
      res.status(502).json({
        error: "Codex 실행은 끝났지만 결과 이미지 파일을 찾지 못했습니다.",
        log: tail(result.stdout + "\n" + result.stderr, 4000)
      });
      return;
    }

    res.setHeader("Content-Type", mimeFromPath(finalPath));
    res.setHeader("Cache-Control", "no-store");
    createReadStream(finalPath).pipe(res);
  } catch (error) {
    res.status(500).json({
      error: "이미지 변환 중 오류가 발생했습니다.",
      detail: error.message
    });
  }
});

app.use((error, _req, res, _next) => {
  res.status(400).json({ error: error.message || "요청을 처리할 수 없습니다." });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`trashline image service listening on http://0.0.0.0:${PORT}`);
});

function extensionFromMime(mime) {
  if (mime === "image/png") return ".png";
  if (mime === "image/webp") return ".webp";
  if (mime === "image/gif") return ".gif";
  if (mime === "image/jpeg") return ".jpg";
  return ".img";
}

function mimeFromPath(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/png";
}

async function runCodexExec({ jobDir, inputPath, prompt, timeoutMs }) {
  return runCommand("bash", [
    "-lc",
    [
      "export NVM_DIR=\"$HOME/.nvm\"",
      "[ -s \"$NVM_DIR/nvm.sh\" ] && . \"$NVM_DIR/nvm.sh\"",
      "nvm use 24 >/dev/null",
      "codex exec --skip-git-repo-check --sandbox=workspace-write --image \"$INPUT_IMAGE\""
    ].join("; ")
  ], jobDir, timeoutMs, {
    INPUT_IMAGE: inputPath,
    CODEX_PROMPT: prompt
  }, prompt);
}

function runCommand(command, args, cwd, timeoutMs, extraEnv = {}, stdin = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...extraEnv },
      stdio: ["pipe", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 3000).unref();
    }, timeoutMs);

    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve({ ok: true, stdout, stderr });
      } else {
        reject(new Error(`Command failed with code=${code} signal=${signal}\n${tail(stdout + "\n" + stderr, 4000)}`));
      }
    });
    child.stdin.end(stdin);
  });
}

async function findOutputImage(jobDir, preferredPath) {
  if (existsSync(preferredPath)) return preferredPath;
  const entries = await fs.readdir(jobDir, { withFileTypes: true });
  const candidates = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(jobDir, entry.name);
    if (!/\.(png|jpe?g|webp|gif)$/i.test(entry.name)) continue;
    if (/^input\./i.test(entry.name)) continue;
    const stat = await fs.stat(fullPath);
    candidates.push({ fullPath, mtimeMs: stat.mtimeMs });
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return candidates[0]?.fullPath || null;
}

function tail(value, maxLength) {
  return value.length <= maxLength ? value : value.slice(value.length - maxLength);
}
