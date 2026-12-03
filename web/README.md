# BU Smart Waste — แผนที่และถังจำลอง (ข้อ 1)

ส่วนงาน **ข้อ 1: แผนที่และถังจำลอง (Map & Simulated Bins)** สำหรับโปรเจกต์ระบบจัดการถังขยะอัจฉริยะ มหาวิทยาลัยกรุงเทพ (วิทยาเขตรังสิต) ออกแบบโครงสร้างข้อมูลและฟังก์ชันให้ตรงกับ `Route.md` เพื่อนำไปต่อยอดกับข้อ 2 และข้อ 3 ได้ทันที

## โครงสร้างไฟล์

```text
bu-smart-waste/
├── index.html   # หน้าเว็บหลัก (โหลด Leaflet + store.js + map.js)
├── style.css    # สไตล์หน้าเว็บและไอคอนถังขยะ
├── store.js     # โมเดลข้อมูลกลาง (Bin, Depot, FULL_THRESHOLD, localStorage)
├── map.js       # แผนที่ ม.กรุงเทพ (Esri/Leaflet) + ถังจำลอง + ปุ่มจำลอง
├── route-core.js # ข้อ 3: algorithm ตาม Route.md (Haversine, NN + 2-opt, collect/skip/finish, สรุปผล) — ไม่มี DOM
├── route-osrm.js # ข้อ 3: ระยะ/เส้นทางตามถนนจริงผ่าน OSRM (/table, /route) — fallback เป็นเส้นตรงเมื่อออฟไลน์
├── cases.html    # หลายกรณีเส้นทาง: ฝังแอปจริงใน iframe 6 ช่อง (ต้องเปิดผ่าน http) — ใช้ทำภาพสไลด์
├── pitch.html    # หน้าสร้างกราฟ/แผนที่ประกอบสไลด์ (?view=chart | ?view=maps) — คำนวณสดจาก OSRM
├── route.js      # ข้อ 3: UI เส้นทางการเก็บ (IDLE → ACTIVE → SUMMARY), วาดเส้นทาง, ประวัติรอบ
├── tests/        # Test Cases T1–T10 ของ Route.md (เปิด tests/index.html หรือ node tests/route.test.js)
└── README.md    # คู่มือการใช้งานและการเชื่อมต่อสำหรับทีม
```

## วิธีรัน
- ดับเบิลคลิกเปิดไฟล์ `index.html` บนเบราว์เซอร์ได้ทันที (ไม่ต้องลงแพ็กเกจเพิ่ม)
- หรือเปิดผ่าน VS Code Live Server / GitHub Pages

## ฟีเจอร์ที่มี (ข้อ 1)
- แผนที่ ม.กรุงเทพ (รังสิต) พร้อมหมุดถังขยะจำลอง 11 จุด (Zone A – Zone D) และจุดเริ่มรถเก็บขยะ `Depot` (ศูนย์บริการอาคารสถานที่ จุด 11)
- สลับมุมมองแผนที่ได้ (แผนที่ถนน / ภาพดาวเทียม / พื้นหลังจำลอง Offline)
- คลิกถังเพื่อปรับค่า `0–100%` ได้ทั้ง **สไลเดอร์**, **ช่องกรอกตัวเลข**, และปุ่มลัด `0% / 50% / 80% / 100%`
- ไอคอนเปลี่ยนสี + แสดงตัวเลข `%` อัตโนมัติ (เขียว `0–49%`, เหลือง `50–79%`, แดง `≥ 80%`)
- ปุ่มช่วยจำลอง: สุ่มเพิ่มขยะ, สุ่มทำให้ถังเต็ม, รีเซ็ตเป็น 0%, คืนค่าเริ่มต้น

## ฟีเจอร์ที่มี (ข้อ 3 — Route & Collection ตาม `Route.md`)
- ปุ่ม **"🚛 เริ่มเส้นทางการเก็บ"** → เลือกถังที่ `fillLevel ≥ 80%` → เรียงลำดับด้วย Nearest Neighbor + 2-opt → วาดเส้นทางและหมุดลำดับบนแผนที่
- **เส้นทางตามถนนจริง** (Route.md หัวข้อ 8): ใช้ระยะถนนจาก OSRM `/table` ในการเรียงลำดับ และวาดเส้นตามถนนจาก OSRM `/route` (เส้นประสั้นคือช่วงจากถนนถึงตัวถัง)
  ถ้าขากลับจากถังสุดท้ายใช้ถนนคนละเส้นกับขาไป (ทับกัน < 80%) ระบบจะเลือก **ไป-กลับถนนเส้นเดียว** (`RETURN_MODE: 'retrace'`) แทนการวนอ้อม แล้วแจ้งระยะที่เพิ่มขึ้น — ทุกกรณี แม้จะไกลขึ้น (ตั้งเพดานได้ที่ `RETRACE_MAX_EXTRA` ใน `route.js` เช่น 0.4 = ไกลขึ้นได้ไม่เกิน 40%)
  ถ้าเชื่อมต่อ OSRM ไม่ได้ จะใช้ Haversine × 1.3 + เส้นตรงอัตโนมัติ และแสดงป้าย "(เส้นตรง×1.3)"
  ⚠️ ใช้ public demo server `router.project-osrm.org` (ส่งพิกัดถังออกไป, จำกัดการใช้งาน) — ถ้าใช้งานจริงควรตั้ง OSRM เอง แล้วแก้ `BASE_URL` ใน `route-osrm.js`
