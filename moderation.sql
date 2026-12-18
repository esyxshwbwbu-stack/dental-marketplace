-- =========================================================
-- المرحلة الأولى من الإشراف: المراجعة قبل النشر + البلاغات
-- شغّل هذا الملف مرة واحدة في SQL Editor
-- =========================================================

-- 1) عمود الموافقة: الإعلانات الحالية تبقى ظاهرة، والجديدة تنتظر المراجعة
ALTER TABLE listings ADD COLUMN IF NOT EXISTS approved BOOLEAN NOT NULL DEFAULT true;
UPDATE listings SET approved = true;
ALTER TABLE listings ALTER COLUMN approved SET DEFAULT false;

-- 2) الزوار يرون الإعلانات المعتمدة فقط
DROP POLICY IF EXISTS "listings_public_read" ON listings;
CREATE POLICY "listings_public_read" ON listings
  FOR SELECT TO anon, authenticated
  USING (approved = true);

-- 3) جدول البلاغات (لا يمكن لأحد قراءته من المتصفح)
CREATE TABLE IF NOT EXISTS reports (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 5 AND 300),
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON reports FROM anon, authenticated;
GRANT INSERT (listing_id, reason) ON reports TO anon, authenticated;

DROP POLICY IF EXISTS "reports_public_insert" ON reports;
CREATE POLICY "reports_public_insert" ON reports
  FOR INSERT TO anon, authenticated
  WITH CHECK (true);

-- 4) إيقاف الإعلان تلقائياً عند وصول 3 بلاغات، ليعود للمراجعة
CREATE OR REPLACE FUNCTION public.auto_hide_reported()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (SELECT count(*) FROM reports WHERE listing_id = NEW.listing_id) >= 3 THEN
    UPDATE listings SET approved = false WHERE id = NEW.listing_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_hide_reported ON reports;
CREATE TRIGGER trg_auto_hide_reported
  AFTER INSERT ON reports
  FOR EACH ROW EXECUTE FUNCTION public.auto_hide_reported();
