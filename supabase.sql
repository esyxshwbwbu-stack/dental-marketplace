-- =========================================================
-- سوق الطلاب - إعداد قاعدة البيانات في Supabase
-- شغّل هذا الملف كاملاً من: SQL Editor > New query
-- =========================================================

-- 1) جدول الإعلانات (بنفس أسماء الأعمدة المطلوبة)
CREATE TABLE listings (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,        -- 'أدوات معمل' | 'كتب وملازم' | 'مستلزمات عامة' | 'مطلوب'
  listing_type TEXT NOT NULL,    -- 'بيع' | 'إعارة' | 'مجاني' | 'مطلوب'
  condition TEXT NOT NULL,       -- 'جديد' | 'مستعمل - ممتاز' | 'مستعمل - جيد'
  price NUMERIC DEFAULT 0,
  academic_year TEXT,            -- 'سنة أولى' | ... | 'سنة خامسة' | 'الكل'
  whatsapp_number TEXT NOT NULL,
  image_url TEXT,
  status TEXT DEFAULT 'متاح',    -- 'متاح' | 'تم البيع'
  delete_code TEXT NOT NULL,     -- يُخزَّن مشفّراً (انظر الخطوة 4)
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2) قيود القيم المسموحة
ALTER TABLE listings
  ADD CONSTRAINT listings_category_chk CHECK (category IN ('أدوات معمل', 'كتب وملازم', 'مستلزمات عامة', 'مطلوب')),
  ADD CONSTRAINT listings_type_chk CHECK (listing_type IN ('بيع', 'إعارة', 'مجاني', 'مطلوب')),
  ADD CONSTRAINT listings_condition_chk CHECK (condition IN ('جديد', 'مستعمل - ممتاز', 'مستعمل - جيد')),
  ADD CONSTRAINT listings_year_chk CHECK (
    academic_year IS NULL OR academic_year IN ('سنة أولى', 'سنة ثانية', 'سنة ثالثة', 'سنة رابعة', 'سنة خامسة', 'الكل')
  ),
  ADD CONSTRAINT listings_status_chk CHECK (status IN ('متاح', 'تم البيع')),
  ADD CONSTRAINT listings_price_chk CHECK (price >= 0);

-- 3) فهارس للبحث والترتيب
CREATE INDEX listings_created_idx ON listings (created_at DESC);
CREATE INDEX listings_category_idx ON listings (category);
CREATE INDEX listings_type_idx ON listings (listing_type);

-- 4) تشفير كود الحذف/التعديل قبل حفظه، فلا يُخزَّن نصاً أبداً
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.hash_delete_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF length(NEW.delete_code) < 4 THEN
    RAISE EXCEPTION 'كود الحذف يجب أن يكون 4 أحرف على الأقل';
  END IF;
  NEW.delete_code := extensions.crypt(NEW.delete_code, extensions.gen_salt('bf'));
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_hash_delete_code
  BEFORE INSERT ON listings
  FOR EACH ROW EXECUTE FUNCTION public.hash_delete_code();

-- 5) الصلاحيات و Row Level Security
ALTER TABLE listings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON listings FROM anon, authenticated;

-- القراءة: كل الأعمدة ما عدا delete_code (لا يُقرأ من المتصفح أبداً)
GRANT SELECT (id, title, description, category, listing_type, condition, price,
              academic_year, whatsapp_number, image_url, status, created_at)
  ON listings TO anon, authenticated;

-- الإضافة: يمكن للجميع إضافة إعلان
GRANT INSERT (title, description, category, listing_type, condition, price,
              academic_year, whatsapp_number, image_url, delete_code)
  ON listings TO anon, authenticated;

CREATE POLICY "listings_public_read" ON listings
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "listings_public_insert" ON listings
  FOR INSERT TO anon, authenticated WITH CHECK (true);

-- 6) دوال التعديل والحذف: التحقق من الكود يتم داخل قاعدة البيانات
CREATE OR REPLACE FUNCTION public.update_listing(p_id UUID, p_code TEXT, p_data JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  UPDATE listings SET
    title           = CASE WHEN p_data ? 'title'           THEN p_data->>'title'           ELSE title           END,
    description     = CASE WHEN p_data ? 'description'     THEN p_data->>'description'     ELSE description     END,
    category        = CASE WHEN p_data ? 'category'        THEN p_data->>'category'        ELSE category        END,
    listing_type    = CASE WHEN p_data ? 'listing_type'    THEN p_data->>'listing_type'    ELSE listing_type    END,
    condition       = CASE WHEN p_data ? 'condition'       THEN p_data->>'condition'       ELSE condition       END,
    price           = CASE WHEN p_data ? 'price'           THEN (p_data->>'price')::NUMERIC ELSE price          END,
    academic_year   = CASE WHEN p_data ? 'academic_year'   THEN p_data->>'academic_year'   ELSE academic_year   END,
    whatsapp_number = CASE WHEN p_data ? 'whatsapp_number' THEN p_data->>'whatsapp_number' ELSE whatsapp_number END,
    image_url       = CASE WHEN p_data ? 'image_url'       THEN p_data->>'image_url'       ELSE image_url       END,
    status          = CASE WHEN p_data ? 'status'          THEN p_data->>'status'          ELSE status          END
  WHERE id = p_id
    AND delete_code = extensions.crypt(p_code, delete_code);
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_listing(p_id UUID, p_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  DELETE FROM listings
  WHERE id = p_id
    AND delete_code = extensions.crypt(p_code, delete_code);
  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_listing(UUID, TEXT, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_listing(UUID, TEXT) TO anon, authenticated;

-- 7) مخزن صور الأدوات (Bucket باسم listing-images)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'listing-images',
  'listing-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "listing_images_read" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'listing-images');

CREATE POLICY "listing_images_upload" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'listing-images');
