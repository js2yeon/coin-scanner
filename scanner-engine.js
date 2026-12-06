/* 코인선물 조건검색기 — 정적 PWA용 클라이언트 엔진
 * 미니앱 백엔드(mini-apps/coin-scanner/app.py)의 8전략 계산·트레이드 플랜·차트 페이로드를
 * 브라우저에서 그대로 계산하기 위해 1:1로 옮긴 파일입니다. (Gate.io 공개 API 직접 호출)
 */
(function (global) {
  "use strict";

  var BASE = "https://api.gateio.ws/api/v4/futures/usdt";
  var INTERVALS = ["5m", "15m", "30m", "4h", "1d"];
  var INTERVAL_SEC = { "5m": 300, "15m": 900, "30m": 1800, "4h": 14400, "1d": 86400 };
  var MIN_VOLS = [1000000, 5000000, 10000000];
  var STRENGTH_THRESHOLD = { ichimoku_bb: 110.0, bb_env: 100.0, ma_long: 110.0, ma_short: 110.0,
    gongguri: 100.0, dante: 100.0, overheat_short: 100.0, ichi_pullback: 100.0, supply_surge: 100.0, dish_short: 100.0, scalp_short: 100.0, leader_long: 100.0 };
  var MAX_UNIVERSE = 60;
  var MAX_METRIC_FETCH = 30;
  var WORKERS = 8;

  var I_TOL = { "5m": 0.010, "15m": 0.010, "30m": 0.020, "4h": 0.020, "1d": 0.020 };
  var ENV_AUTO = { "5m": 1.0, "15m": 1.2, "30m": 1.5, "4h": 2.0, "1d": 2.5 };
  var ENV_CHOICES = ["auto", "1.0", "1.5", "2.5"];
  var ENV_DEFAULT = "auto";

  var MA_PERIODS = [5, 15, 20, 60, 120, 220, 480];
  var MA_CANDLES = 520;
  /* 차트 응답용 봉 수 — app.py CHART_CANDLES(600)와 같은 값(MA480+표시 80+여유). */
  var CHART_CANDLES = 600;
  var MA_TOUCH_TOL = 0.8;
  var MA_NEAR_GAP = 2.5;
  var PLAN_TIGHT = 0.5;
  var PLAN_WIDE = 2.5;
  var PLAN_CLAMP = [0.8, 2.0];
  var RR_TARGETS = [1.5, 2.5];

  var SL_MULT = 2.0;
  var SURGE_RANGE_MAX = 3.0;

  /* 전략 4 '이평 숏' = 상승 꺾임 리테스트 숏 (2026-12-04 백테스트 확정, app.py 와 동일) */
  var RS_UP_LOOK = 96;
  var RS_BREAK_LOOK = 48;
  var RS_RETEST_MA = 60;
  var RS_TOUCH_TOL = 0.7;
  var RS_OVER_MAX = 0.35;
  var RS_BREAK_DROP_MIN = 1.0;
  var RS_MAX_TOUCH = 2;
  var RS_RANGE_MAX = 3.0;
  var RS_SL_BUF = 0.10;
  var RS_HOLD_BARS = 96;
  var LEV_LOSS_CAP = 10.0;
  var LEV_TABLE = [[0.8, 10], [1.2, 7], [1.6, 6], [2.0, 5], [2.5, 4], [3.3, 3], [5.0, 2], [null, 1]];

  var FRESH_BARS = 3;
  var MAX_EXT_PCT = 5.0;
  var VOL_SURGE_MULT = 1.5;
  var VOL_LOOKBACK = 20;
  var VOL_EARLY_FRAC = 0.30;

  var GG_P2 = 15;
  var GG_MAE = 26;
  var GG_FRESH_BARS = 6;
  var GG_TOUCH_TOL = 0.004;
  var GG_MAX_EXT = 4.0;
  var GG_NEAR_BELOW = 1.5;
  var GG_PLAN_TIGHT = 0.5;
  var GG_PLAN_WIDE = 3.5;
  var GG_PLAN_CLAMP = [0.8, 3.5];
  var GG_RR = [1.5, 2.5];
  /* 공구리 스캔·차트 봉 수 — 130봉이면 박스 인식이 15종목 비고 차트와 값이 갈렸다(2026-12-05). */
  var GG_CANDLES = 600;

  var DANTE_PERIOD = 20;
  var DANTE_MULT = 2.0;
  var DANTE_SHIFT = 25;
  var DANTE_FUTURE = 25;
  var DANTE_FRESH_BARS = 3;
  var DANTE_HOLD_TOL = 1.0;
  var DANTE_MAX_EXT = 4.0;
  var DANTE_NEAR_BELOW = 1.5;
  var DANTE_CANDLES = 130;

  var R1_LOOKBACK_BARS = 12;
  var R1_RANK_PCT = 80.0;
  var R1_STOP_ATR = 3.0;
  var R1_HOLD_BARS = 192;
  var R1_LEV = 2;
  var R1_ATR_PERIOD = 14;
  var R1_EMA_FAST = 20;
  var R1_EMA_SLOW = 50;
  var R1_BUCKET_SEC = 300 * R1_LOOKBACK_BARS;
  var R1_CANDLES = 1000;
  var R1_MIN_SYMBOLS = 8;

  /* --- 8. 일목 눌림 숏(ichi_pullback) — 데드크로스 뒤 전환선 상향 돌파 되돌림 숏 ---------
     D  데드크로스: 최근 24봉 안에 전환선(9)이 기준선(26)을 하향 돌파, 지금도 전환선 < 기준선
     B  전환선 상향 돌파: 직전 종가 <= 직전 전환선 and 현재 종가 > 전환선 (0~1봉 안, 지금도 위)
     X  추격 금지: 전환선 위 +2.5% 넘게 뛴 봉은 제외  (app.py 와 같은 값) */
  var ICHI_TENKAN = 9;
  var ICHI_KIJUN = 26;
  var ICHI_SPAN_B = 52;
  var ICHI_CROSS_LOOK = 24;
  var ICHI_FRESH_BARS = 2;
  var ICHI_MAX_EXT = 2.5;
  var ICHI_NEAR_BELOW = 1.5;
  var ICHI_PLAN_ATR = 1.5;
  var ICHI_PLAN_CLAMP = [0.8, 3.0];
  var ICHI_CANDLES = 130;

  /* --- 9. 수급 급증(supply_surge) — 5분 거래대금 급증 × 5분 체결강도 -----------------
     진입 자리가 아니라 '지금 돈이 몰리는 종목'을 추리는 스크리너 (app.py 와 같은 값). */
  var SUPPLY_LOOKBACK = 20;
  var SUPPLY_RATIO_MIN = 1.8;
  var SUPPLY_TRADE_MAX = 20;
  var SUPPLY_MIN_RESULTS = 3;
  var SUPPLY_FALLBACK_N = 8;
  var SUPPLY_TRADE_WINDOW = 300;
  var SUPPLY_TRADE_LIMIT = 1000;
  var SUPPLY_TRADE_PAGES = 3;
  var SUPPLY_SIDE_PCT = 100.0;
  var SUPPLY_STRENGTH_CAP = 300.0;
  var SUPPLY_STRENGTH_FLOOR = 30.0;

  /* --- 9. 설거지 숏(15m 60선) / 10. 급등 TOP5 초단타 숏 ------------------------- */
  var DISH_RISE72_MIN = 100.0;
  var DISH_CHG24_MIN = 50.0;
  var DISH_RISE24_MIN = 50.0;
  var DISH_CRASH_MIN = 10.0;
  var DISH_RANK_TOP = 5;
  var DISH_MA_PERIOD = 60;
  var DISH_CANDLES_5M = 130;
  var DISH_CANDLES_15M = 120;
  var DISH_CANDLES_1D = 40;
  var SCALP_CHG24_MIN = 45.0;
  var SCALP_RISE24_MIN = 50.0;
  var SCALP_CRASH_MIN = 2.5;
  var SCALP_RANK_TOP = 5;
  var SCALP_MA_PERIOD = 10;

  /* --- 11. 대장주 롱(leader_long) — 수급 대장주 장대양봉 돌파 롱 (2026-12-06) --------------
     L1  5분봉 단일 봉이 직전 봉 종가 대비 +5.6% 이상 급등 (진행 봉 또는 직전 완성 봉)
     L2  그 봉 거래량이 직전 300봉 평균의 2.3배 이상 AND 24시간 상승률 상위 10위
     L3  5분봉 MA10 > MA15 > MA30 정배열
     6개월 148종목 백테스트: 792건 · 4시간 +3.13% · 12시간 +5.30% (중위 -1.94% · 꼬리형) */
  var LEADER_SURGE_MIN = 5.6;
  var LEADER_VOL_LOOKBACK = 300;
  var LEADER_VOL_MULT = 2.3;
  var LEADER_RANK_TOP = 10;
  var LEADER_MA_FAST = 10;
  var LEADER_MA_MID = 15;
  var LEADER_MA_SLOW = 30;
  var LEADER_CANDLES = 340;   /* 300봉 평균 + MA30 + 여유 */

  var ALL_STRATEGIES = ["ichimoku_bb", "bb_env", "ma_long", "ma_short", "gongguri", "dante",
                        "overheat_short", "ichi_pullback", "supply_surge", "dish_short", "scalp_short",
                        "leader_long"];

  var HTTP_TIMEOUT = 6000;

  /* ------------------------------------------------------------------ helpers */
  function num(v, d) {
    if (d === undefined) d = 0.0;
    var f = parseFloat(v);
    if (isFinite(f)) return f;
    return d;
  }
  function rnd(x, sig) {
    if (x === null || x === undefined) return null;
    if (!isFinite(x)) return null;
    if (sig === undefined) sig = 10;
    return Number(x.toPrecision(sig));
  }
  function leverageFor(riskPct) {
    for (var i = 0; i < LEV_TABLE.length; i++) {
      var cap = LEV_TABLE[i][0], mult = LEV_TABLE[i][1];
      if (cap === null || riskPct <= cap + 1e-9) return mult;
    }
    return LEV_TABLE[LEV_TABLE.length - 1][1];
  }
  function barRangePct(highs, lows, closes, i) {
    var h = highs[i], l = lows[i], c = closes[i];
    if (h === undefined || l === undefined || c === undefined) return null;
    if (!c || c <= 0) return null;
    return (h - l) / c * 100.0;
  }
  function surgeBlocked(highs, lows, closes, i) {
    var r = barRangePct(highs, lows, closes, i);
    return r !== null && r > SURGE_RANGE_MAX;
  }
  function envPctOf(interval, mode) {
    if (ENV_CHOICES.indexOf(mode) < 0) mode = ENV_DEFAULT;
    var pct = (mode === "auto") ? (ENV_AUTO[interval] !== undefined ? ENV_AUTO[interval] : 1.0) : num(mode, 1.0);
    return 1.0 + pct / 100.0;
  }

  /* --------------------------------------------------------------- indicators */
  function rollingMid(highs, lows, period) {
    var n = highs.length, out = new Array(n);
    for (var i = 0; i < n; i++) out[i] = null;
    for (var k = period - 1; k < n; k++) {
      var hi = -Infinity, lo = Infinity;
      for (var j = k - period + 1; j <= k; j++) {
        if (highs[j] > hi) hi = highs[j];
        if (lows[j] < lo) lo = lows[j];
      }
      out[k] = (hi + lo) / 2.0;
    }
    return out;
  }
  function bollinger(closes, period, k) {
    if (k === undefined) k = 2.0;
    var n = closes.length;
    var mid = new Array(n), up = new Array(n), low = new Array(n);
    for (var i = 0; i < n; i++) { mid[i] = null; up[i] = null; low[i] = null; }
    for (var t = period - 1; t < n; t++) {
      var s = 0;
      for (var j = t - period + 1; j <= t; j++) s += closes[j];
      var m = s / period, v = 0;
      for (var q = t - period + 1; q <= t; q++) v += (closes[q] - m) * (closes[q] - m);
      var sd = Math.sqrt(v / period);
      mid[t] = m; up[t] = m + k * sd; low[t] = m - k * sd;
    }
    return { mid: mid, up: up, low: low };
  }
  function sma(values, period) {
    var n = values.length, out = new Array(n), acc = 0.0;
    for (var i = 0; i < n; i++) out[i] = null;
    for (var t = 0; t < n; t++) {
      acc += values[t];
      if (t >= period) acc -= values[t - period];
      if (t >= period - 1) out[t] = acc / period;
    }
    return out;
  }
  function envelope(closes, period, pct) {
    var mid = sma(closes, period);
    var up = mid.map(function (m) { return m === null ? null : m * pct; });
    return { mid: mid, up: up };
  }
  function volumeSurge(vols, times, i, interval, nowTs) {
    if (i - VOL_LOOKBACK < 0) return { ratio: null, raw: null, frac: null, state: "na" };
    var base = 0.0;
    for (var j = i - VOL_LOOKBACK; j < i; j++) base += vols[j];
    base = base / VOL_LOOKBACK;
    if (base <= 0) return { ratio: null, raw: null, frac: null, state: "na" };
    var raw = vols[i] / base;
    var sec = INTERVAL_SEC[interval] !== undefined ? INTERVAL_SEC[interval] : 300;
    var now = (nowTs === undefined || nowTs === null) ? Date.now() / 1000 : nowTs;
    var frac = times[i] ? (now - times[i]) / sec : 1.0;
    if (frac >= 0.98) frac = 1.0;
    frac = Math.max(0.02, Math.min(1.0, frac));
    var ratio = raw / frac;
    var state = frac < VOL_EARLY_FRAC ? "pending" : (ratio >= VOL_SURGE_MULT ? "ok" : "low");
    return { ratio: ratio, raw: raw, frac: frac, state: state };
  }

  function seriesOf(candles) {
    var n = candles.length;
    var o = new Array(n), h = new Array(n), l = new Array(n), c = new Array(n), t = new Array(n), v = new Array(n);
    for (var i = 0; i < n; i++) {
      var x = candles[i] || {};
      o[i] = num(x.o); h[i] = num(x.h); l[i] = num(x.l); c[i] = num(x.c);
      t[i] = parseInt(x.t || 0, 10); v[i] = num(x.v);
    }
    return { o: o, h: h, l: l, c: c, t: t, v: v };
  }
  function sliceRnd(arr, start, sig) {
    var out = [];
    for (var i = start; i < arr.length; i++) out.push(rnd(arr[i], sig));
    return out;
  }

  /* ------------------------------------------------------- 1. 파란점선(일목+BB) */
  function analyze(candles, seriesN, interval, nowTs) {
    seriesN = seriesN || 0; interval = interval || "5m";
    var n = candles.length;
    if (n < 60) return null;
    var s = seriesOf(candles);
    var tenkan = rollingMid(s.h, s.l, 9);
    var kijun = rollingMid(s.h, s.l, 26);
    var spanARaw = new Array(n), spanBRaw = rollingMid(s.h, s.l, 52);
    for (var i0 = 0; i0 < n; i0++) {
      spanARaw[i0] = (tenkan[i0] !== null && kijun[i0] !== null) ? (tenkan[i0] + kijun[i0]) / 2.0 : null;
    }
    var bb40 = bollinger(s.c, 40, 2.0), bb20 = bollinger(s.c, 20, 2.0);
    var i = n - 1;
    if (i < 1) return null;
    var j = i - 26;
    if (tenkan[i] === null || kijun[i] === null || bb40.up[i] === null ||
        bb40.up[i - 1] === null || bb20.up[i] === null) return null;
    if (j < 0 || spanARaw[j] === null || spanBRaw[j] === null) return null;

    var price = s.c[i], prev = s.c[i - 1], spanA = spanARaw[j], spanB = spanBRaw[j];
    var tol = I_TOL[interval] !== undefined ? I_TOL[interval] : 0.02;
    var A = price >= spanA, B = price >= spanB, K = price >= kijun[i];
    var H = prev <= bb40.up[i - 1] && price > bb40.up[i];
    var I = (bb40.up[i] * (1.0 - tol)) <= price && price <= (bb40.up[i] * (1.0 + tol));
    var J = price >= bb20.up[i];
    var surgePct = barRangePct(s.h, s.l, s.c, i);
    var surgeHit = surgePct !== null && surgePct > SURGE_RANGE_MAX;
    var match = !!((A || B) && K && (H || (I && J)) && !surgeHit);
    var vol = volumeSurge(s.v, s.t, i, interval, nowTs);

    var out = {
      strategy: "ichimoku_bb", match: match, core: match,
      cond: { A: A, B: B, K: K, H: H, I: I, J: J },
      price: price, prev_close: prev,
      tenkan: tenkan[i], kijun: kijun[i], spanA: spanA, spanB: spanB,
      bb40_up: bb40.up[i], bb40_low: bb40.low[i], bb20_up: bb20.up[i],
      bb40_gap: bb40.up[i] ? (price / bb40.up[i] - 1.0) * 100.0 : null,
      i_tol_pct: tol * 100.0,
      vol_ratio: vol.ratio, vol_raw: vol.raw, vol_frac: vol.frac, vol_state: vol.state,
      last_t: s.t[i], volume: s.v[i],
      surge_blocked: surgeHit, surge_pct: rnd(surgePct, 4),
      plan: ichimokuPlan(price, tenkan[i], kijun[i], bb40.up[i], spanA, spanB)
    };
    if (seriesN > 0) {
      var start = Math.max(0, n - seriesN);
      out.series = {
        t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
        l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6),
        tenkan: sliceRnd(tenkan, start), kijun: sliceRnd(kijun, start),
        spanA: nullSafeShift(spanARaw, start, n, 26), spanB: nullSafeShift(spanBRaw, start, n, 26),
        bb40_up: sliceRnd(bb40.up, start), bb40_low: sliceRnd(bb40.low, start), bb20_up: sliceRnd(bb20.up, start)
      };
    }
    return out;
  }
  function nullSafeShift(arr, start, n, shift) {
    var out = [];
    for (var k = start; k < n; k++) out.push(k >= shift ? rnd(arr[k - shift]) : null);
    return out;
  }

  /* ----------------------------------------------------------- 2. 떡상이 */
  function analyzeBbEnv(candles, seriesN, interval, envMode, nowTs) {
    seriesN = seriesN || 0; interval = interval || "5m";
    var n = candles.length;
    if (n < 60) return null;
    var s = seriesOf(candles);
    var pct = envPctOf(interval, envMode);
    var bb45 = bollinger(s.c, 45, 2.0), bb55 = bollinger(s.c, 55, 2.0);
    var env13 = envelope(s.c, 13, pct), env22 = envelope(s.c, 22, pct);
    var i = n - 1, needFrom = i - FRESH_BARS;
    if (needFrom < 55 || needFrom - 1 < 0) return null;
    var lines = { BB45: bb45.up, BB55: bb55.up, Env13: env13.up, Env22: env22.up };
    var names = ["BB45", "BB55", "Env13", "Env22"];
    for (var a = 0; a < names.length; a++) {
      var arr0 = lines[names[a]];
      for (var k = needFrom - 1; k <= i; k++) if (arr0[k] === null) return null;
    }
    var price = s.c[i], prev = s.c[i - 1];
    var info = {};
    for (var b = 0; b < names.length; b++) {
      var nm = names[b], arr = lines[nm], crossed = [];
      for (var q = i - FRESH_BARS + 1; q <= i; q++) {
        if (s.c[q - 1] <= arr[q - 1] && s.c[q] > arr[q]) crossed.push(i - q);
      }
      info[nm] = { up: arr[i], gap: (arr[i] - price) / arr[i] * 100.0, above: price > arr[i],
        crossed: crossed, age: crossed.length ? Math.min.apply(null, crossed) : null };
    }
    var ups = names.map(function (x) { return info[x].up; });
    var aboveCnt = names.filter(function (x) { return info[x].above; }).length;
    var settle = aboveCnt === 4;
    var fresh = names.every(function (x) { return info[x].crossed.length > 0; });
    var topUp = Math.max.apply(null, ups);
    var ext = topUp ? (price / topUp - 1.0) * 100.0 : null;
    var maxGap = Math.max.apply(null, names.map(function (x) { return Math.abs(info[x].gap); }));
    var gapNow = (topUp - price) / topUp * 100.0;

    var surgePct = barRangePct(s.h, s.l, s.c, i);
    var surgeHit = surgePct !== null && surgePct > SURGE_RANGE_MAX;
    var core = !!(settle && fresh && ext !== null && ext <= MAX_EXT_PCT && !surgeHit);

    var break0 = 0, break1 = 0;
    for (var c0 = 0; c0 < names.length; c0++) {
      if (info[names[c0]].crossed.indexOf(0) >= 0) break0++;
      if (info[names[c0]].crossed.indexOf(1) >= 0) break1++;
    }
    var nearAll = names.every(function (x) { return Math.abs(info[x].gap) <= 1.0; });
    var nearBreak = aboveCnt >= 3 && ext !== null && ext <= MAX_EXT_PCT;
    var near = !core && (nearBreak || nearAll) && !surgeHit;
    var vol = volumeSurge(s.v, s.t, i, interval, nowTs);

    var out = {
      strategy: "bb_env", match: core, core: core,
      settle: settle, fresh: fresh, above: aboveCnt, ext: ext,
      cond: {
        A: info.BB45.crossed.indexOf(0) >= 0, B: info.BB55.crossed.indexOf(0) >= 0,
        C: info.Env13.crossed.indexOf(0) >= 0, D: info.Env22.crossed.indexOf(0) >= 0,
        E: info.Env13.crossed.indexOf(1) >= 0, F: info.Env22.crossed.indexOf(1) >= 0,
        G: info.BB45.crossed.indexOf(1) >= 0, H: info.BB55.crossed.indexOf(1) >= 0
      },
      fresh_lines: Object.fromEntries(names.map(function (x) { return [x, info[x].age]; })),
      lines: Object.fromEntries(names.map(function (x) {
        return [x, { above: info[x].above, age: info[x].age, gap: rnd(info[x].gap, 4) }];
      })),
      above_names: names.filter(function (x) { return info[x].above; }),
      break0: break0, break1: break1, gap: gapNow, max_gap: maxGap,
      price: price, prev_close: prev, env_pct: (pct - 1.0) * 100.0,
      bb45_up: bb45.up[i], bb55_up: bb55.up[i], env13_up: env13.up[i], env22_up: env22.up[i],
      near: !!near,
      vol_ratio: vol.ratio, vol_raw: vol.raw, vol_frac: vol.frac, vol_state: vol.state,
      last_t: s.t[i], volume: s.v[i],
      surge_blocked: surgeHit, surge_pct: rnd(surgePct, 4),
      plan: bbEnvPlan(price, [bb45.up[i], bb55.up[i], env13.up[i], env22.up[i]], s.l.slice(Math.max(0, i - 2), i + 1))
    };
    if (seriesN > 0) {
      var start = Math.max(0, n - seriesN);
      out.series = {
        t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
        l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6),
        bb45_up: sliceRnd(bb45.up, start), bb55_up: sliceRnd(bb55.up, start),
        env13_up: sliceRnd(env13.up, start), env22_up: sliceRnd(env22.up, start),
        env13_mid: sliceRnd(env13.mid, start), env22_mid: sliceRnd(env22.mid, start)
      };
    }
    return out;
  }

  /* ------------------------------------------------------- 3·4. 이평 롱·숏 */
  function tradePlan(side, entry, mas) {
    var longSide = side === "long";
    var cands = [];
    [20, 60].forEach(function (p) {
      var v = mas[p];
      if (v === null || v === undefined || v <= 0) return;
      if ((longSide && v < entry) || ((!longSide) && v > entry)) cands.push([p, v]);
    });
    var clamped = false, riskPct, sl, basis;
    if (cands.length) {
      var pick = cands[0];
      for (var i = 1; i < cands.length; i++) {
        if (longSide ? cands[i][1] > pick[1] : cands[i][1] < pick[1]) pick = cands[i];
      }
      sl = pick[1] * (longSide ? 0.997 : 1.003);
      basis = "MA" + pick[0];
      riskPct = Math.abs(entry - sl) / entry * 100.0;
      if (riskPct < PLAN_TIGHT || riskPct > PLAN_WIDE) {
        riskPct = riskPct < PLAN_TIGHT ? PLAN_CLAMP[0] : PLAN_CLAMP[1];
        sl = longSide ? entry * (1 - riskPct / 100.0) : entry * (1 + riskPct / 100.0);
        clamped = true;
      }
    } else {
      riskPct = PLAN_CLAMP[0];
      sl = longSide ? entry * (1 - riskPct / 100.0) : entry * (1 + riskPct / 100.0);
      basis = "기본 " + riskPct.toFixed(1) + "%";
    }
    var baseRiskPct = riskPct;
    riskPct = baseRiskPct * SL_MULT;
    sl = longSide ? entry * (1 - riskPct / 100.0) : entry * (1 + riskPct / 100.0);
    var risk = Math.abs(entry - sl);
    var tp1 = longSide ? entry + RR_TARGETS[0] * risk : entry - RR_TARGETS[0] * risk;
    var tp2 = longSide ? entry + RR_TARGETS[1] * risk : entry - RR_TARGETS[1] * risk;
    var lev = leverageFor(riskPct);
    return {
      position: longSide ? "LONG" : "SHORT", position_kr: longSide ? "매수" : "매도",
      entry: rnd(entry), sl: rnd(sl), tp1: rnd(tp1), tp2: rnd(tp2),
      risk_pct: rnd(riskPct, 4), sl_base_pct: rnd(baseRiskPct, 4), sl_mult: SL_MULT,
      tp1_pct: rnd((tp1 / entry - 1.0) * 100.0, 4), tp2_pct: rnd((tp2 / entry - 1.0) * 100.0, 4),
      lev: lev, loss_pct: rnd(riskPct * lev, 3), rr1: RR_TARGETS[0], rr2: RR_TARGETS[1],
      sl_basis: basis, sl_clamped: !!clamped
    };
  }

  function retestShortPlan(entry, retestHigh, ma60) {
    var ref = Math.max(retestHigh, ma60);
    var slRef = ref * (1.0 + RS_SL_BUF / 100.0);
    var baseRiskPct = Math.abs(slRef - entry) / entry * 100.0;
    var clamped = false;
    if (baseRiskPct < PLAN_TIGHT || baseRiskPct > PLAN_WIDE) {
      baseRiskPct = baseRiskPct < PLAN_TIGHT ? PLAN_CLAMP[0] : PLAN_CLAMP[1];
      clamped = true;
    }
    var riskPct = baseRiskPct * SL_MULT;
    var sl = entry * (1.0 + riskPct / 100.0);
    var risk = Math.abs(sl - entry);
    var tp1 = entry - RR_TARGETS[0] * risk;
    var tp2 = entry - RR_TARGETS[1] * risk;
    var lev = leverageFor(riskPct);
    return {
      position: "SHORT", position_kr: "매도",
      entry: rnd(entry), sl: rnd(sl), tp1: rnd(tp1), tp2: rnd(tp2),
      risk_pct: rnd(riskPct, 4), sl_base_pct: rnd(baseRiskPct, 4), sl_mult: SL_MULT,
      tp1_pct: rnd((tp1 / entry - 1.0) * 100.0, 4), tp2_pct: rnd((tp2 / entry - 1.0) * 100.0, 4),
      lev: lev, loss_pct: rnd(riskPct * lev, 3), rr1: RR_TARGETS[0], rr2: RR_TARGETS[1],
      sl_basis: "리테스트 고가·MA" + RS_RETEST_MA, sl_clamped: !!clamped,
      hold_bars: RS_HOLD_BARS, hold_hours: RS_HOLD_BARS * 5 / 60.0
    };
  }

  function analyzeRetestShort(candles, seriesN, interval, nowTs) {
    seriesN = seriesN || 0; interval = interval || "5m";
    var n = candles.length;
    if (n < MA_PERIODS[MA_PERIODS.length - 1] + 2) return null;
    var s = seriesOf(candles);
    var mas = {};
    for (var mi = 0; mi < MA_PERIODS.length; mi++) {
      var p = MA_PERIODS[mi], arr = sma(s.c, p);
      if (arr[n - 1] === null) return null;
      mas[p] = arr;
    }
    var i = n - 1, o = s.o[i], h = s.h[i], l = s.l[i], c = s.c[i];
    var m = {};
    for (var q = 0; q < MA_PERIODS.length; q++) {
      var pp = MA_PERIODS[q];
      m[pp] = mas[pp][i];
      if (m[pp] === null || m[pp] <= 0) return null;
    }

    // 1) 장기 역배열
    var big = !!(c < m[120] && m[120] < m[220] && m[220] < m[480]);

    // 2) 최근 96봉 안 단기 상승 (종가 > MA20 > MA60)
    var upOk = false;
    for (var k1 = Math.max(0, i - RS_UP_LOOK); k1 <= i; k1++) {
      var a20 = mas[20][k1], a60 = mas[60][k1];
      if (a20 === null || a60 === null) continue;
      if (s.c[k1] > a20 && a20 > a60) { upOk = true; break; }
    }

    // 3) 마지막 MA20 하향 이탈(꺾임)
    var brk = -1;
    for (var k2 = Math.max(1, i - RS_BREAK_LOOK); k2 <= i; k2++) {
      var b20 = mas[20][k2], p20 = mas[20][k2 - 1];
      if (b20 === null || p20 === null) continue;
      if (s.c[k2] < b20 && s.c[k2 - 1] >= p20) brk = k2;
    }
    var fresh = !!(brk >= 0 && (i - brk) >= 1 && (i - brk) <= RS_BREAK_LOOK);
    var hold = !!(m[20] < m[60]);
    var below60 = !!(c < m[60]);

    var dropOk = false;
    if (brk >= 0) {
      var w0 = Math.max(0, brk - RS_UP_LOOK), hiW = 0.0;
      for (var k3 = w0; k3 <= brk; k3++) hiW = Math.max(hiW, s.h[k3]);
      dropOk = !!(hiW > 0 && (hiW - s.c[brk]) / hiW * 100.0 >= RS_BREAK_DROP_MIN);
    }

    // 4) MA60 리테스트 터치 + 몇 번째인지
    var line = m[RS_RETEST_MA];
    var touch = null;
    var dist = (h / line - 1.0) * 100.0;
    if (dist >= -RS_TOUCH_TOL && dist <= RS_OVER_MAX && c < line) {
      var cnt = 0;
      if (brk >= 0) {
        for (var k4 = brk; k4 <= i; k4++) {
          var lk = mas[RS_RETEST_MA][k4];
          if (lk === null || lk <= 0) continue;
          if (s.h[k4] >= lk * (1.0 - RS_TOUCH_TOL / 100.0) && s.c[k4] < lk) cnt++;
        }
      }
      touch = { period: RS_RETEST_MA, bars_ago: 0, dist: rnd(dist, 4), count: cnt };
    }
    var touchOk = !!(touch && touch.count >= 1 && touch.count <= RS_MAX_TOUCH);

    // 5) 캐년 반전
    var rng = Math.max(h - l, 1e-12);
    var upperWick = (h - Math.max(o, c)) / rng;
    var body = Math.abs(c - o) / rng;
    var turn = (c < o) || (upperWick >= 0.45 && body <= 0.55);
    var turnTxt = c < o ? "음봉 꺾임" : "긴 윗꼬리 꺾임";

    var rngPct = barRangePct(s.h, s.l, s.c, i);
    var rangeOk = !!(rngPct !== null && rngPct <= RS_RANGE_MAX);

    var core = !!(big && upOk && fresh && hold && below60 && dropOk && touchOk && turn && rangeOk);

    var nearGap = (c / line - 1.0) * 100.0;
    var near = !!(big && upOk && fresh && hold && !core && Math.abs(nearGap) <= MA_NEAR_GAP);
    var vol = volumeSurge(s.v, s.t, i, interval, nowTs);

    var out = {
      strategy: "ma_short", side: "short",
      match: core, core: core,
      cond: { T: big, M: !!(upOk && fresh && hold), A: !!(dropOk && rangeOk), P: touchOk, C: !!turn },
      price: c, prev_close: s.c[i - 1], ma: m, touch: touch,
      retest_high: rnd(h), brk_age: brk >= 0 ? (i - brk) : null,
      turn_txt: turnTxt, upper_wick: rnd(upperWick, 4),
      gap_ma20: rnd((c / m[20] - 1.0) * 100.0, 4), gap_ma60: rnd((c / m[60] - 1.0) * 100.0, 4),
      near_gap: rnd(nearGap, 4), near_ma: RS_RETEST_MA, near: near,
      surge_blocked: !!(rngPct !== null && rngPct > RS_RANGE_MAX), surge_pct: rnd(rngPct, 4),
      plan: retestShortPlan(c, h, line),
      hold_bars: RS_HOLD_BARS, hold_hours: RS_HOLD_BARS * 5 / 60.0,
      vol_ratio: vol.ratio, vol_raw: vol.raw, vol_frac: vol.frac, vol_state: vol.state,
      last_t: s.t[i], volume: s.v[i]
    };
    if (seriesN > 0) {
      var start = Math.max(0, n - seriesN);
      var ser = {
        t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
        l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6)
      };
      for (var mp = 0; mp < MA_PERIODS.length; mp++) {
        var pd = MA_PERIODS[mp];
        ser["ma" + pd] = sliceRnd(mas[pd], start);
      }
      out.series = ser;
    }
    return out;
  }

  function analyzeMa(candles, side, seriesN, interval, nowTs) {
    if (side !== "long") return analyzeRetestShort(candles, seriesN, interval, nowTs);
    seriesN = seriesN || 0; interval = interval || "5m";
    var n = candles.length;
    if (n < MA_PERIODS[MA_PERIODS.length - 1]) return null;
    var s = seriesOf(candles);
    var mas = {};
    for (var mi = 0; mi < MA_PERIODS.length; mi++) {
      var p = MA_PERIODS[mi], arr = sma(s.c, p);
      if (arr[n - 1] === null || arr[n - 2] === null) return null;
      mas[p] = arr;
    }
    var i = n - 1, o = s.o[i], h = s.h[i], l = s.l[i], c = s.c[i];
    var m = {};
    for (var q = 0; q < MA_PERIODS.length; q++) {
      var pp = MA_PERIODS[q];
      m[pp] = mas[pp][i];
      if (m[pp] === null || m[pp] <= 0) return null;
    }
    var longSide = side === "long";
    var big = longSide ? (c > m[220] && c > m[480]) : (c < m[220] && c < m[480]);
    var mid = longSide ? (c >= m[60] || m[60] > m[120]) : (c <= m[60] || m[60] < m[120]);
    var align = longSide ? (m[5] > m[20] || m[5] > m[15]) : (m[5] < m[20] || m[5] < m[15]);

    var touch = null;
    var touchPeriods = longSide ? [15, 20] : [15, 20, 60];
    var barsAgoList = [[0, i], [1, i - 1]];
    for (var b = 0; b < barsAgoList.length; b++) {
      var ago = barsAgoList[b][0], k = barsAgoList[b][1];
      for (var tp = 0; tp < touchPeriods.length; tp++) {
        var pe = touchPeriods[tp], mv = mas[pe][k];
        if (mv === null || mv === undefined || mv <= 0) continue;
        var dist = ((longSide ? s.l[k] : s.h[k]) / mv - 1.0) * 100.0;
        if (Math.abs(dist) <= MA_TOUCH_TOL + 1e-9) {
          if (touch === null || Math.abs(dist) < Math.abs(touch.dist) - 1e-12) {
            touch = { period: pe, bars_ago: ago, dist: rnd(dist, 4) };
          }
        }
      }
    }
    var rng = Math.max(h - l, 1e-12);
    var upperWick = (h - Math.max(o, c)) / rng;
    var body = Math.abs(c - o) / rng;
    var turn, turnTxt;
    if (longSide) { turn = c > o; turnTxt = "양봉 반등"; }
    else { turn = (c < o) || (upperWick >= 0.45 && body <= 0.55); turnTxt = c < o ? "음봉 꺾임" : "긴 윗꼬리 꺾임"; }

    var core = !!(big && mid && align && touch && turn);
    var surgePct = barRangePct(s.h, s.l, s.c, i);
    var surgeHit = !!(longSide && surgePct !== null && surgePct > SURGE_RANGE_MAX);
    if (surgeHit) core = false;

    var gaps = { 20: (c / m[20] - 1.0) * 100.0, 60: (c / m[60] - 1.0) * 100.0 };
    var nearP = Math.abs(gaps[20]) <= Math.abs(gaps[60]) ? 20 : 60;
    var nearGap = gaps[nearP];
    var near = !!(big && !core && Math.abs(nearGap) <= MA_NEAR_GAP && !surgeHit);
    var vol = volumeSurge(s.v, s.t, i, interval, nowTs);

    var out = {
      strategy: longSide ? "ma_long" : "ma_short", side: longSide ? "long" : "short",
      match: core, core: core,
      cond: { T: !!big, M: !!mid, A: !!align, P: !!touch, C: !!turn },
      price: c, prev_close: s.c[i - 1], ma: m, touch: touch, turn_txt: turnTxt,
      upper_wick: longSide ? null : rnd(upperWick, 4),
      gap_ma20: rnd(gaps[20], 4), gap_ma60: rnd(gaps[60], 4),
      near_gap: rnd(nearGap, 4), near_ma: nearP, near: near,
      surge_blocked: surgeHit, surge_pct: rnd(surgePct, 4),
      plan: tradePlan(side, c, m),
      vol_ratio: vol.ratio, vol_raw: vol.raw, vol_frac: vol.frac, vol_state: vol.state,
      last_t: s.t[i], volume: s.v[i]
    };
    if (seriesN > 0) {
      var start = Math.max(0, n - seriesN);
      var ser = {
        t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
        l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6)
      };
      for (var mp = 0; mp < MA_PERIODS.length; mp++) {
        var pd = MA_PERIODS[mp];
        ser["ma" + pd] = sliceRnd(mas[pd], start);
      }
      out.series = ser;
    }
    return out;
  }

  /* ------------------------------------------------- 5. 공구리직각선 */
  function gongguriLines(highs, lows, p2) {
    p2 = p2 || GG_P2;
    var n = highs.length, tops = new Array(n), btms = new Array(n);
    for (var z = 0; z < n; z++) { tops[z] = null; btms[z] = null; }
    if (n < p2 + 2) return { tops: tops, btms: btms };
    var boxSpan = p2 - 2, newH = null, since = null, curTop = null, curBtm = null;
    for (var i = 0; i < n; i++) {
      if (i >= p2) {
        var htPrev = -Infinity;
        for (var j = i - p2; j < i; j++) if (highs[j] > htPrev) htPrev = highs[j];
        if (highs[i] > htPrev) { newH = highs[i]; since = 0; }
        else if (since !== null) since += 1;
      }
      if (since !== null && i >= p2 - 1) {
        var hi13 = -Infinity, hi14 = -Infinity, lo = Infinity;
        for (var a = i - boxSpan + 1; a <= i; a++) if (highs[a] > hi13) hi13 = highs[a];
        for (var b = i - p2 + 1; b <= i; b++) {
          if (highs[b] > hi14) hi14 = highs[b];
          if (lows[b] < lo) lo = lows[b];
        }
        if (since === boxSpan && hi13 < hi14) { curTop = newH; curBtm = lo; }
      }
      tops[i] = curTop; btms[i] = curBtm;
    }
    return { tops: tops, btms: btms };
  }

  function brkPlan(entry, cands) {
    var usable = cands.filter(function (x) {
      return x[1] !== null && x[1] !== undefined && x[1] > 0 && x[1] < entry * 0.997;
    });
    var clamped = false, riskPct, sl, basis;
    if (usable.length) {
      var pick = usable[0];
      for (var i = 1; i < usable.length; i++) if (usable[i][1] > pick[1]) pick = usable[i];
      basis = pick[0]; sl = pick[1];
      riskPct = (entry - sl) / entry * 100.0;
      if (riskPct < GG_PLAN_TIGHT || riskPct > GG_PLAN_WIDE) {
        riskPct = riskPct < GG_PLAN_TIGHT ? GG_PLAN_CLAMP[0] : GG_PLAN_CLAMP[1];
        sl = entry * (1 - riskPct / 100.0);
        basis = pick[0] + " 보정";
        clamped = true;
      }
    } else {
      riskPct = GG_PLAN_CLAMP[0];
      sl = entry * (1 - riskPct / 100.0);
      basis = "기본 " + riskPct.toFixed(1) + "%";
    }
    var baseRiskPct = riskPct;
    riskPct = baseRiskPct * SL_MULT;
    sl = entry * (1 - riskPct / 100.0);
    var risk = entry - sl;
    var tp1 = entry + GG_RR[0] * risk, tp2 = entry + GG_RR[1] * risk;
    var lev = leverageFor(riskPct);
    return {
      position: "LONG", position_kr: "매수",
      entry: rnd(entry), sl: rnd(sl), tp1: rnd(tp1), tp2: rnd(tp2),
      risk_pct: rnd(riskPct, 4), sl_base_pct: rnd(baseRiskPct, 4), sl_mult: SL_MULT,
      tp1_pct: rnd((tp1 / entry - 1.0) * 100.0, 4), tp2_pct: rnd((tp2 / entry - 1.0) * 100.0, 4),
      lev: lev, loss_pct: rnd(riskPct * lev, 3), rr1: GG_RR[0], rr2: GG_RR[1],
      sl_basis: basis, sl_clamped: !!clamped
    };
  }
  function gongguriPlan(entry, top, btm, mae) {
    return brkPlan(entry, [
      ["직각선", top !== null && top !== undefined ? top * 0.985 : null],
      ["매매선", mae !== null && mae !== undefined ? mae * 0.997 : null],
      ["박스하단", btm !== null && btm !== undefined ? btm * 0.995 : null]
    ]);
  }
  function ichimokuPlan(entry, tenkan, kijun, bb40Up, spanA, spanB) {
    var cloud = (spanA !== null && spanA !== undefined && spanB !== null && spanB !== undefined)
      ? Math.max(spanA, spanB) : null;
    return brkPlan(entry, [
      ["전환선", tenkan !== null && tenkan !== undefined ? tenkan * 0.997 : null],
      ["기준선", kijun !== null && kijun !== undefined ? kijun * 0.997 : null],
      ["BB40", bb40Up !== null && bb40Up !== undefined ? bb40Up * 0.995 : null],
      ["구름", cloud !== null ? cloud * 0.997 : null]
    ]);
  }
  function bbEnvPlan(entry, lines, lows) {
    var ups = lines.filter(function (v) { return v !== null && v !== undefined; });
    var support = ups.length ? Math.max.apply(null, ups) : null;
    var low3 = (lows && lows.length >= 3) ? Math.min.apply(null, lows.slice(-3)) : null;
    return brkPlan(entry, [
      ["4선 지지", support !== null ? support * 0.995 : null],
      ["3봉 저점", low3 !== null ? low3 * 0.998 : null]
    ]);
  }

  function analyzeGongguri(candles, seriesN, interval, nowTs) {
    seriesN = seriesN || 0; interval = interval || "5m";
    var n = candles.length;
    if (n < 60) return null;
    var s = seriesOf(candles);
    var gl = gongguriLines(s.h, s.l);
    var tops = gl.tops, btms = gl.btms, mae = rollingMid(s.h, s.l, GG_MAE);
    var i = n - 1, top = tops[i], btm = btms[i], maeI = mae[i];
    var price = s.c[i], prev = s.c[i - 1];
    var vol = volumeSurge(s.v, s.t, i, interval, nowTs);
    var boxOk = !!(top !== null && btm !== null && top > btm);
    var out = {
      strategy: "gongguri", match: false, core: false, price: price, prev_close: prev,
      top: top, btm: btm, mae: maeI,
      box_pct: (top && btm && top > 0) ? (top - btm) / top * 100.0 : null,
      box_ok: boxOk, ext: null, fresh: null, breakout: false, touch: false, above: false,
      above_mae: !!(maeI !== null && price > maeI),
      vol_ok: !!(vol.ratio !== null && vol.ratio >= VOL_SURGE_MULT),
      cond: { T: false, B: false, H: false, M: false, V: false, E: false },
      near: false, plan: null,
      vol_ratio: vol.ratio, vol_raw: vol.raw, vol_frac: vol.frac, vol_state: vol.state,
      last_t: s.t[i], volume: s.v[i]
    };
    if (!boxOk) {
      if (seriesN > 0) out.series = ggSeries(s, tops, btms, mae, seriesN);
      return out;
    }
    var ext = (price / top - 1.0) * 100.0, above = price > top;
    var breakoutIdx = null;
    for (var k = Math.max(1, i - GG_FRESH_BARS + 1); k <= i; k++) {
      if (s.c[k - 1] <= top && s.c[k] > top) breakoutIdx = k;
    }
    var fresh = breakoutIdx !== null ? (i - breakoutIdx) : null;
    var touch = !!(above && s.l[i] <= top * (1.0 + GG_TOUCH_TOL));
    var brokeNow = !!(above && prev <= top);
    var hold = !!(above && fresh !== null && touch);
    var surgePct = barRangePct(s.h, s.l, s.c, i);
    var surgeHit = surgePct !== null && surgePct > SURGE_RANGE_MAX;
    var match = !!(above && (brokeNow || hold) && (out.vol_ok || out.above_mae) &&
      ext <= GG_MAX_EXT && !surgeHit);
    out.match = match; out.core = match; out.ext = ext; out.fresh = fresh;
    out.breakout = brokeNow; out.touch = touch; out.above = above;
    out.cond = { T: true, B: brokeNow, H: touch, M: out.above_mae, V: out.vol_ok, E: ext <= GG_MAX_EXT };
    out.near = !!((!match) && (-GG_NEAR_BELOW <= ext && ext <= GG_MAX_EXT) && !surgeHit);
    out.surge_blocked = surgeHit; out.surge_pct = rnd(surgePct, 4);
    out.plan = gongguriPlan(price, top, btm, maeI);
    if (seriesN > 0) out.series = ggSeries(s, tops, btms, mae, seriesN);
    return out;
  }
  function ggSeries(s, tops, btms, mae, seriesN) {
    var n = s.c.length, start = Math.max(0, n - seriesN);
    var tenkan = rollingMid(s.h, s.l, 9);
    var spanARaw = new Array(n), spanBRaw = rollingMid(s.h, s.l, 52);
    for (var k = 0; k < n; k++) {
      spanARaw[k] = (tenkan[k] !== null && mae[k] !== null) ? (tenkan[k] + mae[k]) / 2.0 : null;
    }
    return {
      t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
      l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6),
      top: sliceRnd(tops, start), btm: sliceRnd(btms, start), mae: sliceRnd(mae, start),
      spanA: nullSafeShift(spanARaw, start, n, 26), spanB: nullSafeShift(spanBRaw, start, n, 26)
    };
  }

  /* ------------------------------------------------- 6. 단테세력선 */
  function ema(values, period) {
    var n = values.length, out = new Array(n);
    for (var i = 0; i < n; i++) out[i] = null;
    if (n < period || period <= 0) return out;
    var seed = 0.0;
    for (var a = 0; a < period; a++) seed += values[a];
    seed = seed / period;
    out[period - 1] = seed;
    var k = 2.0 / (period + 1.0), prev = seed;
    for (var t = period; t < n; t++) {
      prev = values[t] * k + prev * (1.0 - k);
      out[t] = prev;
    }
    return out;
  }
  function stdevPop(values, period) {
    var n = values.length, out = new Array(n);
    for (var i = 0; i < n; i++) out[i] = null;
    for (var t = period - 1; t < n; t++) {
      var m = 0.0, v = 0.0;
      for (var a = t - period + 1; a <= t; a++) m += values[a];
      m = m / period;
      for (var b = t - period + 1; b <= t; b++) v += (values[b] - m) * (values[b] - m);
      out[t] = Math.sqrt(v / period);
    }
    return out;
  }
  function danteValues(highs, lows, closes, period, mult, shift, extra) {
    period = period || DANTE_PERIOD; mult = mult === undefined ? DANTE_MULT : mult;
    shift = shift === undefined ? DANTE_SHIFT : shift; extra = extra || 0;
    var n = closes.length, total = n + Math.max(0, extra), out = new Array(total);
    for (var z = 0; z < total; z++) out[z] = null;
    if (n < period + 1) return out;
    var typical = new Array(n);
    for (var i = 0; i < n; i++) typical[i] = (highs[i] + lows[i] + closes[i]) / 3.0;
    var e = ema(closes, period), sd = stdevPop(typical, period), raw = new Array(n);
    for (var r = 0; r < n; r++) {
      raw[r] = (e[r] !== null && sd[r] !== null) ? e[r] + mult * sd[r] : null;
    }
    for (var j = 0; j < total; j++) {
      var src = j - shift;
      if (src >= 0 && src < n) out[j] = raw[src];
    }
    return out;
  }
  function dantePlan(entry, dante, low3) {
    var lineSl = (dante !== null && dante !== undefined) ? dante * 0.995 : null;
    var lowSl = (low3 !== null && low3 !== undefined) ? low3 * 0.998 : null;
    if (lineSl !== null && lowSl !== null && lowSl >= lineSl) lowSl = null;
    return brkPlan(entry, [["단테세력선", lineSl], ["3봉 저점", lowSl]]);
  }
  function analyzeDante(candles, seriesN, interval, nowTs) {
    seriesN = seriesN || 0; interval = interval || "5m";
    var n = candles.length;
    if (n < DANTE_PERIOD + DANTE_SHIFT + 5) return null;
    var s = seriesOf(candles);
    var dante = danteValues(s.h, s.l, s.c, DANTE_PERIOD, DANTE_MULT, DANTE_SHIFT, DANTE_FUTURE);
    var i = n - 1, cur = dante[i], prevD = dante[i - 1];
    var price = s.c[i], prev = s.c[i - 1];
    var vol = volumeSurge(s.v, s.t, i, interval, nowTs);
    var out = {
      strategy: "dante", match: false, core: false, price: price, prev_close: prev,
      dante: cur, dante_prev: prevD, ext: null, fresh: null, breakout: false, hold: false,
      above: false, vol_ok: !!(vol.ratio !== null && vol.ratio >= VOL_SURGE_MULT),
      cond: { S: false, B: false, H: false, V: false, E: false },
      near: false, plan: null,
      vol_ratio: vol.ratio, vol_raw: vol.raw, vol_frac: vol.frac, vol_state: vol.state,
      last_t: s.t[i], volume: s.v[i]
    };
    if (cur === null || prevD === null) {
      if (seriesN > 0) out.series = danteSeries(s, seriesN);
      return out;
    }
    var above = price > cur, ext = (price / cur - 1.0) * 100.0;
    var breakoutIdx = null;
    for (var k = Math.max(1, i - DANTE_FRESH_BARS + 1); k <= i; k++) {
      if (dante[k] === null || dante[k - 1] === null) continue;
      if (s.c[k - 1] <= dante[k - 1] && s.c[k] > dante[k]) breakoutIdx = k;
    }
    var fresh = breakoutIdx !== null ? (i - breakoutIdx) : null;
    var brokeNow = !!(above && prev <= prevD);
    var hold = !!(above && fresh !== null && ext <= DANTE_HOLD_TOL && price > s.o[i]);
    var surgePct = barRangePct(s.h, s.l, s.c, i);
    var surgeHit = surgePct !== null && surgePct > SURGE_RANGE_MAX;
    var match = !!(above && (brokeNow || hold) && out.vol_ok && ext <= DANTE_MAX_EXT && !surgeHit);
    var low3 = s.l.length >= 3 ? Math.min.apply(null, s.l.slice(-3)) : null;
    out.match = match; out.core = match; out.ext = ext; out.fresh = fresh;
    out.breakout = brokeNow; out.hold = hold; out.above = above;
    out.cond = { S: above, B: brokeNow, H: hold, V: out.vol_ok, E: ext <= DANTE_MAX_EXT };
    out.near = !!((!match) && (-DANTE_NEAR_BELOW <= ext && ext <= DANTE_MAX_EXT) && !surgeHit);
    out.surge_blocked = surgeHit; out.surge_pct = rnd(surgePct, 4);
    out.plan = dantePlan(price, cur, low3);
    if (seriesN > 0) out.series = danteSeries(s, seriesN);
    return out;
  }
  function danteSeries(s, seriesN) {
    var n = s.c.length, start = Math.max(0, n - seriesN);
    var dante = danteValues(s.h, s.l, s.c, DANTE_PERIOD, DANTE_MULT, DANTE_SHIFT, DANTE_FUTURE);
    var arr = [];
    for (var k = start; k < n + DANTE_FUTURE; k++) arr.push(rnd(dante[k]));
    return {
      t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
      l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6),
      dante: arr, future: DANTE_FUTURE
    };
  }

  /* ---------------------------------------------- 7. 과열숏(R1) */
  function atr14(highs, lows, closes, period) {
    period = period || R1_ATR_PERIOD;
    var n = closes.length, out = new Array(n);
    for (var i = 0; i < n; i++) out[i] = null;
    if (n <= period) return out;
    var tr = new Array(n);
    tr[0] = 0.0;
    for (var k = 1; k < n; k++) {
      tr[k] = Math.max(highs[k] - lows[k], Math.abs(highs[k] - closes[k - 1]), Math.abs(lows[k] - closes[k - 1]));
    }
    var sum = 0.0;
    for (var a = 1; a <= period; a++) sum += tr[a];
    var prev = sum / period;
    out[period] = prev;
    for (var t = period + 1; t < n; t++) {
      prev = (prev * (period - 1) + tr[t]) / period;
      out[t] = prev;
    }
    return out;
  }
  function hourlyTrend(times, closes, bucket) {
    bucket = bucket || R1_BUCKET_SEC;
    var n = closes.length, out = new Array(n);
    for (var z = 0; z < n; z++) out[z] = false;
    if (n < 60) return out;
    var map = {}, keys = [];
    for (var i = 0; i < n; i++) {
      var b = Math.floor(times[i] / bucket) * bucket;
      if (map[b] === undefined) keys.push(b);
      map[b] = closes[i];
    }
    keys.sort(function (x, y) { return x - y; });
    if (keys.length < R1_EMA_SLOW + 1) return out;
    var bc = keys.map(function (b) { return map[b]; });
    var e20 = ema(bc, R1_EMA_FAST), e50 = ema(bc, R1_EMA_SLOW);
    var ends = keys.map(function (b) { return b + bucket; });
    var j = -1;
    for (var q = 0; q < n; q++) {
      var t = times[q];
      while (j + 1 < ends.length && ends[j + 1] <= t) j += 1;
      if (j >= R1_EMA_SLOW && e20[j] !== null && e50[j] !== null) {
        out[q] = bc[j] < e20[j] && e20[j] < e50[j];
      }
    }
    return out;
  }
  function overheatShortPlan(entry, atr) {
    var risk = atr ? R1_STOP_ATR * atr : 0.0;
    var riskPct = entry ? risk / entry * 100.0 : null;
    var lev = (riskPct !== null && riskPct * R1_LEV <= LEV_LOSS_CAP) ? R1_LEV : 1;
    return {
      position: "SHORT", position_kr: "매도",
      entry: rnd(entry), sl: entry ? rnd(entry + risk) : null, tp1: null, tp2: null,
      risk_pct: rnd(riskPct, 4), lev: lev, lev_capped: lev < R1_LEV,
      lev_loss_2x: riskPct !== null ? rnd(riskPct * R1_LEV, 3) : null,
      loss_pct: riskPct !== null ? rnd(riskPct * lev, 3) : null,
      sl_atr: R1_STOP_ATR, hold_bars: R1_HOLD_BARS, hold_hours: R1_HOLD_BARS * 5 / 60.0,
      kind: "tail", sl_basis: "+3×ATR14", sl_clamped: false
    };
  }
  function overheatShortItem(candles, rankPct, ret12, idx, seriesN, nowTs) {
    seriesN = seriesN || 0;
    var n = candles.length;
    if (n < 60) return null;
    var i = (idx === null || idx === undefined) ? n - 1 : idx;
    if (i < 1 || i >= n) return null;
    var s = seriesOf(candles);
    var bb = bollinger(s.c, 20, 2.0);
    var atrArr = atr14(s.h, s.l, s.c);
    var trend = hourlyTrend(s.t, s.c);
    var price = s.c[i], atr = atrArr[i];
    var rankOk = !!(rankPct !== null && rankPct !== undefined && rankPct >= R1_RANK_PCT);
    var bbOk = !!(bb.up[i] !== null && price >= bb.up[i]);
    var cond = { R: rankOk, H: !!trend[i], B: bbOk, A: atr !== null };
    var match = !!(rankOk && cond.H && bbOk && atr !== null);
    var missing = [];
    if (!rankOk) missing.push("순위");
    if (!cond.H) missing.push("1h 역배열");
    if (!bbOk) missing.push("BB 상단");

    var out = {
      strategy: "overheat_short", match: match, core: match, price: price, prev_close: s.c[i - 1],
      rank_pct: rankPct !== null && rankPct !== undefined ? Math.round(rankPct * 10) / 10 : null,
      ret_1h: ret12 !== null && ret12 !== undefined ? rnd(ret12, 4) : null,
      trend_dn: cond.H,
      bb_up: rnd(bb.up[i]), bb_mid: rnd(bb.mid[i]), bb_low: rnd(bb.low[i]),
      atr: rnd(atr), atr_pct: (atr !== null && price) ? rnd(atr / price * 100.0, 4) : null,
      hold_bars: R1_HOLD_BARS, hold_hours: R1_HOLD_BARS * 5 / 60.0,
      cond: cond, missing: missing, near: !!((!match) && rankOk),
      vol_ratio: null, vol_state: null, last_t: s.t[i], volume: s.v[i],
      basis: (idx === null || idx === undefined) ? "live" : "prev_bar",
      plan: match ? overheatShortPlan(price, atr) : null
    };
    if (seriesN > 0) {
      var start = Math.max(0, n - seriesN);
      var tenkan = rollingMid(s.h, s.l, 9), kijun = rollingMid(s.h, s.l, 26);
      var spanARaw = new Array(n), spanBRaw = rollingMid(s.h, s.l, 52);
      for (var k = 0; k < n; k++) {
        spanARaw[k] = (tenkan[k] !== null && kijun[k] !== null) ? (tenkan[k] + kijun[k]) / 2.0 : null;
      }
      out.series = {
        t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
        l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6),
        bb_up: sliceRnd(bb.up, start), bb_mid: sliceRnd(bb.mid, start), bb_low: sliceRnd(bb.low, start),
        spanA: nullSafeShift(spanARaw, start, n, 26), spanB: nullSafeShift(spanBRaw, start, n, 26)
      };
      for (var mp = 0; mp < MA_PERIODS.length; mp++) {
        var pd = MA_PERIODS[mp];
        out.series["ma" + pd] = sliceRnd(sma(s.c, pd), start);
      }
    }
    return out;
  }
  function overheatShortScan(candlesBySymbol, idx) {
    var rets = {}, lastT = {}, need = {};
    Object.keys(candlesBySymbol).forEach(function (sym) {
      var candles = candlesBySymbol[sym];
      if (!candles || candles.length < 60) return;
      var i = (idx === null || idx === undefined) ? candles.length - 1 : idx;
      if (i - R1_LOOKBACK_BARS < 0 || i >= candles.length) return;
      var c0 = num(candles[i].c), cb = num(candles[i - R1_LOOKBACK_BARS].c);
      if (c0 <= 0 || cb <= 0) return;
      rets[sym] = (c0 / cb - 1.0) * 100.0;
      lastT[sym] = parseInt(candles[i].t || 0, 10);
      need[sym] = i;
    });
    var syms = Object.keys(rets);
    if (!syms.length) return {};
    var refT = -Infinity;
    syms.forEach(function (s) { if (lastT[s] > refT) refT = lastT[s]; });
    var live = syms.filter(function (s) { return lastT[s] === refT; });
    if (live.length < R1_MIN_SYMBOLS) return {};
    var arr = live.map(function (s) { return rets[s]; });
    var out = {};
    live.forEach(function (sym) {
      var v = rets[sym];
      var pct = arr.filter(function (x) { return x <= v; }).length / arr.length * 100.0;
      var item = overheatShortItem(candlesBySymbol[sym], pct, v, need[sym]);
      if (item) out[sym] = item;
    });
    return out;
  }
  function overheatShortCandidates(candlesBySymbol) {
    var out = overheatShortScan(candlesBySymbol, null);
    var prevInput = {};
    Object.keys(candlesBySymbol).forEach(function (s) {
      var c = candlesBySymbol[s];
      if (c && c.length > 60) prevInput[s] = c.slice(0, -1);
    });
    if (!Object.keys(prevInput).length) return out;
    var prev = overheatShortScan(prevInput, null);
    Object.keys(prev).forEach(function (sym) {
      var item = prev[sym];
      if (out[sym] || !item.match) return;
      var candles = candlesBySymbol[sym] || [];
      var liveClose = candles.length ? num(candles[candles.length - 1].c) : 0.0;
      var bbUp = item.bb_up, atr = item.atr;
      if (liveClose <= 0 || !bbUp || atr === null || atr === undefined) return;
      if (liveClose < bbUp) return;
      var plan = overheatShortPlan(liveClose, atr);
      if (liveClose > plan.sl) return;
      var copy = Object.assign({}, item);
      copy.price = liveClose; copy.plan = plan; copy.basis = "prev_bar";
      copy.bb_gap = (liveClose / bbUp - 1.0) * 100.0;
      out[sym] = copy;
    });
    return out;
  }

  /* ------------------------------------- 8. 일목 눌림 숏(ichi_pullback) */
  function ichiPullbackPlan(entry, kijun, atr) {
    /* 숏: 손절 = max(기준선, 진입가 + 1.5×ATR14) → 손절폭 0.8~3.0% 보정 후 ×2, 목표 1.5R·2.5R */
    var atrSl = atr ? entry + ICHI_PLAN_ATR * atr : null;
    var refs = [];
    if (kijun !== null && kijun !== undefined && kijun > entry) refs.push(["기준선", kijun]);
    if (atrSl !== null && atrSl > entry) refs.push(["ATR 1.5배", atrSl]);
    var basis, baseRiskPct;
    if (refs.length) {
      var pick = refs[0];
      for (var r = 1; r < refs.length; r++) if (refs[r][1] > pick[1]) pick = refs[r];
      basis = pick[0];
      baseRiskPct = (pick[1] - entry) / entry * 100.0;
    } else {
      basis = "기본";
      baseRiskPct = ICHI_PLAN_CLAMP[0];
    }
    var clamped = false;
    if (baseRiskPct < PLAN_TIGHT || baseRiskPct > ICHI_PLAN_CLAMP[1]) {
      baseRiskPct = baseRiskPct < PLAN_TIGHT ? ICHI_PLAN_CLAMP[0] : ICHI_PLAN_CLAMP[1];
      basis = basis + " 보정";
      clamped = true;
    }
    var riskPct = baseRiskPct * SL_MULT;
    var sl = entry * (1.0 + riskPct / 100.0);
    var risk = Math.abs(sl - entry);
    var tp1 = entry - RR_TARGETS[0] * risk;
    var tp2 = entry - RR_TARGETS[1] * risk;
    var lev = leverageFor(riskPct);
    return {
      position: "SHORT", position_kr: "매도",
      entry: rnd(entry), sl: rnd(sl), tp1: rnd(tp1), tp2: rnd(tp2),
      risk_pct: rnd(riskPct, 4), sl_base_pct: rnd(baseRiskPct, 4), sl_mult: SL_MULT,
      tp1_pct: rnd((tp1 / entry - 1.0) * 100.0, 4), tp2_pct: rnd((tp2 / entry - 1.0) * 100.0, 4),
      lev: lev, loss_pct: rnd(riskPct * lev, 3), rr1: RR_TARGETS[0], rr2: RR_TARGETS[1],
      sl_basis: basis, sl_clamped: !!clamped,
      hold_bars: 96, hold_hours: 8
    };
  }

  function analyzeIchiPullback(candles, seriesN, interval, nowTs) {
    seriesN = seriesN || 0; interval = interval || "5m";
    var n = candles.length;
    if (n < 60) return null;
    var s = seriesOf(candles);
    var tenkan = rollingMid(s.h, s.l, ICHI_TENKAN);
    var kijun = rollingMid(s.h, s.l, ICHI_KIJUN);
    var spanBRaw = rollingMid(s.h, s.l, ICHI_SPAN_B);
    var spanARaw = new Array(n);
    for (var a0 = 0; a0 < n; a0++) {
      spanARaw[a0] = (tenkan[a0] !== null && kijun[a0] !== null) ? (tenkan[a0] + kijun[a0]) / 2.0 : null;
    }
    var atrArr = atr14(s.h, s.l, s.c);
    var i = n - 1;
    if (tenkan[i] === null || kijun[i] === null) return null;

    /* D — 데드크로스(최근 24봉 안 하향 돌파) + 지금도 전환선 < 기준선 */
    var crossIdx = null;
    for (var q = i; q >= Math.max(i - ICHI_CROSS_LOOK, 1); q--) {
      if (q < 1) break;
      if (tenkan[q] === null || kijun[q] === null || tenkan[q - 1] === null || kijun[q - 1] === null) continue;
      if (tenkan[q - 1] >= kijun[q - 1] && tenkan[q] < kijun[q]) { crossIdx = q; break; }
    }
    var dead = tenkan[i] < kijun[i];
    var crossAge = crossIdx === null ? null : i - crossIdx;
    var D = !!(dead && crossAge !== null);

    /* B — 전환선 상향 돌파 (0~1봉 안) + 지금도 전환선 위 */
    var breakIdx = null;
    for (var q2 = i; q2 > i - ICHI_FRESH_BARS; q2--) {
      if (q2 < 1 || tenkan[q2] === null || tenkan[q2 - 1] === null) continue;
      if (s.c[q2 - 1] <= tenkan[q2 - 1] && s.c[q2] > tenkan[q2]) { breakIdx = q2; break; }
    }
    var breakAge = breakIdx === null ? null : i - breakIdx;
    var hold = !!(tenkan[i] !== null && s.c[i] > tenkan[i]);
    /* 돌파는 데드크로스 '이후' 봉이어야 한다(같은 봉 포함) */
    var afterCross = !!(breakIdx !== null && crossIdx !== null && breakIdx >= crossIdx);
    var B = !!(breakAge !== null && hold && afterCross);

    var price = s.c[i];
    var ext = tenkan[i] ? (price / tenkan[i] - 1.0) * 100.0 : null;
    var gap = tenkan[i] ? (tenkan[i] - price) / tenkan[i] * 100.0 : null;
    var X = !!(ext !== null && ext > ICHI_MAX_EXT);
    var match = !!(D && B && !X);
    var near = !!(D && !match && gap !== null && price < tenkan[i] && gap <= ICHI_NEAR_BELOW);

    var atr = atrArr[i];
    var vol = volumeSurge(s.v, s.t, i, interval, nowTs);
    var out = {
      strategy: "ichi_pullback", match: match, core: match,
      cond: { D: D, B: B, S: hold, X: X },
      price: price, prev_close: i >= 1 ? s.c[i - 1] : null,
      tenkan: tenkan[i], kijun: kijun[i],
      spanA: i >= ICHI_KIJUN ? spanARaw[i - ICHI_KIJUN] : null,
      spanB: i >= ICHI_KIJUN ? spanBRaw[i - ICHI_KIJUN] : null,
      dead_cross: dead, cross_age: crossAge, break_age: breakAge,
      ext: ext, gap: gap, near: near,
      atr: atr, atr_pct: (atr !== null && price) ? rnd(atr / price * 100.0, 4) : null,
      vol_ratio: vol.ratio, vol_raw: vol.raw, vol_frac: vol.frac, vol_state: vol.state,
      last_t: s.t[i], volume: s.v[i],
      surge_blocked: false, surge_pct: rnd(barRangePct(s.h, s.l, s.c, i), 4),
      plan: ichiPullbackPlan(price, kijun[i], atr)
    };
    if (seriesN > 0) {
      var start = Math.max(0, n - seriesN);
      out.series = {
        t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
        l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6),
        tenkan: sliceRnd(tenkan, start), kijun: sliceRnd(kijun, start),
        spanA: nullSafeShift(spanARaw, start, n, ICHI_KIJUN),
        spanB: nullSafeShift(spanBRaw, start, n, ICHI_KIJUN)
      };
      out.cross_idx = (crossIdx !== null && crossIdx >= start) ? crossIdx - start : null;
      out.break_idx = (breakIdx !== null && breakIdx >= start) ? breakIdx - start : null;
    }
    return out;
  }

  /* ------------------------------------------------------- 9. 수급 급증 */
  function supplyCandleStats(candles, interval, nowTs) {
    var sec = INTERVAL_SEC[interval || "5m"] || 300;
    var now = (nowTs || Date.now() / 1000);
    var rows = [];
    (candles || []).forEach(function (c) { if (num(c.t) + sec <= now + 1) rows.push(c); });
    if (rows.length < SUPPLY_LOOKBACK + 2) return null;
    var sums = rows.map(function (c) { return num(c.sum); });
    var closes = rows.map(function (c) { return num(c.c); });
    var base = 0;
    for (var i = sums.length - SUPPLY_LOOKBACK - 1; i < sums.length - 1; i++) base += sums[i];
    base = base / SUPPLY_LOOKBACK;
    if (base <= 0) return null;
    var last = sums[sums.length - 1];
    var prev = closes[closes.length - 2];
    return {
      surge: last / base, turnover: last, base: base,
      chg: prev > 0 ? ((closes[closes.length - 1] / prev - 1.0) * 100.0) : 0.0,
      price: closes[closes.length - 1], last_t: num(rows[rows.length - 1].t)
    };
  }

  function supplyScore(surge, strength) {
    if (surge === null || surge === undefined) return null;
    var mult = 1.0;
    if (strength !== null && strength !== undefined && strength > 0) {
      mult = Math.min(Math.max(strength / 100.0, SUPPLY_STRENGTH_FLOOR / 100.0),
                      SUPPLY_STRENGTH_CAP / 100.0);
    }
    return surge * mult;
  }

  /* 5분 체결강도 — 최근 5분 체결(1,000건씩 최대 3페이지) 매수/매도 체결량 비율.
     limit=100 한 번은 1초 안팎 스냅샷이라 값이 요동쳐, 창을 채운 표본으로 계산한다. */
  function fetchSupplyStrength(contract, nowTs) {
    var now = nowTs || Date.now() / 1000;
    var since = now - SUPPLY_TRADE_WINDOW;
    var to = now;
    var got = [];
    function page(n) {
      if (n >= SUPPLY_TRADE_PAGES) return Promise.resolve(got);
      return getJSON("/trades", { contract: contract, from: Math.floor(since),
                                  to: Math.floor(to), limit: SUPPLY_TRADE_LIMIT }, 5000)
        .then(function (trades) {
          if (!Array.isArray(trades) || !trades.length) return got;
          got = got.concat(trades);
          var oldest = null;
          trades.forEach(function (t) {
            var v = num(t.create_time_ms) || (num(t.create_time) * 1000);
            if (oldest === null || v < oldest) oldest = v;
          });
          if (oldest === null || oldest / 1000 <= since + 0.5) return got;
          to = oldest / 1000 - 0.001;
          return page(n + 1);
        });
    }
    return page(0).then(function (all) {
      if (!all.length) return null;
      return strengthOf(all);
    });
  }

  function analyzeSupply(candles, seriesN, nowTs) {
    var st = supplyCandleStats(candles, "5m", nowTs);
    if (!st) return null;
    var base = (seriesN > 0) ? analyze(candles, seriesN, "5m", nowTs) : null;
    var out = base ? Object.assign({}, base) : {};
    out.strategy = "supply_surge";
    out.match = st.surge >= SUPPLY_RATIO_MIN;
    out.core = out.match;
    out.cond = { S: out.match, B: false, A: false };
    out.price = st.price;
    out.surge = st.surge;
    out.turnover_5m = st.turnover;
    out.base_5m = st.base;
    out.chg5m = st.chg;
    out.strength = null;
    out.sup_score = supplyScore(st.surge, null);
    out.last_t = st.last_t;
    out.vol_ratio = null;
    out.vol_state = null;
    out.surge_blocked = false;
    out.surge_pct = null;
    out.plan = null;
    return out;
  }

  /* ---------------------------------------- 9·10. 설거지 숏 / TOP5 초단타 숏 */
  function candleChgPct(candles) {
    if (!candles || candles.length < 2) return null;
    var prev = num(candles[candles.length - 2].c);
    var cur = num(candles[candles.length - 1].c);
    return prev > 0 ? ((cur / prev - 1.0) * 100.0) : null;
  }

  function maOf(candles, period) {
    var closes = (candles || []).map(function (c) { return num(c.c); });
    if (closes.length < period) return null;
    var sum = 0;
    for (var i = closes.length - period; i < closes.length; i++) sum += closes[i];
    return sum / period;
  }

  function maBreak(candles, period) {
    var closes = (candles || []).map(function (c) { return num(c.c); });
    if (closes.length < period + 1) return null;
    var curMa = 0, prevMa = 0;
    for (var i = closes.length - period; i < closes.length; i++) curMa += closes[i];
    for (var j = closes.length - period - 1; j < closes.length - 1; j++) prevMa += closes[j];
    curMa = curMa / period; prevMa = prevMa / period;
    var cur = closes[closes.length - 1], prev = closes[closes.length - 2];
    return {
      ma: curMa, prev_ma: prevMa, prev: prev, cur: cur,
      broke: !!(prev >= prevMa && cur < curMa),
      gap: curMa > 0 ? ((cur / curMa - 1.0) * 100.0) : null
    };
  }

  function dailyPumpStats(candles1d) {
    if (!candles1d || candles1d.length < 5) return null;
    var highs = candles1d.map(function (c) { return num(c.h); });
    var closes = candles1d.map(function (c) { return num(c.c); });
    var base = closes[closes.length - 4];
    var high72 = Math.max(highs[highs.length - 3], highs[highs.length - 2], highs[highs.length - 1]);
    var rise72 = base > 0 ? ((high72 / base - 1.0) * 100.0) : null;
    var chg3d = closes[closes.length - 4] > 0 ? ((closes[closes.length - 1] / closes[closes.length - 4] - 1.0) * 100.0) : null;
    var ma2 = maOf(candles1d, 2), ma7 = maOf(candles1d, 7), ma15 = maOf(candles1d, 15);
    return {
      rise72: rise72, chg3d: chg3d, ma2: ma2, ma7: ma7, ma15: ma15,
      align: !!(ma2 !== null && ma7 !== null && ma15 !== null && ma2 > ma7 && ma7 > ma15),
      high72: high72, base: base
    };
  }

  function analyzeDish(c5, c15, c1d, row) {
    if (!c5 || c5.length < 10) return null;
    var pump = dailyPumpStats(c1d);
    if (!pump) return null;
    var chg5 = candleChgPct(c5);
    var chg24 = num((row || {}).change);
    var high24 = num((row || {}).high24), low24 = num((row || {}).low24);
    var rise24 = low24 > 0 ? ((high24 / low24 - 1.0) * 100.0) : null;
    var S1 = !!(pump.rise72 !== null && pump.rise72 >= DISH_RISE72_MIN && pump.align
                && chg5 !== null && chg5 <= -DISH_CRASH_MIN);
    var S3 = !!(rise24 !== null && rise24 >= DISH_RISE24_MIN && chg5 !== null && chg5 <= -DISH_CRASH_MIN);
    var mb = c15 ? maBreak(c15, DISH_MA_PERIOD) : null;
    return {
      strategy: "dish_short",
      price: num(c5[c5.length - 1].c),
      cond: { S1: S1, S2: false, S3: S3, S4: !!(mb && mb.broke) },
      match: false,
      rise72: pump.rise72, chg3d: pump.chg3d, chg24: chg24, rise24: rise24,
      chg5m: chg5, align: pump.align,
      ma2: pump.ma2, ma7: pump.ma7, ma15: pump.ma15,
      ma60: mb ? mb.ma : null, gap_ma60: mb ? mb.gap : null,
      rank3d: null, rank3d_pct: null,
      vol_ratio: null, vol_state: null, surge_blocked: false, surge_pct: null,
      plan: null
    };
  }

  function analyzeScalp(c5, row) {
    if (!c5 || c5.length < 20) return null;
    var chg5 = candleChgPct(c5);
    var chg24 = num((row || {}).change);
    var high24 = num((row || {}).high24), low24 = num((row || {}).low24);
    var rise24 = low24 > 0 ? ((high24 / low24 - 1.0) * 100.0) : null;
    var S3 = !!(rise24 !== null && rise24 >= SCALP_RISE24_MIN && chg5 !== null && chg5 <= -SCALP_CRASH_MIN);
    var mb = maBreak(c5, SCALP_MA_PERIOD);
    return {
      strategy: "scalp_short",
      price: num(c5[c5.length - 1].c),
      cond: { S2: false, S3: S3, S4: !!(mb && mb.broke) },
      match: false,
      chg24: chg24, rise24: rise24, chg5m: chg5,
      ma10: mb ? mb.ma : null, gap_ma10: mb ? mb.gap : null,
      rank24: null, rank24_pct: null,
      vol_ratio: null, vol_state: null, surge_blocked: false, surge_pct: null,
      plan: null
    };
  }

  /* ------------------------------------------- 11. 대장주 롱(leader_long) */
  /* 해당 봉 거래량 ÷ 직전 300봉 평균 — 진행 중인 봉은 경과 비율로 보정한다. */
  function leaderVolume(vols, times, i, nowTs) {
    if (i - LEADER_VOL_LOOKBACK < 0) return { ratio: null, raw: null, frac: null, state: "na" };
    var base = 0.0;
    for (var j = i - LEADER_VOL_LOOKBACK; j < i; j++) base += vols[j];
    base = base / LEADER_VOL_LOOKBACK;
    if (base <= 0) return { ratio: null, raw: null, frac: null, state: "na" };
    var raw = vols[i] / base;
    var now = (nowTs === undefined || nowTs === null) ? Date.now() / 1000 : nowTs;
    var frac = times[i] ? (now - times[i]) / 300 : 1.0;
    if (frac >= 0.98) frac = 1.0;
    frac = Math.max(0.02, Math.min(1.0, frac));
    var ratio = raw / frac;
    var state = frac < VOL_EARLY_FRAC ? "pending" : (ratio >= LEADER_VOL_MULT ? "ok" : "low");
    return { ratio: ratio, raw: raw, frac: frac, state: state };
  }

  function analyzeLeader(candles, row, nowTs, seriesN) {
    if (!candles || candles.length < LEADER_MA_SLOW + 3) return null;
    var n = candles.length;
    var s = seriesOf(candles);
    var ma10 = sma(s.c, LEADER_MA_FAST), ma15 = sma(s.c, LEADER_MA_MID), ma30 = sma(s.c, LEADER_MA_SLOW);
    var chgNow = (n >= 2 && s.c[n - 2] > 0) ? ((s.c[n - 1] / s.c[n - 2] - 1.0) * 100.0) : null;
    var chgPrev = (n >= 3 && s.c[n - 3] > 0) ? ((s.c[n - 2] / s.c[n - 3] - 1.0) * 100.0) : null;
    /* L1 — 진행 봉이 먼저, 없으면 직전 완성 봉. 9·10번 급락 판정과 같은 '봉 하나 등락률' 기준. */
    var idx = null, bar = null;
    if (chgNow !== null && chgNow >= LEADER_SURGE_MIN) { idx = n - 1; bar = "current"; }
    else if (chgPrev !== null && chgPrev >= LEADER_SURGE_MIN) { idx = n - 2; bar = "prev"; }
    var L1 = (idx !== null);
    var vol = (idx !== null) ? leaderVolume(s.v, s.t, idx, nowTs)
                            : { ratio: null, raw: null, frac: null, state: "na" };
    var L3 = !!(ma10[n - 1] !== null && ma15[n - 1] !== null && ma30[n - 1] !== null &&
                ma10[n - 1] > ma15[n - 1] && ma15[n - 1] > ma30[n - 1]);
    var price = s.c[n - 1];
    var out = {
      strategy: "leader_long",
      price: price,
      cond: { L1: L1, L2: false, L3: L3 },
      match: false,
      chg5m: (bar === "prev" ? chgPrev : chgNow),
      chg5m_now: chgNow, chg5m_prev: chgPrev,
      surge_bar: bar,
      surge_chg: (idx === null ? null : (bar === "current" ? chgNow : chgPrev)),
      vol_ratio: vol.ratio, vol_raw: vol.raw, vol_frac: vol.frac, vol_state: vol.state,
      vol_pass: (vol.state === "ok"),
      rank24: null, rank24_pct: null, chg24: num((row || {}).change),
      ma10: ma10[n - 1], ma15: ma15[n - 1], ma30: ma30[n - 1], align: L3,
      surge_blocked: false, surge_pct: null,
      plan: null
    };
    if (seriesN > 0) {
      var start = Math.max(0, n - seriesN);
      out.series = {
        t: s.t.slice(start), o: sliceRnd(s.o, start), h: sliceRnd(s.h, start),
        l: sliceRnd(s.l, start), c: sliceRnd(s.c, start), v: sliceRnd(s.v, start, 6),
        ma10: sliceRnd(ma10, start), ma15: sliceRnd(ma15, start), ma30: sliceRnd(ma30, start)
      };
    }
    return out;
  }

  function tickerRow(tickers, contract) {
    var out = { contract: contract, volume: 0, change: 0, high24: 0, low24: 0, last: 0 };
    (tickers || []).forEach(function (t) {
      if (t.contract === contract) {
        out.volume = num(t.volume_24h_quote);
        out.change = num(t.change_percentage);
        out.high24 = num(t.high_24h);
        out.low24 = num(t.low_24h);
        out.last = num(t.last);
      }
    });
    return out;
  }

  function seriesHead(candles, n) {
    n = n || 80;
    var start = Math.max(0, candles.length - n);
    var rows = candles.slice(start);
    return {
      t: rows.map(function (c) { return num(c.t); }),
      o: rows.map(function (c) { return rnd(num(c.o)); }),
      h: rows.map(function (c) { return rnd(num(c.h)); }),
      l: rows.map(function (c) { return rnd(num(c.l)); }),
      c: rows.map(function (c) { return rnd(num(c.c)); }),
      v: rows.map(function (c) { return rnd(num(c.v), 6); })
    };
  }

  /* ------------------------------------------------------------- market */
  function getJSON(path, params, timeout) {
    var url = BASE + path;
    if (params) {
      var qs = Object.keys(params).map(function (k) {
        return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]);
      }).join("&");
      if (qs) url += "?" + qs;
    }
    timeout = timeout || HTTP_TIMEOUT;
    var attempt = 0;
    function once() {
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeout) : null;
      return fetch(url, { signal: ctrl ? ctrl.signal : undefined, headers: { "Accept": "application/json" } })
        .then(function (r) {
          if (r.ok) return r.json();
          if ((r.status === 429 || r.status >= 500) && attempt < 2) {
            attempt += 1;
            return new Promise(function (res) { setTimeout(res, 500 * attempt); }).then(once);
          }
          return null;
        })
        .catch(function () {
          if (attempt < 2) {
            attempt += 1;
            return new Promise(function (res) { setTimeout(res, 500 * attempt); }).then(once);
          }
          return null;
        })
        .finally(function () { if (timer) clearTimeout(timer); });
    }
    return once();
  }

  function pool(items, size, worker) {
    return new Promise(function (resolve) {
      var out = new Array(items.length), next = 0, done = 0, failed = false;
      if (!items.length) return resolve(out);
      function run() {
        if (done === items.length) { if (!failed) { failed = true; resolve(out); } return; }
        var i = next++;
        if (i >= items.length) return;
        Promise.resolve(worker(items[i], i)).then(function (v) {
          out[i] = v; done += 1; run();
        }).catch(function () {
          out[i] = null; done += 1; run();
        });
      }
      for (var k = 0; k < Math.min(size, items.length); k++) run();
    });
  }

  function symbolOf(contract) {
    return contract.slice(-5) === "_USDT" ? contract.slice(0, -5) : contract;
  }

  function loadUniverse(minVol, hideStock) {
    return Promise.all([
      getJSON("/tickers", null, 8000),
      getJSON("/contracts", null, 8000)
    ]).then(function (res) {
      var tickers = res[0] || [], contracts = res[1] || [];
      var meta = {};
      contracts.forEach(function (c) { meta[c.name] = c; });
      var stockNames = {}, rows = [];
      tickers.forEach(function (t) {
        var name = t.contract;
        if (!name) return;
        var m = meta[name];
        if (!m) return;
        if (m.status !== "trading" || m.in_delisting) return;
        if (m.contract_type === "stocks") {
          stockNames[name] = 1;
          if (hideStock) return;
        }
        var q = num(t.volume_24h_quote);
        if (q < minVol) return;
        rows.push({
          contract: name, volume: q, change: num(t.change_percentage),
          high24: num(t.high_24h), low24: num(t.low_24h),
          last: num(t.last), mark: num(t.mark_price), mult: num(t.quanto_multiplier, 1.0)
        });
      });
      rows.sort(function (a, b) { return b.volume - a.volume; });
      return { rows: rows.slice(0, MAX_UNIVERSE), matched: rows.length, stocks: Object.keys(stockNames).length };
    });
  }

  /* 캔들 캐시 — 같은 종목·봉 주기를 여러 전략이 잇달아 볼 때 거래소 호출을 줄인다.
     더 많이 받아 둔 캔들이 있으면 잘라서 재사용하고, 45초가 지나면 새로 받는다. */
  var CANDLE_CACHE = {};
  var CANDLE_TTL_MS = 45000;
  function pruneCandles(now) {
    Object.keys(CANDLE_CACHE).forEach(function (k) {
      if (now - CANDLE_CACHE[k].at > 180000) delete CANDLE_CACHE[k];
    });
  }
  function fetchCandles(contract, interval, limit, minLen) {
    limit = limit || 130;
    minLen = minLen || 60;
    var key = contract + "|" + interval;
    var now = Date.now();
    var hit = CANDLE_CACHE[key];
    if (hit && hit.limit >= limit && now - hit.at < CANDLE_TTL_MS) {
      return Promise.resolve(limit >= hit.data.length ? hit.data : hit.data.slice(-limit));
    }
    return getJSON("/candlesticks", { contract: contract, interval: interval, limit: limit }, 12000)
      .then(function (data) {
        if (!Array.isArray(data) || data.length < minLen) return null;
        CANDLE_CACHE[key] = { limit: limit, at: Date.now(), data: data };
        pruneCandles(Date.now());
        return data;
      });
  }
  function strengthOf(trades) {
    if (!Array.isArray(trades) || !trades.length) return null;
    var buy = 0.0, sell = 0.0;
    trades.forEach(function (tr) {
      var sz = num(tr.size);
      if (sz > 0) buy += sz; else if (sz < 0) sell += -sz;
    });
    if (sell > 0) return buy / sell * 100.0;
    if (buy > 0) return 999.0;
    return null;
  }
  function fetchMetrics(contract) {
    return Promise.all([
      getJSON("/trades", { contract: contract, limit: 100 }, 5000),
      getJSON("/order_book", { contract: contract, limit: 50, with_id: "true" }, 5000)
    ]).then(function (res) {
      var strength = strengthOf(res[0]), obRatio = null, book = res[1];
      if (book && typeof book === "object") {
        var asks = 0.0, bids = 0.0;
        (book.asks || []).forEach(function (x) { asks += num(x.s); });
        (book.bids || []).forEach(function (x) { bids += num(x.s); });
        if (bids > 0) obRatio = asks / bids * 100.0;
        else if (asks > 0) obRatio = 999.0;
      }
      return { strength: strength, ob: obRatio };
    });
  }

  /* -------------------------------------------------------------- compact */
  function compact(item, row) {
    var out = {
      contract: row.contract, symbol: symbolOf(row.contract),
      price: rnd(item.price), change: rnd(row.change, 6), volume: rnd(row.volume),
      match: item.match, cond: item.cond, strength: null, ob: null,
      vol_ratio: rnd(item.vol_ratio, 4), vol_state: item.vol_state,
      surge_blocked: !!item.surge_blocked, surge_pct: rnd(item.surge_pct, 4),
      spark: item.spark || []
    };
    if (item.strategy === "bb_env") {
      out.strategy = "bb_env";
      out.break0 = item.break0; out.break1 = item.break1; out.above = item.above;
      out.ext = rnd(item.ext, 4); out.gap = rnd(item.gap, 5); out.max_gap = rnd(item.max_gap, 5);
      out.env_pct = rnd(item.env_pct, 4);
      out.bb45_up = rnd(item.bb45_up); out.bb55_up = rnd(item.bb55_up);
      out.env13_up = rnd(item.env13_up); out.env22_up = rnd(item.env22_up);
      out.fresh_lines = item.fresh_lines; out.above_names = item.above_names; out.plan = item.plan;
    } else if (item.strategy === "ma_long" || item.strategy === "ma_short") {
      out.strategy = item.strategy; out.side = item.side;
      var maOut = {};
      Object.keys(item.ma).forEach(function (p) { maOut[String(p)] = rnd(item.ma[p]); });
      out.ma = maOut; out.touch = item.touch; out.turn = item.turn_txt; out.plan = item.plan;
      out.gap_ma20 = rnd(item.gap_ma20, 4); out.gap_ma60 = rnd(item.gap_ma60, 4);
      out.near_gap = rnd(item.near_gap, 4); out.near_ma = item.near_ma;
    } else if (item.strategy === "gongguri") {
      out.strategy = "gongguri";
      out.top = rnd(item.top); out.btm = rnd(item.btm); out.mae = rnd(item.mae);
      out.box_pct = rnd(item.box_pct, 4); out.ext = rnd(item.ext, 4); out.fresh = item.fresh;
      out.breakout = !!item.breakout; out.touch = !!item.touch; out.above = !!item.above;
      out.above_mae = !!item.above_mae; out.box_ok = !!item.box_ok;
      out.plan = item.match ? item.plan : null;
    } else if (item.strategy === "dante") {
      out.strategy = "dante";
      out.dante = rnd(item.dante); out.ext = rnd(item.ext, 4); out.fresh = item.fresh;
      out.breakout = !!item.breakout; out.hold = !!item.hold; out.above = !!item.above;
      out.plan = item.match ? item.plan : null;
    } else if (item.strategy === "ichi_pullback") {
      out.strategy = "ichi_pullback";
      out.tenkan = rnd(item.tenkan); out.kijun = rnd(item.kijun);
      out.dead_cross = !!item.dead_cross; out.cross_age = item.cross_age; out.break_age = item.break_age;
      out.ext = rnd(item.ext, 4); out.gap = rnd(item.gap, 5); out.atr_pct = rnd(item.atr_pct, 4);
      out.near = !!item.near; out.plan = item.plan;
    } else if (item.strategy === "dish_short") {
      out.strategy = "dish_short";
      out.rise72 = rnd(item.rise72, 3); out.chg3d = rnd(item.chg3d, 3);
      out.chg24 = rnd(item.chg24, 3); out.rise24 = rnd(item.rise24, 3);
      out.chg5m = rnd(item.chg5m, 3); out.align = !!item.align;
      out.ma2 = rnd(item.ma2); out.ma7 = rnd(item.ma7); out.ma15 = rnd(item.ma15);
      out.ma60 = rnd(item.ma60); out.gap_ma60 = rnd(item.gap_ma60, 4);
      out.rank3d = item.rank3d; out.rank3d_pct = item.rank3d_pct;
      out.plan = null;
    } else if (item.strategy === "scalp_short") {
      out.strategy = "scalp_short";
      out.chg24 = rnd(item.chg24, 3); out.rise24 = rnd(item.rise24, 3);
      out.chg5m = rnd(item.chg5m, 3);
      out.ma10 = rnd(item.ma10); out.gap_ma10 = rnd(item.gap_ma10, 4);
      out.rank24 = item.rank24; out.rank24_pct = item.rank24_pct;
      out.plan = null;
    } else if (item.strategy === "leader_long") {
      out.strategy = "leader_long";
      out.chg24 = rnd(item.chg24, 3);
      out.chg5m = rnd(item.chg5m, 3);
      out.chg5m_now = rnd(item.chg5m_now, 3); out.chg5m_prev = rnd(item.chg5m_prev, 3);
      out.surge_bar = item.surge_bar; out.surge_chg = rnd(item.surge_chg, 3);
      out.rank24 = item.rank24; out.rank24_pct = item.rank24_pct;
      out.ma10 = rnd(item.ma10); out.ma15 = rnd(item.ma15); out.ma30 = rnd(item.ma30);
      out.align = !!item.align; out.vol_pass = !!item.vol_pass;
      out.plan = null;
    } else if (item.strategy === "supply_surge") {
      out.strategy = "supply_surge";
      out.strength = (item.strength !== null && item.strength !== undefined) ? rnd(item.strength, 6) : null;
      out.surge = rnd(item.surge, 3); out.sup_score = rnd(item.sup_score, 3);
      out.turnover_5m = rnd(item.turnover_5m); out.base_5m = rnd(item.base_5m);
      out.chg5m = rnd(item.chg5m, 3);
      out.side = (item.strength !== null && item.strength !== undefined && item.strength >= SUPPLY_SIDE_PCT)
        ? "buy" : ((item.strength !== null && item.strength !== undefined) ? "sell" : "flat");
      out.plan = null;
    } else if (item.strategy === "overheat_short") {
      out.strategy = "overheat_short";
      out.rank_pct = rnd(item.rank_pct, 1); out.ret_1h = rnd(item.ret_1h, 4);
      out.trend_dn = !!item.trend_dn; out.bb_up = rnd(item.bb_up); out.atr_pct = rnd(item.atr_pct, 4);
      out.hold_bars = item.hold_bars; out.hold_hours = item.hold_hours;
      out.missing = item.missing || []; out.basis = item.basis; out.plan = item.plan;
    } else {
      out.strategy = "ichimoku_bb";
      out.kijun = rnd(item.kijun); out.bb40_up = rnd(item.bb40_up); out.bb20_up = rnd(item.bb20_up);
      out.bb40_gap = rnd(item.bb40_gap, 5); out.i_tol_pct = rnd(item.i_tol_pct, 4);
      out.plan = item.plan;
    }
    return out;
  }

  /* --------------------------------------------------------------- api/scan */
  function scanDish(uni, rows, nowTs, t0, minVol, hideStock, useStrength, useOb, useVol, threshold) {
    var deadline = t0 + 30000;
    var fetched = [];
    return pool(rows, WORKERS, function (row) {
      if (Date.now() > deadline) return null;
      return fetchCandles(row.contract, "5m", DISH_CANDLES_5M).then(function (c5) {
        if (!c5) return null;
        return fetchCandles(row.contract, "1d", DISH_CANDLES_1D, 6).then(function (c1) {
          return { row: row, c5: c5, c1: c1 };
        });
      });
    }).then(function (res) {
      res.forEach(function (x) { if (x) fetched.push(x); });
      var items = [];
      fetched.forEach(function (x) {
        var it = analyzeDish(x.c5, null, x.c1, x.row);
        if (!it) return;
        it.spark = x.c5.slice(-24).map(function (c) { return rnd(num(c.c), 6); });
        items.push({ item: it, row: x.row });
      });
      var ordered = items.slice().sort(function (a, b) { return (b.item.chg3d || -1e9) - (a.item.chg3d || -1e9); });
      var total = Math.max(1, ordered.length);
      var top = {};
      ordered.forEach(function (p, i) {
        p.item.rank3d = i + 1;
        p.item.rank3d_pct = rnd((1.0 - (i + 1) / total) * 100.0, 1);
        if (i < DISH_RANK_TOP) top[p.row.contract] = 1;
      });
      var cands = [];
      items.forEach(function (p) {
        p.item.cond.S2 = !!(top[p.row.contract] && p.item.chg24 >= DISH_CHG24_MIN);
        if (p.item.cond.S1 || p.item.cond.S2 || p.item.cond.S3) cands.push(p);
      });
      return pool(cands, 8, function (p) {
        return fetchCandles(p.row.contract, "15m", DISH_CANDLES_15M).then(function (c15) {
          return { p: p, c15: c15 };
        });
      }).then(function (ms) {
        ms.forEach(function (x) {
          if (!x) return;
          var mb = x.c15 ? maBreak(x.c15, DISH_MA_PERIOD) : null;
          x.p.item.ma60 = mb ? mb.ma : null;
          x.p.item.gap_ma60 = mb ? mb.gap : null;
          x.p.item.cond.S4 = !!(mb && mb.broke);
          x.p.item.match = !!((x.p.item.cond.S1 || x.p.item.cond.S2 || x.p.item.cond.S3) && x.p.item.cond.S4);
        });
        var results = [], near = [];
        cands.forEach(function (p) {
          var e = compact(p.item, p.row);
          if (p.item.match) results.push([e, p.row]);
          else near.push([p.item.chg3d === null || p.item.chg3d === undefined ? -1e9 : p.item.chg3d, e]);
        });
        results.sort(function (a, b) { return (b[0].chg3d || 0) - (a[0].chg3d || 0); });
        near.sort(function (a, b) { return b[0] - a[0]; });
        return {
          ok: true, strategy: "dish_short", interval: "15m", interval_forced: true, min_vol: minVol,
          env_mode: ENV_DEFAULT, env_pct: null,
          use_strength: useStrength, strength_threshold: threshold, use_ob: useOb,
          use_vol: useVol, hide_stock: hideStock,
          scanned_at: Math.floor(nowTs), scan_ms: Date.now() - t0,
          universe: uni.matched, checked: rows.length, analyzed: items.length,
          stock_count: uni.stocks, filtered_out: 0, surge_blocked: 0, metrics_done: false,
          results: results.map(function (x) { return x[0]; }),
          near: near.slice(0, 6).map(function (x) { return x[1]; })
        };
      });
    });
  }

  function scanScalp(uni, rows, nowTs, t0, minVol, hideStock, useStrength, useOb, useVol, threshold) {
    var deadline = t0 + 30000;
    var fetched = [];
    return pool(rows, WORKERS, function (row) {
      if (Date.now() > deadline) return null;
      return fetchCandles(row.contract, "5m", DISH_CANDLES_5M).then(function (c5) {
        return c5 ? { row: row, c5: c5 } : null;
      });
    }).then(function (res) {
      res.forEach(function (x) { if (x) fetched.push(x); });
      var items = [];
      fetched.forEach(function (x) {
        var it = analyzeScalp(x.c5, x.row);
        if (!it) return;
        it.spark = x.c5.slice(-24).map(function (c) { return rnd(num(c.c), 6); });
        items.push({ item: it, row: x.row });
      });
      var ordered = items.slice().sort(function (a, b) { return (b.item.chg24 || -1e9) - (a.item.chg24 || -1e9); });
      var total = Math.max(1, ordered.length);
      var top = {};
      ordered.forEach(function (p, i) {
        p.item.rank24 = i + 1;
        p.item.rank24_pct = rnd((1.0 - (i + 1) / total) * 100.0, 1);
        if (i < SCALP_RANK_TOP) top[p.row.contract] = 1;
      });
      var results = [], near = [];
      items.forEach(function (p) {
        p.item.cond.S2 = !!(top[p.row.contract] && p.item.chg24 >= SCALP_CHG24_MIN);
        p.item.match = !!(p.item.cond.S2 && (p.item.cond.S3 || p.item.cond.S4));
        var e = compact(p.item, p.row);
        if (p.item.match) results.push([e, p.row]);
        else if (p.item.cond.S2) near.push([p.item.chg24 === null ? -1e9 : p.item.chg24, e]);
      });
      results.sort(function (a, b) { return (b[0].chg24 || 0) - (a[0].chg24 || 0); });
      near.sort(function (a, b) { return b[0] - a[0]; });
      return {
        ok: true, strategy: "scalp_short", interval: "5m", interval_forced: true, min_vol: minVol,
        env_mode: ENV_DEFAULT, env_pct: null,
        use_strength: useStrength, strength_threshold: threshold, use_ob: useOb,
        use_vol: useVol, hide_stock: hideStock,
        scanned_at: Math.floor(nowTs), scan_ms: Date.now() - t0,
        universe: uni.matched, checked: rows.length, analyzed: items.length,
        stock_count: uni.stocks, filtered_out: 0, surge_blocked: 0, metrics_done: false,
        results: results.map(function (x) { return x[0]; }),
        near: near.slice(0, 6).map(function (x) { return x[1]; })
      };
    });
  }

  function scanLeader(uni, rows, nowTs, t0, minVol, hideStock, useStrength, useOb, useVol, threshold) {
    var deadline = t0 + 30000;
    var fetched = [];
    /* 1차 — 130봉으로 L1(급등)·L3(정배열)·24h 순위만 본다. 300봉 거래량은
       급등한 종목에만 2차로 받아 60종목 × 340봉을 매번 받지 않는다(10초 예산·429 보호). */
    return pool(rows, WORKERS, function (row) {
      if (Date.now() > deadline) return null;
      return fetchCandles(row.contract, "5m", 130).then(function (c5) {
        return c5 ? { row: row, c5: c5 } : null;
      });
    }).then(function (res) {
      res.forEach(function (x) { if (x) fetched.push(x); });
      var items = [];
      fetched.forEach(function (x) {
        var it = analyzeLeader(x.c5, x.row, nowTs, 0);
        if (!it) return;
        it.spark = x.c5.slice(-24).map(function (c) { return rnd(num(c.c), 6); });
        items.push({ item: it, row: x.row });
      });
      /* L2 의 절반 — 스캔 유니버스 안 24h 상승률 순위 */
      var ordered = items.slice().sort(function (a, b) { return (b.item.chg24 || -1e9) - (a.item.chg24 || -1e9); });
      var total = Math.max(1, ordered.length);
      ordered.forEach(function (p, i) {
        p.item.rank24 = i + 1;
        p.item.rank24_pct = rnd((1.0 - (i + 1) / total) * 100.0, 1);
      });
      /* 2차 — +5.6% 급등 봉이 있는 종목만 340봉으로 300봉 평균 거래량 배수를 확인 */
      var cands = items.filter(function (p) { return p.item.cond.L1; });
      return pool(cands, 4, function (p) {
        if (Date.now() > deadline) return null;
        return fetchCandles(p.row.contract, "5m", LEADER_CANDLES).then(function (c5) {
          var full = c5 ? analyzeLeader(c5, p.row, nowTs, 0) : null;
          if (full) {
            p.item.vol_ratio = full.vol_ratio; p.item.vol_raw = full.vol_raw;
            p.item.vol_frac = full.vol_frac; p.item.vol_state = full.vol_state;
            p.item.vol_pass = full.vol_pass;
          }
          return p;
        });
      }).then(function () {
        var results = [], near = [];
        items.forEach(function (p) {
          var it = p.item;
          var rankOk = it.rank24 !== null && it.rank24 <= LEADER_RANK_TOP;
          it.cond.L2 = !!(it.vol_pass && rankOk);
          it.cond.LV = !!it.vol_pass;
          it.cond.LR = rankOk;
          it.match = !!(it.cond.L1 && it.cond.L2 && it.cond.L3);
          var e = compact(it, p.row);
          if (it.match) {
            results.push([e, p.row]);
          } else {
            var hits = (it.cond.L1 ? 1 : 0) + (it.cond.LV ? 1 : 0) + (rankOk ? 1 : 0) + (it.cond.L3 ? 1 : 0);
            /* 근접: 조건 3개 이상, 또는 24h TOP10 + 10>15>30 정배열(급등 대기) */
            if (hits >= 3 || (rankOk && it.cond.L3)) near.push([hits, it.chg24 === null ? -1e9 : it.chg24, e]);
          }
        });
        results.sort(function (a, b) { return (b[0].chg24 || 0) - (a[0].chg24 || 0); });
        near.sort(function (a, b) { return (b[0] - a[0]) || (b[1] - a[1]); });
        return {
          ok: true, strategy: "leader_long", interval: "5m", interval_forced: true, min_vol: minVol,
          env_mode: ENV_DEFAULT, env_pct: null,
          use_strength: useStrength, strength_threshold: threshold, use_ob: useOb,
          use_vol: useVol, hide_stock: hideStock,
          scanned_at: Math.floor(nowTs), scan_ms: Date.now() - t0,
          universe: uni.matched, checked: rows.length, analyzed: items.length,
          stock_count: uni.stocks, filtered_out: 0, surge_blocked: 0, metrics_done: false,
          results: results.map(function (x) { return x[0]; }),
          near: near.slice(0, 6).map(function (x) { return x[2]; }),
          leader_rules: { surge: LEADER_SURGE_MIN, vol_lookback: LEADER_VOL_LOOKBACK,
                          vol_mult: LEADER_VOL_MULT, rank_top: LEADER_RANK_TOP,
                          ma: [LEADER_MA_FAST, LEADER_MA_MID, LEADER_MA_SLOW] }
        };
      });
    });
  }

  function apiScan(query) {
    var t0 = Date.now();
    var nowTs = Date.now() / 1000;
    var q = query || {};
    var strategy = q.strategy || "ichimoku_bb";
    if (ALL_STRATEGIES.indexOf(strategy) < 0) strategy = "ichimoku_bb";
    var interval = q.interval || "5m";
    if (INTERVALS.indexOf(interval) < 0) interval = "5m";
    if (strategy === "overheat_short" || strategy === "supply_surge" || strategy === "scalp_short") interval = "5m";
    if (strategy === "leader_long") interval = "5m";
    var minVol = Math.max(0, parseInt(num(q.min_vol, 5000000), 10));
    var envMode = q.env || ENV_DEFAULT;
    if (ENV_CHOICES.indexOf(envMode) < 0) envMode = ENV_DEFAULT;
    var defaultStrength = (strategy === "bb_env") ? "1" : "0";
    var defaultVol = (strategy === "ichimoku_bb") ? "1" : "0";
    var useStrength = (q.use_strength === undefined ? defaultStrength : q.use_strength) === "1";
    var useOb = (q.use_ob === undefined ? "0" : q.use_ob) === "1";
    var useVol = (q.use_vol === undefined ? defaultVol : q.use_vol) === "1";
    var hideStock = (q.hide_stock === undefined ? "1" : q.hide_stock) === "1";
    var threshold = STRENGTH_THRESHOLD[strategy];
    var envPct = (envPctOf(interval, envMode) - 1.0) * 100.0;

    return loadUniverse(minVol, hideStock).then(function (uni) {
      var rows = uni.rows;
      if (!rows.length) {
        return {
          ok: true, strategy: strategy, interval: interval, min_vol: minVol, env_mode: envMode,
          env_pct: rnd(envPct, 4), use_strength: useStrength, use_ob: useOb, use_vol: useVol,
          hide_stock: hideStock, interval_forced: (strategy === "overheat_short" || strategy === "supply_surge"),
          scanned_at: Math.floor(nowTs), scan_ms: Date.now() - t0,
          universe: 0, analyzed: 0, stock_count: uni.stocks, results: [], near: []
        };
      }
      if (strategy === "dish_short") {
        return scanDish(uni, rows, nowTs, t0, minVol, hideStock, useStrength, useOb, useVol, threshold);
      }
      if (strategy === "scalp_short") {
        return scanScalp(uni, rows, nowTs, t0, minVol, hideStock, useStrength, useOb, useVol, threshold);
      }
      if (strategy === "leader_long") {
        return scanLeader(uni, rows, nowTs, t0, minVol, hideStock, useStrength, useOb, useVol, threshold);
      }
      var limit = (strategy === "overheat_short") ? R1_CANDLES :
        ((strategy === "ma_long" || strategy === "ma_short") ? MA_CANDLES :
          (strategy === "gongguri" ? GG_CANDLES : 130));
      var deadline = t0 + 30000;
      var fetched = [];
      return pool(rows, WORKERS, function (row) {
        if (Date.now() > deadline) return null;
        return fetchCandles(row.contract, interval, limit).then(function (candles) {
          return candles ? { row: row, candles: candles } : null;
        });
      }).then(function (res) {
        res.forEach(function (x) { if (x) fetched.push(x); });

        var analyzed = [];
        if (strategy === "overheat_short") {
          var bySym = {};
          fetched.forEach(function (x) { bySym[x.row.contract] = x.candles; });
          var cand = overheatShortCandidates(bySym);
          fetched.forEach(function (x) {
            var item = cand[x.row.contract];
            if (!item) return;
            item.spark = x.candles.slice(-24).map(function (c) { return rnd(num(c.c), 6); });
            analyzed.push({ item: item, row: x.row });
          });
        } else {
          fetched.forEach(function (x) {
            var item = analyzeFor(strategy, x.candles, interval, envMode, nowTs, 0);
            if (!item) return;
            item.spark = x.candles.slice(-24).map(function (c) { return rnd(num(c.c), 6); });
            analyzed.push({ item: item, row: x.row });
          });
        }

        /* 수급 급증: 거래대금 급증 상위 종목에만 5분 체결강도를 붙인다(429·속도 보호). */
        function withStrength() {
          if (strategy !== "supply_surge" || !analyzed.length) return Promise.resolve(buildResults(analyzed));
          analyzed.sort(function (a, b) { return (b.item.surge || 0) - (a.item.surge || 0); });
          analyzed = analyzed.slice(0, SUPPLY_TRADE_MAX);
          return pool(analyzed, 5, function (pair) {
            return fetchSupplyStrength(pair.row.contract, nowTs).then(function (st) {
              return { pair: pair, st: st };
            });
          }).then(function (ms) {
            ms.forEach(function (x) {
              if (!x || !x.pair) return;
              x.pair.item.strength = x.st;
              x.pair.item.sup_score = supplyScore(x.pair.item.surge, x.st);
              x.pair.item.cond.B = !!(x.st !== null && x.st !== undefined && x.st >= SUPPLY_SIDE_PCT);
              x.pair.item.cond.A = !!(x.st !== null && x.st !== undefined && x.st < SUPPLY_SIDE_PCT);
            });
            return buildResults(analyzed);
          });
        }

        function buildResults(list) {
          var results = [], near = [];
          var surgeBlockedN = list.filter(function (x) { return x.item.surge_blocked; }).length;
          list.forEach(function (pair) {
            var item = pair.item, row = pair.row;
            if (strategy === "bb_env") {
              if (item.core) results.push([compact(item, row), row]);
              else if (item.near) near.push([item.max_gap, compact(item, row)]);
            } else if (strategy === "ma_long" || strategy === "ma_short") {
              var e = compact(item, row);
              if (item.match) results.push([e, row]);
              else if (item.near) near.push([Math.abs(item.near_gap || 99), e]);
            } else if (strategy === "gongguri") {
              var eg = compact(item, row);
              if (item.match) results.push([eg, row]);
              else if (item.near) near.push([Math.abs(item.ext || 99), eg]);
            } else if (strategy === "dante") {
              var ed = compact(item, row);
              if (item.match) results.push([ed, row]);
              else if (item.near) near.push([Math.abs(item.ext || 99), ed]);
            } else if (strategy === "ichi_pullback") {
              var ep = compact(item, row);
              if (item.match) results.push([ep, row]);
              else if (item.near) near.push([Math.abs(item.gap || 99), ep]);
            } else if (strategy === "overheat_short") {
              var er = compact(item, row);
              if (item.match) results.push([er, row]);
              else if (item.near) near.push([-(item.rank_pct || 0), er]);
            } else if (strategy === "supply_surge") {
              var es = compact(item, row);
              if (item.match) results.push([es, row]);
              else near.push([-(item.surge || 0), es]);
            } else {
              var ei = compact(item, row);
              if (item.match) results.push([ei, row]);
              else if ((item.cond.A || item.cond.B) && item.cond.K && !item.surge_blocked) {
                near.push([Math.abs(item.bb40_gap || 99), ei]);
              }
            }
          });
          if (strategy === "supply_surge") {
            results.sort(function (a, b) { return (b[0].sup_score || 0) - (a[0].sup_score || 0); });
            /* 1.8배 통과가 3개 미만이면 빈 화면 대신 상위 급증 종목을 보여준다 */
            if (results.length < SUPPLY_MIN_RESULTS && list.length) {
              results = list.slice(0, SUPPLY_FALLBACK_N).map(function (p) { return [compact(p.item, p.row), p.row]; });
              var keep = {};
              results.forEach(function (p) { keep[p[0].contract] = 1; });
              near = near.filter(function (n) { return !keep[n[1].contract]; });
            }
          } else {
            results.sort(function (a, b) { return b[1].volume - a[1].volume; });
          }
          near.sort(function (a, b) { return a[0] - b[0]; });
          var nearEntries = near.slice(0, 6).map(function (n) { return n[1]; });

          var metricTargets = results.map(function (x) { return x[0]; }).concat(nearEntries).slice(0, MAX_METRIC_FETCH);
          var metricsDone = !!(metricTargets.length && strategy !== "overheat_short" && strategy !== "supply_surge");
          var strengthReady = metricsDone || (strategy === "supply_surge" && list.length > 0);
          if (!metricsDone) {
            return finish();
          }
          return pool(metricTargets, 6, function (entry) {
            return fetchMetrics(entry.contract).then(function (m) { return { entry: entry, m: m }; });
          }).then(function (ms) {
            ms.forEach(function (x) {
              if (!x) return;
              x.entry.strength = x.m.strength !== null && x.m.strength !== undefined ? rnd(x.m.strength, 6) : null;
              x.entry.ob = x.m.ob !== null && x.m.ob !== undefined ? rnd(x.m.ob, 6) : null;
            });
            return finish();
          });

          function finish() {
            var filteredOut = 0, final = [];
            results.forEach(function (pair) {
              var entry = pair[0];
              if (useStrength && strengthReady && (entry.strength === null || entry.strength < threshold)) { filteredOut++; return; }
              if (useOb && metricsDone && (entry.ob === null || entry.ob < 150)) { filteredOut++; return; }
              if (useVol && entry.vol_state === "low") { filteredOut++; return; }
              final.push(entry);
            });
            return {
              ok: true, strategy: strategy, interval: interval,
              interval_forced: (strategy === "overheat_short" || strategy === "supply_surge"), min_vol: minVol,
              env_mode: envMode, env_pct: rnd(envPct, 4),
              use_strength: useStrength, strength_threshold: threshold, use_ob: useOb,
              use_vol: useVol, hide_stock: hideStock,
              scanned_at: Math.floor(nowTs), scan_ms: Date.now() - t0,
              universe: uni.matched, checked: rows.length, analyzed: list.length,
              stock_count: uni.stocks, filtered_out: filteredOut, surge_blocked: surgeBlockedN,
              metrics_done: strengthReady, results: final, near: nearEntries,
              supply_ratio_min: SUPPLY_RATIO_MIN, supply_side_pct: SUPPLY_SIDE_PCT
            };
          }
        }

        return withStrength();
      });
    }).catch(function (e) {
      return { ok: false, error: "시세 조회 실패: " + (e && e.message ? e.message : e) };
    });
  }

  function analyzeFor(strategy, candles, interval, envMode, nowTs, seriesN) {
    if (strategy === "bb_env") return analyzeBbEnv(candles, seriesN, interval, envMode, nowTs);
    if (strategy === "ma_long") return analyzeMa(candles, "long", seriesN, interval, nowTs);
    if (strategy === "ma_short") return analyzeMa(candles, "short", seriesN, interval, nowTs);
    if (strategy === "gongguri") return analyzeGongguri(candles, seriesN, interval, nowTs);
    if (strategy === "dante") return analyzeDante(candles, seriesN, interval, nowTs);
    if (strategy === "overheat_short") return overheatShortItem(candles, null, null, null, seriesN, nowTs);
    if (strategy === "ichi_pullback") return analyzeIchiPullback(candles, seriesN, interval, nowTs);
    if (strategy === "supply_surge") return analyzeSupply(candles, seriesN, nowTs);
    return analyze(candles, seriesN, interval, nowTs);
  }

  /* -------------------------------------------------------------- api/chart */
  /* 어떤 전략 차트든 7이평·일목 구름대가 함께 보이도록 시계열을 채운다. */
  function augmentCommonSeries(ser, candles) {
    if (!ser) return ser;
    var n = candles.length, start = n - ser.c.length;
    var closes = new Array(n), highs = new Array(n), lows = new Array(n);
    for (var i = 0; i < n; i++) {
      var c = candles[i] || {};
      closes[i] = num(c.c); highs[i] = num(c.h); lows[i] = num(c.l);
    }
    for (var m = 0; m < MA_PERIODS.length; m++) {
      var pd = MA_PERIODS[m], key = "ma" + pd;
      if (!ser[key]) ser[key] = sliceRnd(sma(closes, pd), start);
    }
    var tenkan = rollingMid(highs, lows, 9), kijun = rollingMid(highs, lows, 26);
    if (!ser.tenkan) ser.tenkan = sliceRnd(tenkan, start);
    if (!ser.kijun) ser.kijun = sliceRnd(kijun, start);
    if (!ser.spanA || !ser.spanB) {
      var spanARaw = new Array(n), spanBRaw = rollingMid(highs, lows, 52);
      for (var k = 0; k < n; k++) {
        spanARaw[k] = (tenkan[k] !== null && kijun[k] !== null) ? (tenkan[k] + kijun[k]) / 2.0 : null;
      }
      if (!ser.spanA) ser.spanA = nullSafeShift(spanARaw, start, n, 26);
      if (!ser.spanB) ser.spanB = nullSafeShift(spanBRaw, start, n, 26);
    }
    /* BB40 상한(40봉, 2.0σ) — 1번 BB40 차트와 같은 값. 2~7번 차트에서도 청록 점선으로 함께 깐다. */
    if (!ser.bb40_up) ser.bb40_up = sliceRnd(bollinger(closes, 40, 2.0).up, start);
    /* BB(20,2) 상한·중심·하한(20봉, 2.0σ) — 1번 BB40 차트의 BB20 상한과 같은 값.
       1~7번 모든 전략 차트의 공통 배경으로 깐다(이미 계산된 키는 그대로 둔다). */
    if (!ser.bb20_up || !ser.bb20_mid || !ser.bb20_low) {
      var bb20 = bollinger(closes, 20, 2.0);
      if (!ser.bb20_up) ser.bb20_up = sliceRnd(bb20.up, start);
      if (!ser.bb20_mid) ser.bb20_mid = sliceRnd(bb20.mid, start);
      if (!ser.bb20_low) ser.bb20_low = sliceRnd(bb20.low, start);
    }
    return ser;
  }

  function apiChart(query) {
    var q = query || {};
    var contract = String(q.contract || "").toUpperCase();
    if (!/^[A-Z0-9._-]{2,30}$/.test(contract)) return Promise.resolve({ ok: false, error: "잘못된 종목 코드" });
    var interval = q.interval || "5m";
    if (INTERVALS.indexOf(interval) < 0) interval = "5m";
    var strategy = q.strategy || "ichimoku_bb";
    if (ALL_STRATEGIES.indexOf(strategy) < 0) strategy = "ichimoku_bb";
    if (strategy === "dish_short") interval = "15m";
    else if (strategy === "overheat_short" || strategy === "supply_surge" || strategy === "scalp_short") interval = "5m";
    else if (strategy === "leader_long") interval = "5m";
    var envMode = q.env || ENV_DEFAULT;
    if (ENV_CHOICES.indexOf(envMode) < 0) envMode = ENV_DEFAULT;
    /* 모든 전략 차트에 7이평(MA480까지)을 같이 그리므로 600봉을 받는다(app.py 와 동일). */
    var limit = (strategy === "overheat_short") ? R1_CANDLES : CHART_CANDLES;
    var rank3d = (q.rank3d !== undefined && q.rank3d !== null && q.rank3d !== "" && q.rank3d !== "null") ? parseInt(num(q.rank3d), 10) : null;
    var rank24 = (q.rank24 !== undefined && q.rank24 !== null && q.rank24 !== "" && q.rank24 !== "null") ? parseInt(num(q.rank24), 10) : null;
    var needTicker = (strategy === "dish_short" || strategy === "scalp_short" || strategy === "leader_long");
    var preTickers = needTicker ? getJSON("/tickers", null, 6000) : Promise.resolve(null);

    return preTickers.then(function (pre) {
      return fetchCandles(contract, interval, limit).then(function (candles) {
        if (!candles) return { ok: false, error: "‘" + symbolOf(contract) + "’ 종목의 캔들을 받지 못했어요. Gate.io USDT 무기한 선물 티커가 맞는지 확인해 주세요." };
        var row = pre ? tickerRow(pre, contract) : null;

        if (strategy === "dish_short") {
          return Promise.all([
            fetchCandles(contract, "5m", DISH_CANDLES_5M),
            fetchCandles(contract, "1d", DISH_CANDLES_1D, 6)
          ]).then(function (ex) {
            var it = analyzeDish(ex[0] || [], candles, ex[1] || [], row || {});
            if (it) { it.rank3d = rank3d; it.series = seriesHead(candles, 80); }
            return finishItem(it);
          });
        }
        if (strategy === "scalp_short") {
          var it2 = analyzeScalp(candles, row || {});
          if (it2) { it2.rank24 = rank24; it2.series = seriesHead(candles, 80); }
          return finishItem(it2);
        }
        if (strategy === "leader_long") {
          var it3 = analyzeLeader(candles, row || {}, undefined, 80);
          if (it3) { it3.rank24 = rank24; }
          return finishItem(it3);
        }

        var item;
        if (strategy === "overheat_short") {
          var rankPct = (q.rank !== undefined && q.rank !== null && q.rank !== "" && q.rank !== "null") ? num(q.rank) : null;
          var ret1h = (q.ret1h !== undefined && q.ret1h !== null && q.ret1h !== "" && q.ret1h !== "null") ? num(q.ret1h) : null;
          item = overheatShortItem(candles, rankPct, ret1h, null, 80, undefined);
        } else if (strategy === "supply_surge") {
          item = analyzeSupply(candles, 80, undefined);
        } else {
          item = analyzeFor(strategy, candles, interval, envMode, undefined, 80);
        }
        return finishItem(item);

        function finishItem(item) {
          if (!item) return { ok: false, error: "지표 계산에 필요한 봉이 부족합니다" };

          return Promise.all([
            pre ? Promise.resolve(pre) : getJSON("/tickers", null, 6000),
            getJSON("/trades", { contract: contract, limit: 100 }, 5000)
          ]).then(function (res) {
            var change = null;
            (res[0] || []).forEach(function (rowT) {
              if (rowT.contract === contract) change = num(rowT.change_percentage);
            });
            var strength = strengthOf(res[1]);

            augmentCommonSeries(item.series, candles);

            if (strategy === "supply_surge") {
              return fetchSupplyStrength(contract, undefined).then(function (st) {
                if (st !== null && st !== undefined) strength = st;
                return buildPayload();
              });
            }
            return buildPayload();

            function buildPayload() {
              if (strategy === "supply_surge") {
                item.strength = strength;
                item.sup_score = supplyScore(item.surge, strength);
                item.cond.B = !!(strength !== null && strength !== undefined && strength >= SUPPLY_SIDE_PCT);
                item.cond.A = !!(strength !== null && strength !== undefined && strength < SUPPLY_SIDE_PCT);
              }

              var payload = {
                ok: true, contract: contract, symbol: symbolOf(contract), interval: interval,
                strategy: strategy, env_mode: envMode,
                env_pct: rnd((envPctOf(interval, envMode) - 1.0) * 100.0, 4),
                change: change !== null ? rnd(change, 6) : null,
                cond: item.cond, match: item.match, price: rnd(item.price),
                strength: strength !== null ? rnd(strength, 6) : null,
                strength_threshold: STRENGTH_THRESHOLD[strategy],
                vol_ratio: rnd(item.vol_ratio, 4), vol_state: item.vol_state,
                plan: item.plan,
                plan_rules: { tight: GG_PLAN_TIGHT, wide: GG_PLAN_WIDE, clamp: GG_PLAN_CLAMP.slice(), rr: GG_RR.slice() },
                series: item.series
              };

              var ch = candles.map(function (c) { return num(c.h); });
              var cl = candles.map(function (c) { return num(c.l); });
              var cc = candles.map(function (c) { return num(c.c); });
              var danteAll = danteValues(ch, cl, cc, DANTE_PERIOD, DANTE_MULT, DANTE_SHIFT, DANTE_FUTURE);
              var nAll = candles.length;
              var start = nAll - item.series.c.length;
              var danteNow = danteAll[nAll - 1];
              payload.dante = [];
              for (var k = start; k < nAll + DANTE_FUTURE; k++) payload.dante.push(rnd(danteAll[k]));
              payload.dante_future = DANTE_FUTURE;
              payload.dante_now = rnd(danteNow);
              payload.dante_gap = danteNow ? rnd((item.price / danteNow - 1.0) * 100.0, 4) : null;

              if (strategy === "bb_env") {
                payload.settle = item.settle; payload.fresh = item.fresh; payload.above = item.above;
                payload.ext = rnd(item.ext, 4); payload.break0 = item.break0; payload.break1 = item.break1;
                payload.gap = rnd(item.gap, 5); payload.fresh_lines = item.fresh_lines; payload.lines = item.lines;
                payload.above_names = item.above_names;
                payload.bb45_up = rnd(item.bb45_up); payload.bb55_up = rnd(item.bb55_up);
                payload.env13_up = rnd(item.env13_up); payload.env22_up = rnd(item.env22_up);
              } else if (strategy === "ichimoku_bb") {
                payload.tenkan = rnd(item.tenkan); payload.kijun = rnd(item.kijun);
                payload.spanA = rnd(item.spanA); payload.spanB = rnd(item.spanB);
                payload.bb40_up = rnd(item.bb40_up); payload.bb20_up = rnd(item.bb20_up);
                payload.bb40_gap = rnd(item.bb40_gap, 5); payload.i_tol_pct = rnd(item.i_tol_pct, 4);
              } else if (strategy === "supply_surge") {
                payload.surge = rnd(item.surge, 3); payload.sup_score = rnd(item.sup_score, 3);
                payload.turnover_5m = rnd(item.turnover_5m); payload.base_5m = rnd(item.base_5m);
                payload.chg5m = rnd(item.chg5m, 3);
                payload.side = (strength !== null && strength !== undefined && strength >= SUPPLY_SIDE_PCT)
                  ? "buy" : ((strength !== null && strength !== undefined) ? "sell" : "flat");
                payload.supply_ratio_min = SUPPLY_RATIO_MIN; payload.supply_side_pct = SUPPLY_SIDE_PCT;
              } else if (strategy === "dish_short") {
                payload.rise72 = rnd(item.rise72, 3); payload.chg3d = rnd(item.chg3d, 3);
                payload.chg24 = rnd(item.chg24, 3); payload.rise24 = rnd(item.rise24, 3);
                payload.chg5m = rnd(item.chg5m, 3); payload.align = !!item.align;
                payload.ma2 = rnd(item.ma2); payload.ma7 = rnd(item.ma7); payload.ma15 = rnd(item.ma15);
                payload.ma60 = rnd(item.ma60); payload.gap_ma60 = rnd(item.gap_ma60, 4);
                payload.rank3d = item.rank3d; payload.rank3d_pct = item.rank3d_pct;
                payload.dish_rules = { rise72: DISH_RISE72_MIN, chg24: DISH_CHG24_MIN, rise24: DISH_RISE24_MIN,
                                       crash: DISH_CRASH_MIN, rank_top: DISH_RANK_TOP, ma: DISH_MA_PERIOD };
              } else if (strategy === "scalp_short") {
                payload.chg24 = rnd(item.chg24, 3); payload.rise24 = rnd(item.rise24, 3);
                payload.chg5m = rnd(item.chg5m, 3);
                payload.ma10 = rnd(item.ma10); payload.gap_ma10 = rnd(item.gap_ma10, 4);
                payload.rank24 = item.rank24; payload.rank24_pct = item.rank24_pct;
                payload.scalp_rules = { chg24: SCALP_CHG24_MIN, rise24: SCALP_RISE24_MIN,
                                        crash: SCALP_CRASH_MIN, rank_top: SCALP_RANK_TOP, ma: SCALP_MA_PERIOD };
              } else if (strategy === "leader_long") {
                payload.chg24 = rnd(item.chg24, 3);
                payload.chg5m = rnd(item.chg5m, 3);
                payload.chg5m_now = rnd(item.chg5m_now, 3);
                payload.chg5m_prev = rnd(item.chg5m_prev, 3);
                payload.vol_ratio = rnd(item.vol_ratio, 4);
                payload.vol_state = item.vol_state;
                payload.vol_pass = !!item.vol_pass;
                payload.surge_bar = item.surge_bar;
                payload.surge_chg = rnd(item.surge_chg, 3);
                payload.rank24 = item.rank24; payload.rank24_pct = item.rank24_pct;
                payload.ma10 = rnd(item.ma10); payload.ma15 = rnd(item.ma15); payload.ma30 = rnd(item.ma30);
                payload.align = !!item.align;
                payload.leader_rules = { surge: LEADER_SURGE_MIN, vol_lookback: LEADER_VOL_LOOKBACK,
                                         vol_mult: LEADER_VOL_MULT, rank_top: LEADER_RANK_TOP,
                                         ma: [LEADER_MA_FAST, LEADER_MA_MID, LEADER_MA_SLOW] };
              }
              if (strategy === "ma_long" || strategy === "ma_short") {
                payload.side = item.side;
                payload.ma = {};
                Object.keys(item.ma).forEach(function (p) { payload.ma[String(p)] = rnd(item.ma[p]); });
                payload.touch = item.touch; payload.turn = item.turn_txt; payload.upper_wick = item.upper_wick;
                payload.gap_ma20 = rnd(item.gap_ma20, 4); payload.gap_ma60 = rnd(item.gap_ma60, 4);
                payload.near_gap = rnd(item.near_gap, 4); payload.near_ma = item.near_ma;
                payload.near = item.near; payload.plan = item.plan;
                payload.plan_rules = { tight: PLAN_TIGHT, wide: PLAN_WIDE, clamp: PLAN_CLAMP.slice(), rr: RR_TARGETS.slice(), touch_tol: MA_TOUCH_TOL };
              } else if (strategy === "gongguri") {
                payload.top = rnd(item.top); payload.btm = rnd(item.btm); payload.mae = rnd(item.mae);
                payload.box_pct = rnd(item.box_pct, 4); payload.box_ok = item.box_ok;
                payload.ext = rnd(item.ext, 4); payload.fresh = item.fresh;
                payload.breakout = item.breakout; payload.touch = item.touch; payload.near = item.near;
                payload.above_mae = item.above_mae; payload.plan = item.plan;
                payload.plan_rules = { tight: GG_PLAN_TIGHT, wide: GG_PLAN_WIDE, clamp: GG_PLAN_CLAMP.slice(), rr: GG_RR.slice(), touch_tol: GG_TOUCH_TOL * 100.0 };
              } else if (strategy === "dante") {
                payload.ext = rnd(item.ext, 4); payload.fresh = item.fresh; payload.breakout = item.breakout;
                payload.hold = item.hold; payload.above = item.above; payload.near = item.near;
                payload.plan = item.plan;
                payload.plan_rules = { tight: GG_PLAN_TIGHT, wide: GG_PLAN_WIDE, clamp: GG_PLAN_CLAMP.slice(), rr: GG_RR.slice(), hold_tol: DANTE_HOLD_TOL, max_ext: DANTE_MAX_EXT };
              } else if (strategy === "overheat_short") {
                payload.rank_pct = item.rank_pct; payload.ret_1h = item.ret_1h; payload.trend_dn = item.trend_dn;
                payload.bb_up = rnd(item.bb_up); payload.bb_mid = rnd(item.bb_mid); payload.bb_low = rnd(item.bb_low);
                payload.atr = rnd(item.atr); payload.atr_pct = rnd(item.atr_pct, 4);
                payload.hold_bars = item.hold_bars; payload.hold_hours = item.hold_hours;
                payload.missing = item.missing || []; payload.near = item.near; payload.plan = item.plan;
                payload.plan_rules = { stop_atr: R1_STOP_ATR, hold_bars: R1_HOLD_BARS, lev: R1_LEV, rank_pct: R1_RANK_PCT };
              } else if (strategy === "ichi_pullback") {
                payload.tenkan = rnd(item.tenkan); payload.kijun = rnd(item.kijun);
                payload.spanA = rnd(item.spanA); payload.spanB = rnd(item.spanB);
                payload.dead_cross = item.dead_cross; payload.cross_age = item.cross_age; payload.break_age = item.break_age;
                payload.cross_idx = item.cross_idx; payload.break_idx = item.break_idx;
                payload.ext = rnd(item.ext, 4); payload.gap = rnd(item.gap, 5);
                payload.atr = rnd(item.atr); payload.atr_pct = rnd(item.atr_pct, 4);
                payload.near = item.near; payload.plan = item.plan;
                payload.plan_rules = { tight: PLAN_TIGHT, wide: ICHI_PLAN_CLAMP[1], clamp: ICHI_PLAN_CLAMP.slice(),
                  rr: RR_TARGETS.slice(), cross_look: ICHI_CROSS_LOOK, fresh_bars: ICHI_FRESH_BARS,
                  max_ext: ICHI_MAX_EXT, plan_atr: ICHI_PLAN_ATR };
              }
              return payload;
            }
          });
        }
      });
    });
  }

  /* ------------------------------------------------------------- api/symbols */
  /* 종목 검색 자동완성·존재 확인용 — 거래 중인 Gate.io USDT 무기한 선물 전 종목.
     24시간 거래대금 순으로 이름만 돌려준다(응답이 가볍도록 volume·stock 은 상위 400개만). */
  var SYMBOLS_CACHE = { at: 0, data: null };
  var SYMBOLS_TTL_MS = 600000;
  function apiSymbols() {
    var now = Date.now();
    if (SYMBOLS_CACHE.data && now - SYMBOLS_CACHE.at < SYMBOLS_TTL_MS) {
      return Promise.resolve(SYMBOLS_CACHE.data);
    }
    return Promise.all([
      getJSON("/tickers", null, 8000),
      getJSON("/contracts", null, 8000)
    ]).then(function (res) {
      var tickers = res[0] || [], contracts = res[1] || [];
      var meta = {};
      contracts.forEach(function (c) { meta[c.name] = c; });
      var rows = [];
      tickers.forEach(function (t) {
        var name = t.contract;
        if (!name || name.slice(-5) !== "_USDT") return;
        var m = meta[name];
        if (!m) return;
        if (m.status !== "trading" || m.in_delisting) return;
        rows.push({
          symbol: symbolOf(name), contract: name,
          volume: Math.round(num(t.volume_24h_quote)),
          stock: m.contract_type === "stocks"
        });
      });
      rows.sort(function (a, b) { return b.volume - a.volume; });
      if (!rows.length) return { ok: false, error: "종목 목록을 받지 못했습니다" };
      var out = {
        ok: true, count: rows.length, updated_at: Math.floor(now / 1000),
        symbols: rows.map(function (r) { return r.symbol; }),
        rows: rows.slice(0, 400)
      };
      SYMBOLS_CACHE = { at: now, data: out };
      return out;
    }).catch(function () {
      return { ok: false, error: "종목 목록을 받지 못했습니다" };
    });
  }

  /* --------------------------------------------------------------- api/load */
  function apiLoad() {
    return Promise.resolve({
      intervals: INTERVALS.slice(), min_vols: MIN_VOLS.slice(),
      strategies: ALL_STRATEGIES.slice(),
      strength_threshold: STRENGTH_THRESHOLD, env_modes: ENV_CHOICES.slice(), env_auto: ENV_AUTO,
      defaults: {
        strategy: "ichimoku_bb", interval: "5m", min_vol: 5000000,
        use_strength: false, use_ob: false, use_vol: true, hide_stock: true, env_mode: ENV_DEFAULT,
        use_strength_by_strategy: { ichimoku_bb: false, bb_env: true, ma_long: false, ma_short: false, gongguri: false, dante: false, overheat_short: false, ichi_pullback: false, supply_surge: false, dish_short: false, scalp_short: false, leader_long: false },
        use_vol_by_strategy: { ichimoku_bb: true, bb_env: false, ma_long: false, ma_short: false, gongguri: false, dante: false, overheat_short: false, ichi_pullback: false, supply_surge: false, dish_short: false, scalp_short: false, leader_long: false }
      },
      rules: { vol_mult: VOL_SURGE_MULT, fresh_bars: FRESH_BARS, max_ext_pct: MAX_EXT_PCT, i_tol: I_TOL,
        sl_mult: SL_MULT, surge_range_max: SURGE_RANGE_MAX, lev_loss_cap: LEV_LOSS_CAP,
        ma_periods: MA_PERIODS.slice(), ma_touch_tol: MA_TOUCH_TOL, ma_near_gap: MA_NEAR_GAP, ma_candles: MA_CANDLES,
        plan_tight: PLAN_TIGHT, plan_wide: PLAN_WIDE, plan_clamp: PLAN_CLAMP.slice(), rr_targets: RR_TARGETS.slice(),
        gg_p2: GG_P2, gg_fresh_bars: GG_FRESH_BARS, gg_touch_tol: GG_TOUCH_TOL * 100.0,
        gg_max_ext: GG_MAX_EXT, gg_near_below: GG_NEAR_BELOW,
        dante_period: DANTE_PERIOD, dante_mult: DANTE_MULT, dante_shift: DANTE_SHIFT, dante_future: DANTE_FUTURE,
        r1_lookback_bars: R1_LOOKBACK_BARS, r1_rank_pct: R1_RANK_PCT, r1_stop_atr: R1_STOP_ATR,
        r1_hold_bars: R1_HOLD_BARS, r1_lev: R1_LEV, r1_atr_period: R1_ATR_PERIOD, r1_ema: [R1_EMA_FAST, R1_EMA_SLOW],
        r1_min_symbols: R1_MIN_SYMBOLS,
        ichi_tenkan: ICHI_TENKAN, ichi_kijun: ICHI_KIJUN, ichi_cross_look: ICHI_CROSS_LOOK,
        ichi_fresh_bars: ICHI_FRESH_BARS, ichi_max_ext: ICHI_MAX_EXT, ichi_near_below: ICHI_NEAR_BELOW,
        ichi_plan_atr: ICHI_PLAN_ATR, ichi_plan_clamp: ICHI_PLAN_CLAMP.slice(),
        leader_surge: LEADER_SURGE_MIN, leader_vol_lookback: LEADER_VOL_LOOKBACK,
        leader_vol_mult: LEADER_VOL_MULT, leader_rank_top: LEADER_RANK_TOP,
        leader_ma: [LEADER_MA_FAST, LEADER_MA_MID, LEADER_MA_SLOW] },
      limits: { max_universe: MAX_UNIVERSE }, cached: null
    });
  }

  /* --------------------------------------------------------------- router */
  function parseQuery(qs) {
    var out = {};
    (qs || "").split("&").forEach(function (part) {
      if (!part) return;
      var i = part.indexOf("=");
      var k = i < 0 ? part : part.slice(0, i);
      var v = i < 0 ? "" : part.slice(i + 1);
      try { out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, " ")); }
      catch (e) { out[k] = v; }
    });
    return out;
  }
  function handleApi(path) {
    var raw = String(path || "");
    var qi = raw.indexOf("?");
    var route = qi < 0 ? raw : raw.slice(0, qi);
    var query = parseQuery(qi < 0 ? "" : raw.slice(qi + 1));
    route = route.replace(/^\.?\//, "").replace(/^api\//, "");
    if (route === "scan") return apiScan(query);
    if (route === "chart") return apiChart(query);
    if (route === "symbols") return apiSymbols();
    if (route === "load") return apiLoad();
    return Promise.resolve({ ok: false, error: "알 수 없는 요청: " + path });
  }

  var ENGINE = {
    handleApi: handleApi,
    apiScan: apiScan, apiChart: apiChart, apiLoad: apiLoad, apiSymbols: apiSymbols,
    analyze: analyze, analyzeBbEnv: analyzeBbEnv, analyzeMa: analyzeMa,
    analyzeGongguri: analyzeGongguri, analyzeDante: analyzeDante,
    overheatShortItem: overheatShortItem, overheatShortScan: overheatShortScan,
    overheatShortCandidates: overheatShortCandidates,
    analyzeIchiPullback: analyzeIchiPullback, ichiPullbackPlan: ichiPullbackPlan,
    analyzeLeader: analyzeLeader, scanLeader: scanLeader,
    compact: compact, tradePlan: tradePlan, danteValues: danteValues,
    hourlyTrend: hourlyTrend, atr14: atr14, gongguriLines: gongguriLines,
    bollinger: bollinger, sma: sma, ema: ema, rnd: rnd,
    constants: {
      MA_PERIODS: MA_PERIODS, SL_MULT: SL_MULT, SURGE_RANGE_MAX: SURGE_RANGE_MAX,
      LEV_TABLE: LEV_TABLE, DANTE_FUTURE: DANTE_FUTURE, R1_HOLD_BARS: R1_HOLD_BARS,
      ENV_AUTO: ENV_AUTO, I_TOL: I_TOL
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = ENGINE;
  global.CS_ENGINE = ENGINE;
})(typeof window !== "undefined" ? window : globalThis);
