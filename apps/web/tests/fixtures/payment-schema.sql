-- Disposable local test schema only. No production data or credentials.
create role anon;
create role authenticated;
create role service_role;
create table procedures(id uuid primary key default gen_random_uuid(), deposit_amount integer, is_active boolean);
create table staff(id uuid primary key default gen_random_uuid(), role text, is_active boolean);
create table patients(id uuid primary key default gen_random_uuid(), name text, phone text unique, email text);
create table consultations(id uuid primary key default gen_random_uuid(), patient_id uuid references patients,
  procedure_id uuid references procedures, status text, source text);
create table reservation_slots(id uuid primary key default gen_random_uuid(), procedure_id uuid references procedures,
  staff_id uuid references staff, start_at timestamptz, end_at timestamptz,
  status text check(status in ('open','held','booked','blocked')), unique(staff_id,start_at));
create table reservations(id uuid primary key default gen_random_uuid(), slot_id uuid unique references reservation_slots,
  consultation_id uuid references consultations, patient_id uuid references patients,
  status text check(status in ('pending_payment','confirmed','changed','cancelled','completed','no_show')),
  payment_deadline timestamptz, confirmed_at timestamptz, lang text);
create table payments(id uuid primary key default gen_random_uuid(), reservation_id uuid references reservations,
  type text, amount integer, currency text, pg_provider text, pg_transaction_id text,
  status text check(status in ('pending','paid','cancelled','refunded','failed')), refundable boolean, paid_at timestamptz);
create table notifications(id uuid primary key default gen_random_uuid(), reservation_id uuid references reservations,
  consultation_id uuid references consultations, recipient_patient_id uuid references patients,
  channel text, template_key text, status text, sent_at timestamptz);
create table admin_alerts(id uuid primary key default gen_random_uuid(), reservation_id uuid references reservations, message text);
