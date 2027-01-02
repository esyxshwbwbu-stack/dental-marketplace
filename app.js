/* ==========================================================
   سوق الطلاب - منطق التطبيق (Vanilla JS + Supabase)
   ========================================================== */

// ===== إعدادات Supabase: عدّل هذين السطرين فقط =====
const SUPABASE_URL = 'https://pqbdhdrzctpcdahzsypu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBxYmRoZHJ6Y3RwY2RhaHpzeXB1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMjg3ODksImV4cCI6MjExMjkwNDc4OX0.22NsOxY15-3bcIFCM7ta6egZ1CW6BFjF98ZkHCGk4WM';
// ====================================================

const BUCKET = 'listing-images';
const PAGE_SIZE = 24;
const MAX_IMAGE_MB = 5;
const MAX_IMAGES = 3; // أقصى عدد صور للإعلان الواحد
const CURRENCY = '₪';
const COUNTRY_CODE = '970'; // لتحويل 05XXXXXXXX إلى صيغة واتساب الدولية (عدّله حسب بلدك)

// رقم الإدارة لزر "تواصل مع الإدارة": بالصيغة الدولية بدون + وبدون صفر بادئ، مثال: 970597123456
const ADMIN_WHATSAPP = '972597059160';
const ADMIN_MESSAGE = 'مرحباً معاذ، أود التواصل مع إدارة DentMarket بخصوص:';

// روابط التواصل في الفوتر: استبدل الحسابات هنا
const INSTAGRAM_URL = 'https://www.instagram.com/moath.faraj/';
const FACEBOOK_URL = 'https://www.facebook.com/share/1CURCqnGap/';

const CATEGORIES = ['أدوات معمل', 'كتب وملازم', 'شاركني', 'مطلوب'];
const SECTIONS = ['A', 'B', 'C', 'D', 'E', 'F']; // شعب شاركني
const GROUP_CATEGORY = 'شاركني'; // تصنيف الشراء الجماعي (له حصص وفئة طلاب/طالبات)
const GENDERS = { male: 'للطلاب فقط 👨‍🎓', female: 'للطالبات فقط 👩‍🎓' };
const LISTING_TYPES = ['بيع', 'إعارة', 'مجاني', 'مطلوب'];
const CONDITIONS = ['جديد', 'مستعمل - ممتاز', 'مستعمل - جيد'];
const YEARS = ['سنة أولى', 'سنة ثانية', 'سنة ثالثة', 'سنة رابعة', 'سنة خامسة', 'الكل'];
const STATUSES = ['متاح', 'محجوز', 'تم البيع'];
const PRICE_TYPES = ['السعر ثابت', 'قابل للتفاوض'];
// لا نطلب delete_code أبداً من المتصفح
const PUBLIC_COLUMNS =
  'id,title,description,category,listing_type,condition,price,price_type,academic_year,whatsapp_number,image_url,images,status,created_at,views_count,target_gender,total_slots,reserved_slots,section,pinned,likes_count';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const state = {
  category: 'all',
  type: 'all',
  year: 'all',
  sort: 'newest',
  search: '',
  page: 0,
  total: 0,
  items: [],
  loading: false,
  reqId: 0,        // لتجاهل نتائج الطلبات القديمة
  current: null,   // الإعلان المفتوح حالياً
  ownerCode: null, // كود صاحب الإعلان بعد التحقق منه
  editing: null,   // الإعلان الجاري تعديله
  newFiles: [],    // صور جديدة مختارة في النموذج (لم تُرفع بعد)
  keepImages: [],  // روابط صور الإعلان الحالي التي يحتفظ بها المعلن عند التعديل
};

/* ---------- أدوات مساعدة ---------- */
const $ = (sel) => document.querySelector(sel);
const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const formField = (name) => $('#listingForm').elements[name];

// نوع الإشعار: نجاح، تحذير (حذف)، أو خطأ. يُستنتج من النص إن لم يُحدَّد
function detectToastType(msg) {
  if (/حذف|🗑/.test(msg)) return 'warn';
  if (/تعذّر|غير|خطأ|❌|أدخل|يجب|فشل|يمكن|⚠️/.test(msg)) return 'error';
  return 'success';
}

function toast(msg, ms = 3000, type) {
  const t = $('#toast');
  t.dataset.type = type || detectToastType(msg);
  t.innerHTML = `<span>${esc(msg)}</span><button type="button" class="toast-x" aria-label="إغلاق">×</button>`;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

function priceText(it) {
  // شاركني: يعرض سعر الحصة المحسوب تلقائياً من السعر الكلي
  if (isGroup(it) && it.listing_type === 'بيع' && it.total_slots) {
    const per = Math.round((Number(it.price) / it.total_slots) * 100) / 100;
    return `${per.toLocaleString('ar')} ${CURRENCY} للحصة`;
  }
  switch (it.listing_type) {
    case 'بيع':
      return `${Number(it.price).toLocaleString('ar')} ${CURRENCY}`;
    case 'مجاني':
      return 'مجاني';
    case 'إعارة':
      return 'إعارة مؤقتة';
    default:
      return 'أبحث عنه';
  }
}

// تاريخ نسبي بالعربية: "الآن" و"منذ 5 دقائق" ... وبعد أسبوع يظهر التاريخ المختصر
function timeAgo(iso) {
  const sec = (Date.now() - new Date(iso).getTime()) / 1000;
  if (sec < 60) return 'الآن';
  const min = Math.floor(sec / 60);
  if (min < 60) return min === 1 ? 'منذ دقيقة' : min === 2 ? 'منذ دقيقتين' : `منذ ${min} دقائق`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return hr === 1 ? 'منذ ساعة' : hr === 2 ? 'منذ ساعتين' : `منذ ${hr} ساعات`;
  const days = Math.floor(hr / 24);
  if (days === 1) return 'أمس';
  if (days < 7) return days === 2 ? 'منذ يومين' : `منذ ${days} أيام`;
  return new Date(iso).toLocaleDateString('ar', { day: 'numeric', month: 'short', year: 'numeric' });
}

// تحويل 05XXXXXXXX إلى 9725XXXXXXXX، و 00 إلى +
function toWaNumber(raw) {
  const d = String(raw).replace(/\D/g, '');
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0')) return COUNTRY_CODE + d.slice(1);
  return d;
}

// الأرقام المسموحة: تبدأ بـ 970 أو 972 ثم 9 أرقام. الرقم المحلي (05...) يُحوَّل تلقائياً إلى 970
const ALLOWED_PHONE_RE = /^(970|972)\d{9}$/;
// يكتب المعلن رقمه المحلي، والكود يُؤخذ من القائمة. إن كتب الكود نفسه يُقبل إذا كان مطابقاً للقائمة فقط
function normalizePhone(code, raw) {
  let d = String(raw).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith(code)) d = d.slice(code.length);
  else if (d.startsWith('0')) d = d.slice(1);
  return code + d;
}

function fillSelect(el, items, allLabel = null) {
  const head = allLabel ? [`<option value="all">${allLabel}</option>`] : [];
  el.innerHTML = head.concat(items.map((i) => `<option value="${esc(i)}">${esc(i)}</option>`)).join('');
}

function openModal(id) {
  $('#' + id).hidden = false;
  document.body.classList.add('no-scroll');
}

function closeModal(id) {
  $('#' + id).hidden = true;
  if (id === 'quizModal' && quizPreviewReturn) {
    quizPreviewReturn = false;
    quizRun = null;
    setTimeout(() => openModal('adminModal'), 0);
  }
  if (id === 'quizModal' && quizRun && quizRun.timer) {
    clearInterval(quizRun.timer);
    quizRun.timer = null;
  }
  if (id === 'detailModal') {
    state.current = null;
    state.ownerCode = null;
  }
  if (id === 'formModal') state.editing = null;
  if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('no-scroll');
}

