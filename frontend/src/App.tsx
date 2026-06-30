import { Suspense, lazy, useEffect, useState } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import {
  lodgeStub, crossReference, adjudicate, settleGate,
  getMatter, getStats, listAll,
  MatterView, MatterRow, Stats, AnomalyBreakdown,
} from "./contractService";
import { CONTRACT_ADDRESS } from "./chain";

const BreachScene = lazy(() => import("./BreachScene").then((m) => ({ default: m.BreachScene })));

type Hex = `0x${string}`;
const STATUS_LABEL = ["lodged", "cross-referenced", "adjudicated", "settled"];

function WalletControl() {
  return (
    <ConnectButton.Custom>
      {({ account, chain, openAccountModal, openChainModal, openConnectModal, mounted }) => {
        const connected = mounted && account && chain;
        if (!connected) return <button className="wbtn" onClick={openConnectModal} type="button">Connect Wallet</button>;
        if (chain?.unsupported) return <button className="wbtn wbtn-warn" onClick={openChainModal} type="button">Wrong network</button>;
        return <button className="wchip" onClick={openAccountModal} type="button"><span className="wdot" />{account.displayName}</button>;
      }}
    </ConnectButton.Custom>
  );
}

function readout(v: string): { tag: string; head: string; tone: string } {
  if (v === "VALID") return { tag: "Admitted", head: "The stub reconciles with the registry", tone: "cool" };
  if (v === "CHECK") return { tag: "Manual review", head: "Discrepancies need a human at the gate", tone: "warn" };
  if (v === "FRAUDULENT") return { tag: "Denied entry", head: "Reads as a forged or duplicated ticket", tone: "hot" };
  return { tag: "", head: "", tone: "" };
}

const ANOMS: { key: keyof AnomalyBreakdown; label: string }[] = [
  { key: "clone", label: "clone" }, { key: "absent", label: "absent" }, { key: "seat", label: "seat" },
  { key: "event", label: "event" }, { key: "void", label: "void" }, { key: "tier", label: "tier" },
];

