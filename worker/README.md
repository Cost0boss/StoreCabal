# CABAL Revolution Stock API (Cloudflare Workers + D1)

Backend สำหรับเชื่อมหน้าเว็บแทน Google Apps Script เพื่อความเร็วระดับ Edge (~30–100 ms)

## ขั้นตอน Deploy ขึ้น Cloudflare

1. **เข้าโฟลเดอร์ `worker/` และติดตั้ง `wrangler`**
   ```powershell
   cd d:\StoreCabal\worker
   npm install
   ```

2. **ล็อกอินบัญชี Cloudflare** (สมัครฟรีที่ https://dash.cloudflare.com/sign-up)
   ```powershell
   npx wrangler login
   ```

3. **สร้างฐานข้อมูล D1**
   ```powershell
   npx wrangler d1 create store-cabal-db
   ```
   นำค่า `database_id` ที่ได้ไปแทนที่ `REPLACE_WITH_YOUR_D1_DATABASE_ID` ในไฟล์ `wrangler.toml`

4. **สร้างตารางลง D1**
   ```powershell
   npx wrangler d1 execute store-cabal-db --remote --file=schema.sql
   ```

5. **ตั้งค่า Secret Keys (คีย์ลับและรหัสแอดมินเริ่มต้น)**
   ```powershell
   npx wrangler secret put TOKEN_SECRET
   npx wrangler secret put PW_SALT
   npx wrangler secret put ADMIN_INIT_PASSWORD
   ```
   - `TOKEN_SECRET` / `PW_SALT`: พิมพ์ข้อความสุ่มยาวๆ เช่น `my-cabal-secret-2026-xyz`
   - `ADMIN_INIT_PASSWORD`: รหัสผ่านเริ่มต้นสำหรับล็อกอินเข้า `admin` ครั้งแรก (อย่างน้อย 8 ตัวอักษร) เมื่อล็อกอินครั้งแรกสำเร็จ บัญชี `admin` จะถูกสร้างใน D1 อัตโนมัติ

6. **Deploy Worker**
   ```powershell
   npx wrangler deploy
   ```
   จะได้ URL เช่น `https://store-cabal-api.<subdomain>.workers.dev`

7. **เชื่อมกับ GitHub Pages**
   - นำ URL ที่ได้ไปใส่ใน GitHub Repository Variable ชื่อ **`VITE_API_URL`**
   - กด **Re-run all jobs** ในแท็บ **Actions**
