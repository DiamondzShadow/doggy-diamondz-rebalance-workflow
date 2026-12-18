# Doggy Diamondz rebalance workflow (Chainlink CRE)

The Chainlink Runtime Environment (CRE) workflow that rebalances two Doggy Diamondz baskets on Arbitrum
(`shadow-rebalance-g2`) and one on Base (`shadow-rebalance-base`). On a schedule it reads each basket on chain,
works out its target mix, and writes a signed report to the basket's rebalance receiver, which checks it against
the policy the basket's Safe has set before any auction opens.

TypeScript, built with the CRE TypeScript SDK (`@chainlink/cre-sdk` 1.23.0).

## Deployed workflows

| Workflow | Chain | Workflow ID | Receiver |
|---|---|---|---|
| `shadow-rebalance-g2` | Arbitrum One | `008173ac4e324747c2d4c9d3dab4f4604ff0451b69d7f0b6a7d083aece951b3a` | `0x0a190a2A874A72011844BcFce4F6492204343209` |
| `shadow-rebalance-base` | Base | `00e54c50d20596dd2d95a1e6b51e99bf9153ce4b0500ad40ae312a40cb2811ef` | `0x09d21F24Ba61328696E6071BcFEc4CE6847F38B6` |

Workflow owner: `0x99c516870b1532d6A0d8a078653755d5C6e48362`.

## Verify a workflow ID

The build is reproducible: `make build` compiles `rebalance-agent/main.ts` to WASM inside a Docker image pinned
by digest (`oven/bun` 1.3.5), from the committed `bun.lock`. You need the CRE CLI, Docker and `make`; no login.

```sh
cre workflow hash rebalance-agent --public_key 0x99c516870b1532d6A0d8a078653755d5C6e48362 --target production-g2
cre workflow hash rebalance-agent --public_key 0x99c516870b1532d6A0d8a078653755d5C6e48362 --target production-base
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
