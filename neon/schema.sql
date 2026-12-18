-- ============================================================
-- SOVR1N — NEON DATABASE SCHEMA
-- Apply it with `node scripts/db-push.js` (or paste it into the Neon
-- SQL Editor). Every statement is safe to re-run.
--
-- Ported from the Supabase schema (supabase/schema.sql + the v2
-- and beta-signup migrations) with these deliberate changes:
--   * users is standalone: email + password_hash live here
--     (Neon has no built-in auth; see lib/auth.js + lib/passwords.js)
--   * no Row Level Security — every query runs through the API
--     layer, which enforces authorization (lib/auth.js requireAuth
--     + ownership checks in each handler)
--   * Supabase auth triggers are gone; the register endpoint
--     creates users + profiles rows directly
--   * adds tables/columns the API code expects but the old
--     schema never had: driver_verification, contracts,
--     load_status_history, loads.driver_id, loads.contract_id
-- ============================================================

-- 1. USERS
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  full_name TEXT NOT NULL DEFAULT '',
  business_name TEXT,
  phone TEXT,
  city TEXT NOT NULL DEFAULT 'Bakersfield',
  avatar_url TEXT,
  roles TEXT[] DEFAULT '{}',
  is_verified BOOLEAN DEFAULT FALSE,
  is_driver BOOLEAN DEFAULT FALSE,
  vehicle_class TEXT,
  stripe_customer_id TEXT,
  stripe_connect_account_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Columns added after the first version of this file. CREATE TABLE IF NOT
-- EXISTS leaves an existing table untouched, so add them explicitly here.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS business_name TEXT;

-- 2. PROFILES (rich identity layer on top of users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  user_type TEXT NOT NULL DEFAULT 'individual'
    CHECK (user_type IN ('individual', 'company', 'both')),
  display_name TEXT NOT NULL DEFAULT '',
  company_name TEXT,
  avatar_url TEXT,
  areas_covered TEXT[] DEFAULT '{}',
  average_rating DECIMAL(3,2) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. LISTINGS (Market items + Services)
CREATE TABLE IF NOT EXISTS public.listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  city TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('market','service')),
  title TEXT NOT NULL,
  description TEXT,
  tags TEXT[] DEFAULT '{}',
  price DECIMAL(10,2),
  photos TEXT[] DEFAULT '{}',
  category TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  views INTEGER DEFAULT 0,
  vertical TEXT CHECK (vertical IN ('market', 'services', 'rentals', 'transportation')),
  role_type TEXT CHECK (role_type IN (
    'shopper', 'shop_owner', 'customer', 'service_provider',
    'rentee', 'renter', 'driver', 'load_poster'
  )),
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'paused', 'closed')),
  price_rate TEXT,
  location TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. SERVICE PROVIDERS
CREATE TABLE IF NOT EXISTS public.service_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  city TEXT NOT NULL,
  business_name TEXT NOT NULL,
  description TEXT,
  category TEXT,
  photos TEXT[] DEFAULT '{}',
  phone TEXT,
  email TEXT,
  website TEXT,
  is_active BOOLEAN DEFAULT FALSE,
  stripe_subscription_id TEXT,
  subscription_status TEXT DEFAULT 'inactive',
  rating_avg DECIMAL(3,2) DEFAULT 0,
  rating_count INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. LOADS (Driver & Load Board)
-- status CHECK accepts both the board vocabulary (open/reserved/…)
-- and the contract-flow vocabulary (available/in-discussion/…).
CREATE TABLE IF NOT EXISTS public.loads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poster_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  city TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  photos TEXT[] DEFAULT '{}',
  cargo_tier TEXT NOT NULL CHECK (cargo_tier IN ('small','medium','large','heavy')),
  weight_kg DECIMAL(10,2),
  dimensions TEXT,
  pickup_address TEXT NOT NULL,
  dropoff_address TEXT NOT NULL,
  offered_price DECIMAL(10,2) NOT NULL,
  status TEXT DEFAULT 'open' CHECK (status IN (
    'open','available','reserved','in-discussion','contracted',
    'in_transit','completed','delivered','disputed','cancelled'
  )),
  assigned_driver_id UUID REFERENCES public.users(id),
  driver_id UUID REFERENCES public.users(id),
  contract_id TEXT,
  stripe_payment_intent_id TEXT,
  stripe_transfer_id TEXT,
  confirmed_at TIMESTAMPTZ,
  picked_up_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  delivery_photo_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. LOAD STATUS HISTORY (audit log written by /api/loads/update-status)
