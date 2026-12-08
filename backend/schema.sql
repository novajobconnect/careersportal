CREATE TABLE IF NOT EXISTS providers (
  id BIGSERIAL PRIMARY KEY,
  business_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  province TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  residence_name TEXT NOT NULL,
  description TEXT NOT NULL,
  monthly_price_cents INTEGER NOT NULL CHECK (monthly_price_cents >= 0),
  room_type TEXT NOT NULL,
  amenities TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS referrals (
  id BIGSERIAL PRIMARY KEY,
  reference_code TEXT NOT NULL UNIQUE,
  provider_id BIGINT NOT NULL REFERENCES providers(id),
  student_name TEXT NOT NULL,
  student_contact TEXT NOT NULL,
  institution TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'enquiry' CHECK (status IN ('enquiry','viewing','placed','cancelled')),
  placement_confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS placement_invoices (
  id BIGSERIAL PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  referral_id BIGINT NOT NULL UNIQUE REFERENCES referrals(id),
  amount_cents INTEGER NOT NULL DEFAULT 30000 CHECK (amount_cents = 30000),
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','proof_submitted','paid','overdue','void')),
  payment_reference TEXT NOT NULL UNIQUE,
  proof_file_key TEXT,
  proof_submitted_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS providers_status_idx ON providers(status);
CREATE INDEX IF NOT EXISTS referrals_provider_idx ON referrals(provider_id);
CREATE INDEX IF NOT EXISTS referrals_status_idx ON referrals(status);
CREATE INDEX IF NOT EXISTS invoices_status_idx ON placement_invoices(status);
