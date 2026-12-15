import type {
  ApprovalSnapshot,
  RiskLevel,
  ThreadContextSnapshot,
} from "./types";

export interface LocalAnalysis {
  summary: string;
  purpose: string | null;
  risk: RiskLevel;
  riskNote: string | null;
  tags: string[];
}

const RISK_RANK: Record<RiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

function maxRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  return RISK_RANK[a] >= RISK_RANK[b] ? a : b;
}

export function normalizeMatchText(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(/^\$\s+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

/**
 * Redacts obvious secrets/tokens before any text is sent to an AI helper or shown in logs.
 */
export function redactSecrets(input: string): string {
  return input
    .replace(/\b(sk-[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]{20,}|gho_[a-zA-Z0-9]{20,}|xox[baprs]-[a-zA-Z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g, "[REDACTED]")
    .replace(/(Bearer\s+)[a-zA-Z0-9._-]{12,}/gi, "$1[REDACTED]")
    .replace(/(\b(?:API_KEY|TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE_KEY)[A-Z0-9_]*=)("[^"]*"|'[^']*'|\S+)/gi, "$1[REDACTED]")
    .replace(/(--?(?:token|password|secret|api-key|apikey)\s+)("[^"]*"|'[^']*'|\S+)/gi, "$1[REDACTED]");
}

/**
 * Strips common shell wrappers such as `zsh -lc "..."` or `/bin/bash -c '...'`.
 */
export function unwrapShellCommand(raw: string): string {
  let cmd = raw.trim();
  if (cmd.startsWith("`") && cmd.endsWith("`") && cmd.length > 2 && !cmd.slice(1, -1).includes("`")) {
    cmd = cmd.slice(1, -1).trim();
  }
  const wrapper = cmd.match(
    /^(?:\/(?:usr\/)?(?:local\/)?bin\/)?(?:zsh|bash|sh|fish)\s+(?:-[a-zA-Z]*c[a-zA-Z]*\s+)(.+)$/s,
  );
  if (wrapper && wrapper[1]) {
    let inner = wrapper[1].trim();
    if (
      (inner.startsWith('"') && inner.endsWith('"')) ||
      (inner.startsWith("'") && inner.endsWith("'"))
    ) {
      inner = inner.slice(1, -1);
    }
    return inner.trim();
  }
  return cmd;
}

/**
 * Splits a shell line into top-level segments separated by `&&`, `||`, `;`, or `|`,
 * while respecting single/double quotes and backslash escapes.
 */
function splitShellSegments(cmd: string): string[] {
  const segments: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let depth = 0;

  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i]!;
    const next = cmd[i + 1] ?? "";

    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && !inSingle) {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === "(" || ch === "{") depth += 1;
      else if ((ch === ")" || ch === "}") && depth > 0) depth -= 1;

      if (depth === 0) {
        if ((ch === "&" && next === "&") || (ch === "|" && next === "|")) {
          if (current.trim()) segments.push(current.trim());
          current = "";
          i += 1;
          continue;
        }
        if (ch === ";" || ch === "\n" || ch === "|") {
          if (current.trim()) segments.push(current.trim());
          current = "";
          continue;
        }
      }
    }
    current += ch;
  }
  if (current.trim()) segments.push(current.trim());
  return segments;
}

function tokenizeSimple(segment: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;

  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i]!;
    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function stripLeadingEnvAndWrappers(tokens: string[]): {
  sudo: boolean;
  rest: string[];
} {
  let idx = 0;
  let sudo = false;

  while (idx < tokens.length) {
    const tok = tokens[idx]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok)) {
      idx += 1;
      continue;
    }
    if (tok === "env" || tok === "command" || tok === "nohup" || tok === "time") {
      idx += 1;
      continue;
    }
    if (tok === "sudo") {
      sudo = true;
      idx += 1;
      while (idx < tokens.length && tokens[idx]!.startsWith("-")) {
        idx += 1;
      }
      continue;
    }
    break;
  }

  return { sudo, rest: tokens.slice(idx) };
}