CREATE TABLE IF NOT EXISTS public.load_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id UUID NOT NULL REFERENCES public.loads(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT,
  changed_by UUID REFERENCES public.users(id),
  changed_at TIMESTAMPTZ DEFAULT NOW(),
  notes TEXT
);

-- 7. LOAD APPLICATIONS (drivers bidding on loads)
CREATE TABLE IF NOT EXISTS public.load_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id UUID NOT NULL REFERENCES public.loads(id) ON DELETE CASCADE,
  driver_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_type TEXT NOT NULL,
  vehicle_capacity_kg DECIMAL(10,2),
  proposed_price DECIMAL(10,2),
  message TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN (
    'pending','approved','rejected','withdrawn'
  )),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. DRIVER VERIFICATION (written by /api/driver/verify)
CREATE TABLE IF NOT EXISTS public.driver_verification (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  license_number TEXT,
  license_state TEXT,
  vehicle_class TEXT,
  insurance_provider TEXT,
  insurance_policy TEXT,
  license_verified BOOLEAN DEFAULT FALSE,
  insurance_verified BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 9. DRIVER PROFILES (detailed vehicle/insurance record)
CREATE TABLE IF NOT EXISTS public.driver_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  license_number TEXT,
  license_state TEXT,
  license_expiry DATE,
  license_photo_url TEXT,
  vehicle_registration_url TEXT,
  insurance_provider TEXT,
  insurance_policy_number TEXT,
  insurance_expiry DATE,
  insurance_photo_url TEXT,
  vehicle_type TEXT,
  vehicle_make TEXT,
  vehicle_model TEXT,
  vehicle_year INTEGER,
  vehicle_plate TEXT,
  capacity_kg DECIMAL(10,2),
  is_verified BOOLEAN DEFAULT FALSE,
  verification_status TEXT DEFAULT 'pending' CHECK (verification_status IN (
    'pending','under_review','verified','rejected','expired'
  )),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 10. ORDERS (transactional layer)
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  listing_id UUID REFERENCES public.listings(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'requesting'
    CHECK (status IN ('requesting', 'in_progress', 'completed', 'cancelled')),
  has_reviewed BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 11. REVIEWS & RATINGS
CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id UUID REFERENCES public.loads(id) ON DELETE SET NULL,
  listing_id UUID REFERENCES public.listings(id) ON DELETE SET NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reviewee_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  type TEXT NOT NULL CHECK (type IN (
    'driver_rating','poster_rating',
    'buyer_rating','seller_rating',
    'client_rating','provider_rating'
  )),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 12. CONTRACTS (written by /api/contracts/generate)
CREATE TABLE IF NOT EXISTS public.contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id TEXT NOT NULL UNIQUE,
  buyer_id UUID REFERENCES public.users(id),
  driver_id UUID REFERENCES public.users(id),
  load_id UUID REFERENCES public.loads(id),
  buyer_data JSONB DEFAULT '{}'::jsonb,
  agreed_price DECIMAL(10,2),
  platform_fee DECIMAL(10,2),
  driver_earnings DECIMAL(10,2),
  status TEXT DEFAULT 'pending',
  contract_text TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 13. TRANSACTIONS (payment ledger)
CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id UUID REFERENCES public.loads(id),
  listing_id UUID REFERENCES public.listings(id),
  payer_id UUID NOT NULL REFERENCES public.users(id),
  payee_id UUID REFERENCES public.users(id),
  amount DECIMAL(10,2) NOT NULL,
  platform_fee DECIMAL(10,2) NOT NULL,
  type TEXT NOT NULL CHECK (type IN (
    'escrow_hold','escrow_release','driver_payout',
    'subscription_charge','subscription_refund',
    'platform_fee'
  )),
  stripe_payment_intent_id TEXT,
  stripe_transfer_id TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN (
    'pending','processing','completed','failed','refunded','disputed'
  )),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 14. CONVERSATIONS (chat between users)
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id UUID REFERENCES public.loads(id),
  listing_id UUID REFERENCES public.listings(id),
  participant_1 UUID NOT NULL REFERENCES public.users(id),
  participant_2 UUID NOT NULL REFERENCES public.users(id),
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 15. MESSAGES
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.users(id),
  text TEXT NOT NULL,
  type TEXT DEFAULT 'text' CHECK (type IN ('text','image','location')),
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 16. SEARCH LOG (zero-result tracking)
CREATE TABLE IF NOT EXISTS public.search_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id),
  query TEXT NOT NULL,
  city TEXT NOT NULL,
  results_count INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 17. PLATFORM CONFIG
