-- 1. Enable Row Level Security (RLS) on all 7 public tables
ALTER TABLE "public"."program" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."film" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."seat" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."blocked_seat" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."booking_session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."booking" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."reservation" ENABLE ROW LEVEL SECURITY;

-- 2. Revoke direct mutation privileges from anon/authenticated on public catalog tables
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE
  "public"."program",
  "public"."film",
  "public"."seat"
FROM anon, authenticated;

-- 3. Revoke all direct PostgREST privileges from anon/authenticated on sensitive transactional & PII tables
REVOKE ALL ON TABLE
  "public"."blocked_seat",
  "public"."booking_session",
  "public"."booking",
  "public"."reservation"
FROM anon, authenticated;

-- 4. Public read-only RLS policies for published catalog tables
DROP POLICY IF EXISTS "Allow public read access to published programs" ON "public"."program";
CREATE POLICY "Allow public read access to published programs"
  ON "public"."program"
  FOR SELECT
  TO anon, authenticated
  USING (is_published = true);

DROP POLICY IF EXISTS "Allow public read access to published films" ON "public"."film";
CREATE POLICY "Allow public read access to published films"
  ON "public"."film"
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM "public"."program" p
      WHERE p.id = "film".program_id AND p.is_published = true
    )
  );

DROP POLICY IF EXISTS "Allow public read access to canonical seats" ON "public"."seat";
CREATE POLICY "Allow public read access to canonical seats"
  ON "public"."seat"
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 5. Explicit service_role policies on sensitive transactional tables
DROP POLICY IF EXISTS "Service role full access on blocked_seat" ON "public"."blocked_seat";
CREATE POLICY "Service role full access on blocked_seat"
  ON "public"."blocked_seat"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on booking_session" ON "public"."booking_session";
CREATE POLICY "Service role full access on booking_session"
  ON "public"."booking_session"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on booking" ON "public"."booking";
CREATE POLICY "Service role full access on booking"
  ON "public"."booking"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Service role full access on reservation" ON "public"."reservation";
CREATE POLICY "Service role full access on reservation"
  ON "public"."reservation"
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
