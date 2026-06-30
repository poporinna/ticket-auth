import { createClient, createAccount } from "genlayer-js";
import { testnetAsimov } from "genlayer-js/chains";
import { TransactionStatus } from "genlayer-js/types";
import { CONTRACT_ADDRESS, GENLAYER_NETWORK } from "./chain";

type Hex = `0x${string}`;
const TIMEOUT_MS = 240_000;

export type Verdict = "VALID" | "CHECK" | "FRAUDULENT" | "";

// Mirrors the on-chain AnomalyVector (per-category counts + capped total).
export interface AnomalyBreakdown {
  clone: number;
  absent: number;
  seat: number;
  event: number;
  void: number;
  tier: number;
  total: number;
}

export interface MatterView {
  holder: string;
  event: string;
  venue: string;
  stubText: string;
  registryText: string;
  seq: number;
  status: number;
  verdict: Verdict;
  anomalies: AnomalyBreakdown;
  rationale: string;
  admitted: boolean;
  cancelled: boolean;
}
export interface MatterRow extends MatterView { id: number; }

export interface Stats {
  next: number;
  crossed: number;
  adjudicated: number;
  fraudulent: number;
  review: number;
}

function readClient() { return createClient({ chain: testnetAsimov, account: createAccount() }); }
function writeClient(account: Hex) { return createClient({ chain: testnetAsimov, account }); }

// Make sure the wallet is pointed at the right GenLayer network before signing.
async function ensureConnected(client: any) {
  try { if (typeof client.connect === "function") await client.connect(GENLAYER_NETWORK); } catch { /* already connected / not required */ }
}

async function waitAccepted(client: any, hash: Hex) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Transaction timed out")), TIMEOUT_MS); });
  try {
    await Promise.race([
      client.waitForTransactionReceipt({ hash: hash as never, status: TransactionStatus.ACCEPTED, interval: 5000, retries: 64 }),
      timeout,
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

function pick(obj: any, key: string, idx: number): any {
  if (obj == null) return undefined;
  if (Array.isArray(obj)) return obj[idx];
  if (typeof obj === "object" && key in obj) return obj[key];
  return undefined;
}

async function write(account: Hex, functionName: string, args: any[], value = 0n): Promise<void> {
  const wc = writeClient(account);
  await ensureConnected(wc);
  const h = (await wc.writeContract({ address: CONTRACT_ADDRESS as Hex, functionName, args, value })) as Hex;
  await waitAccepted(wc, h);
}

// ---- Lifecycle: lodge_stub -> cross_reference -> adjudicate -> settle_gate ----

export async function lodgeStub(account: Hex, event: string, venue: string, stubText: string, registryText: string): Promise<number> {
  await write(account, "lodge_stub", [event.trim(), venue.trim(), stubText.trim(), registryText.trim()]);
  const s = await getStats();
  return s.next - 1;
}
export async function crossReference(account: Hex, mid: number): Promise<void> { await write(account, "cross_reference", [mid]); }
export async function adjudicate(account: Hex, mid: number): Promise<void> { await write(account, "adjudicate", [mid]); }
export async function settleGate(account: Hex, mid: number): Promise<void> { await write(account, "settle_gate", [mid]); }

// ---- Views ----

function decodeAnomalies(a: any): AnomalyBreakdown {
  return {
    clone: Number(pick(a, "clone", 0) ?? 0),
    absent: Number(pick(a, "absent", 1) ?? 0),
    seat: Number(pick(a, "seat", 2) ?? 0),
    event: Number(pick(a, "event", 3) ?? 0),
    void: Number(pick(a, "void", 4) ?? 0),
    tier: Number(pick(a, "tier", 5) ?? 0),
    total: Number(pick(a, "total", 6) ?? 0),
  };
}

export async function getMatter(mid: number): Promise<MatterView> {
  const r: any = await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_matter", args: [mid] });
  return {
    holder: String(pick(r, "holder", 0) ?? ""),
    event: String(pick(r, "event", 1) ?? ""),
    venue: String(pick(r, "venue", 2) ?? ""),
    stubText: String(pick(r, "stub_text", 3) ?? ""),
    registryText: String(pick(r, "registry_text", 4) ?? ""),
    seq: Number(pick(r, "seq", 5) ?? 0),
    status: Number(pick(r, "status", 6) ?? 0),
    verdict: String(pick(r, "verdict", 7) ?? "") as Verdict,
    anomalies: decodeAnomalies(pick(r, "anomalies", 8)),
    rationale: String(pick(r, "rationale", 9) ?? ""),
    admitted: Boolean(pick(r, "admitted", 10) ?? false),
    cancelled: Boolean(pick(r, "cancelled", 11) ?? false),
  };
}

export async function getStatus(mid: number): Promise<string> {
  return String(await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_status", args: [mid] }) ?? "");
}
export async function getVerdict(mid: number): Promise<string> {
  return String(await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_verdict", args: [mid] }) ?? "");
}
// "clone=0|absent=0|seat=0|event=0|void=0|tier=0|total=0"
export async function getBreakdown(mid: number): Promise<AnomalyBreakdown> {
  const raw = String(await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_breakdown", args: [mid] }) ?? "");
  const out: any = { clone: 0, absent: 0, seat: 0, event: 0, void: 0, tier: 0, total: 0 };
  raw.split("|").forEach((kv) => { const [k, v] = kv.split("="); if (k in out) out[k] = Number(v) || 0; });
  return out as AnomalyBreakdown;
}
export async function describeSignal(key: string): Promise<string> {
  return String(await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "describe_signal", args: [key] }) ?? "");
}

// get_stats -> "next||crossed||adjudicated||fraudulent||review"
export async function getStats(): Promise<Stats> {
  const r: any = await readClient().readContract({ address: CONTRACT_ADDRESS as Hex, functionName: "get_stats", args: [] });
  const p = String(r).split("||").map((x) => Number(x) || 0);
  return { next: p[0] || 0, crossed: p[1] || 0, adjudicated: p[2] || 0, fraudulent: p[3] || 0, review: p[4] || 0 };
}

export async function listAll(maxRows = 80): Promise<MatterRow[]> {
  const { next } = await getStats();
  if (next === 0) return [];
  const ids: number[] = [];
  for (let i = next - 1; i >= 0 && i >= next - maxRows; i--) ids.push(i);
  const rows = await Promise.all(ids.map(async (id) => { try { const m = await getMatter(id); return { id, ...m }; } catch { return null; } }));
  return rows.filter((r): r is MatterRow => r !== null);
}
