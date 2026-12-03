// =========================================================
// route.test.js — Test Cases T1–T10 จาก Route.md หัวข้อ 7
// รันได้ 2 แบบ:
//   - Node:     node web/tests/route.test.js
//   - Browser:  เปิด web/tests/index.html
// =========================================================
(function () {
  const isNode = typeof module === 'object' && module.exports;
  const RC = isNode ? require('../route-core.js') : window.RouteCore;

  const results = [];
  function test(name, fn) {
    try {
      fn();
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, error: (e && e.message) || String(e) });
    }
  }
  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'assertion failed');
  }
  function eq(actual, expected, msg) {
    if (actual !== expected) throw new Error(`${msg || 'not equal'}: expected ${expected}, got ${actual}`);
  }

  // ---------- helpers ----------
  function bin(id, lat, lng, fillLevel, capacityL = 240) {
    return { id, name: id, lat, lng, fillLevel, capacityL };
  }
  function makeStore(bins) {
    const map = new Map(bins.map((b) => [b.id, { ...b }]));
    return {
      getBin: (id) => map.get(id) || null,
      saveBin: (b) => map.set(b.id, { ...b }),
    };
  }
  // นาฬิกาจำลอง: เดินหน้าทีละ 1 นาทีทุกครั้งที่เรียก
  function fakeClock(startIso) {
    let t = Date.parse(startIso);
    return () => {
      t += 60000;
      return new Date(t).toISOString();
    };
  }
  function segmentsCross(p1, p2, p3, p4) {
    const key = (p) => `${p.lat},${p.lng}`;
    if (new Set([key(p1), key(p2), key(p3), key(p4)]).size < 4) return false;
    const o = (a, b, c) => (b.lng - a.lng) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lng - a.lng);
    return o(p1, p2, p3) * o(p1, p2, p4) < 0 && o(p3, p4, p1) * o(p3, p4, p2) < 0;
  }
  function tourHasCrossing(tour, points) {
    const cyc = [...tour, tour[0]].map((i) => points[i]);
    const segs = [];
    for (let i = 0; i < cyc.length - 1; i++) segs.push([cyc[i], cyc[i + 1]]);
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 2; j < segs.length; j++) {
        if (i === 0 && j === segs.length - 1) continue; // ขอบติดกันที่ depot
        if (segmentsCross(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) return true;
      }
    }
    return false;
  }
  function seededRandom(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  const DEPOT = { lat: 13.0, lng: 100.0 };

  // ---------- T1–T10 ----------
  test('T1: ถังทุกใบ < 80% → NO_FULL_BINS', () => {
    const r = RC.planRoute([bin('A', 13.001, 100.001, 79), bin('B', 13.002, 100.0, 10)], DEPOT);
    eq(r.error, 'NO_FULL_BINS', 'error');
    assert(!r.stops, 'ไม่ควรมี route');
  });

  test('T2: ถังเต็ม 1 ใบ → 1 stop, ระยะ = depot→ถัง→depot', () => {
    const b = bin('A', 13.01, 100.01, 90);
    const r = RC.planRoute([b, bin('B', 13.02, 100.0, 20)], DEPOT);
    eq(r.stops.length, 1, 'stops');
    eq(r.stops[0].binId, 'A', 'binId');
    const expected = 2 * RC.roadKm(DEPOT, b);
    assert(Math.abs(r.plannedDistanceKm - expected) < 1e-9, `distance ${r.plannedDistanceKm} vs ${expected}`);
  });

  test('T3: ถังเต็ม 4 ใบที่มุมสี่เหลี่ยม → เดินรอบขอบ ไม่มีเส้นตัด', () => {
    const bins = [
      bin('NE', 13.01, 100.01, 90),
      bin('SW', 12.99, 99.99, 90),
      bin('NW', 13.01, 99.99, 90),
      bin('SE', 12.99, 100.01, 90),
    ];
    const depot = { lat: 13.0, lng: 99.985 }; // นอกสี่เหลี่ยมด้านซ้าย
    const r = RC.planRoute(bins, depot);
    const order = r.stops.map((s) => s.binId).join(',');
    assert(order === 'NW,NE,SE,SW' || order === 'SW,SE,NE,NW', `order ${order}`);
    const pts = [depot, ...r.stops.map((s) => bins.find((b) => b.id === s.binId))];
    assert(!tourHasCrossing(pts.map((_, i) => i), pts), 'มีเส้นตัดกัน');
  });

  test('T4: Nearest Neighbor ให้เส้นตัด → หลัง 2-opt สั้นลงและไม่มีเส้นตัด', () => {
    const pts = [
      DEPOT,
      { lat: 12.993, lng: 99.986 },
      { lat: 13.006, lng: 99.9829 },
      { lat: 13.0014, lng: 99.9946 },
      { lat: 12.9823, lng: 100.0003 },
      { lat: 12.9815, lng: 99.9973 },
    ];
    const m = RC.buildMatrix(pts);
    const nn = RC.nearestNeighbor(m, pts.length - 1);
    assert(tourHasCrossing(nn, pts), 'fixture: NN ควรมีเส้นตัด');
    const opt = RC.twoOpt(nn, m, true);
    assert(RC.tourLength(opt, m, true) < RC.tourLength(nn, m, true) - 1e-9, 'ระยะไม่ลดลง');
    assert(!tourHasCrossing(opt, pts), 'ยังมีเส้นตัดหลัง 2-opt');
  });

  test('T5: planRoute — ระยะหลัง 2-opt ≤ ระยะ NN เสมอ (300 ชุดสุ่ม)', () => {
    const rnd = seededRandom(427);
    for (let t = 0; t < 300; t++) {
      const n = 1 + Math.floor(rnd() * 25);
      const bins = Array.from({ length: n }, (_, i) =>
        bin(`B${i}`, 13 + (rnd() - 0.5) * 0.05, 100 + (rnd() - 0.5) * 0.05, 80 + Math.floor(rnd() * 21))
      );
      for (const back of [true, false]) {
        const r = RC.planRoute(bins, DEPOT, { RETURN_TO_DEPOT: back });
        assert(r.plannedDistanceKm <= r.nnDistanceKm + 1e-9, `case ${t}: ${r.plannedDistanceKm} > ${r.nnDistanceKm}`);
        eq(new Set(r.stops.map((s) => s.binId)).size, n, `case ${t}: ทุกถังต้องอยู่ใน route ครั้งเดียว`);
      }
    }
  });

  test('T6: collectStop → fillLevel = 0, status = collected, มี collectedAt', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95)];
    const store = makeStore(bins);
    const r = RC.planRoute(bins, DEPOT);
    const res = RC.collectStop(r, 'A', store);
    assert(res.changed, 'changed');
    eq(store.getBin('A').fillLevel, 0, 'fillLevel');
    const stop = r.stops.find((s) => s.binId === 'A');
    eq(stop.status, 'collected', 'status');
    assert(stop.collectedAt, 'collectedAt');
    eq(store.getBin('A').lastCollectedAt, stop.collectedAt, 'lastCollectedAt');
    eq(store.getBin('B').fillLevel, 95, 'ถังอื่นต้องไม่เปลี่ยน');
  });

  test('T7: collectStop ซ้ำ 2 ครั้ง → ผลเหมือนกดครั้งเดียว (+ binId ที่ไม่อยู่ใน route)', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95), bin('C', 13.0, 100.02, 10)];
    const store = makeStore(bins);
    const r = RC.planRoute(bins, DEPOT);
    RC.collectStop(r, 'A', store);
    const snapshot = JSON.stringify(r);
    const second = RC.collectStop(r, 'A', store);
    assert(!second.changed, 'กดซ้ำต้องไม่มีผล');
    eq(JSON.stringify(r), snapshot, 'route เปลี่ยน');
    const outside = RC.collectStop(r, 'C', store);
    assert(!outside.changed, 'ถังนอก route ต้องไม่มีผล');
    eq(store.getBin('C').fillLevel, 10, 'ถังนอก route ถูกรีเซ็ต');
  });

  test('T8: เก็บครบทุกจุด → finished อัตโนมัติ, collectedCount = จำนวน stop', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95), bin('C', 13.0, 100.02, 99)];
    const store = makeStore(bins);
    const now = fakeClock('2026-12-02T08:00:00.000Z');
    const r = RC.planRoute(bins, DEPOT, { now: '2026-12-02T08:00:00.000Z' });
    let last;
    r.stops.forEach((s) => {
      last = RC.collectStop(r, s.binId, { ...store, now });
    });
    assert(last.finished, 'ควรจบรอบอัตโนมัติ');
    eq(r.status, 'finished', 'status');
    eq(last.summary.collectedCount, 3, 'collectedCount');
    eq(last.summary.skippedCount, 0, 'skippedCount');
    eq(last.summary.durationMin, 4, 'durationMin'); // 3 เก็บ + 1 finish นาที
    eq(last.summary.wasteCollectedL, Math.round(0.9 * 240 + 0.95 * 240 + 0.99 * 240), 'wasteCollectedL');
    // เก็บตามแผน → ระยะจริง = ระยะตามแผน
    assert(Math.abs(last.summary.actualDistanceKm - last.summary.plannedDistanceKm) < 0.011, 'actual ≈ planned');
  });

  test('T9: เก็บ 3 จาก 5 แล้วกดจบ → collected 3, skipped 2, ถังที่ skip ค่าไม่เปลี่ยน', () => {
    const bins = [
      bin('A', 13.01, 100.0, 81),
      bin('B', 13.02, 100.0, 82),
      bin('C', 13.0, 100.02, 83),
      bin('D', 12.99, 100.01, 84),
      bin('E', 12.98, 99.99, 85),
    ];
    const store = makeStore(bins);
    const r = RC.planRoute(bins, DEPOT);
    const ids = r.stops.map((s) => s.binId);
    ids.slice(0, 3).forEach((id) => RC.collectStop(r, id, store));
    const summary = RC.finishRoute(r, store);
    eq(summary.collectedCount, 3, 'collected');
    eq(summary.skippedCount, 2, 'skipped');
    ids.slice(3).forEach((id) => {
      eq(store.getBin(id).fillLevel, bins.find((b) => b.id === id).fillLevel, `fill ของ ${id}`);
    });
    eq(r.stops.filter((s) => s.status === 'pending').length, 0, 'ไม่ควรเหลือ pending');
    assert(RC.finishRoute(r, store) === null, 'จบซ้ำต้องไม่มีผล');
  });

  test('T10: haversineKm กรุงเทพฯ → เชียงใหม่ ≈ 580 km (±5)', () => {
    const d = RC.haversineKm({ lat: 13.7563, lng: 100.5018 }, { lat: 18.7883, lng: 98.9853 });
    assert(Math.abs(d - 580) <= 5, `got ${d}`);
  });

  // ---------- extra edge cases (Route.md หัวข้อ 6) ----------
  test('Edge: skipStop ไม่รีเซ็ต fillLevel', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95)];
    const store = makeStore(bins);
    const r = RC.planRoute(bins, DEPOT);
    RC.skipStop(r, 'A', store);
    eq(store.getBin('A').fillLevel, 90, 'fill');
    eq(r.stops.find((s) => s.binId === 'A').status, 'skipped', 'status');
  });

  test('Edge: cancelRoute → cancelled, ถังที่เก็บแล้วยังเป็น 0%', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95)];
    const store = makeStore(bins);
    const r = RC.planRoute(bins, DEPOT);
    RC.collectStop(r, 'A', store);
    assert(RC.cancelRoute(r), 'cancel');
    eq(r.status, 'cancelled', 'status');
    eq(store.getBin('A').fillLevel, 0, 'A');
    assert(!RC.collectStop(r, 'B', store).changed, 'route ที่ยกเลิกแล้วต้องกดไม่ได้');
  });

  test('Edge: ถังพิกัดซ้ำกัน → ระยะ 0 ไม่ error', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.01, 100.0, 90), bin('C', 13.01, 100.0, 90)];
    const r = RC.planRoute(bins, DEPOT);
    eq(r.stops.length, 3, 'stops');
    assert(Number.isFinite(r.plannedDistanceKm), 'distance');
  });

  test('Edge: ไม่มี depot → ใช้ถังเต็มใบแรกเป็นจุดเริ่ม', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95)];
    const r = RC.planRoute(bins, null);
    eq(r.depot.lat, 13.01, 'depot.lat');
    eq(r.stops.length, 2, 'stops');
  });

  // ---------- ระยะถนนจริง (Route.md หัวข้อ 8: matrix จาก OSRM /table) ----------
  test('Road matrix: planRoute ใช้ matrix ที่ส่งมา + ระยะสรุปคิดจาก matrix', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95), bin('C', 13.0, 100.02, 10)];
    // [depot, A, B] — ไม่สมมาตร (มีถนนวันเวย์)
    const m = [
      [0, 1.0, 2.0],
      [1.5, 0, 0.5],
      [2.5, 0.7, 0],
    ];
    const store = makeStore(bins);
    const r = RC.planRoute(bins, DEPOT, { matrix: m, distanceSource: 'osrm' });
    eq(r.distanceSource, 'osrm', 'distanceSource');
    eq(r.stops.map((s) => s.binId).join(','), 'A,B', 'order');
    assert(Math.abs(r.plannedDistanceKm - (1.0 + 0.5 + 2.5)) < 1e-9, `planned ${r.plannedDistanceKm}`);
    const now = fakeClock('2026-12-02T08:00:00.000Z');
    RC.collectStop(r, 'B', { ...store, now }); // เก็บสลับลำดับ: B ก่อน A
    const res = RC.collectStop(r, 'A', { ...store, now });
    assert(Math.abs(res.summary.actualDistanceKm - (2.0 + 0.7 + 1.5)) < 0.005, `actual ${res.summary.actualDistanceKm}`);
  });

  test('Road matrix: ขนาดไม่ตรง / มีค่าไม่ใช่ตัวเลข → fallback Haversine', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95)];
    eq(RC.planRoute(bins, DEPOT, { matrix: [[0, 1], [1, 0]] }).distanceSource, 'haversine', 'size');
    eq(RC.planRoute(bins, DEPOT, { matrix: [[0, 1, NaN], [1, 0, 1], [1, 1, 0]] }).distanceSource, 'haversine', 'NaN');
  });

  test('2-opt matrix ไม่สมมาตร: ระยะไม่แย่กว่า NN และทุกถังอยู่ครบ (300 ชุดสุ่ม)', () => {
    const rnd = seededRandom(99);
    for (let t = 0; t < 300; t++) {
      const n = 3 + Math.floor(rnd() * 15);
      const m = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === j ? 0 : 0.1 + rnd())));
      const nn = RC.nearestNeighbor(m, n);
      const opt = RC.twoOpt(nn, m, true);
      assert(RC.tourLength(opt, m, true) <= RC.tourLength(nn, m, true) + 1e-9, `case ${t}`);
      eq(opt[0], 0, 'depot ต้องอยู่ต้นทาง');
      eq(new Set(opt).size, n + 1, `case ${t}: ถังหาย/ซ้ำ`);
    }
  });

  // ---------- ขากลับย้อนทางเดิม (RETURN_MODE: 'retrace') ----------
  test('Retrace: ระยะ = ไป + ย้อนกลับทางเดิม และไม่มีขาตรงจากถังสุดท้ายกลับ depot', () => {
    const bins = [bin('A', 13.01, 100.0, 90), bin('B', 13.02, 100.0, 95)];
    // [depot, A, B]: B→depot ตรง ๆ = 1.0 (ถนนอีกเส้น) แต่ย้อนทางเดิม B→A→depot = 0.5 + 1.0
    const m = [
      [0, 1.0, 1.4],
      [1.0, 0, 0.5],
      [1.0, 0.5, 0],
    ];
    const store = makeStore(bins);
    const r = RC.planRoute(bins, DEPOT, { matrix: m, RETURN_MODE: 'retrace' });
    eq(r.returnMode, 'retrace', 'returnMode');
    eq(r.stops.map((s) => s.binId).join(','), 'A,B', 'order');
    assert(Math.abs(r.plannedDistanceKm - 3.0) < 1e-9, `planned ${r.plannedDistanceKm}`);
    RC.collectStop(r, 'A', store);
    const res = RC.collectStop(r, 'B', store);
    assert(Math.abs(res.summary.actualDistanceKm - 3.0) < 0.005, `actual ${res.summary.actualDistanceKm}`);
    eq(res.summary.returnMode, 'retrace', 'summary.returnMode');
  });

  test('Retrace: ≤ 2 × NN open path เสมอ และทุกถังอยู่ครบ (200 ชุดสุ่ม)', () => {
    const rnd = seededRandom(7);
    for (let t = 0; t < 200; t++) {
      const n = 1 + Math.floor(rnd() * 20);
      const bins = Array.from({ length: n }, (_, i) =>
        bin(`B${i}`, 13 + (rnd() - 0.5) * 0.05, 100 + (rnd() - 0.5) * 0.05, 90)
      );
      const r = RC.planRoute(bins, DEPOT, { RETURN_MODE: 'retrace' });
      assert(r.plannedDistanceKm <= r.nnDistanceKm + 1e-9, `case ${t}`);
      eq(new Set(r.stops.map((s) => s.binId)).size, n, `case ${t}`);
    }
  });

  // ---------- report ----------
  const failed = results.filter((r) => !r.ok);
  const lines = results.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '\n      → ' + r.error}`);
  lines.push(`\n${results.length - failed.length}/${results.length} passed`);
  const report = lines.join('\n');

  if (isNode) {
    console.log(report);
    if (failed.length) process.exitCode = 1;
  } else {
    window.ROUTE_TEST_RESULTS = { results, passed: failed.length === 0 };
    document.addEventListener('DOMContentLoaded', () => {
      const out = document.getElementById('out');
      out.textContent = report;
      out.dataset.status = failed.length ? 'fail' : 'pass';
    });
  }
})();
