# worker/ - agendador do check

Worker Cloudflare que dispara `check.yml` a cada 5 minutos via
`workflow_dispatch`.

## Por que existe

O `schedule` do GitHub e "melhor esforco": em 29-30/11/2026 o cron
`*/5 * * * *` gerou **26 runs em 24h**, nao 288. No Corinthians x Gremio o
gate abriu 23:45 UTC e o proximo run so apareceu 00:26 UTC - 41 minutos de
atraso. `workflow_dispatch` nao sofre esse throttle.

O cron do GitHub **continua ativo**. Se este Worker falhar, o bot volta ao
comportamento antigo (mais lento), nao para.

## Deploy

```powershell
cd "D:\VS Code Projects\football-bot\worker"
npx --yes wrangler deploy
npx --yes wrangler secret put GITHUB_PAT   # fine-grained, so football-bot,
                                           # permissao Actions: Read and write
npx --yes wrangler secret put TICK_KEY     # chave do /tick e do /health completo
```

`TICK_KEY` pode ser qualquer string longa (ex.: saida de `openssl rand -hex 24`).
Sem ela, `/tick` fica desligado e `/health` devolve so a config.

## Verificar

```powershell
# config apenas (publico, nao gasta o token)
curl.exe https://football-bot-cron.joelfetzner.workers.dev/health

# config + ultimo run
curl.exe "https://football-bot-cron.joelfetzner.workers.dev/health?key=SUA_CHAVE"

# dispara na hora (nao espera o cron)
curl.exe "https://football-bot-cron.joelfetzner.workers.dev/tick?key=SUA_CHAVE"
```

Depois, no repo:

```powershell
gh run list --workflow=check.yml --limit 5
```

O esperado e um run a cada ~5 minutos, com `event=workflow_dispatch`.

## Logs

```powershell
npx --yes wrangler tail
```

Cada tick imprime `dispatch ok` ou o motivo do skip (`run em curso`,
`ultimo run ha Ns`).

## Desligar

```powershell
npx --yes wrangler delete
```

O cron do GitHub assume de imediato, sem mudanca de codigo.

## Custo

Cloudflare free: 100.000 invocacoes/dia. O cron usa 288.