export function App() {
  const { address, isConnected } = useAccount();
  const acct = address as Hex | undefined;
  const [event, setEvent] = useState("");
  const [venue, setVenue] = useState("");
  const [stubText, setStubText] = useState("");
  const [registryText, setRegistryText] = useState("");

  const [rows, setRows] = useState<MatterRow[]>([]);
  const [stats, setStats] = useState<Stats>({ next: 0, crossed: 0, adjudicated: 0, fraudulent: 0, review: 0 });
  const [selId, setSelId] = useState<number | null>(null);
  const [sel, setSel] = useState<MatterView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function refreshAll() {
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const [s, l] = await Promise.all([getStats(), listAll(80)]);
      setStats(s); setRows(l);
      if (selId != null) { try { setSel(await getMatter(selId)); } catch { /* keep */ } }
    } catch { /* offline */ }
  }
  useEffect(() => {
    refreshAll();
    const t = setInterval(refreshAll, 12000);
    const onVis = () => { if (!document.hidden) refreshAll(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  async function select(id: number) { setSelId(id); try { setSel(await getMatter(id)); } catch { setSel(null); } }
  async function act<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label); setError("");
    try { return await fn(); } catch (e: any) { setError((e?.message || String(e)).slice(0, 180)); return undefined; }
    finally { setBusy(null); refreshAll(); }
  }
  async function onLodge() {
    if (!acct) return;
    if (event.trim().length < 2 || venue.trim().length < 2) return setError("Event and venue are required.");
    if (stubText.trim().length < 10) return setError("Ticket stub text ≥ 10 chars.");
    if (registryText.trim().length < 10) return setError("Registry text ≥ 10 chars.");
    const id = await act("Lodging the stub", () => lodgeStub(acct, event, venue, stubText, registryText));
    if (id != null) { setStubText(""); setRegistryText(""); setSelId(id); }
  }
  async function onCross() { if (!acct || selId == null) return; await act("Cross-referencing the registry", () => crossReference(acct, selId)); }
  async function onAdjudicate() { if (!acct || selId == null) return; await act("Adjudicating the stub", () => adjudicate(acct, selId)); }
  async function onSettle() { if (!acct || selId == null) return; await act("Settling the gate", () => settleGate(acct, selId)); }

  const v = sel?.verdict || "";
  const r = readout(v);
  const an = sel?.anomalies;

  return (
    <div className="page">
      <header className="nav">
        <span className="brand"><span className="mark" aria-hidden><i /><i /><i /></span>Turnstile</span>
        <WalletControl />
      </header>

      <section className="hero">
        <Suspense fallback={null}><BreachScene /></Suspense>
        <div className="hero-copy">
          <span className="kicker">On-chain ticket adjudication</span>
          <h1>Lodge a ticket stub.<br />The gate decides whether it is real.</h1>
          <p>
            Lodge a ticket stub against the box-office registry. A panel of GenLayer validators
            cross-references it, scores anomalies — clones, absent records, seat and event
            mismatches, voids, tier breaks — and rules it VALID, CHECK, or FRAUDULENT before the gate
            is settled.
          </p>
        </div>
      </section>

      <main className="desk">
        <div className="desk-rail">
          <span className="rail-no">01</span>
          <p>Lodge the stub the holder presented, with the event and venue.</p>
          <span className="rail-no">02</span>
          <p>Paste the box-office registry line the gate cross-references it against.</p>
          <span className="rail-no">03</span>
          <p>The matter is adjudicated and the gate is settled — admitted or cancelled.</p>
          <span className="rail-no">--</span>
          <div>
            <div className="stat-line">
              <span>lodged <b>{stats.next}</b></span>
              <span>crossed <b>{stats.crossed}</b></span>
              <span>adjudicated <b>{stats.adjudicated}</b></span>
              <span>fraudulent <b>{stats.fraudulent}</b></span>
              <span>review <b>{stats.review}</b></span>
            </div>
            {rows.length > 0 && (
              <>
                <p className="sect-h">Lodged matters</p>
                <div className="matters">
                  {rows.map((m) => (
                    <button key={m.id} type="button" className={"matter " + (selId === m.id ? "on" : "")} onClick={() => select(m.id)}>
                      <span className="mno">#{m.id}</span>
                      <span className="mmain"><b>{m.event}</b><i>{m.venue} · {STATUS_LABEL[m.status]}</i></span>
                      <span className={"mv v-" + (m.verdict || "")}>{m.verdict || "—"}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="desk-form">
          <label className="lab" htmlFor="event">Event</label>
          <input id="event" value={event} onChange={(e) => setEvent(e.target.value)} placeholder="e.g. Aurora Live — Night 2" />

          <label className="lab" htmlFor="venue">Venue</label>
          <input id="venue" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. Meridian Arena, Sec 104 Row F Seat 12" />

          <label className="lab" htmlFor="stub">Ticket stub</label>
          <span className="aid">What is printed on the stub the holder presented at the gate.</span>
          <textarea id="stub" rows={3} value={stubText} onChange={(e) => setStubText(e.target.value)} placeholder="Serial AB-44120, Sec 104 Row F Seat 12, GA tier, issued 2024-08-01…" />

          <label className="lab" htmlFor="reg">Box-office registry</label>
          <span className="aid">The authoritative registry line the gate reconciles the stub against.</span>
          <textarea id="reg" rows={3} value={registryText} onChange={(e) => setRegistryText(e.target.value)} placeholder="Registry: serial AB-44120 → Sec 104 Row F Seat 12, VIP tier, status ACTIVE…" />

          <button className="go" disabled={!isConnected || !!busy} onClick={onLodge}>
            {busy === "Lodging the stub" ? "Lodging…" : "Lodge the stub"}
          </button>
          {!isConnected && <span className="hint">Connect a wallet on GenLayer Asimov to lodge a stub.</span>}
          {error && <p className="err">{error}</p>}

          {sel && selId != null && (
            <div className="lifebtns">
              {sel.status === 0 && <button className="go alt" disabled={!!busy} onClick={onCross}>Cross-reference #{selId}</button>}
              {sel.status === 1 && <button className="go alt" disabled={!!busy} onClick={onAdjudicate}>Adjudicate #{selId}</button>}
              {sel.status === 2 && <button className="go alt" disabled={!!busy} onClick={onSettle}>Settle gate #{selId}</button>}
              {sel.status === 3 && <span className="hint">Gate settled — {sel.admitted ? "holder admitted." : sel.cancelled ? "ticket cancelled." : "resolved."}</span>}
            </div>
          )}

          <div className={"verdict " + (busy ? "is-busy " : "") + (v ? "tone-" + r.tone : "")}>
            {busy ? (
              <span className="busy">{busy}…</span>
            ) : sel && v ? (
              <>
                <span className="vtag">{r.tag}</span>
                <p className="vhead">{r.head}</p>
                {an && an.total > 0 && (
                  <div className="anoms">
                    {ANOMS.map((a) => (<span key={a.key} className={"anom " + (an[a.key] > 0 ? "hit" : "")}>{a.label} {an[a.key]}</span>))}
                  </div>
                )}
                {sel.rationale && <p className="vbody">{sel.rationale}</p>}
              </>
            ) : (
              <span className="idle">The finding, anomaly breakdown, and reasoning land here once the stub is adjudicated.</span>
            )}
          </div>
        </div>
      </main>

      <footer className="foot">
        <span>Turnstile</span>
        <span className="foot-meta">Findings recorded to GenLayer Asimov 4221 · contract {CONTRACT_ADDRESS.slice(0, 6)}…{CONTRACT_ADDRESS.slice(-4)}</span>
      </footer>
    </div>
  );
}