/* ---------- الكتب والملازم حسب المادة ---------- */
// لإضافة ملف: أضفه داخل files مع العنوان والرابط. لإضافة مادة جديدة: أضف كائناً جديداً للقائمة.
const BOOK_SUBJECTS = [
  {
    name: 'Dental Materials 1 (مواد أسنان 1)',
    files: [
      { title: 'الفصل 1: مقدمة ومنهج المادة', url: 'https://drive.google.com/file/d/144wKAuZQ5qGRBRCUhU6bL3e-DlVeQCtX/view' },
      { title: 'الفصل 2: خصائص المواد قبل الخلط وبعده (الجزء 1)', url: 'https://drive.google.com/file/d/11nyXCdmBd6e64_F9H4pcF1pbNc7qFTGh/view' },
      { title: 'الفصل 3: الخصائص الميكانيكية (الجزء 2)', url: 'https://drive.google.com/file/d/19GERyW19BnHzMCGEzYlJh5sTsOdFqKqI/view' },
      { title: 'الفصل 4: الجبس ومواد الموديلات', url: 'https://drive.google.com/file/d/1L270TXKX4qwCxTeiMVcIWmt0-VM3o0wA/view' },
      { title: 'الفصل 5: مواد القوالب (Investment)', url: 'https://drive.google.com/file/d/1QThrU1DOE3u8TPdFTjmLsizWhGU-CF3q/view' },
      { title: 'الفصل 6: مواد الطبعات (Impression)', url: 'https://drive.google.com/file/d/1ZAzpjfMUcX7H15O_uPk0fxblmPR_xYxs/view' },
      { title: 'الفصل 7: الشموع (Dental Waxes)', url: 'https://drive.google.com/file/d/19qMt5w65ADAcwcOFM2niCPvKYjjHKh83/view' },
      { title: 'الفصل 8: الشموع (شرائح)', url: 'https://drive.google.com/file/d/1NnLMNx9XDqPzDtHH9AaXUL1Vj60po69m/view' },
    ],
    summaries: [
      { title: 'ملخص الشابتر الأول (الفصل 1: مقدمة ومنهج المادة)', url: 'https://drive.google.com/file/d/1rMkz9MySTPdh7GRcT7GFCSebHnnWNRWN/view' },
      { title: 'ملخص الشابتر الثاني (الفصل 2: خصائص المواد قبل الخلط وبعده (الجزء 1))', url: 'https://drive.google.com/file/d/1EK967qQEhsSAc73KYaWFH6XkaD5QO6_3/view' },
      { title: 'ملخص الشابتر الثالث (الفصل 3: الخصائص الميكانيكية (الجزء 2))', url: 'https://drive.google.com/file/d/1En48RhMt9X3MM7WrZllmuBeVcqDsEbbN/view' },
      { title: 'ملخص الشابتر الرابع (الفصل 4: الجبس ومواد الموديلات)', url: 'https://drive.google.com/file/d/1WcDWUJo_EBdlmDyEXg_33A4rKZazkawL/view' },
      { title: 'ملخص الشابتر الخامس (الفصل 5: مواد القوالب (Investment))', url: 'https://drive.google.com/file/d/1YJClBNKpPpbBIGkN1Pqy8EWRhmrG2U-f/view' },
      { title: 'ملخص الشابتر السادس (الفصل 6: مواد الطبعات (Impression))', url: 'https://drive.google.com/file/d/195ZpVt2wRAaGQ45lPy30OBeE6wHc-nVQ/view' },
      { title: 'ملخص الشابتر السابع (الفصل 7: الشموع (Dental Waxes))', url: 'https://drive.google.com/file/d/1922xNshecQnIk7BID16qIgKkvurTVzyx/view' },
      { title: 'ملخص الشابتر الثامن (الفصل 8: الشموع (شرائح))', url: 'https://drive.google.com/file/d/1WaUZKfvh9C5NQASbqedq7LDT-jVNqqvb/view' },
    ],
  },
  {
    name: 'Oral Histology',
    files: [
      { title: 'Odontogenesis', url: 'https://drive.google.com/file/d/1Ksea5dQRNz9Fx4H1ebvrtNB1wDaiSOOq/view' },
      { title: 'Enamel', url: 'https://drive.google.com/file/d/1WxSQwIt7xq7vQBLAjD54BOFeh4Wn2SzP/view' },
      { title: 'Dentin', url: 'https://drive.google.com/file/d/1MoeqsljHCB-L-cOmoYtkRHK7QVpJDzs5/view' },
      { title: 'Cementum', url: 'https://drive.google.com/file/d/1BkvVSbGxR1K65aK68bh8213ACCeff_ka/view' },
      { title: 'Dental Pulp', url: 'https://drive.google.com/file/d/111epRpYrwJIOSp3dCZf9wwXyigIgyJb3/view' },
      { title: 'Periodontal Ligament (PDL)', url: 'https://drive.google.com/file/d/1HOGbnwjOIcbInGUlGZd8UHNfSsKB_OO_/view' },
    ],
    summaries: [
      { title: 'ملخص Odontogenesis', url: 'https://drive.google.com/file/d/1EVMka7ExUV4o0eWPhiGnL0DIfIoZWlJE/view' },
      { title: 'ملخص Enamel', url: 'https://drive.google.com/file/d/1zyjqp82uG_4vzSbECrVv5ry62nPoLsLj/view' },
      { title: 'ملخص Dentin', url: 'https://drive.google.com/file/d/1abxVxsThreYRAuJF-f008OC7htLvB9sF/view' },
      { title: 'ملخص Cementum', url: 'https://drive.google.com/file/d/1NzqfXzjYvpPd6ESvE9tJUF6RFouDx3Uw/view' },
      { title: 'ملخص Dental Pulp', url: 'https://drive.google.com/file/d/1PQ2ijc26x-c03FLokGVRF8ZPCRX6nBCs/view' },
      { title: 'ملخص Periodontal Ligament (PDL)', url: 'https://drive.google.com/file/d/1eS1S_7VAUQsM4aqqPzy5caIGduwwWrHU/view' },
    ],
  },
  {
    name: 'Head and Neck Anatomy',
    files: [
      { title: 'The Skull', url: 'https://drive.google.com/file/d/1Vf5KyuC6AyTho7MFQksrHhOhLK2sm8l_/view' },
      { title: 'Skull Base', url: 'https://drive.google.com/file/d/1hbFBVQeSQ20iBrYt-uxJ-UYMjmG-2zKv/view' },
      { title: 'The Mandible', url: 'https://drive.google.com/file/d/182QJ8PDdP-sGT-i2lrLAz3X1d8Uoz33n/view' },
      { title: 'The Scalp', url: 'https://drive.google.com/file/d/1cIZfcKuwh9cMUQ4pPKzxXfIlrN65AulM/view' },
      { title: 'The Face', url: 'https://drive.google.com/file/d/1NavoZL7Iv1FVz-EV0SfTuyXZMh-Vw0hV/view' },
      { title: 'The Parotid Gland', url: 'https://drive.google.com/file/d/1kwXQObzn6c0lGfxRe3OLcnga0GJDxtlJ/view' },
      { title: 'Temporal & Infratemporal Fossae', url: 'https://drive.google.com/file/d/1ykqU1wtQ-iuy5j27gS4w0GHKHjo__MIm/view' },
      { title: 'Oral Cavity', url: 'https://drive.google.com/file/d/122ZK0G65mrjyn3QxZBJ1g6w7oKE735O-/view' },
      { title: 'Palate', url: 'https://drive.google.com/file/d/1ze3JQBQbKmZGTEZfaMygOZ4guQvN5KRy/view' },
      { title: 'Pharynx', url: 'https://drive.google.com/file/d/1MlLcQNYvOC5k-iTuPZrTPhPIsh3sVssg/view' },
      { title: 'Infratemporal Fossae & TMJ', url: 'https://drive.google.com/file/d/135zhdR137rkBwNPn1bs-5i3EWTy8o2Ti/view' },
      { title: 'Main Arteries and Veins', url: 'https://drive.google.com/file/d/10M9EXkvXMDVOI-Cth4WylpG5yt7stUfD/view' },
      { title: 'Lymph Nodes', url: 'https://drive.google.com/file/d/1lYp96krte1Ov6lUIiBqGX3_F6aFBFoEi/view' },
      { title: 'Paranasal Sinuses', url: 'https://drive.google.com/file/d/1PRhsb2ljDfuwMHI4CXSGDwObrGzbaUHA/view' },
      { title: 'Sternomastoid & Triangles of the Neck', url: 'https://drive.google.com/file/d/1GQsLf_i4tLpjgaLej7dUFLeEcWONAiTs/view' },
    ],
    summaries: [
      { title: 'ملخص The Skull', url: 'https://drive.google.com/file/d/1y5oZ22b1tIq9ZbbOJAuHB1kPkNth81-x/view' },
      { title: 'ملخص Skull Base', url: 'https://drive.google.com/file/d/151jHHcJPOVxc0qMZJAoONhRGMMEfMAKE/view' },
      { title: 'ملخص The Mandible & Hyoid', url: 'https://drive.google.com/file/d/1YOKuphuPb2rRlHewvPU9THQow4S4UFE_/view' },
      { title: 'ملخص The Scalp', url: 'https://drive.google.com/file/d/1A-W1D_sT2p1F8-dDHj1yJ8UK3MVPg_Vq/view' },
      { title: 'ملخص The Parotid Gland', url: 'https://drive.google.com/file/d/1TvTybjkyL0QofJ0p1g-oHRZXfV3Z8zfl/view' },
      { title: 'ملخص Temporal & Infratemporal Fossae', url: 'https://drive.google.com/file/d/1QMUijNkzopDK-idIk0LKmsyR8L7rgHBE/view' },
      { title: 'ملخص TMJ', url: 'https://drive.google.com/file/d/1DaF1Ux0LXwownQjD082Myen-gp1KTFv3/view' },
      { title: 'ملخص Oral Cavity, Tongue, Palate & Pharynx', url: 'https://drive.google.com/file/d/1dr6ro5TyLqxyAqaSOXeIhVuMci2TfFiU/view' },
      { title: 'ملخص Main Arteries and Veins', url: 'https://drive.google.com/file/d/1EY5xHAX6-9n9kfqXNv6GgggXRlgFBRuh/view' },
      { title: 'ملخص Lymph Nodes', url: 'https://drive.google.com/file/d/13kLdsncCbqVq-1AZOUt8o5fpzoosabsj/view' },
      { title: 'ملخص Paranasal Sinuses', url: 'https://drive.google.com/file/d/1Oa6RFboXBC2h6f-NVL8QMhXoX7Rq9lHU/view' },
      { title: 'ملخص Sternomastoid & Triangles of the Neck', url: 'https://drive.google.com/file/d/1vMTItXc6ekMqmEu6he8EGKv0FQJGXyxi/view' },
    ],
  },
  {
    name: 'General Histology',
    files: [
      { title: 'الشابتر الأول', url: 'https://drive.google.com/file/d/1ZzJAQcMeQZJgICqkVraMBOiHEa23cW57/view' },
      { title: 'الشابتر الثاني', url: 'https://drive.google.com/file/d/1zIVW9W5Mzz81rRm-IqPaM8Yg-0Q9NPut/view' },
      { title: 'الشابتر الثالث', url: 'https://drive.google.com/file/d/1N-OAb5BUXVP8zgh6wVl-ryAdVlXLMfW4/view' },
      { title: 'الشابتر الرابع', url: 'https://drive.google.com/file/d/1eZLGzqsjFjZl96d5c_ngb-vh_bONYDhf/view' },
      { title: 'الشابتر الخامس', url: 'https://drive.google.com/file/d/1G_k5thfbJAIC4To9ui1EYsg97zVcGbrE/view' },
      { title: 'الشابتر السادس', url: 'https://drive.google.com/file/d/1EBXLHnXFB_eXdQoRszLgYjMt15417zoM/view' },
      { title: 'الشابتر السابع', url: 'https://drive.google.com/file/d/1Zyte3ioqSkyFLSkBFHGXrbCCo-tFTXVj/view' },
      { title: 'الشابتر الثامن', url: 'https://drive.google.com/file/d/1s1BEgReINR24WEH2tsXhchfjEX5NfQFm/view' },
      { title: 'الشابتر التاسع', url: 'https://drive.google.com/file/d/1acC1tw-L4xn2my_KQ4iKAiaa6d0L4dBV/view' },
      { title: 'الشابتر العاشر', url: 'https://drive.google.com/file/d/1k5dUAwhrifqfvq3_L66LI6JzypMQG92o/view' },
      { title: 'الشابتر الحادي عشر', url: 'https://drive.google.com/file/d/1ZnYe2ZLdm937CtR-ffxu0qd7RSVjqISr/view' },
      { title: 'الشابتر الثاني عشر', url: 'https://drive.google.com/file/d/1w2y3L_kmhUcbT6qolBb8PaW6a94YNFbM/view' },
      { title: 'الشابتر الثالث عشر', url: 'https://drive.google.com/file/d/1b8vnpyS5V3kHghLEk6ABbSkQ9prWTtpj/view' },
      { title: 'الشابتر الرابع عشر', url: 'https://drive.google.com/file/d/1uy9oz1KmUx23r6HCXWBXramI8_61Pd4X/view' },
    ],
    summaries: [
      { title: 'ملخص الشابتر الأول', url: 'https://drive.google.com/file/d/1BQtQ5gakA1H_IQE9svYLjdMH5n_FJ4zg/view' },
      { title: 'ملخص الشابتر الثاني والثالث', url: 'https://drive.google.com/file/d/1GCTStRYGt2zG-pQDmFI_YOf11Ymarddu/view' },
      { title: 'ملخص الشابتر الرابع والخامس', url: 'https://drive.google.com/file/d/1kJfUzzYiBl5QLL2XSBN0WeusNf6nPCW7/view' },
      { title: 'ملخص الشابتر السادس', url: 'https://drive.google.com/file/d/1V93L6yp8KN7yZru4W0UQscJamQcFOBdp/view' },
      { title: 'ملخص الشابتر السابع', url: 'https://drive.google.com/file/d/1oBlEOBe8PeMeR5nM34ee3D5dQrhcWqug/view' },
      { title: 'ملخص الشابتر الثامن والتاسع', url: 'https://drive.google.com/file/d/1MMJPt4O9AoYgZiB-BKzqP9Vxrk6i2vmN/view' },
      { title: 'ملخص الشابتر العاشر والحادي عشر', url: 'https://drive.google.com/file/d/1g0dU_WNtofNxLoy5PfyMpBsed76aA15M/view' },
      { title: 'ملخص الشابتر الثاني عشر', url: 'https://drive.google.com/file/d/1wALjFyOc5BlJsiV_WwjK4U9YWMxiam_Z/view' },
      { title: 'ملخص الشابتر الثالث عشر', url: 'https://drive.google.com/file/d/1nhxUP1M-F0fr_U1q_-kNCHtBSjRcYlJ1/view' },
      { title: 'ملخص الشابتر الرابع عشر', url: 'https://drive.google.com/file/d/1Qog_V7u3LdkUJ8pYZQku6mZHq_4b7vpC/view' },
    ],
  },
  {
    name: 'Physiology',
    files: [
      { title: 'الشابتر الأول', url: 'https://drive.google.com/file/d/12dhD1F_Wsi4movk2mPWG-8La8tFHzffZ/view' },
      { title: 'الشابتر الثاني', url: 'https://drive.google.com/file/d/1bNyJIZRPmSUPyZY4kVfFLWJAQP1XM3AA/view' },
      { title: 'الشابتر الثالث', url: 'https://drive.google.com/file/d/1oJgPqk4GaH5gJMzWMjkaV_uttK2a6nxV/view' },
      { title: 'الشابتر الرابع', url: 'https://drive.google.com/file/d/1C4HKHf9LKiGV7SRJjXL-8r-vRa_dWFb-/view' },
      { title: 'الشابتر الخامس', url: 'https://drive.google.com/file/d/11XmeZcP2SyUSi0Z-wxJR931E2cNfRUX5/view' },
      { title: 'الشابتر السادس', url: 'https://drive.google.com/file/d/1-QZahRQznZYlBY8JThixd_NTZ7wxMR7C/view' },
      { title: 'الشابتر السابع', url: 'https://drive.google.com/file/d/1PiYopPstQ7OsLR8LDbiAy8BzG1EXO0Qb/view' },
      { title: 'الشابتر الثامن', url: 'https://drive.google.com/file/d/1gW4a_CBmPhYoTGbkN24VnQtVvIS8TREB/view' },
    ],
    summaries: [
      { title: 'ملخص الشابتر الأول', url: 'https://drive.google.com/file/d/1Uo7TWEgj5JjZ06rlHMjFBzrmyCjeRcfS/view' },
      { title: 'ملخص الشابتر الثاني', url: 'https://drive.google.com/file/d/1eBEaVoZNsOkU1urzMhh8mqH4hUlaGDc1/view' },
      { title: 'ملخص الشابتر الثالث', url: 'https://drive.google.com/file/d/1ZbNeC2wZBaGWY7N22ZHA2WfAHjqwgek7/view' },
      { title: 'ملخص الشابتر الرابع', url: 'https://drive.google.com/file/d/1EI6blE2UBBBZ2yrEjZDGLo3vMt6QXXa0/view' },
      { title: 'ملخص الشابتر الخامس', url: 'https://drive.google.com/file/d/1ISxZJX6mEE6SovWOhSuslHMiMUzhIiq1/view' },
      { title: 'ملخص الشابتر السادس', url: 'https://drive.google.com/file/d/1-jIeSOHLkxHOH6gkhydnrsD0xiVQjZQM/view' },
      { title: 'ملخص الشابتر السابع', url: 'https://drive.google.com/file/d/12Agn2H16N50YKIV9HBKjbuC4VHtRd_zJ/view' },
      { title: 'ملخص الشابتر الثامن', url: 'https://drive.google.com/file/d/1Aj7hRXDhqedW8qTe9Yo1UXB5uwLp4Jp5/view' },
    ],
  },
  {
    name: 'Biochemistry',
    files: [
      { title: 'الشابتر الأول', url: 'https://drive.google.com/file/d/1FjAI_pBQwlbS7a7auYbMt3uSmh2GUv4b/view' },
      { title: 'الشابتر الثاني', url: 'https://drive.google.com/file/d/170vMc6guJ54fxZ5FFPfxmVolIlld_NG9/view' },
      { title: 'الشابتر الثالث', url: 'https://drive.google.com/file/d/1TMosIwnYxpA_J1W15ky0kXCYHgZ9IKV6/view' },
      { title: 'الشابتر الرابع', url: 'https://drive.google.com/file/d/1rb8v2IQjYeDnmomQqkS_P8uOtUgP1Aw7/view' },
      { title: 'الشابتر الخامس', url: 'https://drive.google.com/file/d/1qIxZX62E7WWIBX8QYJJ8b27VRFsecyNM/view' },
      { title: 'الشابتر السادس', url: 'https://drive.google.com/file/d/17syqsw7Nq5JFZDkSuoVT16VgP39jMTLJ/view' },
      { title: 'الشابتر السابع', url: 'https://drive.google.com/file/d/13_UR1vCF_7PWMQO1sE31rHzAVgDNcGuT/view' },
      { title: 'الشابتر الثامن', url: 'https://drive.google.com/file/d/1BYT6HLuET4Jy0tMaj671FaGH3-06IFiv/view' },
    ],
    summaries: [
      { title: 'ملخص الشابتر الأول', url: 'https://drive.google.com/file/d/1fb7t8AhK1544d4HMgpVTWnDgJSS06lsr/view' },
      { title: 'ملخص الشابتر الثاني', url: 'https://drive.google.com/file/d/1NytYfeYCkVbxBfJK9nIWh5zLb1kSqtaH/view' },
      { title: 'ملخص الشابتر الثالث', url: 'https://drive.google.com/file/d/17OPrwAdPCAWh8-qz15SoW2CDLHC2ZjQp/view' },
      { title: 'ملخص الشابتر الرابع', url: 'https://drive.google.com/file/d/1N7arZ8uNhzycZX_oD2gtGIpCji9ThJHw/view' },
    ],
  },
];
let booksView = null;    // null = قائمة المواد، ورقم = مادة مفتوحة
let booksSection = null; // null = اختيار (الشباتر / الملخصات)، أو 'chapters' / 'summaries'

function renderBooks() {
  const body = $('#booksBody');
  const back = $('#booksBack');
  if (booksView === null) {
    back.hidden = true;
    $('#booksTitle').textContent = 'الملفات';
    body.innerHTML = BOOK_SUBJECTS.map((s, i) =>
      `<button type="button" class="book-subject" data-subject="${i}">${esc(s.name)}<span>${s.files.length ? s.files.length + ' ملفات' : 'قريباً'}</span></button>`
    ).join('') + '<button type="button" class="btn-primary request-file-btn" id="openFileRequest">📨 طلب ملف</button>';
  } else if (booksSection === null) {
    // داخل المادة: خانتان، الشباتر والملخصات
    const s = BOOK_SUBJECTS[booksView];
    back.hidden = false;
    $('#booksTitle').textContent = s.name;
    body.innerHTML = [
      ['chapters', '📘 الشباتر', s.files.length],
      ['summaries', '📝 الملخصات', (s.summaries || []).length],
    ].map(([key, label, n]) =>
      `<button type="button" class="book-subject" data-section="${key}">${label}<span>${n ? n + ' ملفات' : 'قريباً'}</span></button>`
    ).join('');
  } else {
    // داخل خانة معينة: قائمة الملفات
    const s = BOOK_SUBJECTS[booksView];
    const files = booksSection === 'chapters' ? s.files : (s.summaries || []);
    back.hidden = false;
    $('#booksTitle').textContent = `${s.name} - ${booksSection === 'chapters' ? 'الشباتر' : 'الملخصات'}`;
    body.innerHTML = files.length
      ? files.map((f) => `<a class="book-file" href="${esc(f.url)}" target="_blank" rel="noopener">📄 ${esc(f.title)}</a>`).join('')
      : '<p class="book-empty">لا توجد ملفات بعد، قريباً.</p>';
  }
}

function initBooks() {
  $('#categoryChips').addEventListener('click', (e) => {
    if (!e.target.closest('[data-files]')) return;
    booksView = null;
    booksSection = null;
    renderBooks();
    openModal('booksModal');
  });
  $('#booksBody').addEventListener('click', (e) => {
    if (e.target.closest('#openFileRequest')) {
      openFileRequest();
      return;
    }
    const subj = e.target.closest('[data-subject]');
    if (subj) {
      booksView = Number(subj.dataset.subject);
      booksSection = null;
      renderBooks();
      return;
    }
    const sec = e.target.closest('[data-section]');
    if (sec) {
      booksSection = sec.dataset.section;
      renderBooks();
    }
  });
  $('#booksBack').addEventListener('click', () => {
    if (booksSection !== null) booksSection = null;
    else booksView = null;
    renderBooks();
  });
}

/* ---------- دليل التطبيق ---------- */
const GUIDE_STEPS = [
  'اضغط زر "أعلن" من الصفحة الرئيسية لبدء إعلانك الجديد.',
  'اختر فئة الأداة من القائمة المنسدلة.',
  'إن كانت من فئة شاركني، حدّد عدد الحصص المطلوبة.',
  'اختر نوع الإعلان من القائمة المنسدلة.',
  'احفظ كود التعديل، ووافق على القواعد، ثم اضغط نشر.',
  'لأي استفسار تواصل مع الإدارة من الزر في أعلى الصفحة.',
  'بدّل ألوان الموقع بين "طالب" و"طالبة" من الزر في الأعلى.',
  'اترك رأيك في خانة الآراء أسفل الصفحة، وسيصل إلى الإدارة.',
];
let guideIndex = 0;

