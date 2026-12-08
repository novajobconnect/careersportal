import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pg from "pg";
import { randomBytes, randomUUID } from "node:crypto";

const { Pool } = pg;
const app = express();
const port = Number(process.env.PORT || 3000);
const requiredEnv = ["DATABASE_URL", "JWT_SECRET", "ADMIN_EMAIL", "ADMIN_PASSWORD_HASH"];
const missing = requiredEnv.filter((key) => !process.env[key]);
if (missing.length) {
  console.error("Missing required environment variables:", missing.join(", "));
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined
});

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "https://www.novajobconnect.co.za,https://novajobconnect.co.za")
  .split(",").map((origin) => origin.trim()).filter(Boolean);

app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("Origin not allowed"));
  }
}));
app.use(express.json({ limit: "30kb" }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: true, legacyHeaders: false }));

const adminLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
const clean = (value, max = 250) => typeof value === "string" ? value.trim().slice(0, max) : "";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const provinces = ["Eastern Cape","Free State","Gauteng","KwaZulu-Natal","Limpopo","Mpumalanga","Northern Cape","North West","Western Cape"];

function requireAdmin(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Admin sign-in required." });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload.role !== "admin") throw new Error("Invalid role");
    req.admin = payload;
    next();
  } catch {
    return res.status(401).json({ error: "Session expired. Please sign in again." });
  }
}

app.get("/health", (_req, res) => res.json({ ok: true, service: "nova-accommodation-api" }));

app.post("/api/providers", async (req, res) => {
  const body = req.body || {};
  const data = {
    businessName: clean(body.businessName, 140),
    contactName: clean(body.contactName, 120),
    email: clean(body.email, 180).toLowerCase(),
    phone: clean(body.phone, 40),
    province: clean(body.province, 40),
    city: clean(body.city, 100),
    address: clean(body.address, 240),
    residenceName: clean(body.residenceName, 140),
    description: clean(body.description, 2000),
    monthlyPrice: Number(body.monthlyPrice),
    roomType: clean(body.roomType, 100),
    amenities: Array.isArray(body.amenities) ? body.amenities.map((x) => clean(x, 60)).filter(Boolean).slice(0, 20) : []
  };
  if (Object.values(data).some((v) => v === "" || v === null) ||
      !emailPattern.test(data.email) || !provinces.includes(data.province) ||
      !Number.isFinite(data.monthlyPrice) || data.monthlyPrice < 0 || data.monthlyPrice > 100000 ||
      !/^0[0-9\s()+-]{8,18}$/.test(data.phone)) {
    return res.status(400).json({ error: "Please complete all required fields with valid details." });
  }
  try {
    const q = await pool.query(
      `INSERT INTO providers
       (business_name,contact_name,email,phone,province,city,address,residence_name,description,monthly_price_cents,room_type,amenities)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, status, created_at`,
      [data.businessName,data.contactName,data.email,data.phone,data.province,data.city,data.address,data.residenceName,data.description,Math.round(data.monthlyPrice*100),data.roomType,data.amenities]
    );
    return res.status(201).json({ message: "Registration received for review.", provider: q.rows[0] });
  } catch (error) {
    console.error("Provider registration failed:", error);
    return res.status(500).json({ error: "Could not submit registration. Please try again later." });
  }
});

app.post("/api/admin/login", adminLimiter, async (req, res) => {
  const email = clean(req.body?.email, 180).toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (email !== process.env.ADMIN_EMAIL.toLowerCase() || password.length < 1 || password.length > 200) {
    return res.status(401).json({ error: "Invalid email or password." });
  }
  const valid = await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH);
  if (!valid) return res.status(401).json({ error: "Invalid email or password." });
  const token = jwt.sign({ role: "admin", sub: "nova-admin" }, process.env.JWT_SECRET, { expiresIn: "2h" });
  return res.json({ token, expiresIn: 7200 });
});

app.get("/api/admin/providers", requireAdmin, async (_req, res) => {
  const q = await pool.query("SELECT * FROM providers ORDER BY created_at DESC LIMIT 500");
  res.json({ providers: q.rows });
});

