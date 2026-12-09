// BTC Ledger entry: diversified guarded trend holder.
//
// Strategy (see STRATEGY.md): hold ETH, SOL and RAY against BTC in roughly equal
// slices, enter early once an asset's 24-step momentum is not falling, add on
// strength, and protect the score (final BTC x (1 - worst drawdown)) with three
// guards: a per-position stop-loss, a wide trailing stop, and a portfolio
// drawdown guard that flattens everything and cools down. Positions are closed
// in the last 12 steps so late-window noise cannot give gains back. A fallback
// trade near step 240 guarantees at least one filled trade (the prize bar) even
// in a window where no entry signal ever fires.
//
// The bot replicates the ledger's bookkeeping (balances, quantities, pending
// fills at next opens, the 0.3% fee) from the candle lines alone, so its
// position fractions and drawdown estimate track the replay's. All money math
// is BigInt; signals use float ratios of closes. No randomness, no clock: the
// step index comes from each line's t, so two runs decide identically.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const QTY = 10n ** 12n;
const N_STEPS = 288;
const UNIVERSE = ['ETH', 'SOL', 'RAY'];

// Tuned on the practice window plus block-bootstrap / mirrored / shuffled
// synthetic windows for robust out-of-sample behaviour (see STRATEGY.md).
// Iteration 2 (2026-12-09): first entries wait until step 7 (the opening
// candles are the noisiest and entries there whipsawed in the synthetic
// windows), pyramiding adds every +2% instead of +3% so strength is
// followed sooner, and the trailing stop tightens from 8% to 7.5% to hand
// back a little less of a winning position's peak. On the combined
// objective (practice + synthetic means) this beat the first shipped set:
// practice 1.0593 vs 1.0572, bear mean 0.9432 vs 0.9422, chop mean
// 1.0221 vs 1.0196, bootstrap mean 1.0385 vs 1.0399.
const P = {
  buyStep: 7, // first step entries may open
  gateMomLb: 24, // first-entry momentum lookback (steps)
  gateMomMin: -0.002, // first entry needs 24-step momentum >= -0.2%
  pct: 30, // initial buy, % of total holdings
  addStep: 0.02, // add when price rises 2% above last add
  maxFrac: 0.5, // per-asset cap
  maxTotal: 0.95, // portfolio cap
  stop: 0.04, // per-position stop-loss from entry
  trail: 0.075, // trailing stop from position peak
  ddGuard: 0.03, // portfolio drawdown guard
  cooldown: 32, // steps flat after the guard fires
  slow: 48, // EMA span for the re-entry gate
  reenterMargin: 1.005, // re-entry needs price 0.5% above the exit price
  endFlat: 12, // flatten from this many steps before the end
  fallbackStep: 240, // guarantee one filled trade by here
  volLb: 48, // volatility lookback for the fallback pick
};

const value = (q: bigint, p: bigint): bigint => (q * p) / QTY;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

interface Pending {
  asset: string;
  side: 'buy' | 'sell';
  amount: bigint;
}

class Ledger {
  btc = PBTC;
  qty = new Map<string, bigint>(UNIVERSE.map((a) => [a, 0n]));
  latest = new Map<string, bigint>();
  pending: Pending[] = [];
  private fillsDue: Pending[] = [];
  private curT: number | null = null;
  peakEquity = PBTC;
  trades = 0;

  equity(): bigint {
    let e = this.btc;
    for (const [a, q] of this.qty) if (q > 0n) e += value(q, this.latest.get(a)!);
    return e;
  }

  drawdown(): number {
    const e = this.equity();
    const peak = e > this.peakEquity ? e : this.peakEquity;
    return peak > 0n ? 1 - Number(e) / Number(peak) : 0;
  }

  positionFrac(asset: string): number {
    const e = this.equity();
    const q = this.qty.get(asset)!;
    if (e <= 0n || q <= 0n) return 0;
    return Number(value(q, this.latest.get(asset)!)) / Number(e);
  }