function renderGuide() {
  const total = GUIDE_STEPS.length;
  $('#guideImg').src = `guide/${guideIndex + 1}.jpg`;
  $('#guideCaption').textContent = GUIDE_STEPS[guideIndex];
  $('#guideCount').textContent = `${guideIndex + 1} من ${total}`;
  $('#guidePrev').disabled = guideIndex === 0;
  $('#guideNext').textContent = guideIndex === total - 1 ? 'انتهيت' : 'التالي';
  $('#guideDots').innerHTML = GUIDE_STEPS.map((_, i) =>
    `<span class="guide-dot${i === guideIndex ? ' on' : ''}"></span>`).join('');
}

function openGuide() {
  guideIndex = 0;
  renderGuide();
  openModal('guideModal');
}

function initGuide() {
  $('#guideBtn').addEventListener('click', openGuide);
  $('#formGuideBtn').addEventListener('click', openGuide);
  $('#guidePrev').addEventListener('click', () => {
    if (guideIndex > 0) { guideIndex--; renderGuide(); }
  });
  $('#guideNext').addEventListener('click', () => {
    if (guideIndex < GUIDE_STEPS.length - 1) { guideIndex++; renderGuide(); }
    else closeModal('guideModal');
  });
}

/* ---------- عرض الإعلانات ---------- */
/* ---------- المفضلة (تُحفظ في المتصفح فقط) ---------- */
const FAV_KEY = 'dm_favs';

function getFavs() {
  try {
    const list = JSON.parse(localStorage.getItem(FAV_KEY));
    return Array.isArray(list) ? list : [];
  } catch (err) {
    return [];
  }
}

// يضيف الإعلان إلى المفضلة أو يحذفه، ويرجع true إن أصبح محفوظاً
function toggleFav(id) {
  const favs = getFavs();
  const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
  } catch (err) {
    toast('تعذّر حفظ المفضلة على هذا المتصفح', 3000, 'error');
  }
  return next.includes(id);
}

const LIKE_KEY = 'dm_likes';
const VOTER_KEY = 'dm_voter';

function getVoterId() {
  let v = null;
  try { v = localStorage.getItem(VOTER_KEY); } catch (err) { v = null; }
  if (!v) {
    v = (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    try { localStorage.setItem(VOTER_KEY, v); } catch (err) { /* بدون تخزين */ }
  }
  return v;
}

function getLikes() {
  try {
    const list = JSON.parse(localStorage.getItem(LIKE_KEY));
    return Array.isArray(list) ? list : [];
  } catch (err) {
    return [];
  }
}

function setLikeLocal(id, on) {
  const next = getLikes().filter((x) => x !== id);
  if (on) next.push(id);
  try { localStorage.setItem(LIKE_KEY, JSON.stringify(next)); } catch (err) { /* بدون تخزين */ }
}

async function toggleLike(id, btn) {
  btn.disabled = true;
  const { data, error } = await sb.rpc('toggle_like', { p_id: id, p_voter: getVoterId() });
  btn.disabled = false;
  if (error || !data) return toast('تعذّر تسجيل الإعجاب' + (error ? ': ' + error.message : ''), 4000, 'error');
  setLikeLocal(id, data.liked);
  btn.classList.toggle('on', data.liked);
  btn.setAttribute('aria-pressed', String(data.liked));
  btn.querySelector('span').textContent = data.likes;
  const it = state.items.find((x) => x.id === id);
  if (it) it.likes_count = data.likes;
}

function setFavLook(btn, on) {
  btn.textContent = on ? '♥' : '♡';
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', on ? 'إزالة من المفضلة' : 'حفظ في المفضلة');
}

function syncDetailFav() {
  if (state.current) setFavLook($('#favBtn'), getFavs().includes(state.current.id));
}

function renderChips() {
  // الترتيب: مواد أسنان، الملفات، الفيديوهات، التدريبات، ثم باقي الفئات (بدون زر "الكل")
  const chip = ([v, label]) => `<button class="chip" data-cat="${esc(v)}" aria-pressed="${state.category === v}">${esc(label)}</button>`;
  const others = CATEGORIES.filter((c) => c !== 'كتب وملازم' && c !== 'أدوات معمل').map((c) => [c, c]);
  const html = chip(['أدوات معمل', 'أدوات المعمل'])
    + chip(['files', '📁 الملفات'])
    + chip(['videos', '🎬 فيديوهات'])
    + '<button class="chip" data-quiz="1">📝 تدريبات</button>'
    + others.map(chip).join('')
    + chip(['fav', '♥ المفضلة']);
  $('#categoryChips').innerHTML = html;
}

function cardHTML(it) {
  const img = it.image_url
    ? `<img src="${esc(it.image_url)}" alt="${esc(it.title)}" loading="lazy" />`
    : '<div class="ph" aria-hidden="true">📘</div>';
  const sold = it.status === 'تم البيع' ? '<div class="sold">تم البيع</div>' : '';
  const reserved = it.status === 'محجوز' ? '<span class="status" data-status="محجوز">محجوز</span>' : '';
  return `
    <article class="card" data-id="${esc(it.id)}" tabindex="0">
      <div class="thumb">
        ${img}${sold}
        <button class="mini-share" data-share="${esc(it.id)}" aria-label="مشاركة الإعلان" title="مشاركة">🔗</button>
        <button class="mini-fav" data-fav="${esc(it.id)}" aria-pressed="${getFavs().includes(it.id)}" aria-label="${getFavs().includes(it.id) ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}" title="المفضلة">${getFavs().includes(it.id) ? '♥' : '♡'}</button>
      </div>
      <div class="body">
        <div class="badges">
          <span class="badge" data-type="${esc(it.listing_type)}">${esc(it.listing_type)}</span>
          ${it.academic_year ? `<span class="badge soft">${esc(it.academic_year)}</span>` : ''}
          ${it.pinned ? '<span class="badge pin">📌 مثبّت</span>' : ''}
          ${reserved}
          ${genderBadgeHTML(it)}
        </div>
        <h3 class="title">${esc(it.title)}</h3>
        <div class="price-row"><span class="price">${esc(priceText(it))}</span>${priceTypeBadge(it)}</div>
        ${groupBlockHTML(it, false)}
        <div class="meta-row">
          <button type="button" class="like-btn${getLikes().includes(it.id) ? ' on' : ''}" data-like="${esc(it.id)}" aria-pressed="${getLikes().includes(it.id)}" aria-label="إعجاب">👍 <span>${Number(it.likes_count) || 0}</span></button>
          <span class="cond">${esc(it.condition)}</span>
          <span class="views" aria-label="عدد المشاهدات">👁️ ${Number(it.views_count) || 0}</span>
          <time class="ago">${esc(timeAgo(it.created_at))}</time>
        </div>
      </div>
    </article>`;
}

// حالة صفحة الملفات: المادة المفتوحة (فهرسها) والقسم المختار فيها
const filesUI = { open: null, sec: null };

// صفحة الملفات: كل مادة زر بسهم، عند فتحها يظهر اختيار (شباتر / ملخصات)، وعند الاختيار تظهر ملفاته
function filesGroupsHTML() {
  const term = state.search.trim().toLowerCase();
  const keep = (f) => !term || f.title.toLowerCase().includes(term);
  let html = '';
  BOOK_SUBJECTS.forEach((s, i) => {
    const ch = (s.files || []).filter(keep);
    const su = (s.summaries || []).filter(keep);
    if (term) {
      // أثناء البحث: تظهر الملفات المطابقة مباشرة
      if (!ch.length && !su.length) return;
      html += `<h3 class="media-group-title">${esc(s.name)}</h3>`;
      html += [...ch, ...su].map((f) => mediaCardHTML({ title: f.title, url: f.url })).join('');
      return;
    }
    const isOpen = filesUI.open === i;
    html += `<button type="button" class="book-subject media-group-btn" data-fsubj="${i}" aria-expanded="${isOpen}">${esc(s.name)}<span>${isOpen ? '▴' : '▾'}</span></button>`;
    if (!isOpen) return;
    html += `<div class="media-secs">
      <button type="button" class="chip" data-fsec="chapters" aria-pressed="${filesUI.sec === 'chapters'}">الشباتر (${(s.files || []).length})</button>
      <button type="button" class="chip" data-fsec="summaries" aria-pressed="${filesUI.sec === 'summaries'}">الملخصات (${(s.summaries || []).length})</button>
    </div>`;
    if (filesUI.sec === 'chapters') html += ch.map((f) => mediaCardHTML({ title: f.title, url: f.url })).join('');
    if (filesUI.sec === 'summaries') html += su.map((f) => mediaCardHTML({ title: f.title, url: f.url })).join('');
  });
  return html;
}

// حالة صفحة الفيديوهات: الفيديو المفتوح (فهرسه)
const videoUI = { open: null };

// صفحة الفيديوهات: كل عنوان زر، عند الضغط عليه تظهر واجهة الفيديو ومنها يُفتح
function videosListHTML() {
  const term = state.search.trim().toLowerCase();
  let html = '';
  VIDEO_LINKS.forEach((v, i) => {
    if (term && !v.title.toLowerCase().includes(term)) return;
    const isOpen = videoUI.open === i;
    html += `<button type="button" class="book-subject media-group-btn" data-vopen="${i}" aria-expanded="${isOpen}">${esc(v.title)}<span>${isOpen ? '▴' : '▾'}</span></button>`;
    if (isOpen) html += `<div class="media-open">${mediaCardHTML({ title: v.title, url: v.url, badge: v.subject || '' })}</div>`;
  });
  return html;
}

function renderGrid() {
  const media = isMediaMode();
  const filters = document.querySelector('.filters');
  if (filters) filters.hidden = media;
  $('#grid').innerHTML = state.category === 'files'
    ? filesGroupsHTML()
    : state.category === 'videos'
      ? videosListHTML()
      : media
      ? state.items.map(mediaCardHTML).join('')
      : state.items.map(cardHTML).join('');
  $('#resultsInfo').textContent = media
    ? (state.category === 'videos'
      ? `شروحات الدكتور أمير الجاروشة · ${state.total} فيديو`
      : (state.total ? `${state.total} ملف` : ''))
    : (state.total ? `${state.total} إعلان` : '');
  $('#emptyState').hidden = state.items.length > 0 || state.loading;
  const more = $('#loadMore');
  more.hidden = state.items.length >= state.total;
  more.disabled = false;
}

function isMediaMode() {
  return state.category === 'files' || state.category === 'videos';
}

// يستخرج معرّف ملف درايف من الرابط
function driveId(url) {
  const m = /\/d\/([A-Za-z0-9_-]+)/.exec(url || '');
  return m ? m[1] : '';
}

// قائمة الملفات بشكل مسطح: كل ملف مع المادة وقسمه (شباتر أو ملخصات)
function allFileItems() {
  const out = [];
  BOOK_SUBJECTS.forEach((s) => {
    (s.files || []).forEach((f) => out.push({ title: f.title, url: f.url, badge: s.name + ' · الشباتر' }));
    (s.summaries || []).forEach((f) => out.push({ title: f.title, url: f.url, badge: s.name + ' · الملخصات' }));
  });
  return out;
}

function mediaItems() {
  const base = state.category === 'videos'
    ? VIDEO_LINKS.map((v) => ({ title: v.title, url: v.url, badge: v.subject || '' }))
    : allFileItems();
  const term = state.search.trim().toLowerCase();
  return term ? base.filter((x) => x.title.toLowerCase().includes(term)) : base;
}

function mediaCardHTML(it) {
  const id = driveId(it.url);
  const img = id
    ? `<img src="https://drive.google.com/thumbnail?id=${esc(id)}&sz=w640" alt="" loading="lazy" onerror="this.hidden=true;this.nextElementSibling.hidden=false" /><div class="ph" hidden aria-hidden="true">${state.category === 'videos' ? '🎬' : '📄'}</div>`
    : `<div class="ph" aria-hidden="true">${state.category === 'videos' ? '🎬' : '📄'}</div>`;
  return `
    <a class="media-card" href="${esc(it.url)}" target="_blank" rel="noopener">
      <div class="media-thumb">${img}</div>
      <div class="media-body">
        <h3 class="title">${esc(it.title)}</h3>
        ${it.badge ? `<span class="badge soft">${esc(it.badge)}</span>` : ''}
      </div>
    </a>`;
}

async function loadPage() {
  const reqId = ++state.reqId;
  if (isMediaMode()) {
    // الفيديوهات والملفات قائمة ثابتة من الكود، لا تحتاج قاعدة البيانات
    state.loading = false;
    $('#loader').hidden = true;
    state.items = mediaItems();
    state.total = state.items.length;
    renderGrid();
    return;
  }
  state.loading = true;
  $('#loader').hidden = false;
  $('#loadMore').disabled = true;

  let q = sb.from('listings').select(PUBLIC_COLUMNS, { count: 'exact' });
  if (state.category === 'fav') {
    // عرض المفضلة: نطلب الإعلانات المحفوظة فقط (وإن لم يوجد شيء نطلب معرفاً وهمياً فتعود قائمة فارغة)
    const favs = getFavs();
    q = q.in('id', favs.length ? favs : ['00000000-0000-0000-0000-000000000000']);
  } else if (state.category !== 'all') {
    q = q.eq('category', state.category);
  }
  if (state.type !== 'all') q = q.eq('listing_type', state.type);
  if (state.year !== 'all') q = q.in('academic_year', [state.year, 'الكل']);

  // إزالة الرموز التي تكسر صيغة or() في PostgREST
  const term = state.search.replace(/[,()*%._]/g, ' ').trim();
  if (term) q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%`);

  q = q.order('pinned', { ascending: false });
  if (state.sort === 'price_asc') q = q.order('price', { ascending: true });
  else if (state.sort === 'price_desc') q = q.order('price', { ascending: false });
  else if (state.sort === 'likes') q = q.order('likes_count', { ascending: false }).order('created_at', { ascending: false });
  else q = q.order('created_at', { ascending: false });

  const from = state.page * PAGE_SIZE;
  const { data, error, count } = await q.range(from, from + PAGE_SIZE - 1);

  if (reqId !== state.reqId) return; // نتيجة قديمة بعد تغيير الفلاتر

  state.loading = false;
  $('#loader').hidden = true;

  if (error) {
    toast('تعذّر تحميل الإعلانات: ' + error.message, 5000);
    renderGrid();
    return;
  }
  state.total = count ?? 0;
  state.items = state.items.concat(data);
  state.page += 1;
  renderGrid();
}

function reload() {
  state.page = 0;
  state.items = [];
  loadPage();
}

/* ---------- المشاركة ---------- */
function listingUrl(id) {
  return `${location.origin}${location.pathname}?id=${encodeURIComponent(id)}`;
}

function shareMessage(it) {
  return `🎓 ${it.title}\nالسعر: ${priceText(it)}\n${listingUrl(it.id)}`;
}

async function shareListing(it) {
  const url = listingUrl(it.id);
  if (navigator.share) {
    try {
      await navigator.share({ title: it.title, text: `${it.title} - ${priceText(it)}`, url });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // المستخدم ألغى المشاركة
    }
  }
  try {
    await navigator.clipboard.writeText(shareMessage(it));
    toast('تم نسخ رابط الإعلان ✅');
  } catch {
    window.prompt('انسخ الرابط:', url);
  }
}

/* ---------- تفاصيل الإعلان ---------- */
function statusBadgeHTML(status) {
  return `<span id="detailStatus" class="status" data-status="${esc(status)}">${esc(status)}</span>`;
}

function renderStatusButtons() {
  document.querySelectorAll('#statusSeg [data-status]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.status === state.current.status));
  });
}

function openDetail(it) {
  state.current = it;
  state.ownerCode = null;
  syncDetailFav();

  $('#detailBody').innerHTML = `
    ${galleryHTML(it)}
    <div class="badges">
      <span class="badge" data-type="${esc(it.listing_type)}">${esc(it.listing_type)}</span>
      <span class="badge soft">${esc(it.category)}</span>
      ${it.academic_year ? `<span class="badge soft">${esc(it.academic_year)}</span>` : ''}
      ${statusBadgeHTML(it.status)}
      ${genderBadgeHTML(it)}
    </div>
    <h3>${esc(it.title)}</h3>
    <div class="price-row big-row"><p class="price big">${esc(priceText(it))}</p>${priceTypeBadge(it)}</div>
    ${groupBlockHTML(it, true)}
    <dl class="facts">
      <div><dt>الحالة</dt><dd>${esc(it.condition)}</dd></div>
      <div><dt>التصنيف</dt><dd>${esc(it.category)}</dd></div>
      <div><dt>نُشر</dt><dd>${esc(timeAgo(it.created_at))}</dd></div>
      <div><dt>المشاهدات</dt><dd id="detailViews">${Number(it.views_count) || 0}</dd></div>
    </dl>
    ${it.description ? `<p class="desc">${esc(it.description).replace(/\n/g, '<br>')}</p>` : ''}
  `;

  const wa = $('#waBtn');
  const msg = `مرحباً، أنا مهتم بإعلانك "${it.title}" على سوق الطلاب`;
  wa.href = `https://wa.me/${toWaNumber(it.whatsapp_number)}?text=${encodeURIComponent(msg)}`;
  wa.hidden = it.status === 'تم البيع';

  $('#waShareBtn').href = `https://wa.me/?text=${encodeURIComponent(shareMessage(it))}`;

  $('#ownerCode').value = '';
  $('#ownerLogin').hidden = false;
  $('#ownerActions').hidden = true;
  $('#ownerPanel').open = false;

  $('#detailBody').insertAdjacentHTML(
    'beforeend',
    '<section class="similar"><h4>إعلانات مشابهة</h4><div id="similarBox" class="similar-grid"></div></section>'
  );
  initGallery();
  openModal('detailModal');
  $('#detailModal .sheet').scrollTop = 0;
  loadSimilar(it);
  countView(it);
}

// عداد المشاهدات: يُزاد مرة واحدة لكل إعلان في الجلسة الحالية
async function countView(it) {
  const key = 'viewed_' + it.id;
  try {
    if (sessionStorage.getItem(key) === '1') return;
    sessionStorage.setItem(key, '1');
  } catch (e) {}

  const { data, error } = await sb.rpc('increment_views', { p_id: it.id });
  if (error || typeof data !== 'number') return;

  it.views_count = data;
  const cardViews = document.querySelector(`.card[data-id="${CSS.escape(it.id)}"] .views`);
  if (cardViews) cardViews.textContent = `👁️ ${data}`;
  if (state.current?.id === it.id) $('#detailViews').textContent = data;
}

// فتح إعلان مباشرة من رابط يحتوي ?id=...
async function openFromUrl() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id) return;

  let it = state.items.find((x) => x.id === id);
  if (!it) {
    const { data, error } = await sb.from('listings').select(PUBLIC_COLUMNS).eq('id', id).maybeSingle();
    if (error || !data) return toast('الإعلان غير موجود أو تم حذفه');
    it = data;
  }
  openDetail(it);
}