CREATE TABLE IF NOT EXISTS public.platform_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 18. BETA TESTING (from migrations/001_create_beta_signups.sql)
CREATE TABLE IF NOT EXISTS public.beta_signups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL,
  email VARCHAR(100) NOT NULL UNIQUE,
  phone VARCHAR(20),
  role VARCHAR(20) NOT NULL,
  problem TEXT NOT NULL,
  frequency VARCHAR(20),
  areas TEXT,
  status VARCHAR(20) DEFAULT 'pending',
  notes TEXT,
  signed_up_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.beta_surveys_daily (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tester_id UUID REFERENCES public.beta_signups(id) ON DELETE CASCADE,
  date_sent DATE,
  mood VARCHAR(10),
  what_worked TEXT,
  what_failed TEXT,
  submitted_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.beta_surveys_weekly (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tester_id UUID REFERENCES public.beta_signups(id) ON DELETE CASCADE,
  week_number INT,
  overall_rating INT,
  easiest_part TEXT,
  most_confusing TEXT,
  what_surprised TEXT,
  missing_feature TEXT,
  would_use_regularly BOOLEAN,
  would_recommend INT,
  submitted_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.beta_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tester_id UUID REFERENCES public.beta_signups(id) ON DELETE CASCADE,
  severity VARCHAR(20),
  title VARCHAR(200) NOT NULL,
  description TEXT,
  steps_to_reproduce TEXT,
  status VARCHAR(20) DEFAULT 'new',
  reported_at TIMESTAMP DEFAULT NOW(),
  resolved_at TIMESTAMP
);

-- ============================================================
-- INDEXES
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_listings_city ON public.listings(city);
CREATE INDEX IF NOT EXISTS idx_listings_type ON public.listings(type);
CREATE INDEX IF NOT EXISTS idx_listings_tags ON public.listings USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_listings_user ON public.listings(user_id);
CREATE INDEX IF NOT EXISTS idx_listings_category ON public.listings(category);
CREATE INDEX IF NOT EXISTS idx_listings_active ON public.listings(is_active) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_listings_vertical ON public.listings(vertical);
CREATE INDEX IF NOT EXISTS idx_listings_role_type ON public.listings(role_type);
CREATE INDEX IF NOT EXISTS idx_listings_status_col ON public.listings(status);

CREATE INDEX IF NOT EXISTS idx_loads_city ON public.loads(city);
CREATE INDEX IF NOT EXISTS idx_loads_status ON public.loads(status);
CREATE INDEX IF NOT EXISTS idx_loads_poster ON public.loads(poster_id);
CREATE INDEX IF NOT EXISTS idx_loads_driver ON public.loads(assigned_driver_id);
CREATE INDEX IF NOT EXISTS idx_loads_cargo ON public.loads(cargo_tier);
CREATE INDEX IF NOT EXISTS idx_load_status_history_load ON public.load_status_history(load_id);

CREATE INDEX IF NOT EXISTS idx_load_applications_load ON public.load_applications(load_id);
CREATE INDEX IF NOT EXISTS idx_load_applications_driver ON public.load_applications(driver_id);

CREATE INDEX IF NOT EXISTS idx_service_providers_city ON public.service_providers(city);
CREATE INDEX IF NOT EXISTS idx_service_providers_user ON public.service_providers(user_id);
CREATE INDEX IF NOT EXISTS idx_service_providers_active ON public.service_providers(is_active) WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_driver_profiles_user ON public.driver_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_driver_profiles_verified ON public.driver_profiles(is_verified) WHERE is_verified = TRUE;

CREATE INDEX IF NOT EXISTS idx_orders_buyer ON public.orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON public.orders(seller_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_listing ON public.orders(listing_id);

CREATE INDEX IF NOT EXISTS idx_reviews_reviewee ON public.reviews(reviewee_id);
CREATE INDEX IF NOT EXISTS idx_reviews_load ON public.reviews(load_id);
CREATE INDEX IF NOT EXISTS idx_reviews_listing ON public.reviews(listing_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_order_unique
  ON public.reviews(order_id) WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_user_type ON public.profiles(user_type);

CREATE INDEX IF NOT EXISTS idx_transactions_payer ON public.transactions(payer_id);
CREATE INDEX IF NOT EXISTS idx_transactions_load ON public.transactions(load_id);

CREATE INDEX IF NOT EXISTS idx_conversations_participants ON public.conversations(participant_1, participant_2);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON public.messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_created ON public.messages(created_at);

CREATE INDEX IF NOT EXISTS idx_search_log_city ON public.search_log(city);
CREATE INDEX IF NOT EXISTS idx_search_log_created ON public.search_log(created_at);

CREATE INDEX IF NOT EXISTS idx_beta_signups_email ON public.beta_signups(email);
CREATE INDEX IF NOT EXISTS idx_beta_signups_role ON public.beta_signups(role);
CREATE INDEX IF NOT EXISTS idx_beta_signups_status ON public.beta_signups(status);
CREATE INDEX IF NOT EXISTS idx_beta_signups_signed_up ON public.beta_signups(signed_up_at);

-- ============================================================
-- TRIGGERS
-- ============================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Safe to re-run: each trigger is created only when it is missing.
DO $$
DECLARE
  t TEXT;
  rel REGCLASS;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'profiles', 'listings', 'service_providers',
    'loads', 'driver_profiles', 'driver_verification',
    'orders', 'contracts'
  ] LOOP
    rel := format('public.%I', t)::regclass;

    -- An earlier draft of this file named the trigger set_<table>; drop that
    -- one so a table never ends up with two copies.
    IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = rel AND tgname = 'set_' || t) THEN
      EXECUTE format('DROP TRIGGER %I ON public.%I', 'set_' || t, t);
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid = rel AND tgname = 'set_' || t || '_updated_at'
    ) THEN
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION update_updated_at()',
        'set_' || t || '_updated_at', t
      );
    END IF;
  END LOOP;
