// =========================================================
// route-core.js — ข้อ 3: Algorithm เส้นทางการเก็บ (ตาม Route.md หัวข้อ 4)
// ไม่มี DOM / Leaflet → ใช้ได้ทั้งในเบราว์เซอร์ (window.RouteCore) และ Node (require)
// =========================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RouteCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ค่าคงที่ (Route.md หัวข้อ 2) — ปรับได้ผ่าน options ของแต่ละฟังก์ชัน
  const DEFAULTS = Object.freeze({
    FULL_THRESHOLD: 80,
    ROAD_FACTOR: 1.3,
    RETURN_TO_DEPOT: true,
    // 'direct'  = จากถังสุดท้ายกลับ depot ด้วยทางที่สั้นที่สุด (อาจเป็นถนนคนละเส้นกับขาไป → เป็นวง)
    // 'retrace' = ขากลับย้อนทางเดิม (ไป-กลับถนนเส้นเดียว)
    RETURN_MODE: 'direct',
    TWO_OPT_MAX_ITER: 1000,
  });
  const EPSILON = 1e-9;

  function opt(options, key) {
    return options && options[key] !== undefined ? options[key] : DEFAULTS[key];
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function round2(x) {
    return Math.round(x * 100) / 100;
  }

  // ---------------------------------------------------------
  // 4.1 ระยะทาง — Haversine
  // ---------------------------------------------------------
  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineKm(a, b) {
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function roadKm(a, b, options) {
    return haversineKm(a, b) * opt(options, 'ROAD_FACTOR');
  }

  // ---------------------------------------------------------
  // 4.2 Distance Matrix — points[0] = depot, points[1..n] = bins
  // ---------------------------------------------------------
  function buildMatrix(points, options) {
    const size = points.length;
    const m = Array.from({ length: size }, () => new Array(size).fill(0));
    for (let i = 0; i < size; i++) {
      for (let j = i + 1; j < size; j++) {
        m[i][j] = m[j][i] = roadKm(points[i], points[j], options);
      }
    }
    return m;
  }

  // ---------------------------------------------------------
  // 4.3 เลือกถังที่ต้องเก็บ
  // ---------------------------------------------------------
  function selectFullBins(bins, options) {
    const threshold = opt(options, 'FULL_THRESHOLD');
    return bins.filter((b) => b.fillLevel >= threshold);
  }

  // ---------------------------------------------------------
  // 4.4 Nearest Neighbor + 2-opt
  // ---------------------------------------------------------
  function nearestNeighbor(m, n) {
    const tour = [0];
    const visited = new Set([0]);
    let current = 0;
    while (visited.size < n + 1) {
      let next = -1;
      let best = Infinity;
      for (let j = 1; j <= n; j++) {
        if (!visited.has(j) && m[current][j] < best) {
          best = m[current][j];
          next = j;
        }
      }
      tour.push(next);
      visited.add(next);
      current = next;
    }
    return tour;
  }

  function reverse(arr, i, k) {
    while (i < k) {
      const t = arr[i];
      arr[i] = arr[k];
      arr[k] = t;
      i++;
      k--;
    }
  }

  function isSymmetric(m) {
    for (let i = 0; i < m.length; i++) {
      for (let j = i + 1; j < m.length; j++) {
        if (Math.abs(m[i][j] - m[j][i]) > EPSILON) return false;
      }
    }
    return true;
  }

  // 2-opt สำหรับ matrix ไม่สมมาตร (ระยะถนนจริงมีถนนวันเวย์): การกลับด้านช่วงย่อยเปลี่ยนทิศของทุกขอบในช่วง
  // จึงต้องคำนวณความยาวทั้งเส้นใหม่แทนสูตร 4 ขอบ (O(n³) ต่อรอบ — n หลักสิบยังเร็วมาก)
  function twoOptAsymmetric(tour, m, back, maxIter) {
    let best = tourLength(tour, m, back);
    let improved = true;
    let iter = 0;
    while (improved && iter < maxIter) {
      improved = false;
      iter++;
      for (let i = 1; i <= tour.length - 2; i++) {
        for (let k = i + 1; k <= tour.length - 1; k++) {
          reverse(tour, i, k);
          const len = tourLength(tour, m, back);
          if (len < best - EPSILON) {
            best = len;
            improved = true;
          } else {
            reverse(tour, i, k);
          }
        }
      }
    }
    return tour;
  }

  function twoOpt(initialTour, m, returnToDepot, options) {
    const tour = initialTour.slice();
    const back = returnToDepot === undefined ? DEFAULTS.RETURN_TO_DEPOT : returnToDepot;
    const maxIter = opt(options, 'TWO_OPT_MAX_ITER');
    if (!isSymmetric(m)) return twoOptAsymmetric(tour, m, back, maxIter);
    let improved = true;
    let iter = 0;
    while (improved && iter < maxIter) {
      improved = false;
      iter++;
      for (let i = 1; i <= tour.length - 2; i++) {
        // ไม่ย้าย depot (index 0)
        for (let k = i + 1; k <= tour.length - 1; k++) {
          const a = tour[i - 1];
          const b = tour[i];
          const c = tour[k];
          const d = k + 1 < tour.length ? tour[k + 1] : back ? tour[0] : null;
          const before = m[a][b] + (d !== null ? m[c][d] : 0);
          const after = m[a][c] + (d !== null ? m[b][d] : 0);
          if (after < before - EPSILON) {
            reverse(tour, i, k);
            improved = true;
          }
        }
      }
    }
    return tour;
  }

  // ระยะของ "ไป-กลับทางเดิม" = Σ ขาไป + Σ ขากลับ (ย้อนทุกขอบ) → เท่ากับ open path บน m[i][j] + m[j][i]
  function symmetrize(m) {
    return m.map((row, i) => row.map((v, j) => v + m[j][i]));
  }

  function tourLength(tour, m, returnToDepot) {
    const back = returnToDepot === undefined ? DEFAULTS.RETURN_TO_DEPOT : returnToDepot;
    if (tour.length <= 1) return 0;
    let sum = 0;
    for (let i = 0; i < tour.length - 1; i++) sum += m[tour[i]][tour[i + 1]];
    if (back) sum += m[tour[tour.length - 1]][tour[0]];
    return sum;
  }

  /**
   * วางแผนเส้นทาง: เลือกถังเต็ม → NN → 2-opt → Route (snapshot)
   * ถ้าไม่มี depot (Route.md หัวข้อ 6) ใช้ถังเต็มใบแรกเป็นจุดเริ่ม
   * @returns {{error:'NO_FULL_BINS'} | Route}
   */
  function planRoute(bins, depot, options) {
    const full = selectFullBins(bins, options);
    if (full.length === 0) return { error: 'NO_FULL_BINS' };

    const returnToDepot = opt(options, 'RETURN_TO_DEPOT');
    const start = depot && Number.isFinite(depot.lat) && Number.isFinite(depot.lng)
      ? { lat: depot.lat, lng: depot.lng, name: depot.name }
      : { lat: full[0].lat, lng: full[0].lng, name: `เริ่มที่ ${full[0].id}` };

    const points = [start, ...full];
    // options.matrix: ระยะถนนจริง (km) เรียงเป็น [depot, ...selectFullBins(bins)] เช่นจาก OSRM /table
    // (Route.md หัวข้อ 8) — ถ้าไม่มีหรือขนาดไม่ตรง ใช้ Haversine × ROAD_FACTOR
    const given = options && options.matrix;
    const useGiven = Array.isArray(given) && given.length === points.length &&
      given.every((row) => Array.isArray(row) && row.length === points.length && row.every(Number.isFinite));
    const m = useGiven ? given : buildMatrix(points, options);

    const returnMode = returnToDepot && opt(options, 'RETURN_MODE') === 'retrace' ? 'retrace' : 'direct';
    const mPlan = returnMode === 'retrace' ? symmetrize(m) : m;
    const backPlan = returnMode === 'retrace' ? false : returnToDepot;
    let tour = nearestNeighbor(mPlan, full.length);
    const nnDistanceKm = tourLength(tour, mPlan, backPlan);
    if (full.length >= 3) tour = twoOpt(tour, mPlan, backPlan, options);

    const startedAt = (options && options.now) || nowIso();
    return {
      id: `R-${Date.parse(startedAt).toString(36)}`,
      status: 'active',
      startedAt,
      depot: start,
      returnToDepot,
      returnMode,
      stops: tour.slice(1).map((idx, i) => ({
        binId: points[idx].id,
        order: i + 1,
        fillAtStart: points[idx].fillLevel,
        status: 'pending',
      })),
      plannedDistanceKm: tourLength(tour, mPlan, backPlan),
      nnDistanceKm,
      distanceSource: useGiven ? (options.distanceSource || 'road') : 'haversine',
      // เก็บ matrix ไว้คิดระยะจริงตอนสรุป (ลำดับที่เก็บจริงอาจต่างจากแผน)
      matrixIds: useGiven ? ['__depot__', ...full.map((b) => b.id)] : undefined,
      matrix: useGiven ? m.map((row) => row.slice()) : undefined,
    };
  }

  // ---------------------------------------------------------
  // 4.6 กด "เก็บแล้ว" / "ข้าม"
  // ctx = { getBin(id), saveBin(bin), now?() }
  // คืนค่า { changed, finished, summary? }
  // ---------------------------------------------------------
  function nextPendingStop(route) {
    if (!route || route.status !== 'active') return null;
    return route.stops.find((s) => s.status === 'pending') || null;
  }

  function markStop(route, binId, status, ctx) {
    const stop = route && route.stops.find((s) => s.binId === binId);
    if (!route || route.status !== 'active' || !stop || stop.status !== 'pending') {
      return { changed: false, finished: false }; // idempotent
    }
    const time = (ctx.now && ctx.now()) || nowIso();
    stop.status = status;
    if (status === 'collected') {
      stop.collectedAt = time;
      const bin = ctx.getBin(binId);
      if (bin) ctx.saveBin({ ...bin, fillLevel: 0, lastCollectedAt: time }); // ⬅ รีเซ็ตเป็น 0%
    } else {
      stop.skippedAt = time;
    }

    if (route.stops.every((s) => s.status !== 'pending')) {
      const summary = finishRoute(route, ctx);
      return { changed: true, finished: true, summary };
    }
    return { changed: true, finished: false };
  }

  function collectStop(route, binId, ctx) {
    return markStop(route, binId, 'collected', ctx);
  }

  function skipStop(route, binId, ctx) {
    return markStop(route, binId, 'skipped', ctx);
  }

  // ---------------------------------------------------------
  // 4.7 จบรอบ + สรุปผล
  // ---------------------------------------------------------
  function finishRoute(route, ctx) {
    if (!route || route.status !== 'active') return null;
    route.status = 'finished';
    route.finishedAt = (ctx && ctx.now && ctx.now()) || nowIso();
    // stop ที่ยัง pending ตอนกดจบเอง → นับเป็น skipped (ถังไม่ถูกรีเซ็ต)
    route.stops.forEach((s) => {
      if (s.status === 'pending') s.status = 'skipped';
    });
    return buildSummary(route, ctx);
  }

  function cancelRoute(route, ctx) {
    if (!route || route.status !== 'active') return false;
    route.status = 'cancelled';
    route.finishedAt = (ctx && ctx.now && ctx.now()) || nowIso();
    return true; // ไม่สร้างสรุป, ถังที่เก็บไปแล้วยังคงเป็น 0%
  }

  function buildSummary(route, ctx, options) {
    const getBin = (ctx && ctx.getBin) || (() => null);
    const returnToDepot = route.returnToDepot !== undefined ? route.returnToDepot : opt(options, 'RETURN_TO_DEPOT');

    const collected = route.stops
      .filter((s) => s.status === 'collected')
      .sort((a, b) => Date.parse(a.collectedAt) - Date.parse(b.collectedAt)); // ลำดับที่เก็บจริง
    const skipped = route.stops.filter((s) => s.status === 'skipped');

    // ระยะขา a→b: ใช้ระยะถนนจริงที่ได้ตอนวางแผน (ถ้ามี) ไม่งั้น Haversine × ROAD_FACTOR
    const hasMatrix = route.matrix && route.matrixIds;
    const node = (id) => (id === '__depot__' ? route.depot : getBin(id));
    const leg = (a, b) => (hasMatrix
      ? route.matrix[route.matrixIds.indexOf(a)][route.matrixIds.indexOf(b)]
      : roadKm(node(a), node(b), options));

    const ids = ['__depot__', ...collected.map((s) => s.binId).filter((id) => hasMatrix || node(id))];
    let actual = 0;
    for (let i = 0; i < ids.length - 1; i++) {
      actual += leg(ids[i], ids[i + 1]);
      if (returnToDepot && route.returnMode === 'retrace') actual += leg(ids[i + 1], ids[i]); // ย้อนทางเดิม
    }
    if (returnToDepot && route.returnMode !== 'retrace' && ids.length > 1) {
      actual += leg(ids[ids.length - 1], '__depot__');
    }

    let wasteCollectedL;
    collected.forEach((s) => {
      const bin = getBin(s.binId);
      if (bin && Number.isFinite(bin.capacityL)) {
        wasteCollectedL = (wasteCollectedL || 0) + (s.fillAtStart / 100) * bin.capacityL;
      }
    });

    const end = route.finishedAt ? Date.parse(route.finishedAt) : Date.now();
    return {
      routeId: route.id,
      startedAt: route.startedAt,
      finishedAt: route.finishedAt,
      plannedCount: route.stops.length,
      collectedCount: collected.length,
      skippedCount: skipped.length,
      skippedBinIds: skipped.map((s) => s.binId),
      distanceSource: route.distanceSource || 'haversine',
      returnMode: route.returnMode || 'direct',
      plannedDistanceKm: round2(route.plannedDistanceKm),
      actualDistanceKm: round2(actual),
      durationMin: Math.max(0, Math.round((end - Date.parse(route.startedAt)) / 60000)),
      wasteCollectedL: wasteCollectedL === undefined ? undefined : Math.round(wasteCollectedL),
    };
  }

  return {
    DEFAULTS,
    haversineKm,
    roadKm,
    buildMatrix,
    selectFullBins,
    nearestNeighbor,
    twoOpt,
    tourLength,
    symmetrize,
    planRoute,
    nextPendingStop,
    collectStop,
    skipStop,
    finishRoute,
    cancelRoute,
    buildSummary,
  };
});