/* ---------- إجراءات صاحب الإعلان ---------- */
async function verifyOwner() {
  const code = $('#ownerCode').value.trim();
  if (code.length < 4) return toast('أدخل كود الإعلان (4 أحرف على الأقل)');

  // استدعاء ببيانات فارغة: يتحقق من الكود فقط دون تغيير أي شيء
  const { data: ok, error } = await sb.rpc('update_listing', {
    p_id: state.current.id,
    p_code: code,
    p_data: {},
  });
  if (error) return toast('حدث خطأ: ' + error.message);
  if (!ok) return toast('الكود غير صحيح ❌');

  state.ownerCode = code;
  $('#ownerLogin').hidden = true;
  $('#ownerActions').hidden = false;
  renderStatusButtons();
  toast('تم التحقق ✅');
}

async function ownerUpdate(data) {
  const { data: ok, error } = await sb.rpc('update_listing', {
    p_id: state.current.id,
    p_code: state.ownerCode,
    p_data: data,
  });
  if (error || !ok) {
    toast(error ? 'تعذّر الحفظ: ' + error.message : 'الكود غير صحيح');
    return false;
  }
  return true;
}

async function setStatus(newStatus) {
  if (state.current.status === newStatus) return;
  if (!(await ownerUpdate({ status: newStatus }))) return;

  state.current.status = newStatus; // الكائن نفسه موجود في state.items
  const badge = $('#detailStatus');
  if (badge) {
    badge.textContent = newStatus;
    badge.dataset.status = newStatus;
  }
  $('#waBtn').hidden = newStatus === 'تم البيع';
  renderStatusButtons();
  renderGrid();
  toast(`تم تغيير الحالة إلى: ${newStatus}`);
}

async function deleteListing() {
  if (!confirm('هل أنت متأكد من حذف الإعلان نهائياً؟')) return;
  const id = state.current.id;
  const { data: ok, error } = await sb.rpc('delete_listing', {
    p_id: id,
    p_code: state.ownerCode,
  });
  if (error || !ok) return toast(error ? 'تعذّر الحذف: ' + error.message : 'الكود غير صحيح');

  state.items = state.items.filter((x) => x.id !== id);
  state.total = Math.max(0, state.total - 1);
  renderGrid();
  closeModal('detailModal');
  toast('تم حذف الإعلان');
}

/* ---------- شاركني: الحصص والفئة والحجز ---------- */
function isGroup(it) {
  return it.category === GROUP_CATEGORY;
}

function slotsLeft(it) {
  return Math.max(0, (it.total_slots || 0) - (it.reserved_slots || 0));
}

function genderBadgeHTML(it) {
  if (!isGroup(it)) return '';
  const gender = GENDERS[it.target_gender]
    ? `<span class="gender" data-g="${esc(it.target_gender)}">${GENDERS[it.target_gender]}</span>` : '';
  const section = SECTIONS.includes(it.section)
    ? `<span class="gender section-badge">الشعبة ${esc(it.section)}</span>` : '';
  return gender + section;
}

// شريط الحصص. الزر يظهر في التفاصيل فقط
function groupBlockHTML(it, withButton) {
  if (!isGroup(it) || !it.total_slots) return '';
  const total = it.total_slots;
  const reserved = it.reserved_slots || 0;
  const left = slotsLeft(it);
  const pct = Math.min(100, Math.round((reserved / total) * 100));
  const stateKey = left === 0 ? 'full' : left === 1 ? 'last' : 'open';
  const note = left === 0
    ? ' · مكتملة ✅'
    : left === 1 ? ' · <span class="last-slot">لحّق حالك، آخر حصة! 🔥</span>' : '';
  const button = withButton
    ? `<button type="button" id="reserveBtn" class="btn-reserve" ${left === 0 ? 'disabled' : ''}>تواصل مع المعلن للحجز</button>`
    : '';
  return `
    <div class="group-block" data-state="${stateKey}">
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${reserved}">
        <span class="progress-fill" style="width:${pct}%"></span>
      </div>
      <div class="progress-text">حُجز ${reserved} من ${total} حصص${note}</div>
      ${button}
    </div>`;
}

// الزر يفتح واتساب مع المعلن فقط، ولا يغيّر عدد الحصص.
// المعلن هو الذي يزيد المحجوز من نموذج التعديل بعد الاتفاق مع الطالب.
function contactForSlot(it) {
  if (!it || slotsLeft(it) === 0) return;
  const msg = `مرحباً، مهتم بحجز حصة في "${it.title}" على سوق الطلاب`;
  window.open(`https://wa.me/${toWaNumber(it.whatsapp_number)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
}

/* ---------- صور الإعلان والسعر ---------- */
// قائمة صور الإعلان: الصور المتعددة أولاً، ثم الصورة القديمة إن وُجدت
function galleryOf(it) {
  if (Array.isArray(it.images) && it.images.length) return it.images;
  return it.image_url ? [it.image_url] : [];
}

// وسم نوع السعر (يظهر للبيع فقط)
function priceTypeBadge(it) {
  if (it.listing_type !== 'بيع' || !it.price_type) return '';
  return `<span class="pt" data-pt="${esc(it.price_type)}">${esc(it.price_type)}</span>`;
}

// معرض الصور داخل تفاصيل الإعلان: سحب بالإصبع، وأسهم، ونقاط
function galleryHTML(it) {
  const imgs = galleryOf(it);
  if (!imgs.length) return '<div class="detail-img"><div class="ph" aria-hidden="true">📘</div></div>';
  const slides = imgs.map((src) => `<div class="gallery-slide"><img src="${esc(src)}" alt="${esc(it.title)}" /></div>`).join('');
  if (imgs.length === 1) return `<div class="gallery"><div class="gallery-track">${slides}</div></div>`;
  const dots = imgs.map((_, i) => `<button type="button" data-dot="${i}" aria-label="الصورة ${i + 1}"></button>`).join('');
  return `
    <div class="gallery" id="gallery">
      <div class="gallery-track" id="galleryTrack">${slides}</div>
      <button type="button" class="gallery-nav next" data-nav="1" aria-label="الصورة التالية">‹</button>
      <button type="button" class="gallery-nav prev" data-nav="-1" aria-label="الصورة السابقة">›</button>
      <div class="gallery-dots" id="galleryDots">${dots}</div>
    </div>`;
}

function initGallery() {
  const track = $('#galleryTrack');
  if (!track) return;
  const slides = track.querySelectorAll('.gallery-slide');
  const dots = document.querySelectorAll('#galleryDots button');
  // الفهرس الحالي: القيمة مطلقة لأن اتجاه التمرير في RTL يكون سالباً
  const current = () => Math.round(Math.abs(track.scrollLeft) / track.clientWidth);
  const go = (i) => {
    const n = Math.max(0, Math.min(slides.length - 1, i));
    slides[n].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });
  };
  const paint = () => {
    const c = current();
    dots.forEach((d, i) => d.setAttribute('aria-current', String(i === c)));
  };
  track.addEventListener('scroll', paint, { passive: true });
  paint();
  $('#gallery').addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) return go(current() + Number(nav.dataset.nav));
    const dot = e.target.closest('[data-dot]');
    if (dot) go(Number(dot.dataset.dot));
  });
}

// إعلانات مشابهة: نفس نوع الإعلان أو نفس السنة الدراسية، دون الإعلان المفتوح
async function loadSimilar(it) {
  const box = $('#similarBox');
  if (!box) return;
  const base = () =>
    sb.from('listings').select(PUBLIC_COLUMNS).neq('id', it.id).order('created_at', { ascending: false }).limit(3);
  const jobs = [base().eq('listing_type', it.listing_type)];
  if (it.academic_year) jobs.push(base().eq('academic_year', it.academic_year));

  const results = await Promise.all(jobs);
  if (state.current?.id !== it.id) return; // المستخدم فتح إعلاناً آخر في الأثناء

  const seen = new Set();
  const list = [];
  results.forEach(({ data }) =>
    (data || []).forEach((x) => {
      if (!seen.has(x.id)) {
        seen.add(x.id);
        list.push(x);
      }
    })
  );
  const top = list.slice(0, 3);
  if (!top.length) return (box.closest('.similar').hidden = true);
  state.similar = top;
  box.innerHTML = top.map(simCardHTML).join('');
}

function simCardHTML(it) {
  const img = it.image_url
    ? `<img src="${esc(it.image_url)}" alt="" loading="lazy" />`
    : '<div class="ph" aria-hidden="true">📘</div>';
  return `
    <button type="button" class="sim-card" data-sim="${esc(it.id)}">
      <div class="sim-img">${img}</div>
      <div class="sim-body">
        <div class="sim-title">${esc(it.title)}</div>
        <div class="sim-price">${esc(priceText(it))}</div>
      </div>
    </button>`;
}

// معاينة الصور في النموذج: الصور المحفوظة والجديدة معاً، مع زر حذف لكل صورة
function renderImagePreviews() {
  const parts = [
    ...state.keepImages.map((src, i) => ({ src, rm: `keep:${i}` })),
    ...state.newFiles.map((f, i) => ({ src: URL.createObjectURL(f), rm: `new:${i}` })),
  ];
  $('#imgPreviews').innerHTML = parts
    .map((p) => `<div class="img-thumb"><img src="${esc(p.src)}" alt="" /><button type="button" data-rm="${p.rm}" aria-label="حذف الصورة">×</button></div>`)
    .join('');
}

/* ---------- نموذج النشر / التعديل ---------- */
function togglePriceField() {
  const group = formField('category').value === GROUP_CATEGORY;
  const sell = formField('listing_type').value === 'بيع';
  $('#priceField').hidden = !sell;
  $('#priceTypeField').hidden = !sell || group; // شاركني: لا يوجد "ثابت/تفاوض"
  $('#slotPriceField').hidden = !(sell && group);
  $('#groupField').hidden = !group;
  $('#reservedField').hidden = !state.editing;
  updateSlotPrice();
}

// سعر الحصة = السعر الكلي ÷ عدد الحصص (يُحسب تلقائياً)
function updateSlotPrice() {
  const price = Number(formField('price').value);
  const n = Number(formField('total_slots').value);
  formField('slot_price').value = price && Number.isInteger(n) && n >= 2
    ? String(Math.round((price / n) * 100) / 100)
    : '';
}

function openForm(item = null) {
  state.editing = item;
  $('#listingForm').reset();
  $('#formError').hidden = true;
  $('#formTitle').textContent = item ? 'تعديل الإعلان' : 'إعلان جديد';
  $('#submitBtn').textContent = item ? 'حفظ التعديلات' : 'نشر الإعلان';
  $('#codeField').hidden = !!item;
  $('#agreeField').hidden = !!item;

  state.newFiles = [];
  state.keepImages = [];
  if (item) {
    ['title', 'description', 'category', 'listing_type', 'condition', 'academic_year', 'price']
      .forEach((k) => (formField(k).value = item[k] ?? ''));
    formField('price_type').value = item.price_type || 'السعر ثابت';
    if (item.target_gender) formField('target_gender').value = item.target_gender;
    formField('section').value = item.section || '';
    formField('total_slots').value = item.total_slots ?? '';
    formField('reserved_slots').value = item.reserved_slots ?? 0;
    // تعبئة كود الدولة والرقم المحلي من الرقم المحفوظ (يدعم الأرقام القديمة التي تبدأ بـ 0)
    const raw = String(item.whatsapp_number || '');
    const pc = raw.startsWith('972') ? '972' : '970';
    formField('country_code').value = pc;
    formField('whatsapp_number').value = raw.startsWith(pc) ? raw.slice(pc.length) : raw.replace(/^0/, '');
    state.keepImages = galleryOf(item);
  }
  $('#imgInput').value = '';
  renderImagePreviews();
  togglePriceField();
  openModal('formModal');
}

function showFormError(msg) {
  const el = $('#formError');
  el.textContent = msg;
  el.hidden = false;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function validateForm() {
  const title = formField('title').value.trim();
  const type = formField('listing_type').value;
  const price = formField('price').value;
  const phone = normalizePhone(formField('country_code').value, formField('whatsapp_number').value);
  const code = formField('delete_code').value.trim();
  if (!state.editing && !formField('agree_rules').checked) return 'يجب الموافقة على قواعد السوق قبل النشر';
  if (title.length < 3) return 'العنوان يجب أن يكون 3 أحرف على الأقل';
  if (type === 'بيع' && (price === '' || Number(price) < 0)) return 'أدخل سعراً صحيحاً للبيع';
  if (formField('category').value === GROUP_CATEGORY) {
    if (!formField('target_gender').value) return 'اختر لمن هذه المشاركة (طلاب أو طالبات)';
    if (!SECTIONS.includes(formField('section').value)) return 'اختر الشعبة (A أو B أو C أو D أو E أو F)';
    const n = Number(formField('total_slots').value);
    if (!Number.isInteger(n) || n < 2 || n > 50) return 'عدد الحصص يجب أن يكون بين 2 و 50';
    if (state.editing && Number(formField('reserved_slots').value || 0) > n) return 'الحصص المحجوزة لا يمكن أن تتجاوز العدد الكلي';
  }
  if (!ALLOWED_PHONE_RE.test(phone)) return 'رقم الواتساب غير صحيح: اختر كود الدولة الصحيح، واكتب الرقم المحلي (مثال: 0599123456)';
  if (!state.editing && code.length < 4) return 'كود الحذف يجب أن يكون 4 أحرف على الأقل';
  if (state.newFiles.some((f) => f.size > MAX_IMAGE_MB * 1024 * 1024)) return `حجم كل صورة يجب ألا يتجاوز ${MAX_IMAGE_MB} ميغابايت`;
  return null;
}

async function uploadImage(file) {
  if (!file.type.startsWith('image/')) throw new Error('الملف المختار ليس صورة');
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${crypto.randomUUID()}.${ext}`;

  const { error } = await sb.storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    cacheControl: '3600',
  });
  if (error) throw new Error('تعذّر رفع الصورة: ' + error.message);

  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

