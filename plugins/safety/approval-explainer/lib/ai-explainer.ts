import { execFile } from "node:child_process";
import { accessSync, constants as fsConstants } from "node:fs";
import { readFile, unlink } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { redactSecrets } from "./analyzer";
import {
  riskLevelSchema,
  type ApprovalSnapshot,
  type RiskLevel,
  type ThreadContextSnapshot,
} from "./types";

export type AiProviderChoice = "auto" | "codex" | "claude";

const aiOutputSchema = z.object({
  summary: z.string().min(4).max(320),
  purpose: z.string().min(4).max(320).nullable().optional(),
  risk: riskLevelSchema.optional(),
  riskNote: z.string().max(260).nullable().optional(),
});

export interface AiExplanationResult {
  summary: string;
  purpose: string | null;
  risk?: RiskLevel;
  riskNote: string | null;
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveBinary(name: "codex" | "claude"): string | null {
  const home = homedir();
  const candidates = [
    join(home, ".local", "bin", name),
    join("/opt/homebrew/bin", name),
    join("/usr/local/bin", name),
    join(home, ".npm-global", "bin", name),
  ];
  for (const candidate of candidates) {
    if (isExecutable(candidate)) return candidate;
  }
  return name;
}

function buildPrompt(
  snapshot: ApprovalSnapshot,
  ctx: ThreadContextSnapshot | null,
): string {
  const lines: string[] = [
    "Ты помощник по безопасности в IDE для AI-агентов. Пользователь видит окно подтверждения действия от агента и хочет за 2 секунды понять, что именно произойдёт и зачем агенту это нужно.",
    "Верни ТОЛЬКО валидный JSON без markdown и лишнего текста формата:",
    '{"summary":"...","purpose":"...","risk":"low|medium|high","riskNote":null}',
    "Правила:",
    "- Пиши по-русски, предельно ясно, кратко и по делу.",
    "- summary: 1 короткое предложение (до 150 символов) — что именно делает команда/действие, без переписывания флагов как есть.",
    "- purpose: 1 короткое предложение (до 150 символов) — зачем агенту это нужно именно сейчас в контексте задачи пользователя.",
    "- risk: low (только чтение/проверка), medium (изменения файлов, сеть, git, перезапуск, установка пакетов), high (удаление файлов, sudo, force-push, сброс git, системные изменения, запуск скрипта из сети).",
    "- riskNote: 1 короткое предупреждение (до 150 символов), только если risk=medium или high и есть важные последствия; иначе null.",
    "",
    "=== ДАННЫЕ ЗАПРОСА ===",
    `Тип: ${snapshot.kind}`,
  ];

  if (snapshot.command) {
    lines.push(`Команда: ${redactSecrets(snapshot.command).slice(0, 1200)}`);
  }
  if (snapshot.cwd) {
    lines.push(`Папка (cwd): ${snapshot.cwd.slice(0, 260)}`);
  }
  if (snapshot.toolName) {
    lines.push(`Инструмент: ${snapshot.toolName}`);
  }
  if (snapshot.title) {
    lines.push(`Заголовок: ${redactSecrets(snapshot.title).slice(0, 240)}`);
  }
  if (snapshot.detail) {
    lines.push(`Детали: ${redactSecrets(snapshot.detail).slice(0, 500)}`);
  }
  if (snapshot.reason) {
    lines.push(`Причина от провайдера: ${redactSecrets(snapshot.reason).slice(0, 300)}`);
  }
  if (snapshot.writeScope) {
    lines.push(`Область записи: ${snapshot.writeScope}`);
  }
  if (snapshot.readPaths.length > 0) {
    lines.push(`Чтение путей: ${snapshot.readPaths.slice(0, 5).join(", ")}`);
  }
  if (snapshot.writePaths.length > 0) {
    lines.push(`Запись путей: ${snapshot.writePaths.slice(0, 5).join(", ")}`);
  }
  if (snapshot.networkEnabled) {
    lines.push("Доступ к сети: да");
  }
  if (snapshot.sessionGrantSummary) {
    lines.push(`Права на сессию: ${snapshot.sessionGrantSummary}`);
  }

  if (ctx) {
    lines.push("", "=== КОНТЕКСТ ТЕКУЩЕГО ТРЕДА ===");
    if (ctx.threadTitle) lines.push(`Тема треда: ${ctx.threadTitle}`);
    if (ctx.lastUserPrompt) lines.push(`Последний запрос пользователя: ${ctx.lastUserPrompt}`);
    if (ctx.lastAgentThought) lines.push(`Последнее сообщение/мысль агента: ${ctx.lastAgentThought}`);
    if (ctx.recentSteps.length > 0) {
      lines.push(`Предыдущие шаги агента: ${ctx.recentSteps.join(" -> ")}`);
    }
  }

  return lines.join("\n");
}

function parseJsonResponse(raw: string): AiExplanationResult | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    const checked = aiOutputSchema.safeParse(parsed);
    if (!checked.success) return null;
    const data = checked.data;
    return {
      summary: data.summary.trim(),
      purpose: data.purpose ? data.purpose.trim() : null,
      ...(data.risk ? { risk: data.risk } : {}),
      riskNote: data.riskNote ? data.riskNote.trim() : null,
    };
  } catch {
    return null;
  }
}