- หมุดลำดับตามสถานะ: น้ำเงินกระพริบ = จุดถัดไป, ส้ม = รอเก็บ, เขียว ✓ = เก็บแล้ว, เทา = ข้าม
- กด **"✓ เก็บแล้ว"** / **"ข้าม"** ได้ทั้งในแผงด้านขวาและใน popup ของหมุด (กดสลับลำดับได้, กดซ้ำไม่มีผล) → ถังที่เก็บรีเซ็ตเป็น 0%
- เก็บครบ หรือกด **"🏁 จบรอบ"** → หน้าสรุป (จำนวนถังที่เก็บ/ข้าม, ระยะตามแผน vs ระยะจริงโดยประมาณ, เวลาที่ใช้, ปริมาณขยะโดยประมาณ) + บันทึกประวัติ 20 รอบล่าสุด
- รีเฟรชหน้าระหว่างรอบ → กู้คืนรอบที่ค้างอยู่จาก `localStorage`
- ถังอื่นเต็มเพิ่มระหว่างรอบ → ไม่เพิ่มเข้า route (snapshot) แต่แสดงแจ้งเตือนให้เก็บรอบหน้า

API เพิ่มเติมใน `window.SmartBinApp`: `startRoute()`, `collectStop(binId)`, `skipStop(binId)`, `finishRoute()`, `cancelRoute()`, `getActiveRoute()`, `getRouteHistory()`
และ algorithm ล้วนอยู่ที่ `window.RouteCore` (`planRoute`, `haversineKm`, `twoOpt`, `buildSummary`, ...)

---

## การเชื่อมต่อสำหรับเพื่อนในทีม (ข้อ 2 และ ข้อ 3)

ไฟล์ `store.js` และ `map.js` เปิด API กลางไว้ที่ `window.SmartBinApp` (ตรงตามชื่อใน `Route.md`) สามารถเพิ่ม `<script src="..."></script>` ต่อท้ายใน `index.html` แล้วเรียกใช้ได้ทันที:

| ฟังก์ชัน / ค่าคงที่ | คำอธิบาย |
|---|---|
| `SmartBinApp.FULL_THRESHOLD` | ค่าเกณฑ์ถังเต็มเริ่มต้น (`80`) |
| `SmartBinApp.getBins()` | ดึงรายการถังขยะทั้งหมด (`Bin[]`) |
| `SmartBinApp.getBin(binId)` | ดึงข้อมูลถังตาม `id` (เช่น `'B-01'`) |
| `SmartBinApp.saveBin(bin)` | บันทึกการแก้ไขถังและอัปเดตแผนที่อัตโนมัติ |
| `SmartBinApp.setBinFill(binId, fillLevel)` | ปรับ % ถัง (เช่น `0` ตอนกด "เก็บแล้ว") |
| `SmartBinApp.selectFullBins(bins)` | คัดเฉพาะถังที่ `fillLevel >= FULL_THRESHOLD` |
| `SmartBinApp.getDepot()` | พิกัด `Depot` (`{ lat, lng, name }`) |
| `SmartBinApp.getMap()` | Instance ของ Leaflet `L.map` สำหรับวาด `L.polyline` |
| `SmartBinApp.onBinsChange(cb)` | รับแจ้งเตือนทุกครั้งที่ค่าถังเปลี่ยน |

### ตัวอย่างการเรียกใช้
```js
// ข้อ 2 (Alert & Task): ฟังการเปลี่ยนแปลงของถังทุกครั้งที่เลื่อนสไลเดอร์
SmartBinApp.onBinsChange((bins) => {
  const fullBins = SmartBinApp.selectFullBins(bins);
  console.log('ถังที่ต้องเก็บ:', fullBins);
});

// ข้อ 3 (Route & Collection): ดึงพิกัด + วาดเส้นทาง + รีเซ็ตถังเมื่อเก็บแล้ว
const map = SmartBinApp.getMap();
const depot = SmartBinApp.getDepot();
const fullBins = SmartBinApp.selectFullBins(SmartBinApp.getBins());

// ตอนกด "เก็บแล้ว" ใน collectStop(route, binId):
const bin = SmartBinApp.getBin('B-01');
bin.fillLevel = 0;
bin.lastCollectedAt = new Date().toISOString();
SmartBinApp.saveBin(bin); // แผนที่และตัวเลข % จะอัปเดตเป็นสีเขียว 0% อัตโนมัติ
```