async function onSubmit(e) {
  e.preventDefault();
  const error = validateForm();
  if (error) return showFormError(error);

  const btn = $('#submitBtn');
  const target = state.editing; // null عند الإنشاء
  btn.disabled = true;
  btn.textContent = 'جاري الحفظ…';

  try {
    const type = formField('listing_type').value;

    // نرفع الصور الجديدة ثم نضمّها إلى الصور التي احتفظ بها المعلن
    const uploaded = [];
    for (const f of state.newFiles) uploaded.push(await uploadImage(f));
    const images = [...state.keepImages, ...uploaded];
    const isGroupForm = formField('category').value === GROUP_CATEGORY;

    const payload = {
      title: formField('title').value.trim(),
      description: formField('description').value.trim() || null,
      category: formField('category').value,
      listing_type: type,
      condition: formField('condition').value,
      price: type === 'بيع' ? Number(formField('price').value || 0) : 0,
      price_type: type === 'بيع' && !isGroupForm ? formField('price_type').value : null,
      academic_year: formField('academic_year').value,
      whatsapp_number: normalizePhone(formField('country_code').value, formField('whatsapp_number').value),
      images,
      image_url: images[0] || null, // الصورة الأولى تبقى صورة البطاقة
      // حقول شاركني (تُرسل فقط للتصنيف الجماعي)
      target_gender: isGroupForm ? formField('target_gender').value : null,
      section: isGroupForm ? formField('section').value : null,
      total_slots: isGroupForm ? Number(formField('total_slots').value) : null,
    };

    if (target) {
      const { data: ok, error: rpcErr } = await sb.rpc('update_listing', {
        p_id: target.id,
        p_code: state.ownerCode,
        p_data: { ...payload, reserved_slots: isGroupForm ? Number(formField('reserved_slots').value || 0) : 0 },
      });
      if (rpcErr || !ok) throw new Error(rpcErr?.message || 'تعذّر التعديل، تحقق من الكود');

      Object.assign(target, payload);
      renderGrid();
      closeModal('detailModal');
      toast('تم حفظ التعديلات ✅');
    } else {
      const { error: insErr } = await sb
        .from('listings')
        .insert({ ...payload, delete_code: formField('delete_code').value.trim() });
      if (insErr) throw insErr;

      toast('تم استلام إعلانك ✅ وسيظهر بعد مراجعته');
      reload();
    }
    closeModal('formModal');
  } catch (err) {
    showFormError(err.message || 'حدث خطأ غير متوقع، حاول مجدداً');
  } finally {
    btn.disabled = false;
  }
}

/* ---------- الإبلاغ عن إعلان ---------- */
async function reportListing() {
  const it = state.current;
  if (!it) return;
  const reason = window.prompt('ما سبب البلاغ؟ (5 أحرف على الأقل)', '');
  if (reason === null) return;
  const clean = reason.trim();
  if (clean.length < 5) return toast('الرجاء كتابة سبب واضح للبلاغ');

  const { error } = await sb.from('reports').insert({ listing_id: it.id, reason: clean.slice(0, 300) });
  if (error) return toast('تعذّر إرسال البلاغ: ' + error.message);
  toast('شكراً، تم استلام البلاغ وسيُراجع 🙏');
}

/* ---------- لوحة الإدارة (تظهر فقط عند فتح الرابط بـ ?admin=1) ---------- */
let adminKey = null; // كلمة المرور تبقى في الذاكرة فقط، ولا تُحفظ في المتصفح

function initAdmin() {
  if (new URLSearchParams(location.search).get('admin') !== '1') return;
  $('#adminBtn').hidden = false;
  $('#adminBtn').addEventListener('click', openAdmin);
  $('#adminPendingOnly').addEventListener('change', loadAdminList);
  $('#adminList').addEventListener('click', adminAction);
  $('#adminLoginForm').addEventListener('submit', onAdminLogin);
  $('#quizForm').addEventListener('submit', onQuizSave);
  $('#quizCancelEdit').addEventListener('click', resetQuizForm);
  $('#quizAdminList').addEventListener('click', onQuizAdminClick);
  $('#quizAttemptsBox').addEventListener('click', onAttemptAdminClick);
  window.addEventListener('online', retryPendingQuizzes);
  setTimeout(retryPendingQuizzes, 2000);
}

async function openAdmin() {
  if (!adminKey) {
    openModal('adminLoginModal');
    $('#adminLoginForm').elements.adminPassword.focus();
    return;
  }
  openModal('adminModal');
  await loadAdminList();
}

// تسجيل الدخول عبر نموذج حقيقي، فيعرض المتصفح "حفظ كلمة المرور" ويعبئها تلقائياً لاحقاً
async function onAdminLogin(e) {
  e.preventDefault();
  const form = e.target;
  const pw = form.elements.adminPassword.value;
  if (!pw) return;
  adminKey = pw;
  form.elements.adminPassword.value = '';
  $('#adminLoginModal').hidden = true;
  openModal('adminModal');
  await loadAdminList();
}

function adminRowHTML(it) {
  const badge = it.approved
    ? '<span class="status" data-status="متاح">معتمد</span>'
    : '<span class="status" data-status="محجوز">بانتظار الموافقة</span>';
  const reports = it.reports_count > 0 ? `<span class="report-count">🚩 ${it.reports_count} بلاغ</span>` : '';
  const toggle = it.approved
    ? '<button type="button" data-act="hide">إخفاء</button>'
    : '<button type="button" class="ok" data-act="approve">موافقة</button>';
  const pinBtn = it.pinned
    ? '<button type="button" data-act="unpin">📌 إلغاء التثبيت</button>'
    : '<button type="button" data-act="pin">📌 تثبيت</button>';
  return `
    <div class="admin-row" data-id="${esc(it.id)}">
      <div class="admin-info">
        <strong>${esc(it.title)}</strong>
        <small>${esc(it.listing_type)} · ${esc(priceText(it))} · ${esc(it.whatsapp_number)}</small>
        <div class="badges">${badge} ${reports}</div>
      </div>
      <div class="admin-actions">
        ${toggle}
        ${pinBtn}
        <button type="button" class="danger" data-act="delete">حذف</button>
      </div>
    </div>`;
}

/* ---------- شريط الإعلانات ---------- */
const NOTICE_KEY = 'dm_notice_dismissed';

async function loadNotice() {
  const bar = $('#noticeBar');
  const { data, error } = await sb.rpc('get_notice');
  if (error || !data) { bar.hidden = true; return; }
  let dismissed = null;
  try { dismissed = localStorage.getItem(NOTICE_KEY); } catch (err) { dismissed = null; }
  if (dismissed === data) { bar.hidden = true; return; }
  $('#noticeText').textContent = data;
  bar.dataset.message = data;
  bar.hidden = false;
}

function initNotice() {
  $('#noticeClose').addEventListener('click', () => {
    try { localStorage.setItem(NOTICE_KEY, $('#noticeBar').dataset.message || ''); } catch (err) { /* بدون تخزين */ }
    $('#noticeBar').hidden = true;
  });

  $('#noticeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = e.target.elements.message.value.trim();
    const btn = $('#noticeSave');
    btn.disabled = true;
    const { error } = await sb.rpc('admin_set_notice', { p_key: adminKey, p_message: message });
    btn.disabled = false;
    if (error) return toast('تعذّر الحفظ: ' + error.message, 4000, 'error');
    toast(message ? 'تم حفظ الشريط 📢' : 'تم إخفاء الشريط');
    loadNotice();
  });
}

async function loadNoticeAdmin() {
  if (!adminKey) return;
  const { data } = await sb.rpc('get_notice');
  $('#noticeForm').elements.message.value = data || '';
}

async function loadAdminList() {
  const list = $('#adminList');
  list.innerHTML = '<p class="muted center">جاري التحميل…</p>';
  const { data, error } = await sb.rpc('admin_list_listings', {
    p_key: adminKey,
    p_only_pending: $('#adminPendingOnly').checked,
  });
  if (error) {
    adminKey = null;
    list.innerHTML = '';
    return toast(error.message.includes('كلمة المرور') ? 'كلمة المرور غير صحيحة' : 'تعذّر التحميل: ' + error.message);
  }
  if (data.length) {
    const ids = data.map((d) => d.id);
    const { data: pins } = await sb.from('listings').select('id,pinned').in('id', ids);
    const pinned = new Set((pins || []).filter((x) => x.pinned).map((x) => x.id));
    data.forEach((d) => { d.pinned = pinned.has(d.id); });
  }
  list.innerHTML = data.length
    ? data.map(adminRowHTML).join('')
    : '<p class="muted center">لا توجد إعلانات.</p>';
  loadFeedbackList();
  loadFileRequestAdmin();
  loadNoticeAdmin();
  loadQuizAdmin();
}

async function adminAction(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = btn.closest('.admin-row').dataset.id;
  const act = btn.dataset.act;

  if (act === 'pin' || act === 'unpin') {
    const { data: nowPinned, error: pinErr } = await sb.rpc('admin_toggle_pin', { p_key: adminKey, p_id: id });
    if (pinErr) return toast('تعذّر التثبيت: ' + pinErr.message);
    toast(nowPinned ? 'تم تثبيت الإعلان 📌' : 'تم إلغاء التثبيت');
    await loadAdminList();
    reload();
    return;
  }

  let result;
  if (act === 'delete') {
    if (!confirm('حذف الإعلان نهائياً؟')) return;
    result = await sb.rpc('admin_delete_listing', { p_key: adminKey, p_id: id });
  } else {
    result = await sb.rpc('admin_set_approved', {
      p_key: adminKey,
      p_id: id,
      p_approved: act === 'approve',
    });
  }

  const { data, error } = result;
  if (error || !data) return toast('تعذّر التنفيذ' + (error ? ': ' + error.message : ''));

  toast('تم التنفيذ ✅');
  await loadAdminList();
  reload(); // تحديث الصفحة العامة
}

/* ---------- طلب ملف ---------- */
function openFileRequest() {
  const select = document.querySelector('#fileRequestForm select[name="subject"]');
  const options = BOOK_SUBJECTS.map((s) => `<option value="${esc(s.name)}">${esc(s.name)}</option>`).join('');
  select.innerHTML = '<option value="">اختر المادة</option>' + options + '<option value="مادة أخرى">مادة أخرى</option>';
  $('#fileRequestForm').reset();
  openModal('fileRequestModal');
}

function initFileRequest() {
  const form = $('#fileRequestForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const subject = form.elements.subject.value.trim();
    const item = form.elements.item.value.trim();
    const note = form.elements.note.value.trim();
    const name = form.elements.name.value.trim();
    if (!subject) return toast('اختر المادة');
    if (item.length < 3) return toast('اكتب اسم الملف (3 أحرف على الأقل)');

    const btn = $('#fileRequestSubmit');
    btn.disabled = true;
    const { error } = await sb.rpc('submit_file_request', { p_subject: subject, p_item: item, p_note: note, p_name: name });
    btn.disabled = false;
    if (error) return toast('تعذّر إرسال الطلب: ' + error.message, 4000, 'error');

    closeModal('fileRequestModal');
    toast('تم إرسال طلبك ✅');
  });
}

async function loadFileRequestAdmin() {
  const list = $('#fileRequestAdminList');
  if (!adminKey) { list.innerHTML = ''; return; }
  list.innerHTML = '<p class="muted center">جاري التحميل…</p>';
  const { data, error } = await sb.rpc('admin_list_file_requests', { p_key: adminKey });
  if (error) {
    list.innerHTML = '';
    return toast('تعذّر تحميل الطلبات: ' + error.message);
  }
  list.innerHTML = data.length
    ? data.map(fileRequestRowHTML).join('')
    : '<p class="muted center">لا توجد طلبات بعد.</p>';
}

function fileRequestRowHTML(r) {
  const date = new Date(r.created_at).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' });
  return `
    <div class="admin-row request-row" data-id="${esc(r.id)}">
      <div class="admin-info">
        <strong>${esc(r.item)}</strong>
        <small>${esc(r.subject)} · ${esc(date)}${r.name ? ' · ' + esc(r.name) : ''}</small>
        ${r.note ? `<p class="feedback-text">${esc(r.note)}</p>` : ''}
      </div>
      <div class="admin-actions">
        <button type="button" class="danger" data-act="delete-request">حذف</button>
      </div>
    </div>`;
}

async function adminRequestAction(e) {
  const btn = e.target.closest('[data-act="delete-request"]');
  if (!btn) return;
  if (!confirm('حذف هذا الطلب؟')) return;
  const id = btn.closest('.request-row').dataset.id;
  const { data, error } = await sb.rpc('admin_delete_file_request', { p_key: adminKey, p_id: id });
  if (error || !data) return toast('تعذّر الحذف' + (error ? ': ' + error.message : ''));
  toast('تم الحذف 🗑️');
  loadFileRequestAdmin();
}

/* ---------- آراء الطلاب ---------- */
const FEEDBACK_MAX = 500;

function initFeedback() {
  const form = $('#feedbackForm');
  const msg = form.elements.message;
  const count = $('#feedbackCount');

  msg.addEventListener('input', () => { count.textContent = msg.value.length; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.elements.name.value.trim();
    const message = msg.value.trim();
    if (name.length < 2) return toast('الاسم مطلوب (حرفان على الأقل)');
    if (message.length < 3) return toast('اكتب رأيك (3 أحرف على الأقل)');
    if (message.length > FEEDBACK_MAX) return toast(`الرأي أطول من ${FEEDBACK_MAX} حرف`);

    const btn = $('#feedbackSubmit');
    btn.disabled = true;
    const { error } = await sb.from('feedback').insert({ name, message });
    btn.disabled = false;
    if (error) return toast('تعذّر إرسال الرأي، حاول مرة أخرى');

    form.reset();
    count.textContent = '0';
    toast('شكراً لرأيك ✅');
  });

  $('#feedbackAdminList').addEventListener('click', adminFeedbackAction);
}

function feedbackRowHTML(f) {
  const date = new Date(f.created_at).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' });
  return `
    <div class="admin-row feedback-row" data-id="${esc(f.id)}">
      <div class="admin-info">
        <strong>${esc(f.name)}</strong>
        <small>${esc(date)}</small>
        <p class="feedback-text">${esc(f.message)}</p>
      </div>
      <div class="admin-actions">
        <button type="button" class="danger" data-act="delete-feedback">حذف</button>
      </div>
    </div>`;
}

