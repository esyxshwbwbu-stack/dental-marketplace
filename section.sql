-- إضافة الشعبة (A-F) لإعلانات شاركني
-- شغّله في Supabase SQL Editor بعد تشغيل الملفات السابقة

-- 1) العمود الجديد مع قيود القيم المسموحة
ALTER TABLE listings ADD COLUMN IF NOT EXISTS section TEXT;
ALTER TABLE listings DROP CONSTRAINT IF EXISTS listings_section_check;
ALTER TABLE listings ADD CONSTRAINT listings_section_check
  CHECK (section IS NULL OR section IN ('A','B','C','D','E','F'));

-- 2) الصلاحيات: القراءة والإضافة
GRANT SELECT (section) ON listings TO anon, authenticated;
GRANT INSERT (section) ON listings TO anon, authenticated;

-- 3) دالة التعديل: تحدّث الشعبة مع بقية حقول شاركني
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
    status          = CASE WHEN p_data ? 'status'          THEN p_data->>'status'          ELSE status          END,
    target_gender   = CASE WHEN p_data ? 'target_gender'   THEN p_data->>'target_gender'   ELSE target_gender   END,
    total_slots     = CASE WHEN p_data ? 'total_slots'     THEN (p_data->>'total_slots')::INT ELSE total_slots  END,
    reserved_slots  = CASE WHEN p_data ? 'reserved_slots'  THEN (p_data->>'reserved_slots')::INT ELSE reserved_slots END,
    section         = CASE WHEN p_data ? 'section'         THEN p_data->>'section'         ELSE section        END
  WHERE id = p_id
    AND delete_code = extensions.crypt(p_code, delete_code);
  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_listing(UUID, TEXT, JSONB) TO anon, authenticated;
