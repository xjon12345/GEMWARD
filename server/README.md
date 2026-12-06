# GEMWARD API (หลังบ้าน)

หลังบ้านของเกม รันบน Cloudflare Workers + D1 แผนฟรี: บัญชีผู้เล่น อันดับออนไลน์ เซฟข้ามเครื่อง สัตว์เลี้ยง โค้ดแจกไข่ และคำสั่งแอดมิน

- ที่อยู่ API: https://gemward-api.poohnamkeisai.workers.dev
- โค้ด API อยู่ใน `src/` (ย้ายมาจากหลังบ้านเดิม)
- กติกาเกมที่เซิร์ฟเวอร์ใช้ตรวจคะแนน ดึงจาก `../index.html` ตอน build จึงตรงกับเกมเวอร์ชันปัจจุบันเสมอ
- `worker.js` คือไฟล์ที่ build แล้ว ใช้ deploy

## อัปเดตหลังบ้านหลังแก้เกม
```
cd server
node build.mjs
npx wrangler deploy
```
ถ้ามีไฟล์ใหม่ใน `migrations/` ให้รัน `npx wrangler d1 migrations apply gemward --remote` ก่อน deploy

## รหัสลับ
ตั้งใน Cloudflare ด้วย `npx wrangler secret put <ชื่อ>` ห้ามใส่ใน repo
- `GEMWARD_OWNER_KEY` กุญแจแอดมิน (ใช้ในเกม: `/login <กุญแจ>`)
- `GEMWARD_ACCOUNT_PEPPER` ใช้เข้ารหัสรหัสผ่านผู้เล่น ห้ามเปลี่ยน ไม่งั้นผู้เล่นทุกคนล็อกอินไม่ได้

## ยังต้องปรับทีหลัง
- เว็บที่เรียก API ได้ตั้งไว้ใน `src/online.js` (`ONLINE_ORIGINS`) ตอนนี้รวม localhost สำหรับทดสอบไว้ด้วย
- กุญแจแอดมินในเกมเก็บใน sessionStorage ของเบราว์เซอร์ (หายเมื่อปิดแท็บ)