async function loadFeedbackList() {
  const list = $('#feedbackAdminList');
  if (!adminKey) { list.innerHTML = ''; return; }
  list.innerHTML = '<p class="muted center">جاري التحميل…</p>';
  const { data, error } = await sb.rpc('admin_list_feedback', { p_key: adminKey });
  if (error) {
    list.innerHTML = '';
    return toast('تعذّر تحميل الآراء: ' + error.message);
  }
  list.innerHTML = data.length
    ? data.map(feedbackRowHTML).join('')
    : '<p class="muted center">لا توجد آراء بعد.</p>';
}

async function adminFeedbackAction(e) {
  const btn = e.target.closest('[data-act="delete-feedback"]');
  if (!btn) return;
  if (!confirm('حذف هذا الرأي نهائياً؟')) return;
  const id = btn.closest('.feedback-row').dataset.id;
  const { data, error } = await sb.rpc('admin_delete_feedback', { p_key: adminKey, p_id: id });
  if (error || !data) return toast('تعذّر الحذف' + (error ? ': ' + error.message : ''));
  toast('تم الحذف 🗑️');
  loadFeedbackList();
}

/* ---------- الوضع الداكن / شريط الإعلان / تواصل الإدارة ---------- */
function applyTheme(dark) {
  if (dark) document.documentElement.setAttribute('data-theme', 'dark');
  else document.documentElement.removeAttribute('data-theme');
  $('#themeBtn').textContent = dark ? '☀️' : '🌙';
  updateThemeColor();
}

// لون شريط الحالة في الجوال يتبع الثيم الحالي
function updateThemeColor() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const girls = document.documentElement.getAttribute('data-palette') === 'girls';
  const color = dark ? '#0b1320' : girls ? '#5e3a6e' : '#173f5f';
  document.querySelector('meta[name="theme-color"]').content = color;
}

// ثيم الألوان: شبابي (كحلي/تيل) أو بناتي (بنفسجي/وردي)
function applyPalette(girls) {
  if (girls) document.documentElement.setAttribute('data-palette', 'girls');
  else document.documentElement.removeAttribute('data-palette');
  $('#paletteBtn').textContent = girls ? '👧 طالبة' : '👦 طالب';
  updateThemeColor();
}

function initPalette() {
  applyPalette(document.documentElement.getAttribute('data-palette') === 'girls');
  $('#paletteBtn').addEventListener('click', () => {
    const girls = document.documentElement.getAttribute('data-palette') !== 'girls';
    applyPalette(girls);
    try { localStorage.setItem('palette', girls ? 'girls' : 'boys'); } catch (e) {}
  });
}

function initTheme() {
  applyTheme(document.documentElement.getAttribute('data-theme') === 'dark');
  $('#themeBtn').addEventListener('click', () => {
    const dark = document.documentElement.getAttribute('data-theme') !== 'dark';
    applyTheme(dark);
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (e) {}
  });
}

function initContactAdmin() {
  const a = $('#contactAdminBtn');
  a.href = `https://wa.me/${ADMIN_WHATSAPP}?text=${encodeURIComponent(ADMIN_MESSAGE)}`;
}

// روابط الفوتر: واتساب يستخدم رقم الإدارة نفسه، وإنستغرام وفيسبوك من الثوابت أعلاه
function initFooter() {
  $('#footerWa').href = `https://wa.me/${ADMIN_WHATSAPP}`;
  $('#footerIg').href = INSTAGRAM_URL;
  $('#footerFb').href = FACEBOOK_URL;
}

/* ---------- تثبيت التطبيق: بطاقة لطيفة + تلميح iOS ---------- */
const INSTALL_KEY = 'dentmarket_pwa_prompt_dismissed'; // يُحفظ عند الإغلاق أو التثبيت، فلا تظهر البطاقة مجدداً

function initInstall() {
  const card = $('#installCard');
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isMobile = window.matchMedia('(max-width: 640px)').matches || /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  let deferred = null;

  const done = () => {
    try { return localStorage.getItem(INSTALL_KEY) === '1'; } catch (e) { return false; }
  };
  const markDone = () => {
    try { localStorage.setItem(INSTALL_KEY, '1'); } catch (e) {}
  };
  // تظهر البطاقة على الجوال فقط، وخارج وضع التطبيق المثبّت، ومرة واحدة فقط
  const showCard = () => {
    if (isMobile && !isStandalone && !done()) card.hidden = false;
  };
  const hideCard = () => (card.hidden = true);
  const dismissCard = () => {
    hideCard();
    markDone();
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    $('#installBtn').hidden = false;
    $('#installNow').hidden = false;
    $('#installText').textContent = 'ثبّت تطبيق DentMarket على شاشتك الرئيسية لتصفح أسرع!';
    showCard();
  });

  // iOS لا يدعم حدث التثبيت، فنعرض التعليمات يدوياً
  if (isIOS && !isStandalone) {
    $('#installNow').hidden = true;
    $('#installText').textContent = 'لتثبيت التطبيق: اضغط زر المشاركة ⬆️ ثم اختر «إضافة إلى الشاشة الرئيسية»';
    showCard();
  }

  const doInstall = async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    $('#installBtn').hidden = true;
    hideCard();
    markDone();
  };
  $('#installBtn').addEventListener('click', doInstall);
  $('#installNow').addEventListener('click', doInstall);
  $('#installClose').addEventListener('click', dismissCard);
  window.addEventListener('appinstalled', () => {
    $('#installBtn').hidden = true;
    hideCard();
    markDone();
  });
}

/* ---------- التهيئة ---------- */
/* ---------- إشعار الصلاة على النبي ﷺ (بعد 60 ثانية، مرة واحدة في الجلسة) ---------- */
let salatMuted = false;
let salatAudio = null;

// نغمة قصيرة وهادئة. كل خطوة داخل try/catch حتى لا يتعطل الإشعار لو منع المتصفح الصوت
function playSalatTone() {
  if (salatMuted) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    salatAudio = salatAudio || new Ctx();
    if (salatAudio.state === 'suspended') salatAudio.resume().catch(() => {});
    const t = salatAudio.currentTime;
    const osc = salatAudio.createOscillator();
    const gain = salatAudio.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.setValueAtTime(660, t + 0.18);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.12, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    osc.connect(gain).connect(salatAudio.destination);
    osc.start(t);
    osc.stop(t + 0.65);
  } catch (err) {
    // تجاهل: الإشعار يبقى ظاهراً حتى بدون صوت
  }
}

function showSalatToast() {
  try {
    if (sessionStorage.getItem('salat_shown')) return;
    sessionStorage.setItem('salat_shown', '1');
  } catch (err) {
    // إن تعذّر التخزين نكمل بدون منع التكرار
  }
  $('#salatToast').hidden = false;
  playSalatTone();
  setTimeout(() => { $('#salatToast').hidden = true; }, 3000); // يختفي تلقائياً بعد 3 ثواني
}

function initSalat() {
  $('#salatMute').addEventListener('click', () => {
    salatMuted = !salatMuted;
    const btn = $('#salatMute');
    btn.textContent = salatMuted ? '🔕' : '🔔';
    btn.setAttribute('aria-label', salatMuted ? 'تفعيل الصوت' : 'كتم الصوت');
  });
  $('#salatClose').addEventListener('click', () => { $('#salatToast').hidden = true; });
  setTimeout(showSalatToast, 60000);
}

function init() {
  initTheme();
  initPalette();
  initFeedback();
  initFileRequest();
  initNotice();
  $('#fileRequestAdminList').addEventListener('click', adminRequestAction);
  initContactAdmin();
  initFooter();
  // نافذة الترحيب عند كل تحميل للصفحة
  openModal('welcomeModal');

  if (SUPABASE_URL.includes('YOUR-')) {
    toast('⚠️ أضف إعدادات Supabase في أعلى ملف app.js', 6000);
  }

  // تعبئة القوائم
  fillSelect($('#typeFilter'), LISTING_TYPES, 'كل الأنواع');
  fillSelect($('#yearFilter'), YEARS.slice(0, 5), 'كل السنوات');
  fillSelect(formField('category'), CATEGORIES);
  fillSelect(formField('listing_type'), LISTING_TYPES);
  fillSelect(formField('condition'), CONDITIONS);
  fillSelect(formField('academic_year'), YEARS);
  fillSelect(formField('price_type'), PRICE_TYPES);
  renderChips();

  // الفلاتر والبحث
  $('#categoryChips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    state.category = btn.dataset.cat;
    filesUI.open = null;
    filesUI.sec = null;
    videoUI.open = null;
    renderChips();
    reload();
  });
  $('#typeFilter').addEventListener('change', (e) => {
    state.type = e.target.value;
    reload();
  });
  $('#yearFilter').addEventListener('change', (e) => {
    state.year = e.target.value;
    reload();
  });
  $('#sortSelect').addEventListener('change', (e) => {
    state.sort = e.target.value;
    reload();
  });

  let searchTimer;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = e.target.value.trim();
      reload();
    }, 350);
  });

  // البطاقات وزر المشاركة الصغير
  $('#grid').addEventListener('click', (e) => {
    const vopen = e.target.closest('[data-vopen]');
    if (vopen) {
      const i = Number(vopen.dataset.vopen);
      videoUI.open = videoUI.open === i ? null : i;
      renderGrid();
      return;
    }
    const fsubj = e.target.closest('[data-fsubj]');
    if (fsubj) {
      const i = Number(fsubj.dataset.fsubj);
      filesUI.open = filesUI.open === i ? null : i;
      filesUI.sec = null;
      renderGrid();
      return;
    }
    const fsec = e.target.closest('[data-fsec]');
    if (fsec) {
      filesUI.sec = fsec.dataset.fsec;
      renderGrid();
      return;
    }
    const likeBtn = e.target.closest('[data-like]');
    if (likeBtn) {
      e.stopPropagation();
      toggleLike(likeBtn.dataset.like, likeBtn);
      return;
    }
    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) {
      e.stopPropagation();
      const on = toggleFav(favBtn.dataset.fav);
      setFavLook(favBtn, on);
      if (!on && state.category === 'fav') reload(); // إزالة من عرض المفضلة نفسه
      return;
    }
    const shareBtn = e.target.closest('[data-share]');
    if (shareBtn) {
      e.stopPropagation();
      const it = state.items.find((x) => x.id === shareBtn.dataset.share);
      if (it) shareListing(it);
      return;
    }
    const card = e.target.closest('.card');
    if (!card) return;
    const it = state.items.find((x) => x.id === card.dataset.id);
    if (it) openDetail(it);
  });
  $('#grid').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const card = e.target.closest('.card');
    if (!card) return;
    const it = state.items.find((x) => x.id === card.dataset.id);
    if (it) openDetail(it);
  });
  $('#loadMore').addEventListener('click', () => loadPage());

  // النموذج
  $('#fab').addEventListener('click', () => openForm(null));
  $('#listingForm').addEventListener('submit', onSubmit);
  formField('listing_type').addEventListener('change', togglePriceField);
  formField('category').addEventListener('change', togglePriceField);
  formField('price').addEventListener('input', updateSlotPrice);
  formField('total_slots').addEventListener('input', updateSlotPrice);
  $('#imgInput').addEventListener('change', (e) => {
    const files = [...e.target.files];
    const room = MAX_IMAGES - state.keepImages.length - state.newFiles.length;
    if (files.length > room) toast(`يمكن رفع ${MAX_IMAGES} صور كحد أقصى للإعلان`);
    state.newFiles.push(...files.slice(0, Math.max(0, room)));
    e.target.value = '';
    renderImagePreviews();
  });
  $('#imgPreviews').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    const [kind, idx] = b.dataset.rm.split(':');
    if (kind === 'keep') state.keepImages.splice(Number(idx), 1);
    else state.newFiles.splice(Number(idx), 1);
    renderImagePreviews();
  });

  // مشاركة الإعلان من نافذة التفاصيل
  $('#shareBtn').addEventListener('click', () => state.current && shareListing(state.current));
  $('#favBtn').addEventListener('click', () => {
    if (!state.current) return;
    const on = toggleFav(state.current.id);
    syncDetailFav();
    if (!on && state.category === 'fav') reload();
  });

  // أزرار صاحب الإعلان
  $('#ownerVerify').addEventListener('click', verifyOwner);
  $('#statusSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-status]');
    if (b) setStatus(b.dataset.status);
  });
  $('#editBtn').addEventListener('click', () => openForm(state.current));
  $('#deleteBtn').addEventListener('click', deleteListing);

  // إغلاق النوافذ
  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) return closeModal(closeBtn.dataset.close);
    if (e.target.classList.contains('modal')) closeModal(e.target.id);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = [...document.querySelectorAll('.modal:not([hidden])')].pop();
    if (open) closeModal(open.id);
  });

  // لوحة الإدارة
  initAdmin();

  // القواعد والبلاغات
  initGuide();
  initBooks();
  initQuiz();
  $('#rulesBtn').addEventListener('click', () => openModal('rulesModal'));
  $('#rulesLink').addEventListener('click', () => openModal('rulesModal'));
  $('#reportBtn').addEventListener('click', reportListing);

  // زر إغلاق الإشعار
  $('#toast').addEventListener('click', (e) => {
    if (e.target.closest('.toast-x')) $('#toast').classList.remove('show');
  });

  // النقر على الإعلانات المشابهة يفتح تفاصيلها
  $('#detailBody').addEventListener('click', (e) => {
    if (e.target.closest('#reserveBtn')) return contactForSlot(state.current);
    const sim = e.target.closest('[data-sim]');
    if (!sim) return;
    const it = state.similar.find((x) => x.id === sim.dataset.sim);
    if (it) openDetail(it);
  });

  // تثبيت التطبيق كـ PWA
  initInstall();
  initSalat();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // تحميل الصفحة الأولى، ثم فتح الإعلان المذكور في الرابط إن وُجد
  loadNotice();
  loadPage().then(openFromUrl);
}

// إزالة شاشة البداية من الصفحة بعد انتهاء اختفائها (لا تنتظر البيانات)
// حدث animationend ينتقل من الأبناء (الشعار والعنوان) إلى الأب، لذلك نتحقق أن الحركة هي حركة الشاشة نفسها
/* ---------- التدريبات (اختبارات الدفعة) ---------- */
let quizRun = null;      // التدريب الذي يحله الطالب الآن
let quizEditing = null;  // معرّف التدريب الذي تعدّله الإدارة، أو null لتدريب جديد
let adminQuizzes = [];   // تدريبات الإدارة مع الإجابات الصحيحة
let quizPreviewReturn = false; // هل نرجع للوحة الإدارة بعد إغلاق المعاينة؟
let attemptsCurrent = null;    // { quiz, rows } لنتائج التدريب المعروض
const QUIZ_LABELS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];
const QUIZ_LATIN = { A: 'أ', B: 'ب', C: 'ج', D: 'د', E: 'هـ', F: 'و' };

// روابط الفيديوهات: كل فيديو { title, subject, url }
const VIDEO_LINKS = [
  { title: 'Trigeminal nerve (Part 1)', subject: '', url: 'https://drive.google.com/file/d/1hzawBqmFBqRkKXqY4LAU9f_EXpPVY7YN/view?usp=sharing' },
  { title: 'Trigeminal nerve (Part 2)', subject: '', url: 'https://drive.google.com/file/d/129G7gUPfL2nuqIOE7qtnx4UgMeBHCAMB/view?usp=sharing' },
  { title: 'Trigeminal nerve (Part 3)', subject: '', url: 'https://drive.google.com/file/d/1tP1BA5uckM0jemz84zYbINwi9QndXjXn/view?usp=sharing' },
  { title: 'Parotid Gland & facial nerve', subject: '', url: 'https://drive.google.com/file/d/1rtsE_HOuxgqqUIRewkX7BiHgw_3xQ6iK/view?usp=sharing' },
  { title: 'hyoid bone', subject: '', url: 'https://drive.google.com/file/d/1kHhgkkylICwRR0UPGTLl3ncUpBOs9TdD/view?usp=sharing' },
  { title: 'Temporal fossa & infratemporal fossa', subject: '', url: 'https://drive.google.com/file/d/1UwcmBu8vcP8qyS1x4AsfDm1XxVB6KMLB/view?usp=sharing' },
  { title: 'pterion of skull', subject: '', url: 'https://drive.google.com/file/d/1AyYdGrKyWin9xxASm54wyh7uhTZ_JEbS/view?usp=sharing' },
  { title: 'Bregma of skull', subject: '', url: 'https://drive.google.com/file/d/1QES0ijxzJvk4p6QTdUfnoDD8-sOA9ot9/view?usp=sharing' },
];