app.patch("/api/admin/providers/:id/status", requireAdmin, async (req, res) => {
  const status = clean(req.body?.status, 20);
  if (!["approved","rejected","suspended"].includes(status)) return res.status(400).json({ error: "Invalid provider status." });
  const q = await pool.query("UPDATE providers SET status=$1 WHERE id=$2 RETURNING id,status", [status, req.params.id]);
  if (!q.rowCount) return res.status(404).json({ error: "Provider not found." });
  res.json({ provider: q.rows[0] });
});

app.post("/api/admin/referrals", requireAdmin, async (req, res) => {
  const providerId = Number(req.body?.providerId);
  const studentName = clean(req.body?.studentName, 120);
  const studentContact = clean(req.body?.studentContact, 100);
  const institution = clean(req.body?.institution, 140);
  if (!Number.isInteger(providerId) || providerId < 1 || !studentName || !studentContact || !institution) {
    return res.status(400).json({ error: "Provider, student contact and institution are required." });
  }
  const reference = "NJC-" + randomBytes(4).toString("hex").toUpperCase();
  try {
    const q = await pool.query(
      `INSERT INTO referrals (reference_code,provider_id,student_name,student_contact,institution)
       SELECT $1,id,$3,$4,$5 FROM providers WHERE id=$2 AND status='approved'
       RETURNING id,reference_code,provider_id,status,created_at`,
      [reference,providerId,studentName,studentContact,institution]
    );
    if (!q.rowCount) return res.status(400).json({ error: "Only approved providers can receive referrals." });
    res.status(201).json({ referral: q.rows[0] });
  } catch (error) {
    console.error("Referral creation failed:", error);
    res.status(500).json({ error: "Could not create referral." });
  }
});

app.patch("/api/admin/referrals/:id/status", requireAdmin, async (req, res) => {
  const status = clean(req.body?.status, 20);
  if (!["enquiry","viewing","placed","cancelled"].includes(status)) return res.status(400).json({ error: "Invalid referral status." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      "UPDATE referrals SET status=$1, placement_confirmed_at=CASE WHEN $1='placed' THEN NOW() ELSE NULL END WHERE id=$2 RETURNING *",
      [status,req.params.id]
    );
    if (!updated.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Referral not found." });
    }
    let invoice = null;
    if (status === "placed") {
      const invoiceNumber = "NJC-" + new Date().getUTCFullYear() + "-" + randomUUID().slice(0,8).toUpperCase();
      const paymentReference = "NJC300-" + randomUUID().slice(0,8).toUpperCase();
      const created = await client.query(
        `INSERT INTO placement_invoices (invoice_number,referral_id,payment_reference)
         VALUES ($1,$2,$3) ON CONFLICT (referral_id) DO UPDATE SET referral_id=EXCLUDED.referral_id
         RETURNING invoice_number,referral_id,amount_cents,status,payment_reference,created_at`,
        [invoiceNumber,updated.rows[0].id,paymentReference]
      );
      invoice = created.rows[0];
    }
    await client.query("COMMIT");
    res.json({ referral: updated.rows[0], invoice });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Referral status update failed:", error);
    res.status(500).json({ error: "Could not update referral." });
  } finally {
    client.release();
  }
});

app.get("/api/admin/invoices", requireAdmin, async (_req, res) => {
  const q = await pool.query(
    `SELECT i.*, r.reference_code, r.student_name, r.institution, p.business_name, p.email, p.phone
     FROM placement_invoices i JOIN referrals r ON r.id=i.referral_id
     JOIN providers p ON p.id=r.provider_id ORDER BY i.created_at DESC LIMIT 500`
  );
  res.json({ invoices: q.rows });
});

app.patch("/api/admin/invoices/:id/verify-payment", requireAdmin, async (req, res) => {
  const q = await pool.query(
    "UPDATE placement_invoices SET status='paid',verified_at=NOW() WHERE id=$1 AND status IN ('unpaid','proof_submitted') RETURNING id,invoice_number,status,verified_at",
    [req.params.id]
  );
  if (!q.rowCount) return res.status(404).json({ error: "Invoice not found or already processed." });
  res.json({ invoice: q.rows[0] });
});

app.use((error, _req, res, _next) => {
  if (error.message === "Origin not allowed") return res.status(403).json({ error: "Origin not allowed." });
  console.error("Unhandled API error:", error);
  res.status(500).json({ error: "Unexpected server error." });
});

app.listen(port, () => console.log(`Nova accommodation API listening on port ${port}`));
