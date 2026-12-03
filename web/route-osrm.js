// =========================================================
// route-osrm.js — ระยะทาง/เส้นทางตามถนนจริงผ่าน OSRM (Route.md หัวข้อ 8)
//   /table → distance matrix (ใช้เรียงลำดับ NN + 2-opt)
//   /route → เส้นทางตามถนนสำหรับวาดบนแผนที่
// ถ้าออฟไลน์ / timeout / OSRM error → คืน null แล้ว route.js จะใช้ Haversine × 1.3 + เส้นตรงแทน
// =========================================================
(function () {
  const BASE_URL = 'https://router.project-osrm.org';
  const PROFILE = 'driving';
  const TIMEOUT_MS = 6000;
  const MAX_COORDS = 90; // public demo server จำกัดจำนวนพิกัดต่อคำขอ

  function coordStr(points) {
    return points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  }

  async function getJson(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      const json = await res.json();
      return json && json.code === 'Ok' ? json : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Distance matrix (km) ตามถนนจริง หรือ null */
  async function fetchTableKm(points) {
    if (points.length < 2 || points.length > MAX_COORDS) return null;
    const json = await getJson(`${BASE_URL}/table/v1/${PROFILE}/${coordStr(points)}?annotations=distance`);
    if (!json || !Array.isArray(json.distances) || json.distances.length !== points.length) return null;
    const m = json.distances.map((row) => row.map((meters) => (Number.isFinite(meters) ? meters / 1000 : NaN)));
    return m.every((row) => row.every(Number.isFinite)) ? m : null; // มีคู่ที่ไปไม่ถึง → ใช้ fallback ทั้งชุด
  }

  /**
   * เส้นทางตามถนนผ่าน waypoints ตามลำดับ
   * @returns {{ coords:[lat,lng][], snapped:[lat,lng][], distanceKm:number, durationMin:number } | null}
   *   snapped = จุดบนถนนที่ใกล้แต่ละ waypoint (ใช้วาดเส้นประเชื่อมถนน → ถัง)
   */
  async function fetchRouteGeometry(waypoints) {
    if (waypoints.length < 2 || waypoints.length > MAX_COORDS) return null;
    const json = await getJson(
      `${BASE_URL}/route/v1/${PROFILE}/${coordStr(waypoints)}?overview=full&geometries=geojson&continue_straight=false`
    );
    const r = json && json.routes && json.routes[0];
    if (!r || !r.geometry || !r.geometry.coordinates || r.geometry.coordinates.length < 2) return null;
    return {
      coords: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]), // GeoJSON [lng,lat] → Leaflet [lat,lng]
      snapped: (json.waypoints || []).map((w) => [w.location[1], w.location[0]]),
      distanceKm: r.distance / 1000,
      durationMin: r.duration / 60,
    };
  }

  window.RouteOsrm = { BASE_URL, PROFILE, fetchTableKm, fetchRouteGeometry };
})();