function openVideos() {
  const body = $('#videosBody');
  const header = '<h3 class="admin-sub">شروحات الدكتور أمير الجاروشة</h3>';
  body.innerHTML = header + (VIDEO_LINKS.length
    ? VIDEO_LINKS.map((v) => `<a class="book-subject" href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title)}<span>${esc(v.subject || '')}</span></a>`).join('')
    : '<p class="book-empty">الفيديوهات قريباً.</p>');
  openModal('videosModal');
}

function initQuiz() {
  $('#categoryChips').addEventListener('click', (e) => {
    if (!e.target.closest('[data-quiz]')) return;
    openQuizList();
  });
  $('#quizListBody').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quiz-id]');
    if (btn) openQuiz(btn.dataset.quizId);
  });
  $('#quizBody').addEventListener('click', (e) => {
    if (!quizRun) {
      if (e.target.closest('[data-quiz-back]')) openQuizList();
      return;
    }
    const choice = e.target.closest('[data-choice]');
    if (choice) {
      quizRun.answers[Number(choice.dataset.q)] = Number(choice.dataset.choice);
      quizRun.times[Number(choice.dataset.q)] = quizElapsedSeconds();
      saveQuizDraft();
      choice.parentElement.querySelectorAll('.quiz-choice').forEach((b) => b.classList.toggle('selected', b === choice));
      $('#quizNext').disabled = !quizPageReady();
      return;
    }
    if (e.target.closest('#quizNext')) {
      if (!quizPageReady()) return;
      if (quizRun.index < quizPageCount() - 1) {
        quizRun.index++;
        renderQuizQuestion();
      } else {
        submitQuiz();
      }
      return;
    }
    if (e.target.closest('[data-quiz-back]')) openQuizList();
  });
}

async function openQuizList() {
  const body = $('#quizListBody');
  body.innerHTML = '<p class="muted center">جاري التحميل…</p>';
  openModal('quizListModal');
  const { data, error } = await sb.rpc('list_quizzes');
  if (error) {
    body.innerHTML = '';
    return toast('تعذّر تحميل التدريبات');
  }
  const quizzes = data || [];
  body.innerHTML = quizzes.length
    ? quizzes.map((q) => `<button type="button" class="book-subject" data-quiz-id="${esc(q.id)}">${esc(q.title)}<span>${q.question_count} أسئلة</span></button>`).join('')
    : '<p class="book-empty">لا توجد تدريبات بعد، قريباً.</p>';
}

const QUIZ_DONE_KEY = 'dm_quiz_done';

function getQuizDone() {
  try {
    const list = JSON.parse(localStorage.getItem(QUIZ_DONE_KEY));
    return Array.isArray(list) ? list : [];
  } catch (err) {
    return [];
  }
}

function markQuizDone(id) {
  const list = getQuizDone();
  if (!list.includes(id)) list.push(id);
  try { localStorage.setItem(QUIZ_DONE_KEY, JSON.stringify(list)); } catch (err) { /* بدون تخزين */ }
}

async function openQuiz(id) {
  closeModal('quizListModal');
  $('#quizTitle').textContent = 'التدريب';
  openModal('quizModal');
  const draft = getQuizDrafts()[id];
  if (draft && draft.pending) {
    $('#quizBody').innerHTML = '<p class="muted center">جاري إرسال إجاباتك المحفوظة…</p>';
    const data = await sendPendingQuiz(draft);
    if (data) {
      $('#quizTitle').textContent = 'النتيجة';
      return renderQuizResult(data, draft.name);
    }
    $('#quizBody').innerHTML = data === null
      ? '<p class="quiz-result">ما زال النت مقطوعاً. إجاباتك محفوظة وستُرسل عند رجوع النت. ⏳</p>'
      : '';
    return;
  }
  $('#quizBody').innerHTML = '<p class="muted center">جاري التحميل…</p>';
  const { data, error } = await sb.rpc('get_quiz', { p_quiz_id: id });
  if (error || !data) {
    $('#quizBody').innerHTML = '';
    return toast('تعذّر فتح التدريب');
  }
  if (draft) return resumeQuizDraft(data, draft);
  quizRun = { quiz: data, index: 0, answers: [], times: [], name: '' };
  renderQuizIntro();
}

function renderQuizIntro() {
  const { quiz } = quizRun;
  $('#quizTitle').textContent = quiz.title;
  $('#quizBody').innerHTML = `
    ${quiz.description ? `<p class="quiz-desc">${esc(quiz.description)}</p>` : ''}
    <form id="quizNameForm" class="quiz-name-form">
      <label class="field">
        <span>اسمك</span>
        <input type="text" name="studentName" required minlength="2" maxlength="60" placeholder="اكتب اسمك" autocomplete="name" />
      </label>
      <label class="field">
        <span>الرقم الجامعي</span>
        <input type="text" name="studentId" required minlength="4" maxlength="20" placeholder="الرقم الجامعي" inputmode="numeric" />
      </label>
      <p class="muted small">عدد الأسئلة: ${quiz.questions.length} · المدة: ${quizTimerMinutes()} دقيقة</p>
      <button type="submit" class="btn-primary">ابدأ التدريب</button>
    </form>`;
  $('#quizNameForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = e.target.elements.studentName.value.trim();
    const studentId = e.target.elements.studentId.value.trim();
    if (name.length < 2) return toast('اكتب اسمك (حرفان على الأقل)');
    if (!/^[0-9A-Za-z]{4,20}$/.test(studentId)) return toast('الرقم الجامعي غير صحيح (أرقام أو حروف، من 4 إلى 20)');
    quizRun.name = name;
    quizRun.studentId = studentId;
    quizRun.index = 0;
    if (quizRun.preview) {
      quizRun.endAt = Date.now() + quizTimerMinutes() * 60 * 1000;
    } else {
      const { data: res, error } = await sb.rpc('start_quiz_session', { p_quiz_id: quizRun.quiz.id, p_name: name, p_student_id: studentId, p_device: getVoterId() });
      if (error) return toast('تعذّر البدء: ' + error.message, 5000);
      if (!res || res.allowed === false) return toast('سبق وحليت هذا التدريب، ولا يُسمح بمحاولة ثانية');
      quizRun.endAt = Date.now() + (Number(res.remaining) || 0) * 1000;
    }
    startQuizTimer();
    // إذا انتهى الوقت من قبل، يكون التسليم التلقائي بدأ
    if (quizRun === null || quizRun.timer === null) return;
    saveQuizDraft();
    renderQuizQuestion();
  });
}

function quizTimerMinutes() {
  return Number(quizRun.quiz.timer_minutes) || 5;
}

function quizPageSize() {
  return Math.max(1, Number(quizRun.quiz.per_page) || 1);
}

function quizPageCount() {
  return Math.ceil(quizRun.quiz.questions.length / quizPageSize());
}

function quizPageReady() {
  const start = quizRun.index * quizPageSize();
  const end = Math.min(quizRun.quiz.questions.length, start + quizPageSize());
  for (let i = start; i < end; i++) {
    if (quizRun.answers[i] === undefined) return false;
  }
  return true;
}

// الصورة: رابط كامل، أو اسم ملف داخل مجلد quiz-images في المستودع
function quizImageSrc(value) {
  return /^https?:\/\//.test(value) ? value : 'quiz-images/' + value.replace(/^\/+/, '');
}

function renderQuizQuestion() {
  const { quiz, index, answers } = quizRun;
  const total = quiz.questions.length;
  const per = quizPageSize();
  const pages = quizPageCount();
  const start = index * per;
  const end = Math.min(total, start + per);
  const last = index === pages - 1;
  let blocks = '';
  for (let i = start; i < end; i++) {
    const q = quiz.questions[i];
    const selected = answers[i];
    blocks += `
      <div class="quiz-q-block">
        <p class="quiz-progress">السؤال ${i + 1} من ${total}</p>
        <p class="quiz-question">${esc(q.question)}</p>
        ${q.image_url ? `<img class="quiz-img" src="${esc(quizImageSrc(q.image_url))}" alt="" loading="lazy" />` : ''}
        <div class="quiz-choices">
          ${q.choices.map((c, j) => `<button type="button" class="quiz-choice${selected === j ? ' selected' : ''}" data-q="${i}" data-choice="${j}">${esc(c)}</button>`).join('')}
        </div>
      </div>`;
  }
  $('#quizBody').innerHTML = `
    <p class="quiz-timer" id="quizTimer">⏱</p>
    <p class="quiz-progress">الصفحة ${index + 1} من ${pages}</p>
    <div class="quiz-bar"><span style="width:${(index / pages) * 100}%"></span></div>
    ${blocks}
    <div class="quiz-nav">
      <button type="button" class="btn-primary" id="quizNext" ${quizPageReady() ? '' : 'disabled'}>${last ? 'تسليم وإنهاء' : 'التالي'}</button>
    </div>`;
  tickQuizTimer();
}

function startQuizTimer() {
  clearInterval(quizRun.timer);
  quizRun.timer = setInterval(tickQuizTimer, 1000);
  tickQuizTimer();
}

function tickQuizTimer() {
  if (!quizRun) return;
  const left = Math.max(0, Math.ceil((quizRun.endAt - Date.now()) / 1000));
  const el = document.getElementById('quizTimer');
  if (el) el.textContent = '⏱ ' + String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
  if (left <= 0) {
    clearInterval(quizRun.timer);
    quizRun.timer = null;
    timeUp();
  }
}

function timeUp() {
  if (!quizRun) return;
  quizRun.answers = quizRun.quiz.questions.map((_, i) => (quizRun.answers[i] === undefined ? -1 : quizRun.answers[i]));
  toast('انتهى الوقت، تم تسليم الإجابات');
  submitQuiz();
}

const QUIZ_DRAFTS_KEY = 'dm_quiz_drafts';

function getQuizDrafts() {
  try {
    const o = JSON.parse(localStorage.getItem(QUIZ_DRAFTS_KEY));
    return o && typeof o === 'object' ? o : {};
  } catch (err) {
    return {};
  }
}

function setQuizDrafts(o) {
  try { localStorage.setItem(QUIZ_DRAFTS_KEY, JSON.stringify(o)); } catch (err) { /* بدون تخزين */ }
}

// يحفظ إجابات الطالب على جهازه (مع أوقاتها) حتى لو انقطع النت أو حدّث الصفحة
function saveQuizDraft(pending = false) {
  if (!quizRun || quizRun.preview) return;
  const drafts = getQuizDrafts();
  drafts[quizRun.quiz.id] = {
    quizId: quizRun.quiz.id,
    total: quizRun.quiz.questions.length,
    name: quizRun.name,
    studentId: quizRun.studentId,
    answers: quizRun.answers,
    times: quizRun.times,
    pending,
  };
  setQuizDrafts(drafts);
}

function clearQuizDraft(id) {
  const drafts = getQuizDrafts();
  delete drafts[id];
  setQuizDrafts(drafts);
}

// الوقت بالثواني من بداية التدريب (من ساعة الجهاز، وبدايته من السيرفر)
function quizElapsedSeconds() {
  const startedAt = quizRun.endAt - quizTimerMinutes() * 60000;
  return Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
}

function isNetworkError(error) {
  return !navigator.onLine || /fetch|network|failed/i.test((error && error.message) || '');
}

async function submitQuiz() {
  clearInterval(quizRun.timer);
  quizRun.timer = null;
  if (quizRun.preview) {
    const results = quizRun.key.map((q, i) => {
      const your = quizRun.answers[i] === undefined ? -1 : quizRun.answers[i];
      return { question: q.question, choices: q.choices, your_index: your, correct_index: q.correct_index, explanation: q.explanation, is_correct: your === q.correct_index };
    });
    const score = results.filter((r) => r.is_correct).length;
    quizRun = null;
    renderQuizResult({ score, total: results.length, results }, 'معاينة (لم تُحفظ)');
    return;
  }
  const { quiz, name, studentId } = quizRun;
  const answers = quiz.questions.map((_, i) => (quizRun.answers[i] === undefined ? -1 : quizRun.answers[i]));
  const times = quiz.questions.map((_, i) => (Number.isInteger(quizRun.times[i]) ? quizRun.times[i] : null));
  $('#quizBody').innerHTML = '<p class="muted center">جاري تسليم الإجابات…</p>';
  const { data, error } = await sb.rpc('submit_quiz', { p_quiz_id: quiz.id, p_name: name, p_answers: answers, p_device: getVoterId(), p_student_id: studentId, p_times: times });
  if (error && error.message.includes('سبق وحليت')) {
    markQuizDone(quiz.id);
    clearQuizDraft(quiz.id);
    quizRun = null;
    $('#quizBody').innerHTML = '<p class="quiz-result">سبق وحللت هذا التدريب، ولا يُسمح بمحاولة ثانية. ✅</p>';
    return;
  }
  if (error && isNetworkError(error)) {
    saveQuizDraft(true);
    $('#quizBody').innerHTML = '<p class="quiz-result">انقطع النت أثناء التسليم. إجاباتك محفوظة على جهازك، وستُرسل تلقائياً عند رجوع النت. ⏳</p>';
    return;
  }
  if (error || !data) {
    renderQuizQuestion();
    return toast('تعذّر التسليم، حاول مرة أخرى' + (error ? ': ' + error.message : ''), 5000);
  }
  markQuizDone(quiz.id);
  clearQuizDraft(quiz.id);
  quizRun = null;
  renderQuizResult(data, name);
}

// إرسال تدريب محفوظ بسبب انقطاع النت. يرجع النتيجة، أو null إذا ما زال النت مقطوعاً، أو undefined عند خطأ آخر
async function sendPendingQuiz(d) {
  const answers = Array.from({ length: d.total }, (_, i) => (typeof d.answers[i] === 'number' ? d.answers[i] : -1));
  const times = Array.from({ length: d.total }, (_, i) => (Number.isInteger((d.times || [])[i]) ? d.times[i] : null));
  const { data, error } = await sb.rpc('submit_quiz', { p_quiz_id: d.quizId, p_name: d.name, p_answers: answers, p_device: getVoterId(), p_student_id: d.studentId, p_times: times });
  if (error && isNetworkError(error)) return null;
  clearQuizDraft(d.quizId);
  if (error) {
    if (error.message.includes('سبق وحليت')) markQuizDone(d.quizId);
    toast('تعذّر إرسال تدريبك المحفوظ: ' + error.message, 5000);
    return undefined;
  }
  markQuizDone(d.quizId);
  return data;
}

// عند رجوع النت: يرسل التدريبات المحفوظة اللي ما انرسلت
async function retryPendingQuizzes() {
  if (quizRun || !navigator.onLine) return;
  const pending = Object.values(getQuizDrafts()).filter((d) => d.pending);
  for (const d of pending) {
    const data = await sendPendingQuiz(d);
    if (data) toast('تم إرسال تدريبك المحفوظ ✅');
  }
}