function shortenPath(p: string, maxLen = 42): string {
  const clean = p.replace(/^\/Users\/[^/]+/, "~");
  if (clean.length <= maxLen) return clean;
  const parts = clean.split("/");
  if (parts.length <= 2) return `…${clean.slice(-(maxLen - 1))}`;
  return `…/${parts.slice(-2).join("/")}`;
}

function formatTargets(args: string[], max = 2): string {
  const positional = args.filter((a) => !a.startsWith("-") && a !== "--" && !a.startsWith(">") && !a.startsWith("<"));
  if (positional.length === 0) return "";
  const shown = positional.slice(0, max).map((p) => `«${shortenPath(p)}»`);
  if (positional.length > max) {
    shown.push(`и ещё ${positional.length - max}`);
  }
  return shown.join(", ");
}

interface SegmentInfo {
  desc: string;
  risk: RiskLevel;
  tags: string[];
  riskNote?: string;
}

function analyzeSegment(segment: string): SegmentInfo | null {
  const rawTokens = tokenizeSimple(segment);
  if (rawTokens.length === 0) return null;

  const { sudo, rest } = stripLeadingEnvAndWrappers(rawTokens);
  if (rest.length === 0) return null;

  const bin = rest[0]!.split("/").pop() ?? rest[0]!;
  const args = rest.slice(1);
  const full = segment;
  const tags: string[] = [];
  let risk: RiskLevel = "low";
  let riskNote: string | undefined;
  let desc = "";

  if (sudo) {
    risk = "high";
    tags.push("Права администратора");
    riskNote = "Выполняется с правами администратора (sudo) и может изменить системные файлы.";
  }

  // Output redirection checks (ignoring 2>/dev/null or >&2)
  const hasRealRedirect = /(?:^|\s)(?:1?>>?)\s*(?!\/dev\/null\b|&\d\b)\S+/.test(full);
  if (hasRealRedirect) {
    risk = maxRisk(risk, "medium");
    tags.push("Запись в файл");
  }

  switch (bin) {
    case "cd": {
      const target = formatTargets(args, 1);
      desc = target ? `переходит в папку ${target}` : "меняет рабочую директорию";
      break;
    }
    case "rm": {
      const recursive = args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === "--recursive");
      const force = args.some((a) => /^-[a-zA-Z]*f/.test(a) || a === "--force");
      const targets = formatTargets(args);
      desc = recursive
        ? `удаляет ${targets || "папки и файлы"} рекурсивно`
        : `удаляет ${targets || "файлы"}`;
      risk = maxRisk(risk, recursive || force ? "high" : "medium");
      tags.push("Удаление файлов");
      riskNote =
        riskNote ??
        (recursive
          ? "Безвозвратно удаляет указанные каталоги и всё их содержимое (минуя Корзину)."
          : "Безвозвратно удаляет указанные файлы (минуя Корзину).");
      break;
    }
    case "mv": {
      const targets = formatTargets(args);
      desc = `перемещает или переименовывает ${targets || "файлы"}`;
      risk = maxRisk(risk, "medium");
      tags.push("Изменение файлов");
      break;
    }
    case "cp": {
      const targets = formatTargets(args);
      desc = `копирует ${targets || "файлы"}`;
      risk = maxRisk(risk, "medium");
      tags.push("Запись файлов");
      break;
    }
    case "mkdir": {
      const targets = formatTargets(args);
      desc = `создаёт папку ${targets || ""}`.trim();
      risk = maxRisk(risk, "low");
      tags.push("Создание папки");
      break;
    }
    case "chmod":
    case "chown": {
      const targets = formatTargets(args.slice(1));
      desc =
        bin === "chmod"
          ? `меняет права доступа (${args[0] ?? ""}) для ${targets || "файлов"}`
          : `меняет владельца для ${targets || "файлов"}`;
      risk = maxRisk(risk, args.includes("777") ? "high" : "medium");
      tags.push("Права доступа");
      if (args.includes("777")) {
        riskNote = riskNote ?? "Устанавливает полные права доступа 777 для всех пользователей.";
      }
      break;
    }
    case "ln": {
      desc = `создаёт ссылку на файл (${formatTargets(args) || "симлинк"})`;
      risk = maxRisk(risk, "medium");
      tags.push("Изменение файлов");
      break;
    }
    case "git": {
      const sub = args.find((a) => !a.startsWith("-")) ?? "";
      const subArgs = args.slice(args.indexOf(sub) + 1);
      if (["status", "diff", "log", "show", "branch", "rev-parse", "remote"].includes(sub) && !subArgs.some((a) => a === "-D" || a === "-d" || a === "--delete")) {
        desc = `проверяет состояние репозитория (git ${sub})`;
        tags.push("Чтение git");
      } else if (sub === "push") {
        const forced = subArgs.some((a) => a === "-f" || a === "--force" || a === "--force-with-lease");
        desc = forced
          ? "принудительно отправляет изменения в удалённый репозиторий (git push --force)"
          : "отправляет коммиты в удалённый репозиторий (git push)";
        risk = maxRisk(risk, forced ? "high" : "medium");
        tags.push("Git push");
        riskNote =
          riskNote ??
          (forced
            ? "Перезаписывает историю в удалённой ветке — чужие коммиты могут быть потеряны."
            : "Публикует локальные коммиты в удалённый репозиторий.");
      } else if (sub === "reset") {
        const hard = subArgs.includes("--hard");
        desc = hard
          ? "жёстко откатывает изменения репозитория (git reset --hard)"
          : "сбрасывает индекс или указатель ветки (git reset)";
        risk = maxRisk(risk, hard ? "high" : "medium");
        tags.push("Изменение git");
        if (hard) {
          riskNote = riskNote ?? "Незакоммиченные правки в рабочей папке будут безвозвратно потеряны.";
        }
      } else if (sub === "clean") {
        desc = "удаляет неотслеживаемые файлы в репозитории (git clean)";
        risk = maxRisk(risk, "high");
        tags.push("Удаление файлов");
        riskNote = riskNote ?? "Удаляет неотслеживаемые файлы из рабочей директории.";
      } else if (sub === "rebase" || sub === "cherry-pick" || sub === "merge") {
        desc = `объединяет или переносит коммиты (git ${sub})`;
        risk = maxRisk(risk, "medium");
        tags.push("Изменение git");
      } else if (sub === "commit" || sub === "add") {
        desc = sub === "add" ? "индексирует файлы для коммита (git add)" : "создаёт git-коммит";
        risk = maxRisk(risk, "medium");
        tags.push("Git");
      } else if (sub === "branch" && subArgs.some((a) => a === "-D" || a === "-d")) {
        desc = `удаляет ветку git (${formatTargets(subArgs, 1)})`;
        risk = maxRisk(risk, "medium");
        tags.push("Изменение git");
      } else if (sub === "checkout" || sub === "switch" || sub === "restore") {
        desc = `переключает ветку или восстанавливает файлы (git ${sub})`;
        risk = maxRisk(risk, "medium");
        tags.push("Изменение git");
      } else if (sub === "pull" || sub === "fetch" || sub === "clone") {
        desc = `загружает данные из удалённого git-репозитория (git ${sub})`;
        risk = maxRisk(risk, "medium");
        tags.push("Сеть / Git");
      } else {
        desc = `выполняет git ${sub || "команду"}`;
        risk = maxRisk(risk, "medium");
        tags.push("Git");
      }
      break;
    }
    case "bb": {
      const sub = args.slice(0, 2).join(" ");
      if (args[0] === "plugin") {
        const act = args[1] ?? "";
        const target = args[2] ?? "";
        if (act === "build") {
          desc = "собирает бандл плагина BB";
          risk = maxRisk(risk, "low");
        } else if (act === "reload") {
          desc = `перезагружает плагин BB ${target ? `«${target}»` : ""}`.trim();
          risk = maxRisk(risk, "medium");
        } else if (act === "install") {
          desc = `устанавливает плагин BB ${target ? `(${shortenPath(target)})` : ""}`.trim();
          risk = maxRisk(risk, "medium");
        } else if (act === "remove" || act === "disable") {
          desc = `${act === "remove" ? "удаляет" : "отключает"} плагин BB ${target ? `«${target}»` : ""}`.trim();
          risk = maxRisk(risk, "medium");
        } else if (act === "config") {
          desc = `читает или меняет настройку плагина BB ${target ? `«${target}»` : ""}`.trim();
          risk = maxRisk(risk, args.includes("set") ? "medium" : "low");
        } else {
          desc = `управляет плагинами BB (bb ${sub})`;
          risk = maxRisk(risk, "low");
        }
        tags.push("BB CLI");
      } else if (args[0] === "my-bb") {
        desc = `обновляет журнал или настройки My BB (bb ${sub})`;
        risk = maxRisk(risk, args[1] === "list" || args[1] === "interface" ? "low" : "medium");
        tags.push("My BB");
      } else if (args[0] === "browser-automation") {
        desc = `управляет браузерной сессией BB (bb ${sub})`;
        risk = maxRisk(risk, "low");
        tags.push("Браузер BB");
      } else if (args[0] === "settings") {
        desc = `читает или изменяет настройки BB (bb ${sub})`;
        risk = maxRisk(risk, args.includes("set") ? "medium" : "low");
        tags.push("Настройки BB");
      } else {
        desc = `выполняет команду BB CLI (bb ${sub || ""})`.trim();
        risk = maxRisk(risk, "low");
        tags.push("BB CLI");
      }
      break;
    }
    case "npm":
    case "pnpm":
    case "yarn":
    case "bun": {
      const sub = args[0] ?? "";
      if (["install", "i", "add", "update", "up", "uninstall", "remove"].includes(sub)) {
        desc = `устанавливает или обновляет зависимости через ${bin} ${sub}`;
        risk = maxRisk(risk, "medium");
        tags.push("Пакеты / Сеть");
        riskNote = riskNote ?? "Может скачивать пакеты из сети и запускать postinstall-скрипты.";
      } else if (sub === "run" || sub === "test" || sub === "build") {
        const script = sub === "run" ? args[1] ?? "" : sub;
        desc = `запускает скрипт проекта «${bin} ${sub}${script && sub === "run" ? ` ${script}` : ""}»`;
        risk = maxRisk(risk, "low");
        tags.push("Сборка / Тесты");
      } else {
        desc = `выполняет ${bin} ${sub}`.trim();
        risk = maxRisk(risk, "medium");
        tags.push("Пакетный менеджер");
      }
      break;
    }
    case "npx":
    case "bunx": {
      const pkg = args.find((a) => !a.startsWith("-")) ?? "пакет";
      desc = `запускает утилиту ${pkg} через ${bin}`;
      risk = maxRisk(risk, "medium");
      tags.push("Запуск утилиты");
      break;
    }
    case "brew":
    case "pip":
    case "pip3":
    case "uv":
    case "cargo": {
      const sub = args[0] ?? "";
      desc = `выполняет ${bin} ${sub} (${formatTargets(args.slice(1)) || "управление пакетами/сборкой"})`;
      risk = maxRisk(risk, ["install", "uninstall", "upgrade", "remove"].includes(sub) ? "medium" : "low");
      tags.push("Пакеты / Сборка");
      break;
    }
    case "curl":
    case "wget": {
      const url = args.find((a) => /^https?:\/\//i.test(a)) ?? "";
      const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(url);
      const isMutating = args.some((a) => /^(POST|PUT|PATCH|DELETE)$/i.test(a)) || args.includes("-d") || args.includes("--data") || args.includes("--data-raw");
      desc = isLocal
        ? `отправляет локальный HTTP-запрос к ${shortenPath(url, 38)}`
        : `выполняет сетевой запрос (${bin})${url ? ` к ${shortenPath(url, 38)}` : ""}`;
      risk = maxRisk(risk, isLocal && !isMutating ? "low" : "medium");
      tags.push(isLocal ? "Локальный API" : "Сетевой запрос");
      if (!isLocal && isMutating) {
        riskNote = riskNote ?? "Отправляет данные на внешний сервер.";
      }
      break;
    }
    case "ssh":
    case "scp":
    case "rsync": {
      desc = `подключается или передаёт файлы на удалённую машину (${bin})`;
      risk = maxRisk(risk, "medium");
      tags.push("Удалённый доступ");
      riskNote = riskNote ?? "Выполняет операции по сети на другом хосте.";
      break;
    }
    case "kill":
    case "pkill":
    case "killall": {
      desc = `останавливает процессы (${bin} ${args.join(" ").slice(0, 30)})`;
      risk = maxRisk(risk, args.includes("-9") ? "high" : "medium");
      tags.push("Процессы");
      riskNote = riskNote ?? "Принудительно завершает работающие процессы.";
      break;
    }
    case "launchctl":
    case "systemctl": {
      desc = `управляет системными службами (${bin} ${args[0] ?? ""})`;
      risk = maxRisk(risk, "high");
      tags.push("Системные службы");
      riskNote = riskNote ?? "Меняет состояние фоновых служб операционной системы.";
      break;
    }
    case "docker":
    case "kubectl": {
      desc = `управляет контейнерами/кластером (${bin} ${args.slice(0, 2).join(" ")})`;
      risk = maxRisk(risk, /delete|rm|prune|apply|exec/i.test(args.join(" ")) ? "high" : "medium");
      tags.push(bin === "docker" ? "Docker" : "Kubernetes");
      break;
    }
    case "psql":
    case "mysql":
    case "sqlite3": {
      const destructive = /\b(DROP|DELETE|TRUNCATE|ALTER|UPDATE)\b/i.test(full);
      desc = destructive
        ? `выполняет изменяющий SQL-запрос через ${bin}`
        : `обращается к базе данных через ${bin}`;
      risk = maxRisk(risk, destructive ? "high" : "medium");
      tags.push("База данных");
      if (destructive) {
        riskNote = riskNote ?? "Запрос может изменить или удалить данные в базе.";
      }
      break;
    }
    case "python":
    case "python3":
    case "node":
    case "tsx":
    case "ts-node": {
      const inline = args.includes("-c") || args.includes("-e");
      const target = inline ? "встроенный скрипт" : formatTargets(args, 1) || "скрипт";
      desc = `запускает ${target} через ${bin}`;
      const looksWrite = /\b(writeFile|unlink|rmdir|rmSync|rmtree|remove|shutil\.|os\.remove|open\([^)]*['"][wa])/i.test(full);
      const looksNet = /\b(urllib|requests\.|fetch\(|http\.request|socket\.)/i.test(full);
      risk = maxRisk(risk, looksWrite ? "medium" : looksNet ? "low" : "low");
      tags.push(looksWrite ? "Скрипт (запись)" : "Скрипт");
      break;
    }
    case "tsc":
    case "vitest":
    case "jest":
    case "pytest":
    case "eslint":
    case "oxlint": {
      desc = `запускает проверку кода или тесты (${bin})`;
      risk = maxRisk(risk, "low");
      tags.push("Проверка / Тесты");
      break;
    }
    case "sed": {
      const inPlace = args.some((a) => a === "-i" || a.startsWith("-i"));
      desc = inPlace
        ? `редактирует файлы на месте через sed (${formatTargets(args)})`
        : "фильтрует текстовый вывод через sed";
      risk = maxRisk(risk, inPlace ? "medium" : "low");
      if (inPlace) tags.push("Изменение файлов");
      break;
    }
    case "tee": {
      desc = `записывает вывод в файл ${formatTargets(args)}`;
      risk = maxRisk(risk, "medium");
      tags.push("Запись в файл");
      break;
    }
    case "tar":
    case "unzip":
    case "zip": {
      desc = `архивирует или распаковывает файлы (${bin})`;
      risk = maxRisk(risk, "medium");
      tags.push("Архив");
      break;
    }
    case "ls":
    case "cat":
    case "head":
    case "tail":
    case "find":
    case "grep":
    case "rg":
    case "wc":
    case "which":
    case "pwd":
    case "echo":
    case "printf":
    case "stat":
    case "file":
    case "ps":
    case "lsof":
    case "du":
    case "df":
    case "sort":
    case "uniq":
    case "awk":
    case "cut":
    case "tr":
    case "jq": {
      const targets = formatTargets(args, 1);
      desc = targets
        ? `читает или фильтрует данные (${bin} ${targets})`
        : `читает или фильтрует данные (${bin})`;
      risk = maxRisk(risk, "low");
      tags.push("Чтение");
      break;
    }
    default: {
      const sub = args[0] && !args[0].startsWith("-") ? ` ${args[0]}` : "";
      desc = `запускает «${bin}${sub}»`;
      risk = maxRisk(risk, "medium");
      tags.push("Команда");
      break;
    }
  }

  return { desc, risk, tags, riskNote };
}

function derivePurposeFromContext(
  snapshot: ApprovalSnapshot,
  ctx: ThreadContextSnapshot | null,
): string | null {
  if (snapshot.reason && snapshot.reason.trim().length > 0) {
    const clean = snapshot.reason.trim();
    if (
      !/^Do you want to /i.test(clean) &&
      clean !== snapshot.command &&
      clean.length <= 220
    ) {
      return clean;
    }
  }

  if (ctx?.lastAgentThought) {
    const firstSentence = ctx.lastAgentThought
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?])\s+/)[0];
    if (firstSentence && firstSentence.length >= 12 && firstSentence.length <= 220) {
      return firstSentence;
    }
  }

  if (ctx?.lastUserPrompt) {
    const trimmed = ctx.lastUserPrompt.replace(/\s+/g, " ").trim();
    if (trimmed.length > 0) {
      const clipped = trimmed.length > 140 ? `${trimmed.slice(0, 137)}…` : trimmed;
      return `В рамках задачи: «${clipped}»`;
    }
  }

  if (ctx?.threadTitle) {
    return `В рамках сессии «${ctx.threadTitle}»`;
  }

  return null;
}

