// =========================================================
// store.js — ข้อมูลกลางและโมเดล Bin / Depot (อิงตาม Route.md)
// =========================================================
(function () {
  const FULL_THRESHOLD = 80;    // ถังที่ fillLevel >= 80% ถือว่า "เต็ม" (สีแดง)
  const WARNING_THRESHOLD = 50; // 50–79% สีเหลือง, < 50% สีเขียว
  const STORAGE_KEY = 'bu_smart_waste_bins_v4';

  /**
   * Depot จาก Route.md — อ้างอิงจุด 11 (ศูนย์บริการอาคารสถานที่, Zone A)
   * จากแผนที่ ม.กรุงเทพ รังสิต
   */
  const DEPOT = {
    name: 'ศูนย์บริการอาคารสถานที่ (Depot #11)',
    lat: 14.0390,
    lng: 100.6141,
  };

  /**
   * ข้อมูลถังขยะจำลองภายใน ม.กรุงเทพ (รังสิต)
   * พิกัดอ้างอิงตรงตามแผนที่ ม.กรุงเทพ (Zone A – D) และภาพถ่ายดาวเทียมจริง
   * โครงสร้างตรงตาม Bin ใน Route.md:
   * { id, name, lat, lng, fillLevel, capacityL?, lastCollectedAt? }
   */
  const INITIAL_BINS = [
    // ZONE A
    { id: 'B-01', zone: 'Zone A', name: 'อาคาร A3 ตึกเพชร (จุด 3)',                       lat: 14.0398, lng: 100.6155, fillLevel: 85, capacityL: 240 },
    { id: 'B-02', zone: 'Zone A', name: 'อาคาร A8 Imagine Village (จุด 8)',               lat: 14.0405, lng: 100.6148, fillLevel: 35, capacityL: 240 },
    { id: 'B-03', zone: 'Zone A', name: 'อาคาร A5 Tourism Tower (จุด 5)',                 lat: 14.0390, lng: 100.6132, fillLevel: 68, capacityL: 240 },
    { id: 'B-04', zone: 'Zone A', name: 'โรงอาหาร 1–2 / Cafeteria 1–2 (จุด 14)',          lat: 14.0397, lng: 100.6126, fillLevel: 92, capacityL: 360 },
    // ZONE B
    { id: 'B-05', zone: 'Zone B', name: 'อาคาร B1–B3 & อาคารกีฬาในร่ม (จุด 18–21)',       lat: 14.0394, lng: 100.6108, fillLevel: 58, capacityL: 240 },
    { id: 'B-06', zone: 'Zone B', name: 'อาคาร B4 (จุด 22)',                              lat: 14.0402, lng: 100.6108, fillLevel: 25, capacityL: 180 },
    // ZONE C
    { id: 'B-07', zone: 'Zone C', name: 'หอสมุดสุรัตน์ โอสถานุเคราะห์ อาคาร C6 (จุด 28)', lat: 14.0396, lng: 100.6080, fillLevel: 64, capacityL: 240 },
    { id: 'B-08', zone: 'Zone C', name: 'อาคาร C10 / โรงอาหาร 3 (จุด 29)',                lat: 14.0402, lng: 100.6066, fillLevel: 88, capacityL: 360 },
    { id: 'B-09', zone: 'Zone C', name: 'อาคาร C1–C3 (จุด 30–32)',                        lat: 14.0398, lng: 100.6054, fillLevel: 74, capacityL: 240 },
    { id: 'B-10', zone: 'Zone C', name: 'อาคาร C4–C5 นิเทศฯ / Digital Arts (จุด 33–34)',  lat: 14.0401, lng: 100.6041, fillLevel: 42, capacityL: 240 },
    // ZONE D
    { id: 'B-11', zone: 'Zone D', name: 'ศูนย์กีฬาสุรี บูรณธนิต & สนามกีฬา (จุด 35–37)',  lat: 14.0391, lng: 100.6019, fillLevel: 20, capacityL: 300 },
  ];

  let bins = loadBins();
  const listeners = new Set();

  function cloneInitialBins() {
    return INITIAL_BINS.map((b) => ({ ...b }));
  }

  function loadBins() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneInitialBins();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : cloneInitialBins();
    } catch {
      return cloneInitialBins();
    }
  }

  function persistBins() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bins));
  }

  function clampPercent(val) {
    const n = Number(val);
    if (Number.isNaN(n)) return 0;
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  function getLevelInfo(fillLevel) {
    if (fillLevel >= FULL_THRESHOLD) {
      return { key: 'red', label: 'เต็ม (ต้องเก็บ)', color: '#ef4444', bg: 'rgba(239,68,68,0.2)' };
    }
    if (fillLevel >= WARNING_THRESHOLD) {
      return { key: 'yellow', label: 'ใกล้เต็ม', color: '#f59e0b', bg: 'rgba(245,158,11,0.2)' };
    }
    return { key: 'green', label: 'ปกติ', color: '#22c55e', bg: 'rgba(34,197,94,0.2)' };
  }

  function notifyChange(meta = {}) {
    persistBins();
    const snapshot = getBins();
    listeners.forEach((fn) => fn(snapshot, meta));
  }

  // ฟังก์ชันมาตรฐานตาม Route.md: getBins, getBin, saveBin, selectFullBins
  function getBins() {
    return bins.map((b) => ({ ...b }));
  }

  function getBin(binId) {
    return bins.find((b) => b.id === binId) ?? null;
  }

  function saveBin(updatedBin, meta = {}) {
    const idx = bins.findIndex((b) => b.id === updatedBin.id);
    if (idx === -1) return;
    bins[idx] = {
      ...bins[idx],
      ...updatedBin,
      fillLevel: clampPercent(updatedBin.fillLevel),
    };
    notifyChange(meta);
  }

  function setBinFill(binId, fillLevel, meta = {}) {
    const bin = getBin(binId);
    if (!bin) return;
    bin.fillLevel = clampPercent(fillLevel);
    if (bin.fillLevel === 0) {
      bin.lastCollectedAt = new Date().toISOString();
    }
    notifyChange(meta);
  }

  function selectFullBins(binList = bins, threshold = FULL_THRESHOLD) {
    if (typeof binList === 'number') {
      return bins.filter((b) => b.fillLevel >= binList);
    }
    return binList.filter((b) => b.fillLevel >= threshold);
  }

  // ฟังก์ชันช่วยจำลอง (Simulation)
  function randomAddWaste() {
    bins.forEach((bin) => {
      const delta = Math.floor(Math.random() * 26) + 5;
      bin.fillLevel = clampPercent(bin.fillLevel + delta);
    });
    notifyChange();
  }

  function makeRandomBinsFull(count = 3) {
    const notFull = bins.filter((b) => b.fillLevel < FULL_THRESHOLD);
    const targets = notFull.length > 0
      ? notFull.sort(() => Math.random() - 0.5).slice(0, count)
      : bins;

    targets.forEach((bin) => {
      bin.fillLevel = Math.floor(Math.random() * 16) + 85; // 85–100%
    });
    notifyChange();
  }

  function emptyAllBins() {
    const now = new Date().toISOString();
    bins.forEach((bin) => {
      bin.fillLevel = 0;
      bin.lastCollectedAt = now;
    });
    notifyChange();
  }

  function resetMockBins() {
    bins = cloneInitialBins();
    notifyChange();
  }

  // Export API กลางให้ map.js (ข้อ 1), alerts.js (ข้อ 2), route.js (ข้อ 3) เรียกใช้ร่วมกัน
  window.SmartBinApp = {
    FULL_THRESHOLD,
    WARNING_THRESHOLD,
    clampPercent,
    getLevelInfo,
    getDepot: () => ({ ...DEPOT }),
    getInitialBins: cloneInitialBins,
    getBins,
    getBin,
    saveBin,
    setBinFill,
    selectFullBins,
    randomAddWaste,
    makeRandomBinsFull,
    emptyAllBins,
    resetMockBins,
    onBinsChange: (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
  };
})();
