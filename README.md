# CE427 — BU Smart Waste

ระบบจัดการถังขยะอัจฉริยะ มหาวิทยาลัยกรุงเทพ (วิทยาเขตรังสิต) — รวมโค้ดจาก `maping-sim` และ `BinPulse`

## โครงสร้าง

```text
CE427/
├── Route.md      # สเปก algorithm เส้นทางการเก็บประจำวัน (ใช้ร่วมกันทั้ง repo)
├── web/          # เว็บแผนที่ + ถังจำลอง (ข้อ 1, จาก maping-sim) + เส้นทางการเก็บตาม Route.md (ข้อ 3)
│                 # HTML/JS ล้วน — ดับเบิลคลิก web/index.html ได้เลย
└── binpulse/     # BinPulse: LoRaWAN + TimescaleDB + Fastify API + Dashboard/Collector PWA (Docker)
```

| ส่วน | วิธีรัน | รายละเอียด |
|---|---|---|
| `web/` | เปิด `web/index.html` ในเบราว์เซอร์ | [web/README.md](web/README.md) |
| `web/` tests (Route.md T1–T10) | เปิด `web/tests/index.html` หรือ `npm test` (ต้องมี Node) | [web/tests/route.test.js](web/tests/route.test.js) |
| `binpulse/` | `cd binpulse && docker compose up -d --build` | [binpulse/README.md](binpulse/README.md), [binpulse/SETUP.md](binpulse/SETUP.md) |

## Route.md ถูก implement ไว้ 2 ที่

- **`web/route-core.js` + `web/route.js`**: เวอร์ชัน JS ล้วนที่ตรงกับ Route.md ทุกข้อ (Haversine × 1.3, Nearest Neighbor + 2-opt, เก็บแล้ว/ข้าม, สรุปผล, เก็บ state ใน localStorage) ทำงานบนเบราว์เซอร์ได้โดยไม่ต้องมีเซิร์ฟเวอร์
- **`binpulse/packages/shared/src/routing.ts`**: เวอร์ชัน TypeScript บนคลาวด์ ที่ต่อยอดหัวข้อ 8 ของ Route.md เพิ่มเติม (OSRM street routing, CVRP แบ่งหลายเที่ยว, พยากรณ์ถังเต็ม)