export function analyzeLocally(
  snapshot: ApprovalSnapshot,
  ctx: ThreadContextSnapshot | null,
): LocalAnalysis {
  const purpose = derivePurposeFromContext(snapshot, ctx);

  if (snapshot.kind === "command") {
    const raw = snapshot.command ?? "";
    const unwrapped = unwrapShellCommand(raw);
    const segments = splitShellSegments(unwrapped);

    // Special dangerous pattern: curl/wget piped straight into sh/bash/zsh
    const pipeToShell = /\b(curl|wget)\b[^|]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh)\b/.test(unwrapped);
    // Writing to sensitive system paths
    const touchesSystem = /(?:^|\s)\/(?:etc|System|usr\/bin|Library\/LaunchDaemons)\b|(?:\s|~\/)\.ssh\b/.test(unwrapped);

    const parsed: SegmentInfo[] = [];
    for (const seg of segments) {
      const info = analyzeSegment(seg);
      if (info) parsed.push(info);
    }

    let risk: RiskLevel = "low";
    const tagSet = new Set<string>();
    let riskNote: string | null = null;

    for (const item of parsed) {
      risk = maxRisk(risk, item.risk);
      for (const t of item.tags) tagSet.add(t);
      if (!riskNote && item.riskNote) riskNote = item.riskNote;
    }

    if (pipeToShell) {
      risk = "high";
      tagSet.add("Скрипт из интернета");
      riskNote = "Скачивает скрипт из сети и сразу исполняет его в shell без предварительной проверки.";
    } else if (touchesSystem) {
      risk = "high";
      tagSet.add("Системные пути");
      riskNote = riskNote ?? "Команда обращается к системным или чувствительным путям (~/.ssh, /etc и т.п.).";
    }

    if (snapshot.sessionGrantSummary) {
      risk = maxRisk(risk, "medium");
      tagSet.add("Доступ на сессию");
    }

    // Build concise summary (at most 3 meaningful steps; skip pure `cd` if followed by actions)
    const meaningful = parsed.filter((p, idx) => !(idx === 0 && parsed.length > 1 && p.desc.startsWith("переходит в папку")));
    const steps = (meaningful.length > 0 ? meaningful : parsed).slice(0, 3).map((p) => p.desc);
    const extraCount = Math.max(0, (meaningful.length > 0 ? meaningful : parsed).length - 3);

    let summary: string;
    if (steps.length === 0) {
      summary = "Выполняет shell-команду в терминале.";
    } else if (steps.length === 1) {
      summary = `${steps[0]!.charAt(0).toUpperCase()}${steps[0]!.slice(1)}.`;
    } else {
      const joined = steps.join(", затем ");
      summary = `${joined.charAt(0).toUpperCase()}${joined.slice(1)}${extraCount > 0 ? ` (и ещё ${extraCount} шаг.)` : ""}.`;
    }

    if (tagSet.size > 1 && tagSet.has("Чтение")) {
      tagSet.delete("Чтение");
    }

    return {
      summary,
      purpose,
      risk,
      riskNote,
      tags: [...tagSet].slice(0, 3),
    };
  }

  if (snapshot.kind === "file_change") {
    const scope = snapshot.writeScope ? ` в области «${shortenPath(snapshot.writeScope)}»` : "";
    return {
      summary: `Запрашивает разрешение на изменение файлов${scope}.`,
      purpose,
      risk: "medium",
      riskNote: snapshot.sessionGrantSummary
        ? `При выборе «Allow for session» откроет доступ на всю сессию (${snapshot.sessionGrantSummary}).`
        : "Изменит файлы на диске.",
      tags: ["Запись файлов"],
    };
  }

  if (snapshot.kind === "permission_grant") {
    const parts: string[] = [];
    if (snapshot.writePaths.length > 0) {
      parts.push(`запись в ${snapshot.writePaths.slice(0, 2).map((p) => `«${shortenPath(p)}»`).join(", ")}`);
    }
    if (snapshot.readPaths.length > 0) {
      parts.push(`чтение ${snapshot.readPaths.slice(0, 2).map((p) => `«${shortenPath(p)}»`).join(", ")}`);
    }
    if (snapshot.networkEnabled) {
      parts.push("доступ к сети");
    }
    const toolLabel = snapshot.toolName ? `инструменту «${snapshot.toolName}»` : "агенту";
    const summary =
      parts.length > 0
        ? `Запрашивает для ${toolLabel}: ${parts.join(", ")}.`
        : `Запрашивает расширенные права для ${toolLabel}.`;
    const risk: RiskLevel =
      snapshot.writePaths.length > 0 || snapshot.networkEnabled ? "medium" : "low";
    return {
      summary,
      purpose,
      risk,
      riskNote: snapshot.writePaths.length > 0
        ? "Разрешит изменение файлов в указанных директориях."
        : snapshot.networkEnabled
          ? "Разрешит сетевые запросы за пределы песочницы."
          : null,
      tags: [
        ...(snapshot.writePaths.length > 0 ? ["Запись файлов"] : []),
        ...(snapshot.networkEnabled ? ["Сеть"] : []),
        ...(snapshot.readPaths.length > 0 && snapshot.writePaths.length === 0 ? ["Чтение файлов"] : []),
      ].slice(0, 3),
    };
  }

  // tool_use
  const toolLabel = snapshot.title || snapshot.toolName || "внешний инструмент";
  return {
    summary: `Вызывает инструмент «${toolLabel}»${snapshot.detail ? ` — ${snapshot.detail.replace(/\s+/g, " ").trim().slice(0, 140)}` : ""}.`,
    purpose,
    risk: "medium",
    riskNote: "Действие выполняется через инструмент агента и может повлиять на файлы или внешние сервисы.",
    tags: ["Инструмент"],
  };
}