END $$;

-- Apply to an isolated Neon preview database first. Do not roll back by dropping stored leads.
CREATE TABLE IF NOT EXISTS city_requests (
  state char(2) NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  city varchar(80) NOT NULL CHECK (char_length(city) >= 2),
  city_key varchar(80) NOT NULL CHECK (char_length(city_key) >= 2),
  email varchar(254) NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (state, city_key, email)
);

-- ============================================================
-- Dec 12 meeting additions (all additive; safe to re-run)
-- ============================================================

-- Public identity: a username, which name shows on posts, a short bio,
-- and an uploaded profile picture (business logo or face photo).
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS display_as TEXT NOT NULL DEFAULT 'name';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS avatar_data TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_key
  ON public.users (lower(username)) WHERE username IS NOT NULL;

-- Dec 17 call: optional contact links on a member's profile (website,
-- social pages, business email or phone) and how they prefer to be reached.
-- Shown publicly only when contact.public is true (lib/contact.js).
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS contact JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Form-specific listing fields (quantity, condition, availability,
-- lead time, delivery options, ...). Kept as JSON until Frank's final
-- field list for the Market and Service forms is in.
ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Equipment a load needs (flatbed, reefer, ...), for the load board filter.
ALTER TABLE public.loads ADD COLUMN IF NOT EXISTS equipment_type TEXT;

-- Transporters' fleets, kept apart from loads.
CREATE TABLE IF NOT EXISTS public.equipment (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  city TEXT NOT NULL DEFAULT 'Bakersfield',
  vehicle_class TEXT NOT NULL,
  equipment_type TEXT NOT NULL,
  capacity TEXT,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS equipment_city_idx ON public.equipment (city, is_active);

-- One conversation per pair of people (participant_1 < participant_2).
CREATE UNIQUE INDEX IF NOT EXISTS conversations_pair_key
  ON public.conversations (participant_1, participant_2);
CREATE INDEX IF NOT EXISTS messages_conversation_idx
  ON public.messages (conversation_id, created_at);

-- Beta feedback from the homepage suggestions box.
CREATE TABLE IF NOT EXISTS public.suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 5 AND 2000),
  name TEXT,
  contact TEXT,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Community calendar (Dec 18): members post upcoming events, such as
-- "I'll be at the farmers market Saturday 8-12". A place is a venue or
-- area the member types in, never taken from their profile.
CREATE TABLE IF NOT EXISTS public.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  city TEXT NOT NULL DEFAULT 'Bakersfield',
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 120),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  place TEXT,
  zip TEXT,
  description TEXT,
  link TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS events_city_start_idx ON public.events (city, is_active, starts_at);
CREATE INDEX IF NOT EXISTS events_user_idx ON public.events (user_id, starts_at);