function runExecFile(
  file: string,
  args: string[],
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 512 * 1024,
        env: {
          ...process.env,
          PATH: `${homedir()}/.local/bin:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? ""}`,
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(err);
          return;
        }
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      },
    );

    if (signal) {
      const onAbort = () => {
        child.kill("SIGTERM");
        reject(new Error("aborted"));
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      child.once("exit", () => {
        signal.removeEventListener("abort", onAbort);
      });
    }
  });
}

async function callCodex(
  prompt: string,
  signal?: AbortSignal,
): Promise<AiExplanationResult | null> {
  const bin = resolveBinary("codex");
  if (!bin) return null;

  const outFile = join(tmpdir(), `bb-approval-explain-${randomUUID()}.txt`);
  try {
    await runExecFile(
      bin,
      [
        "exec",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        "--ephemeral",
        "-c",
        'model_reasoning_effort="low"',
        "-c",
        "features.codex_hooks=false",
        "-c",
        "mcp_servers={}",
        "--output-last-message",
        outFile,
        prompt,
      ],
      14_000,
      signal,
    );
    const text = await readFile(outFile, "utf8");
    return parseJsonResponse(text);
  } catch {
    return null;
  } finally {
    await unlink(outFile).catch(() => undefined);
  }
}

async function callClaude(
  prompt: string,
  signal?: AbortSignal,
): Promise<AiExplanationResult | null> {
  const bin = resolveBinary("claude");
  if (!bin) return null;

  try {
    const { stdout } = await runExecFile(
      bin,
      [
        "-p",
        "--model",
        "haiku",
        "--tools",
        "",
        "--no-session-persistence",
        prompt,
      ],
      12_000,
      signal,
    );
    return parseJsonResponse(stdout);
  } catch {
    return null;
  }
}

export async function generateAiExplanation(
  snapshot: ApprovalSnapshot,
  ctx: ThreadContextSnapshot | null,
  provider: AiProviderChoice,
  signal?: AbortSignal,
): Promise<AiExplanationResult | null> {
  const prompt = buildPrompt(snapshot, ctx);

  if (provider === "codex") {
    return callCodex(prompt, signal);
  }
  if (provider === "claude") {
    return callClaude(prompt, signal);
  }

  // auto: try Codex first (configured as BB's default AI service), fall back to Claude Haiku
  const codexRes = await callCodex(prompt, signal);
  if (codexRes || signal?.aborted) return codexRes;
  return callClaude(prompt, signal);
}