// يستأنف تدريب بدأه الطالب قبل ما يحدّث الصفحة، والوقت الباقي من السيرفر
async function resumeQuizDraft(quiz, d) {
  const { data: res, error } = await sb.rpc('start_quiz_session', { p_quiz_id: quiz.id, p_name: d.name, p_student_id: d.studentId, p_device: getVoterId() });
  if (error || !res) {
    $('#quizBody').innerHTML = '';
    return toast('تعذّر استئناف التدريب' + (error ? ': ' + error.message : ''), 5000);
  }
  if (res.allowed === false) {
    clearQuizDraft(quiz.id);
    quizRun = { quiz, index: 0, answers: [], times: [], name: '' };
    return renderQuizIntro();
  }
  quizRun = {
    quiz,
    index: 0,
    answers: (d.answers || []).map((v) => (typeof v === 'number' ? v : undefined)),
    times: d.times || [],
    name: d.name,
    studentId: d.studentId,
  };
  quizRun.endAt = Date.now() + (Number(res.remaining) || 0) * 1000;
  startQuizTimer();
  if (quizRun === null || quizRun.timer === null) return;
  const firstOpen = quiz.questions.findIndex((_, i) => quizRun.answers[i] === undefined);
  quizRun.index = firstOpen < 0 ? quizPageCount() - 1 : Math.floor(firstOpen / quizPageSize());
  renderQuizQuestion();
}

function renderQuizResult(res, name) {
  const pct = res.total ? Math.round((res.score / res.total) * 100) : 0;
  const review = res.results.map((r, i) => `
    <div class="quiz-review ${r.is_correct ? 'ok' : 'bad'}">
      <p class="quiz-review-q">${i + 1}. ${esc(r.question)}</p>
      <p>إجابتك: ${r.your_index >= 0 ? esc(r.choices[r.your_index]) : 'لم تُجب'} ${r.is_correct ? '✅' : '❌'}</p>
      ${r.is_correct ? '' : `<p>الإجابة الصحيحة: ${esc(r.choices[r.correct_index])}</p>`}
      ${r.explanation ? `<p class="quiz-explain">💡 ${esc(r.explanation)}</p>` : ''}
    </div>`).join('');
  $('#quizTitle').textContent = 'النتيجة';
  $('#quizBody').innerHTML = `
    <div class="quiz-result">
      <p class="quiz-result-name">${esc(name)}</p>
      <p class="quiz-result-score">${res.score} من ${res.total}</p>
      <p class="muted">${pct}%</p>
    </div>
    ${review}`;
}

/* ---- الإدارة: إضافة التدريبات بنص بسيط ---- */
// صيغة كل سؤال (تفصل الأسئلة بسطر فارغ):
// السؤال: ...
// أ) ...
// ب) ...
// الصحيح: ب
// الشرح: ... (اختياري)
function parseQuizQuestions(text) {
  const blocks = text.replace(/\r/g, '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  if (!blocks.length) throw new Error('أضف سؤالاً واحداً على الأقل');
  const normLabel = (s) => (QUIZ_LATIN[s.toUpperCase()] || s).replace(/[\)\.]$/, '');
  return blocks.map((block, n) => {
    const fail = (msg) => { throw new Error(`السؤال ${n + 1}: ${msg}`); };
    let question = '';
    let correctLabel = null;
    let explanation = '';
    let image = '';
    const choices = [];
    for (const raw of block.split('\n').map((l) => l.trim()).filter(Boolean)) {
      let m;
      if ((m = raw.match(/^السؤال\s*[:：]\s*(.+)$/))) question = m[1].trim();
      else if ((m = raw.match(/^صورة\s*[:：]\s*(.+)$/))) image = m[1].trim();
      else if ((m = raw.match(/^(أ|ب|ج|د|هـ|و|A|B|C|D|E|F)\s*[\)\.]\s*(.+)$/))) choices.push({ label: normLabel(m[1]), text: m[2].trim() });
      else if ((m = raw.match(/^الصحيح\s*[:：]\s*(\S+)/))) correctLabel = normLabel(m[1]);
      else if ((m = raw.match(/^الشرح\s*[:：]\s*(.+)$/))) explanation = m[1].trim();
      else if (!question && !choices.length) question = raw;
      else fail(`سطر غير مفهوم: ${raw}`);
    }
    if (!question) fail('اكتب نص السؤال');
    if (choices.length < 2) fail('أضف خيارين على الأقل');
    if (choices.length > QUIZ_LABELS.length) fail('الحد الأقصى ' + QUIZ_LABELS.length + ' خيارات');
    if (new Set(choices.map((c) => c.label)).size !== choices.length) fail('تكرار في حروف الخيارات');
    const correct_index = choices.findIndex((c) => c.label === correctLabel);
    if (correct_index < 0) fail('حدّد الإجابة الصحيحة بسطر "الصحيح: ..."');
    return { question, choices: choices.map((c) => c.text), correct_index, explanation: explanation || null, image_url: image || null };
  });
}

function quizToText(questions) {
  return questions.map((q) => [
    `السؤال: ${q.question}`,
    q.image_url ? `صورة: ${q.image_url}` : null,
    ...q.choices.map((c, i) => `${QUIZ_LABELS[i]}) ${c}`),
    `الصحيح: ${QUIZ_LABELS[q.correct_index]}`,
    q.explanation ? `الشرح: ${q.explanation}` : null,
  ].filter(Boolean).join('\n')).join('\n\n');
}

function resetQuizForm() {
  quizEditing = null;
  $('#quizForm').reset();
  $('#quizCancelEdit').hidden = true;
  $('#quizSave').textContent = 'حفظ التدريب';
}

async function loadQuizAdmin() {
  const list = $('#quizAdminList');
  if (!adminKey) { list.innerHTML = ''; return; }
  list.innerHTML = '<p class="muted center">جاري التحميل…</p>';
  const { data, error } = await sb.rpc('admin_list_quizzes', { p_key: adminKey });
  if (error) {
    list.innerHTML = '';
    return toast('تعذّر تحميل التدريبات: ' + error.message);
  }
  adminQuizzes = data || [];
  list.innerHTML = adminQuizzes.length
    ? adminQuizzes.map((q, i) => `
      <div class="admin-row" data-quiz-id="${esc(q.id)}">
        <div class="admin-info">
          <strong>${esc(q.title)}</strong>
          <small>${q.questions.length} سؤال · ⏱ ${q.timer_minutes} دقيقة · ${q.per_page} سؤال بالصفحة · ${q.attempts} محاولة · ${q.available_local ? '⏳ يظهر للطلاب من ' + esc(q.available_local.replace('T', ' ')) : '✅ ظاهر للطلاب'}</small>
        </div>
        <div class="admin-actions">
          <button type="button" data-quiz-act="up" ${i === 0 ? 'disabled' : ''}>⬆</button>
          <button type="button" data-quiz-act="down" ${i === adminQuizzes.length - 1 ? 'disabled' : ''}>⬇</button>
          <button type="button" data-quiz-act="preview">👁 معاينة</button>
          <button type="button" data-quiz-act="results">النتائج</button>
          <button type="button" data-quiz-act="edit">تعديل</button>
          <button type="button" class="danger" data-quiz-act="delete">حذف</button>
        </div>
      </div>`).join('')
    : '<p class="muted center">لا توجد تدريبات بعد.</p>';
}

async function onQuizSave(e) {
  e.preventDefault();
  const form = e.target;
  const title = form.elements.title.value.trim();
  const description = form.elements.description.value.trim();
  let questions;
  try {
    questions = parseQuizQuestions(form.elements.questions.value);
  } catch (err) {
    return toast(err.message, 5000);
  }
  const timerMinutes = Number(form.elements.timerMinutes.value);
  const perPage = Number(form.elements.perPage.value);
  if (!Number.isInteger(timerMinutes) || timerMinutes < 1 || timerMinutes > 180) return toast('مدة التايمر لازم تكون بين 1 و 180 دقيقة');
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 50) return toast('عدد الأسئلة في الصفحة لازم يكون بين 1 و 50');
  const btn = $('#quizSave');
  btn.disabled = true;
  const { error } = await sb.rpc('admin_save_quiz', {
    p_key: adminKey,
    p_id: quizEditing,
    p_title: title,
    p_description: description,
    p_questions: questions,
    p_available_from: form.elements.availableFrom.value || null,
    p_timer_minutes: timerMinutes,
    p_per_page: perPage,
  });
  btn.disabled = false;
  if (error) return toast('تعذّر الحفظ: ' + error.message, 5000);
  toast('تم حفظ التدريب ✅');
  resetQuizForm();
  loadQuizAdmin();
}

async function onQuizAdminClick(e) {
  const btn = e.target.closest('[data-quiz-act]');
  if (!btn) return;
  const row = btn.closest('[data-quiz-id]');
  const quiz = adminQuizzes.find((q) => q.id === row.dataset.quizId);
  if (!quiz) return;
  const act = btn.dataset.quizAct;

  if (act === 'edit') {
    quizEditing = quiz.id;
    const f = $('#quizForm').elements;
    f.title.value = quiz.title;
    f.description.value = quiz.description || '';
    f.questions.value = quizToText(quiz.questions);
    f.availableFrom.value = quiz.available_local || '';
    f.timerMinutes.value = quiz.timer_minutes || 5;
    f.perPage.value = quiz.per_page || 1;
    $('#quizSave').textContent = 'حفظ التعديل';
    $('#quizCancelEdit').hidden = false;
    $('#quizForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (act === 'delete') {
    if (!confirm('حذف التدريب مع كل نتائجه نهائياً؟')) return;
    const { data, error } = await sb.rpc('admin_delete_quiz', { p_key: adminKey, p_id: quiz.id });
    if (error || !data) return toast('تعذّر الحذف' + (error ? ': ' + error.message : ''));
    toast('تم الحذف 🗑️');
    if (quizEditing === quiz.id) resetQuizForm();
    $('#quizAttemptsBox').innerHTML = '';
    loadQuizAdmin();
  } else if (act === 'results') {
    loadQuizAttempts(quiz);
  } else if (act === 'preview') {
    openQuizPreview(quiz);
  } else if (act === 'up' || act === 'down') {
    const idx = adminQuizzes.findIndex((q) => q.id === quiz.id);
    const other = adminQuizzes[act === 'up' ? idx - 1 : idx + 1];
    if (!other) return;
    const { error } = await sb.rpc('admin_swap_quiz_order', { p_key: adminKey, p_a: quiz.id, p_b: other.id });
    if (error) return toast('تعذّر تغيير الترتيب: ' + error.message);
    loadQuizAdmin();
  }
}

function openQuizPreview(quiz) {
  quizPreviewReturn = true;
  closeModal('adminModal');
  quizRun = {
    quiz: {
      id: quiz.id,
      title: quiz.title,
      description: quiz.description,
      timer_minutes: quiz.timer_minutes,
      per_page: quiz.per_page,
      questions: quiz.questions.map((q) => ({ question: q.question, choices: q.choices, image_url: q.image_url })),
    },
    key: quiz.questions,
    index: 0,
    answers: [],
    times: [],
    name: '',
    preview: true,
  };
  $('#quizTitle').textContent = 'معاينة: ' + quiz.title;
  openModal('quizModal');
  renderQuizIntro();
}

async function loadQuizAttempts(quiz) {
  const box = $('#quizAttemptsBox');
  box.innerHTML = '<p class="muted center">جاري التحميل…</p>';
  const { data, error } = await sb.rpc('admin_list_quiz_attempts', { p_key: adminKey, p_quiz_id: quiz.id });
  if (error) {
    box.innerHTML = '';
    return toast('تعذّر تحميل النتائج: ' + error.message);
  }
  const rows = data || [];
  attemptsCurrent = { quiz, rows };
  const list = rows.map((a) => {
    const date = new Date(a.created_at).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' });
    return `
      <div class="admin-row" data-att-id="${esc(a.id)}">
        <div class="admin-info">
          <strong>${esc(a.student_name)}</strong>
          <small>${a.student_id ? 'الرقم الجامعي: ' + esc(a.student_id) + ' · ' : ''}${esc(date)}${a.allow_retake ? ' · 🔓 مسموح له بمحاولة ثانية' : ''}</small>
        </div>
        <div class="admin-actions">
          <span class="quiz-score-badge">${a.score} / ${a.total}</span>
          <button type="button" data-att-act="details">التفاصيل</button>
          <button type="button" data-att-act="retake">محاولة ثانية</button>
          <button type="button" class="danger" data-att-act="delete">حذف</button>
        </div>
      </div>`;
  }).join('');
  box.innerHTML = `<h3 class="admin-sub">نتائج: ${esc(quiz.title)}</h3>
    <div class="admin-actions"><button type="button" data-att-act="export">⬇ تصدير Excel (CSV)</button></div>
    <div id="attemptDetail"></div>`
    + (list || '<p class="muted center">لا توجد محاولات بعد.</p>');
}

async function onAttemptAdminClick(e) {
  const btn = e.target.closest('[data-att-act]');
  if (!btn || !attemptsCurrent) return;
  const act = btn.dataset.attAct;
  if (act === 'export') return exportQuizCsv(attemptsCurrent.quiz, attemptsCurrent.rows);
  const row = btn.closest('[data-att-id]');
  const attempt = attemptsCurrent.rows.find((a) => a.id === row.dataset.attId);
  if (!attempt) return;
  const quiz = attemptsCurrent.quiz;
  if (act === 'details') return showAttemptDetail(attempt);
  if (act === 'retake') {
    if (!confirm(`السماح لـ ${attempt.student_name} بمحاولة ثانية؟`)) return;
    const { error } = await sb.rpc('admin_allow_retake', { p_key: adminKey, p_attempt_id: attempt.id });
    if (error) return toast('تعذّر: ' + error.message);
    toast('تم ✅ الطالب يقدر يحل مرة ثانية');
    return loadQuizAttempts(quiz);
  }
  if (act === 'delete') {
    if (!confirm(`حذف محاولة ${attempt.student_name} نهائياً؟`)) return;
    const { error } = await sb.rpc('admin_delete_quiz_attempt', { p_key: adminKey, p_attempt_id: attempt.id });
    if (error) return toast('تعذّر الحذف: ' + error.message);
    toast('تم الحذف 🗑️');
    return loadQuizAttempts(quiz);
  }
}

function fmtSeconds(sec) {
  return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
}

function showAttemptDetail(attempt) {
  const quiz = attemptsCurrent.quiz;
  const ans = attempt.answers || [];
  const items = quiz.questions.map((q, i) => {
    const your = ans[i] === undefined || ans[i] === null ? -1 : ans[i];
    const ok = your === q.correct_index;
    const t = (attempt.answer_times || [])[i];
    const when = Number.isInteger(t) ? `<p class="muted small">🕒 اختارها عند ${fmtSeconds(t)}${your === -1 ? ' (بعد انتهاء الوقت)' : ''}</p>` : '';
    return `
      <div class="quiz-review ${ok ? 'ok' : 'bad'}">
        <p class="quiz-review-q">${i + 1}. ${esc(q.question)}</p>
        <p>إجابته: ${your >= 0 ? esc(q.choices[your]) : 'لم يُجب'} ${ok ? '✅' : '❌'}</p>
        ${when}
        ${ok ? '' : `<p>الإجابة الصحيحة: ${esc(q.choices[q.correct_index])}</p>`}
      </div>`;
  }).join('');
  const box = $('#attemptDetail');
  box.innerHTML = `<h3 class="admin-sub">إجابات ${esc(attempt.student_name)} (${attempt.score} / ${attempt.total})</h3>${items}`;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function exportQuizCsv(quiz, rows) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['الاسم', 'الرقم الجامعي', 'الدرجة', 'من', 'التاريخ'].map(cell).join(',')];
  rows.forEach((a) => {
    const date = new Date(a.created_at).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' });
    lines.push([a.student_name, a.student_id || '', a.score, a.total, date].map(cell).join(','));
  });
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'نتائج - ' + quiz.title + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.getElementById('splash')?.addEventListener('animationend', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.remove();
});

init();
