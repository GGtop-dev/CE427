// =========================================================
// route.js — ข้อ 3: เส้นทางการเก็บประจำวัน (UI + State Machine ตาม Route.md)
// IDLE ──เริ่ม──▶ ACTIVE ──เก็บครบ/จบรอบ──▶ SUMMARY ──ปิด──▶ IDLE
// ต้องโหลดหลัง store.js, map.js และ route-core.js
// =========================================================
(function () {
  const App = window.SmartBinApp;
  const RC = window.RouteCore;
  const map = App.getMap();

  const ROUTE_KEY = 'bu_smart_waste_route_active_v1';
  const HISTORY_KEY = 'bu_smart_waste_route_history_v1';
  const HISTORY_LIMIT = 20;
  const OPTIONS = { FULL_THRESHOLD: App.FULL_THRESHOLD };

  let route = loadRoute();          // Route | null (เฉพาะสถานะ active)
  let summary = null;               // RouteSummary ที่กำลังแสดง (SUMMARY state)
  let notice = route ? { type: 'info', text: 'กู้คืนรอบการเก็บที่ค้างอยู่ — ทำต่อได้เลย หรือกด "ยกเลิกรอบ" เพื่อเริ่มใหม่' } : null;

  const routeLayer = L.layerGroup().addTo(map);

  // ---------------------------------------------------------
  // Persistence (รีเฟรชหน้าแล้วกลับมาเป็น ACTIVE ต่อได้)
  // ---------------------------------------------------------
  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJson(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage อาจถูกปิด — ใช้งานต่อได้ในหน่วยความจำ */
    }
  }
  function loadRoute() {
    const r = loadJson(ROUTE_KEY, null);
    return r && r.status === 'active' && Array.isArray(r.stops) ? r : null;
  }
  function saveRoute() {
    saveJson(ROUTE_KEY, route && route.status === 'active' ? route : null);
  }
  function getHistory() {
    const h = loadJson(HISTORY_KEY, []);
    return Array.isArray(h) ? h : [];
  }
  function saveHistory(r, s) {
    const history = [{ route: r, summary: s }, ...getHistory()].slice(0, HISTORY_LIMIT);
    saveJson(HISTORY_KEY, history);
  }

  const ctx = {
    getBin: (id) => App.getBin(id),
    saveBin: (b) => App.saveBin(b),
  };

  // ---------------------------------------------------------
  // Actions
  // ---------------------------------------------------------
  let planning = false;

  async function startRoute() {
    if (route || planning) return; // ACTIVE อยู่แล้ว — ต้องจบ/ยกเลิกก่อน
    const bins = App.getBins(); // snapshot — ให้ matrix กับ planRoute ใช้ถังชุดเดียวกัน
    const depot = App.getDepot();
    const full = RC.selectFullBins(bins, OPTIONS);
    if (full.length === 0) {
      notice = { type: 'warn', text: `ไม่มีถังที่เต็ม (≥ ${App.FULL_THRESHOLD}%) — ยังไม่ต้องออกเก็บ` };
      render();
      return;
    }

    planning = true;
    notice = { type: 'info', text: '⏳ กำลังคำนวณเส้นทางตามถนนจริง (OSRM)…' };
    renderPanel();

    // 1) ระยะถนนจริงจาก OSRM /table → เรียงลำดับด้วย NN + 2-opt (fallback: Haversine × 1.3)
    const matrix = window.RouteOsrm ? await window.RouteOsrm.fetchTableKm([depot, ...full]) : null;
    const planOpts = { ...OPTIONS, matrix, distanceSource: 'osrm' };
    let result = RC.planRoute(bins, depot, { ...planOpts, RETURN_MODE: 'direct' });
    // 2) เส้นทางตามถนนสำหรับวาดบนแผนที่
    const geo = await attachGeometry(result);
    let chosenNote = null;

    // 3) ขากลับใช้ถนนคนละเส้นกับขาไป (เห็นเป็น 2 เส้นขนานที่ไปจบจุดเดียวกัน)
    //    → เลือกเส้นทางเดียว: ไป-กลับทางเดิม (retrace) เมื่อไกลขึ้นไม่เกิน RETRACE_MAX_EXTRA
    //      ถ้าไกลขึ้นมากกว่านั้น (เช่น ถังกระจายทั่วพื้นที่) ใช้เส้นทางวนรอบที่สั้นที่สุดตามเดิม
    if (geo.ok && result.returnToDepot && geo.returnOverlap < RETURN_OVERLAP_MIN) {
      const alt = RC.planRoute(bins, depot, { ...planOpts, RETURN_MODE: 'retrace' });
      const extra = alt.plannedDistanceKm - result.plannedDistanceKm;
      const extraRatio = result.plannedDistanceKm > 0 ? extra / result.plannedDistanceKm : 0;
      if (extraRatio <= RETRACE_MAX_EXTRA) {
        if ((await attachGeometry(alt)).ok) {
          chosenNote = `เลือกเส้นทางไป-กลับถนนเส้นเดียว (ไม่วนอ้อมถนนอีกเส้น)${extra > 0.005 ? ` • ไกลขึ้น ${extra.toFixed(2)} km` : ''}`;
          result = alt;
        } // ไม่งั้นใช้ result (แบบวนรอบ) ที่มีเส้นทางอยู่แล้ว
      }
    }

    planning = false;
    route = result;
    summary = null;
    notice = route.distanceSource !== 'osrm'
      ? { type: 'warn', text: 'เชื่อมต่อบริการแผนที่ถนน (OSRM) ไม่ได้ — ใช้ระยะเส้นตรง × 1.3 โดยประมาณ' }
      : chosenNote
        ? { type: 'info', text: chosenNote }
        : null;
    saveRoute();
    render(true);
  }

  const RETURN_OVERLAP_MIN = 0.8; // ขากลับต้องทับถนนขาไป ≥ 80% ถึงจะนับว่าเป็น "เส้นเดียวกัน"
  const SAME_ROAD_M = 25;         // ห่างจากเส้นขาไปไม่เกิน 25 m = ถนนเดียวกัน
  // ยอมให้ไป-กลับเส้นเดียวไกลกว่าแบบวนรอบได้แค่ไหน — ทีมเลือก "ถนนเส้นเดียวทุกกรณี" จึงไม่จำกัด
  // (ถ้าอยากให้กลับไปใช้วนรอบเมื่อไกลขึ้นมาก ตั้งเป็นสัดส่วน เช่น 0.4 = 40%)
  const RETRACE_MAX_EXTRA = Infinity;

  // ขาไป: depot → ถังตามลำดับ
  function outboundWaypoints(r) {
    const pts = [r.depot];
    r.stops.forEach((s) => {
      const b = App.getBin(s.binId);
      if (b) pts.push({ lat: b.lat, lng: b.lng });
    });
    return pts;
  }

  // ทั้งรอบ (ใช้วาดเส้นตรงตอน fallback และจุดเชื่อม): direct = กลับ depot ตรง ๆ, retrace = ย้อนทางเดิม
  function routeWaypoints(r) {
    const out = outboundWaypoints(r);
    if (!r.returnToDepot) return out;
    return r.returnMode === 'retrace' ? out.concat(out.slice(0, -1).reverse()) : out.concat([r.depot]);
  }

  /** ดึงเส้นตามถนน → { ok, returnOverlap } (returnOverlap = สัดส่วนขากลับที่ทับถนนขาไป) */
  async function attachGeometry(r) {
    if (!window.RouteOsrm) return { ok: false };
    const out = await window.RouteOsrm.fetchRouteGeometry(outboundWaypoints(r));
    if (!out) return { ok: false };

    let geometry = out.coords;
    let snapped = out.snapped;
    let returnOverlap = 1;
    if (r.returnToDepot && r.returnMode === 'retrace') {
      geometry = out.coords.concat(out.coords.slice(0, -1).reverse());
    } else if (r.returnToDepot) {
      const wps = outboundWaypoints(r);
      const back = await window.RouteOsrm.fetchRouteGeometry([wps[wps.length - 1], r.depot]);
      if (!back) return { ok: false };
      geometry = out.coords.concat(back.coords.slice(1));
      snapped = out.snapped.concat(back.snapped.slice(1));
      returnOverlap = overlapRatio(back.coords, out.coords);
    }
    r.geometry = geometry;
    r.snapped = snapped;
    return { ok: true, returnOverlap };
  }

  // สัดส่วน (ตามความยาว) ของเส้น line ที่อยู่ห่างจาก ref ไม่เกิน SAME_ROAD_M
  function overlapRatio(line, ref) {
    const k = 111320; // m ต่อองศา (ประมาณ)
    const cos = Math.cos((ref[0][0] * Math.PI) / 180);
    const xy = ([lat, lng]) => [lng * k * cos, lat * k];
    const refXY = ref.map(xy);
    const distToRef = (p) => {
      let best = Infinity;
      for (let i = 0; i < refXY.length - 1; i++) {
        const [ax, ay] = refXY[i];
        const [bx, by] = refXY[i + 1];
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len2)) : 0;
        best = Math.min(best, Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy));
      }
      return best;
    };
    let total = 0;
    let near = 0;
    for (let i = 0; i < line.length - 1; i++) {
      const a = xy(line[i]);
      const b = xy(line[i + 1]);
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.ceil(segLen / 5)); // สุ่มจุดทุก ~5 m
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n;
        const p = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        total += segLen / n;
        if (distToRef(p) <= SAME_ROAD_M) near += segLen / n;
      }
    }
    return total > 0 ? near / total : 1;
  }

  function applyStopResult(res) {
    if (!res.changed) return;
    if (res.finished) {
      onFinished(res.summary);
    } else {
      saveRoute();
      render();
    }
  }

  function collect(binId) {
    // อัปเดต route ก่อน saveBin เพื่อให้ listener ของ store เห็นสถานะใหม่
    const res = RC.collectStop(route, binId, {
      ...ctx,
      saveBin: (b) => {
        saveRoute();
        ctx.saveBin(b);
      },
    });
    applyStopResult(res);
  }

  function skip(binId) {
    applyStopResult(RC.skipStop(route, binId, ctx));
  }

  function finish() {
    const s = RC.finishRoute(route, ctx);
    if (s) onFinished(s);
  }

  function onFinished(s) {
    saveHistory(route, s);
    summary = s;
    route = null;
    notice = null; // ข้อความของรอบที่จบแล้ว (เช่น "เลือกเส้นทางไป-กลับ…") ไม่ต้องค้างไว้
    saveRoute();
    render();
  }

  function cancel() {
    if (!route) return;
    RC.cancelRoute(route, ctx);
    route = null;
    notice = { type: 'info', text: 'ยกเลิกรอบแล้ว (ถังที่กด "เก็บแล้ว" ไปแล้วยังคงเป็น 0%)' };
    saveRoute();
    render();
  }

  function closeSummary() {
    summary = null;
    render();
  }

  // ---------------------------------------------------------
  // วาดเส้นทางบนแผนที่ (Route.md 4.5)
  // ---------------------------------------------------------
  function stopState(stop, next) {
    if (stop.status === 'collected') return 'collected';
    if (stop.status === 'skipped') return 'skipped';
    return next && next.binId === stop.binId ? 'next' : 'pending';
  }

  function drawRoute(fit) {
    routeLayer.clearLayers();
    if (!route) return;

    const coords = routeWaypoints(route).map((p) => [p.lat, p.lng]);

    if (route.geometry && route.geometry.length > 1) {
      // เส้นทางตามถนนจริง (OSRM)
      L.polyline(route.geometry, { color: '#0f172a', weight: 9, opacity: 0.4 }).addTo(routeLayer);
      L.polyline(route.geometry, { color: '#3b82f6', weight: 5, opacity: 0.95 }).addTo(routeLayer);
      // เส้นประสั้น ๆ จากจุดบนถนน → ตำแหน่งถังจริง (ช่วงเดินเท้า/ทางเข้าอาคาร)
      (route.snapped || []).forEach((snap, i) => {
        const target = coords[i];
        if (!target || RC.haversineKm({ lat: snap[0], lng: snap[1] }, { lat: target[0], lng: target[1] }) < 0.003) return;
        L.polyline([snap, target], { color: '#93c5fd', weight: 3, opacity: 0.9, dashArray: '3 6' }).addTo(routeLayer);
      });
    } else {
      // fallback: เส้นตรงระหว่างจุด (ไม่มีข้อมูลถนน)
      L.polyline(coords, { color: '#0f172a', weight: 8, opacity: 0.35 }).addTo(routeLayer);
      L.polyline(coords, { color: '#3b82f6', weight: 4, opacity: 0.9, dashArray: '10 8' }).addTo(routeLayer);
    }

    const next = RC.nextPendingStop(route);
    const seen = new Map(); // พิกัดซ้ำ → เลื่อนหมุดเล็กน้อยให้เห็นครบ
    route.stops.forEach((s) => {
      const b = App.getBin(s.binId);
      if (!b) return;
      const key = `${b.lat},${b.lng}`;
      const dup = seen.get(key) || 0;
      seen.set(key, dup + 1);

      const state = stopState(s, next);
      const label = state === 'collected' ? '✓' : s.order;
      const marker = L.marker([b.lat, b.lng], {
        icon: L.divIcon({
          className: '',
          html: `<div class="stop-pin stop-${state}" style="margin-left:${dup * 16}px">${label}</div>`,
          iconSize: [0, 0],
        }),
        zIndexOffset: state === 'next' ? 2000 : 1500,
      }).addTo(routeLayer);

      marker.bindPopup(stopPopupHtml(s, b, state), { offset: [0, -4] });
    });

    if (fit) map.fitBounds(route.geometry && route.geometry.length > 1 ? route.geometry.concat(coords) : coords, { padding: [60, 60], maxZoom: 18 });
  }

  function stopPopupHtml(stop, bin, state) {
    const statusText = {
      next: '➡️ จุดถัดไป',
      pending: 'รอเก็บ',
      collected: `✓ เก็บแล้ว ${fmtTime(stop.collectedAt)}`,
      skipped: 'ข้าม',
    }[state];
    const actions =
      stop.status === 'pending'
        ? `<div class="popup-actions">
             <button class="btn-green" data-route-action="collect" data-bin="${bin.id}">✓ เก็บแล้ว</button>
             <button class="btn-slate" data-route-action="skip" data-bin="${bin.id}">ข้าม</button>
           </div>`
        : '';
    return `
      <div class="stop-popup">
        <div class="stop-popup-title">#${stop.order} • ${bin.id}</div>
        <div>${escapeHtml(bin.name)}</div>
        <div class="stop-popup-sub">ตอนวางแผน ${stop.fillAtStart}% • ${statusText}</div>
        ${actions}
      </div>`;
  }

  // ---------------------------------------------------------
  // Sidebar panel
  // ---------------------------------------------------------
  const panel = document.getElementById('routePanel');
  const modal = document.getElementById('routeSummary');

  function renderPanel() {
    const fullCount = RC.selectFullBins(App.getBins(), OPTIONS).length;
    const noticeHtml = notice ? `<div class="route-notice route-notice-${notice.type}">${notice.text}</div>` : '';

    if (!route) {
      panel.innerHTML = `
        <button class="btn-blue route-start" data-route-action="start" ${planning ? 'disabled' : ''}>
          ${planning ? '⏳ กำลังวางแผนเส้นทาง…' : '🚛 เริ่มเส้นทางการเก็บ'}
        </button>
        <div class="route-hint">ถังที่เต็ม (≥ ${App.FULL_THRESHOLD}%) ตอนนี้: <strong>${fullCount}</strong> ใบ</div>
        ${noticeHtml}
        ${historyHtml()}`;
      return;
    }

    const next = RC.nextPendingStop(route);
    const done = route.stops.filter((s) => s.status !== 'pending').length;
    const inRoute = new Set(route.stops.map((s) => s.binId));
    const newFull = RC.selectFullBins(App.getBins(), OPTIONS).filter((b) => !inRoute.has(b.id));
    const newFullHtml = newFull.length
      ? `<div class="route-notice route-notice-warn">มีถังเต็มใหม่ ${newFull.length} ใบ (${newFull
          .map((b) => b.id)
          .join(', ')}) ไม่อยู่ในรอบนี้ — เก็บรอบหน้า</div>`
      : '';

    panel.innerHTML = `
      <div class="route-progress">
        <div>รอบ ${route.id} • เริ่ม ${fmtTime(route.startedAt)}</div>
        <div><strong>${done}/${route.stops.length}</strong> จุด • แผน ${route.plannedDistanceKm.toFixed(2)} km ${sourceLabel(route.distanceSource)}</div>
      </div>
      <div class="route-bar"><i style="width:${(done / route.stops.length) * 100}%"></i></div>
      ${noticeHtml}${newFullHtml}
      <div class="stop-list">
        ${route.stops.map((s) => stopRowHtml(s, stopState(s, next))).join('')}
      </div>
      <div class="route-actions">
        <button class="btn-amber" data-route-action="finish">🏁 จบรอบ</button>
        <button class="btn-slate" data-route-action="cancel">ยกเลิกรอบ</button>
      </div>`;
  }

  function stopRowHtml(s, state) {
    const b = App.getBin(s.binId);
    const name = b ? escapeHtml(b.name) : s.binId;
    const right =
      s.status === 'pending'
        ? `<button class="btn-green btn-sm" data-route-action="collect" data-bin="${s.binId}">✓ เก็บแล้ว</button>
           <button class="btn-slate btn-sm" data-route-action="skip" data-bin="${s.binId}">ข้าม</button>`
        : `<span class="stop-tag stop-tag-${s.status}">${s.status === 'collected' ? '✓ เก็บแล้ว' : 'ข้าม'}</span>`;
    return `
      <div class="stop-row stop-row-${state}" data-route-action="focus" data-bin="${s.binId}">
        <span class="stop-pin stop-${state} stop-pin-inline">${state === 'collected' ? '✓' : s.order}</span>
        <div class="stop-row-main">
          <div class="stop-row-name">${name}</div>
          <div class="stop-row-sub">${s.binId} • ${s.fillAtStart}%${state === 'next' ? ' • ➡️ จุดถัดไป' : ''}</div>
        </div>
        <div class="stop-row-actions">${right}</div>
      </div>`;
  }

  function historyHtml() {
    const history = getHistory().slice(0, 5);
    if (!history.length) return '';
    return `
      <div class="route-history">
        <div class="route-history-title">ประวัติรอบล่าสุด</div>
        ${history
          .map(
            ({ summary: s }) => `
          <div class="route-history-row" data-route-action="history" data-id="${s.routeId}">
            <span>${fmtDate(s.finishedAt)}</span>
            <span>${s.collectedCount}/${s.plannedCount} ถัง • ${s.actualDistanceKm.toFixed(2)} km</span>
          </div>`
          )
          .join('')}
      </div>`;
  }

  // ---------------------------------------------------------
  // หน้าสรุป (Route.md 4.7)
  // ---------------------------------------------------------
  function renderSummary() {
    if (!summary) {
      modal.hidden = true;
      modal.innerHTML = '';
      return;
    }
    const s = summary;
    const rows = [
      ['ถังที่วางแผน', `${s.plannedCount} ถัง`],
      ['เก็บแล้ว', `${s.collectedCount} ถัง ✓`],
      ['ข้าม', `${s.skippedCount} ถัง${s.skippedCount ? ` (${s.skippedBinIds.join(', ')})` : ''}`],
      ['ระยะทางตามแผน', `${s.plannedDistanceKm.toFixed(2)} km ${sourceLabel(s.distanceSource)}`],
      ['ระยะทางตามลำดับที่เก็บจริง', `${s.actualDistanceKm.toFixed(2)} km`],
      ['เวลาที่ใช้', fmtDuration(s.durationMin)],
    ];
    if (s.wasteCollectedL !== undefined) {
      rows.push(['ปริมาณขยะโดยประมาณ', `${s.wasteCollectedL.toLocaleString('th-TH')} ลิตร`]);
    }
    modal.hidden = false;
    modal.innerHTML = `
      <div class="summary-card" role="dialog" aria-modal="true" aria-labelledby="summaryTitle">
        <h2 id="summaryTitle">สรุปรอบการเก็บ ${fmtDate(s.finishedAt)}</h2>
        <table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
        <button class="btn-blue" data-route-action="close">ปิด</button>
      </div>`;
  }

  // ---------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------
  function sourceLabel(source) {
    return source === 'osrm' ? '(ตามถนน)' : '(เส้นตรง×1.3)';
  }

  function fmtTime(iso) {
    return iso ? new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '-';
  }
  function fmtDate(iso) {
    return iso ? new Date(iso).toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-';
  }
  function fmtDuration(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h ? `${h} ชม. ${m} นาที` : `${m} นาที`;
  }
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function render(fit = false) {
    drawRoute(fit);
    renderPanel();
    renderSummary();
  }

  // ---------------------------------------------------------
  // Event wiring (event delegation — ใช้ได้ทั้ง sidebar, popup และ modal)
  // ---------------------------------------------------------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-route-action]');
    if (!el) return;
    const action = el.dataset.routeAction;
    const binId = el.dataset.bin;
    if (action !== 'focus') e.stopPropagation();

    switch (action) {
      case 'start': return startRoute();
      case 'collect': map.closePopup(); return collect(binId);
      case 'skip': map.closePopup(); return skip(binId);
      case 'finish': return finish();
      case 'cancel': return cancel();
      case 'close': return closeSummary();
      case 'history': {
        const item = getHistory().find((h) => h.summary.routeId === el.dataset.id);
        if (item) {
          summary = item.summary;
          renderSummary();
        }
        return;
      }
      case 'focus': {
        if (e.target.closest('button')) return;
        const b = App.getBin(binId);
        if (b) map.panTo([b.lat, b.lng], { animate: true });
        return;
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && summary) closeSummary();
  });

  // ค่าถังเปลี่ยน (เลื่อนสไลเดอร์ / sensor / ปุ่มจำลอง) → อัปเดตแผง (route ยังเป็น snapshot เดิม)
  App.onBinsChange((_bins, meta) => {
    if (meta && meta.source === 'live-input') {
      renderPanel();
      return;
    }
    if (!route && notice && notice.type === 'warn') notice = null;
    renderPanel();
  });

  // API กลางสำหรับข้อ 2 / debugging
  Object.assign(App, {
    getActiveRoute: () => (route ? JSON.parse(JSON.stringify(route)) : null),
    getRouteHistory: getHistory,
    startRoute,
    collectStop: collect,
    skipStop: skip,
    finishRoute: finish,
    cancelRoute: cancel,
  });

  render(!!route);

  // รอบที่กู้คืนมาแต่ยังไม่มีเส้นทางตามถนน (เช่น ตอนวางแผนออฟไลน์) → ลองดึงใหม่เบื้องหลัง
  if (route && !route.geometry) {
    const r = route;
    attachGeometry(r).then(({ ok }) => {
      if (ok && route === r) {
        saveRoute();
        drawRoute(false);
      }
    });
  }
})();