  /** Step transitions and fills, called on every line before deciding. */
  onLine(asset: string, t: number, open: bigint, close: bigint): void {
    if (this.curT === null) this.curT = t;
    if (t !== this.curT) {
      const e = this.equity();
      if (e > this.peakEquity) this.peakEquity = e;
      this.curT = t;
      this.fillsDue = this.pending;
      this.pending = [];
    }
    const rest: Pending[] = [];
    for (const p of this.fillsDue) {
      if (p.asset === asset) this.applyFill(p, open);
      else rest.push(p);
    }
    this.fillsDue = rest;
    this.latest.set(asset, close);
  }

  private applyFill(p: Pending, open: bigint): void {
    if (p.side === 'buy') {
      const q = (afterFee(p.amount) * QTY) / open;
      if (q === 0n) return;
      this.btc -= p.amount;
      this.qty.set(p.asset, this.qty.get(p.asset)! + q);
    } else {
      this.btc += afterFee(value(p.amount, open));
      this.qty.set(p.asset, this.qty.get(p.asset)! - p.amount);
    }
    this.trades += 1;
  }

  /** Registers an order the bot is about to return; null when the ledger would reject it anyway. */
  order(asset: string, side: 'buy' | 'sell', pct: number, close: bigint): { action: string; pct: number } | null {
    pct = Math.max(20, Math.min(100, Math.round(pct)));
    const want = (this.equity() * BigInt(pct)) / 100n;
    if (side === 'buy') {
      const waiting = this.pending.reduce((s, p) => (p.side === 'buy' ? s + p.amount : s), 0n);
      if (want > this.btc - waiting) return null;
      this.pending.push({ asset, side, amount: want });
      return { action: 'buy', pct };
    }
    const selling = this.pending.reduce((s, p) => (p.side === 'sell' && p.asset === asset ? s + p.amount : s), 0n);
    const left = this.qty.get(asset)! - selling;
    if (left <= 0n) return null;
    const q = (want * QTY) / close;
    if (q === 0n) return null;
    this.pending.push({ asset, side, amount: q >= left ? left : q });
    return { action: 'sell', pct };
  }
}

const ledger = new Ledger();
const closes = new Map<string, number[]>(UNIVERSE.map((a) => [a, []]));
const emaSlow = new Map<string, number | null>(UNIVERSE.map((a) => [a, null]));
const peakPx = new Map<string, number>(UNIVERSE.map((a) => [a, 0]));
const entryPx = new Map<string, number>(UNIVERSE.map((a) => [a, 0]));
const exitPx = new Map<string, number>(UNIVERSE.map((a) => [a, 0]));
const lastAddPx = new Map<string, number>(UNIVERSE.map((a) => [a, 0]));
let coolUntil = -1;
let fallbackDone = false;
let t0: number | null = null;

function ema(prev: number | null, x: number, n: number): number {
  if (prev === null) return x;
  return prev + (2 / (n + 1)) * (x - prev);
}

function vol(asset: string): number | null {
  const cs = closes.get(asset)!.slice(-P.volLb);
  if (cs.length < 12) return null;
  const rets: number[] = [];
  for (let i = 1; i < cs.length; i++) rets.push(Math.log(cs[i]! / cs[i - 1]!));
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  return Math.sqrt(rets.reduce((s, r) => s + (r - mean) ** 2, 0) / rets.length);
}

function momentum(asset: string, lb: number): number | null {
  const cs = closes.get(asset)!;
  return cs.length > lb ? cs[cs.length - 1]! / cs[cs.length - lb - 1]! - 1 : null;
}

