/**
 * football-bot-cron
 *
 * Dispara o workflow `check.yml` do GitHub a cada 5 minutos.
 *
 * Motivo: o agendador do GitHub trata `schedule` como "melhor esforco" e, na
 * pratica, entregou ~26 dos 288 eventos diarios (medido em 29-30/11/2026).
 * No Corinthians x Gremio isso custou 41 minutos entre o gate abrir e o run
 * existir. Este Worker chama `workflow_dispatch`, que nao sofre throttle.
 *
 * O cron do proprio GitHub continua ativo: se este Worker falhar, o bot
 * apenas volta ao comportamento anterior (mais lento, nao parado).
 *
 * Endpoints:
 *   GET /health  -> config + ultimo run (diagnostico)
 *   GET /tick    -> dispara agora (teste manual)
 */

const API = "https://api.github.com";
const UA = "football-bot-cron";

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env, "cron"));
  },

  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname === "/health") {
      const body = await health(env);
      return json(body, body.ok ? 200 : 502);
    }

    if (pathname === "/tick") {
      const body = await tick(env, "http");
      return json(body, body.ok ? 200 : 502);
    }

    return text("football-bot-cron: GET /health ou GET /tick\n");
  },
};

function config(env) {
  return {
    repo: env.GITHUB_REPO || "joelfetzner/football-bot",
    workflow: env.WORKFLOW_FILE || "check.yml",
    ref: env.WORKFLOW_REF || "main",
    min_interval_s: Number(env.MIN_INTERVAL_SECONDS || 180),
  };
}

function headers(env) {
  return {
    Authorization: `Bearer ${env.GITHUB_PAT}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": UA,
    "Content-Type": "application/json",
  };
}

async function lastRun(env, cfg) {
  const url =
    `${API}/repos/${cfg.repo}/actions/workflows/${cfg.workflow}` +
    `/runs?per_page=1`;
  const res = await fetch(url, { headers: headers(env) });
  if (!res.ok) {
    throw new Error(`runs: HTTP ${res.status}`);
  }
  const data = await res.json();
  const run = data.workflow_runs && data.workflow_runs[0];
  if (!run) return null;
  return {
    id: run.id,
    status: run.status,
    conclusion: run.conclusion,
    event: run.event,
    created_at: run.created_at,
  };
}

async function tick(env, source) {
  const cfg = config(env);

  if (!env.GITHUB_PAT) {
    console.error("GITHUB_PAT ausente; nada a fazer");
    return { ok: false, error: "GITHUB_PAT ausente", source };
  }

  let last = null;
  try {
    last = await lastRun(env, cfg);
  } catch (err) {
    // Nao bloqueia: se a consulta falhar, o dispatch abaixo dirá o motivo real.
    console.error("consulta do ultimo run falhou:", String(err));
  }

  if (last) {
    if (last.status === "queued" || last.status === "in_progress") {
      return { ok: true, skipped: "run em curso", last_run: last.id, source };
    }
    const ageS = (Date.now() - Date.parse(last.created_at)) / 1000;
    if (ageS >= 0 && ageS < cfg.min_interval_s) {
      return {
        ok: true,
        skipped: `ultimo run ha ${Math.round(ageS)}s`,
        last_run: last.id,
        source,
      };
    }
  }

  const url =
    `${API}/repos/${cfg.repo}/actions/workflows/${cfg.workflow}/dispatches`;
  const res = await fetch(url, {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify({ ref: cfg.ref }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error("dispatch falhou:", res.status, body.slice(0, 300));
    return {
      ok: false,
      status: res.status,
      error: body.slice(0, 300),
      source,
    };
  }

  console.log(`dispatch ok (${source}) ${cfg.repo}/${cfg.workflow}@${cfg.ref}`);
  return { ok: true, dispatched: true, source, repo: cfg.repo };
}

async function health(env) {
  const cfg = config(env);
  if (!env.GITHUB_PAT) {
    return { ok: false, error: "GITHUB_PAT ausente", ...cfg };
  }
  try {
    const last = await lastRun(env, cfg);
    return { ok: true, ...cfg, last_run: last };
  } catch (err) {
    return { ok: false, error: String(err), ...cfg };
  }
}

function json(body, status) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function text(body, status = 200) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
