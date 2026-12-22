# Doggy Diamondz rebalance workflow (Chainlink CRE)

The Chainlink Runtime Environment (CRE) workflow that rebalances two Doggy Diamondz baskets on Arbitrum
(`shadow-rebalance-g2`) and one on Base (`shadow-rebalance-base`). On a schedule it reads each basket on chain,
works out its target mix, and writes a signed report to the basket's rebalance receiver, which checks it against
the policy the basket's Safe has set before any auction opens.

TypeScript, built with the CRE TypeScript SDK (`@chainlink/cre-sdk` 1.23.0).

## Deployed workflows

| Workflow | Chain | Workflow ID | Receiver |
|---|---|---|---|
| `shadow-rebalance-g2` | Arbitrum One | `008010c04a469469a9ac72e54d62b918ee0a25598683bd01d57fa3c5893c58b0` | `0x0a190a2A874A72011844BcFce4F6492204343209` |
| `shadow-rebalance-base` | Base | `00a3ec850050b1a233b81f000ae82bfc92bdc237edccf66317e73f2cefc30b6f` | `0x09d21F24Ba61328696E6071BcFEc4CE6847F38B6` |

Workflow owner: `0xC5D133296E17BA25DF0409a6C31607bf3B78e3e3`.

## Verify a workflow ID

The build is reproducible: `make build` compiles `rebalance-agent/main.ts` to WASM inside a Docker image pinned
by digest (`oven/bun` 1.3.5), from the committed `bun.lock`. You need the CRE CLI, Docker and `make`; no login.

```sh
cre workflow hash rebalance-agent --public_key 0xC5D133296E17BA25DF0409a6C31607bf3B78e3e3 --target production-g2
cre workflow hash rebalance-agent --public_key 0xC5D133296E17BA25DF0409a6C31607bf3B78e3e3 --target production-base
```

The `Workflow hash` printed for each target matches the workflow ID above, and the ID each receiver expects on
chain (`expectedWorkflowId()`).

## Layout

- `rebalance-agent/main.ts`: the workflow (cron trigger, chain reads, report).
- `plan.ts`, `policy.ts`, `ratchet.ts`, `report.ts`: auction planning, policy checks, the ratchet floor rule and
  report encoding, each with its tests (`bun test`).
- `config.production-*.json`: the deployed configuration; its contents are part of the workflow ID.
- `Dockerfile`, `Dockerfile.lock`, `Makefile`: the reproducible build, from Chainlink's `verifiable-build` template.
- `secrets.yaml`: secret names only. The one secret, an Anthropic API key for the model strategy, is held by CRE.

## License

MIT