function decide(asset: string, step: number, closeB: bigint): string {
  const c = Number(closeB) / 1e12;
  const frac = ledger.positionFrac(asset);
  if (frac > 0 && c > peakPx.get(asset)!) peakPx.set(asset, c);
  const hold = '{"action":"hold"}';
  const send = (side: 'buy' | 'sell', pct: number): string => {
    const o = ledger.order(asset, side, pct, closeB);
    return o === null ? hold : JSON.stringify(o);
  };

  if (step >= N_STEPS - P.endFlat) return frac > 0 ? send('sell', 100) : hold;

  // Fallback: guarantee at least one filled trade (the prize bar).
  if (step >= P.fallbackStep && ledger.trades === 0 && !fallbackDone) {
    let best = UNIVERSE[0]!;
    let bestVol = Infinity;
    for (const a of UNIVERSE) {
      const v = vol(a) ?? 9;
      if (v < bestVol) { bestVol = v; best = a; }
    }
    if (asset !== best) return hold;
    const out = send('buy', 20);
    if (out !== hold) {
      fallbackDone = true;
      peakPx.set(asset, c);
      entryPx.set(asset, c);
      lastAddPx.set(asset, c);
    }
    return out;
  }

  // Portfolio drawdown guard: flatten and cool down.
  if (ledger.drawdown() > P.ddGuard) {
    coolUntil = step + P.cooldown;
    if (frac > 0) {
      exitPx.set(asset, c);
      return send('sell', 100);
    }
    return hold;
  }

  if (frac > 0) {
    if (entryPx.get(asset)! > 0 && c < entryPx.get(asset)! * (1 - P.stop)) {
      exitPx.set(asset, c);
      return send('sell', 100);
    }
    if (peakPx.get(asset)! > 0 && c < peakPx.get(asset)! * (1 - P.trail)) {
      exitPx.set(asset, c);
      return send('sell', 100);
    }
    const total = UNIVERSE.reduce((s, a) => s + ledger.positionFrac(a), 0);
    if (c > lastAddPx.get(asset)! * (1 + P.addStep) && frac < P.maxFrac && total < P.maxTotal) {
      const room = Math.min(P.maxFrac - frac, P.maxTotal - total);
      if (room >= 0.2) {
        const out = send('buy', Math.round(room * 100));
        if (out !== hold) lastAddPx.set(asset, c);
        return out;
      }
    }
    return hold;
  }

  // Entries.
  if (step < P.buyStep || step <= coolUntil) return hold;
  if (exitPx.get(asset)! > 0) {
    if (c < exitPx.get(asset)! * P.reenterMargin) return hold;
    const es = emaSlow.get(asset)!;
    if (es !== null && c < es) return hold;
  } else {
    const mom = momentum(asset, P.gateMomLb);
    if (mom !== null && mom < P.gateMomMin) return hold;
  }
  const total = UNIVERSE.reduce((s, a) => s + ledger.positionFrac(a), 0);
  const room = P.maxTotal - total;
  if (room < 0.2) return hold;
  const out = send('buy', Math.round(Math.min(P.pct / 100, room) * 100));
  if (out !== hold) {
    peakPx.set(asset, c);
    entryPx.set(asset, c);
    lastAddPx.set(asset, c);
  }
  return out;
}

function onLine(line: string): string {
  let asset = '';
  let t = 0;
  let open = 0n;
  let close = 0n;
  try {
    const d = JSON.parse(line) as Record<string, unknown>;
    asset = String(d.asset);
    t = Number(d.t);
    open = BigInt(String(d.open));
    close = BigInt(String(d.close));
    if (!UNIVERSE.includes(asset) || !Number.isFinite(t) || open <= 0n || close <= 0n) return '{"action":"hold"}';
  } catch {
    return '{"action":"hold"}';
  }
  if (t0 === null) t0 = t;
  const step = Math.round((t - t0) / STEP_MS);
  ledger.onLine(asset, t, open, close);
  closes.get(asset)!.push(Number(close) / 1e12);
  emaSlow.set(asset, ema(emaSlow.get(asset)!, Number(close) / 1e12, P.slow));
  return decide(asset, step, close);
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  buf += chunk;
  let i: number;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    process.stdout.write(onLine(line) + '\n');
  }
});
process.stdin.on('end', () => {
  if (buf.length > 0) process.stdout.write(onLine(buf) + '\n');
});
