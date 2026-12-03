// =========================================================
// map.js — ข้อ 1: แผนที่ ม.กรุงเทพ และถังขยะจำลอง (Leaflet)
// =========================================================
(function () {
  const App = window.SmartBinApp;
  const DEPOT = App.getDepot();

  let selectedBinId = App.getBins()[0]?.id ?? null;

  // ---------------------------------------------------------
  // 1. ตั้งค่าแผนที่ Leaflet (ม.กรุงเทพ รังสิต)
  // ---------------------------------------------------------
  const map = L.map('map', {
    center: [14.0396, 100.6118],
    zoom: 17,
    minZoom: 15,
    maxZoom: 19,
  });

  // เปิดให้ข้อ 3 (Route.md) ดึง map ไปวาด L.polyline ได้ทันที
  App.getMap = () => map;

  // แผนที่ถนน Esri (แสดงชื่ออาคาร ม.กรุงเทพ ภาษาไทย ไม่ต้องใช้ API Key และเปิดผ่าน file:// ได้)
  const esriStreet = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 19,
      attribution: 'Tiles &copy; Esri | BU Smart Waste Map',
    }
  ).addTo(map);

  // แผนที่ดาวเทียม Esri
  const esriSat = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 19,
      attribution: 'Tiles &copy; Esri Satellite | BU Smart Waste Map',
    }
  );

  // แผนที่พื้นหลังจำลองแบบ Offline (ใช้งานได้แม้ไม่มีอินเทอร์เน็ต)
  const offlineMockLayer = L.GridLayer.extend({
    createTile: function () {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, 0, size.x, size.y);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.strokeRect(0, 0, size.x, size.y);
      return tile;
    },
  });

  L.control.layers(
    {
      '🗺️ แผนที่ถนน ม.กรุงเทพ (Esri)': esriStreet,
      '🛰️ ภาพดาวเทียม (Esri)': esriSat,
      '📐 พื้นหลังจำลอง (Offline)': new offlineMockLayer(),
    },
    null,
    { position: 'topleft' }
  ).addTo(map);

  // ขอบเขตวิทยาเขต ม.กรุงเทพ รังสิต (Zone A – Zone D)
  const campusBounds = [
    [14.0411, 100.6002],
    [14.0409, 100.6159],
    [14.0385, 100.6159],
    [14.0383, 100.6002],
  ];

  L.polygon(campusBounds, {
    color: '#0284c7',
    weight: 2,
    dashArray: '6 6',
    fillColor: '#38bdf8',
    fillOpacity: 0.05,
  }).addTo(map);

  // ซูมให้พอดีกับทุกจุดถังขยะและ Depot อัตโนมัติ
  const allCoords = [[DEPOT.lat, DEPOT.lng], ...App.getBins().map((b) => [b.lat, b.lng])];
  map.fitBounds(allCoords, { padding: [55, 55], maxZoom: 17 });

  // หมุด Depot (จุดเริ่ม/จบรถเก็บขยะ ตาม Route.md)
  L.marker([DEPOT.lat, DEPOT.lng], {
    icon: L.divIcon({
      className: '',
      html: `<div class="depot-badge">🚛 ${DEPOT.name}</div>`,
      iconSize: [0, 0],
    }),
    zIndexOffset: 500,
  }).addTo(map);

  // ---------------------------------------------------------
  // 2. หมุดถังขยะบนแผนที่
  // ---------------------------------------------------------
  const markers = new Map();

  function createBinIcon(bin, isSelected) {
    const level = App.getLevelInfo(bin.fillLevel);
    return L.divIcon({
      className: '',
      html: `
        <div class="bin-marker">
          <div class="bin-bubble level-${level.key} ${isSelected ? 'selected' : ''}">
            <span>🗑️</span>
            <span>${bin.fillLevel}%</span>
          </div>
          <div class="bin-tip"></div>
        </div>
      `,
      iconSize: [0, 0],
    });
  }

  function initMarkers() {
    App.getBins().forEach((bin) => {
      const marker = L.marker([bin.lat, bin.lng], {
        icon: createBinIcon(bin, bin.id === selectedBinId),
      }).addTo(map);

      marker.bindTooltip(`${bin.id} • ${bin.name}`, {
        direction: 'top',
        offset: [0, -34],
      });

      marker.on('click', () => {
        selectBin(bin.id, false);
      });

      markers.set(bin.id, marker);
    });
  }

  function updateMarkers() {
    App.getBins().forEach((bin) => {
      const marker = markers.get(bin.id);
      if (!marker) return;
      const isSelected = bin.id === selectedBinId;
      marker.setIcon(createBinIcon(bin, isSelected));
      marker.setZIndexOffset(isSelected ? 1000 : bin.fillLevel >= App.FULL_THRESHOLD ? 300 : 100);
    });
  }

  // ---------------------------------------------------------
  // 3. การแสดงผล UI (Stats, Inspector, List)
  // ---------------------------------------------------------
  function selectBin(binId, panToBin = true) {
    selectedBinId = binId;
    const bin = App.getBin(binId);
    if (bin && panToBin) {
      map.panTo([bin.lat, bin.lng], { animate: true });
    }
    renderAll();
  }

  function renderStats() {
    const bins = App.getBins();
    const green = bins.filter((b) => b.fillLevel < App.WARNING_THRESHOLD).length;
    const yellow = bins.filter((b) => b.fillLevel >= App.WARNING_THRESHOLD && b.fillLevel < App.FULL_THRESHOLD).length;
    const red = bins.filter((b) => b.fillLevel >= App.FULL_THRESHOLD).length;

    document.getElementById('statsBar').innerHTML = `
      <div class="stat-badge"><i class="dot" style="background: var(--green)"></i> ปกติ: <strong>${green}</strong></div>
      <div class="stat-badge"><i class="dot" style="background: var(--yellow)"></i> ใกล้เต็ม: <strong>${yellow}</strong></div>
      <div class="stat-badge"><i class="dot" style="background: var(--red)"></i> เต็ม (≥${App.FULL_THRESHOLD}%): <strong>${red}</strong></div>
    `;
  }

  function renderInspector() {
    const container = document.getElementById('inspector');
    const bin = App.getBin(selectedBinId);

    if (!bin) {
      container.innerHTML = `<div class="inspector-empty">คลิกถังขยะบนแผนที่เพื่อปรับระดับขยะ</div>`;
      return;
    }

    const level = App.getLevelInfo(bin.fillLevel);
    const wasteL = Math.round((bin.fillLevel / 100) * (bin.capacityL || 0));

    container.innerHTML = `
      <div class="inspector-card">
        <div class="inspector-header">
          <div>
            <div class="bin-id-tag">${bin.id} • (${bin.lat.toFixed(4)}, ${bin.lng.toFixed(4)})</div>
            <div class="bin-name">${bin.name}</div>
          </div>
          <span class="status-pill" style="color:${level.color}; background:${level.bg}">
            ${level.label}
          </span>
        </div>

        <div class="control-row">
          <input
            type="range"
            id="fillSlider"
            min="0"
            max="100"
            value="${bin.fillLevel}"
            aria-label="ปรับระดับขยะเป็นเปอร์เซ็นต์"
          />
          <div class="number-box">
            <input
              type="number"
              id="fillInput"
              min="0"
              max="100"
              value="${bin.fillLevel}"
              aria-label="กรอกระดับขยะ 0-100"
            />
            <span>%</span>
          </div>
        </div>

        <div class="quick-fills">
          <button data-fill="0">0%</button>
          <button data-fill="50">50%</button>
          <button data-fill="${App.FULL_THRESHOLD}">${App.FULL_THRESHOLD}%</button>
          <button data-fill="100" style="background: var(--red)">เต็ม 100%</button>
        </div>

        <div class="meta-info">
          <span>ความจุ: ${bin.capacityL} ลิตร (~${wasteL} ลิตร)</span>
          <span>เก็บล่าสุด: ${bin.lastCollectedAt ? new Date(bin.lastCollectedAt).toLocaleTimeString('th-TH') : '-'}</span>
        </div>
      </div>
    `;

    const slider = document.getElementById('fillSlider');
    const input = document.getElementById('fillInput');

    slider.addEventListener('input', (e) => {
      const val = App.clampPercent(e.target.value);
      input.value = val;
      App.setBinFill(bin.id, val, { source: 'live-input' });
    });

    input.addEventListener('input', (e) => {
      if (e.target.value === '') return;
      const val = App.clampPercent(e.target.value);
      slider.value = val;
      App.setBinFill(bin.id, val, { source: 'live-input' });
    });

    input.addEventListener('blur', (e) => {
      App.setBinFill(bin.id, e.target.value);
    });

    container.querySelectorAll('.quick-fills button').forEach((btn) => {
      btn.addEventListener('click', () => {
        App.setBinFill(bin.id, Number(btn.dataset.fill));
      });
    });
  }

  function updateInspectorBadgeOnly() {
    const bin = App.getBin(selectedBinId);
    if (!bin) return;
    const level = App.getLevelInfo(bin.fillLevel);
    const pill = document.querySelector('#inspector .status-pill');
    if (pill) {
      pill.textContent = level.label;
      pill.style.color = level.color;
      pill.style.background = level.bg;
    }
    const meta = document.querySelector('#inspector .meta-info span');
    if (meta) {
      const wasteL = Math.round((bin.fillLevel / 100) * (bin.capacityL || 0));
      meta.textContent = `ความจุ: ${bin.capacityL} ลิตร (~${wasteL} ลิตร)`;
    }
  }

  function renderBinList() {
    const bins = App.getBins();
    document.getElementById('binCount').textContent = bins.length;
    const listEl = document.getElementById('binList');

    const sorted = [...bins].sort((a, b) => b.fillLevel - a.fillLevel);

    listEl.innerHTML = sorted
      .map((bin) => {
        const level = App.getLevelInfo(bin.fillLevel);
        const isActive = bin.id === selectedBinId;
        return `
          <div class="bin-item ${isActive ? 'active' : ''}" data-id="${bin.id}">
            <div class="bin-item-left">
              <span class="dot" style="background:${level.color}"></span>
              <div style="min-width:0">
                <div class="bin-item-name">${bin.name}</div>
                <div class="bin-item-sub">${bin.id} • ${bin.zone || ''} • ${level.label}</div>
              </div>
            </div>
            <div class="bin-item-pct" style="color:${level.color}">${bin.fillLevel}%</div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('.bin-item').forEach((el) => {
      el.addEventListener('click', () => selectBin(el.dataset.id, true));
    });
  }

  function renderAll() {
    updateMarkers();
    renderStats();
    renderInspector();
    renderBinList();
  }

  // ซิงก์ UI อัตโนมัติทุกครั้งที่ข้อมูลถังเปลี่ยน (รวมถึงตอนข้อ 2 หรือข้อ 3 สั่ง saveBin / setBinFill)
  App.onBinsChange((_bins, meta) => {
    if (meta && meta.source === 'live-input') {
      updateMarkers();
      renderStats();
      renderBinList();
      updateInspectorBadgeOnly();
    } else {
      renderAll();
    }
  });

  // ---------------------------------------------------------
  // 4. ปุ่มช่วยจำลอง (Simulation Actions)
  // ---------------------------------------------------------
  document.getElementById('btnRandomAdd').addEventListener('click', () => App.randomAddWaste());
  document.getElementById('btnMakeFull').addEventListener('click', () => App.makeRandomBinsFull(3));
  document.getElementById('btnEmptyAll').addEventListener('click', () => App.emptyAllBins());
  document.getElementById('btnResetMock').addEventListener('click', () => App.resetMockBins());

  // เริ่มต้นทำงาน
  initMarkers();
  renderAll();
})();
