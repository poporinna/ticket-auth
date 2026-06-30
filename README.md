# Turnstile

An on-chain ticket-authenticity gate on [GenLayer](https://genlayer.com): a panel of validators cross-references a presented ticket stub against the box-office registry, scores a structured anomaly vector, and rules the stub VALID, CHECK, or FRAUDULENT before the gate is settled.

## How it works

1. Lodge a stub: submit the event, venue, the text printed on the presented stub, and the matching box-office registry line. The caller becomes the holder.
2. Cross-reference: a multi-validator LLM jury reads the stub against the registry and returns a six-category anomaly vector (clone, absent, seat, event, void, tier) under consensus.
3. Adjudicate: the vector's severity total is frozen into a verdict — VALID, CHECK, or FRAUDULENT.
4. Settle the gate: VALID admits the holder, FRAUDULENT cancels the ticket, CHECK is held for manual review.

## Architecture

```
backend/ticket-auth.py   GenLayer Intelligent Contract (Python, runs on the GenVM)
frontend/                React + Vite + TypeScript dashboard (genlayer-js)
```

The verdict is derived from a structured anomaly vector rather than a single score, so validators must agree on both the severity tier and which fraud categories fired, and the full breakdown stays on-chain for audit.

## Live deployment

- **Network**: GenLayer Asimov Testnet (chain id 4221)
- **Contract**: `0xEabBffa52134338800BcCE3537e9C431562e77c6`
- **App**: https://poporinna.github.io/ticket-auth/

## Run locally

```bash
cd frontend
npm install
npm run dev
npm run build
```

The committed `.env` holds the public Asimov config; no secrets are required. Copy `.env.example` to `.env.local` only to override.

## Environment variables

| Name | Required | Description |
|------|----------|-------------|
| `VITE_CONTRACT_ADDRESS` | yes | Deployed Turnstile contract on Asimov |
| `VITE_CHAIN_ID` | yes | GenLayer chain id (4221) |
| `VITE_RPC_URL` | yes | Asimov JSON-RPC endpoint |

## Deploy the contract

```bash
npx genlayer deploy --contract backend/ticket-auth.py
```

## Contract methods (`Turnstile`)

| Method | Type | Description |
|--------|------|-------------|
| `lodge_stub` | write | Lodge a presented stub plus the registry extract; caller becomes the holder. |
| `cross_reference` | write | Run the multi-validator LLM jury and record the anomaly vector and verdict. |
| `adjudicate` | write | Freeze the cross-referenced vector into a final verdict and tally it. |
| `settle_gate` | write | Apply the verdict at the gate: admit, cancel, or hold for review. |
| `get_matter` | view | Return the full matter record. |
| `get_status` | view | Human-readable lifecycle status of a matter. |
| `get_verdict` | view | The current verdict string for a matter. |
| `get_breakdown` | view | Pipe-delimited per-category anomaly breakdown. |
| `describe_signal` | view | Human label for a signal key. |
| `get_stats` | view | Aggregate counters: lodged, crossed, adjudicated, fraudulent, review. |

## License

MIT
