/* ==========================================================
   سوق الطلاب - منطق التطبيق (Vanilla JS + Supabase)
   ========================================================== */

// ===== إعدادات Supabase: عدّل هذين السطرين فقط =====
const SUPABASE_URL = 'https://pqbdhdrzctpcdahzsypu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBxYmRoZHJ6Y3RwY2RhaHpzeXB1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMjg3ODksImV4cCI6MjExMjkwNDc4OX0.22NsOxY15-3bcIFCM7ta6egZ1CW6BFjF98ZkHCGk4WM';
// ====================================================

const BUCKET = 'listing-images';
const PAGE_SIZE = 12;
const MAX_IMAGE_MB = 5;
const CURRENCY = '₪';
const COUNTRY_CODE = '970'; // لتحويل 05XXXXXXXX إلى صيغة واتساب الدولية (عدّله حسب بلدك)

const CATEGORIES = ['أدوات معمل', 'كتب وملازم', 'مستلزمات عامة', 'مطلوب'];
const LISTING_TYPES = ['بيع', 'إعارة', 'مجاني', 'مطلوب'];
const CONDITIONS = ['جديد', 'مستعمل - ممتاز', 'مستعمل - جيد'];
const YEARS = ['سنة أولى', 'سنة ثانية', 'سنة ثالثة', 'سنة رابعة', 'سنة خامسة', 'الكل'];
// لا نطلب delete_code أبداً من المتصفح
const PUBLIC_COLUMNS =
  'id,title,description,category,listing_type,condition,price,academic_year,whatsapp_number,image_url,status,created_at';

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
};

/* ---------- أدوات مساعدة ---------- */
const $ = (sel) => document.querySelector(sel);
const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const formField = (name) => $('#listingForm').elements[name];

function toast(msg, ms = 3000) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

function priceText(it) {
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

// تحويل 05XXXXXXXX إلى 9725XXXXXXXX، و 00 إلى +
function toWaNumber(raw) {
  const d = String(raw).replace(/\D/g, '');
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0')) return COUNTRY_CODE + d.slice(1);
  return d;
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
  if (id === 'detailModal') {
    state.current = null;
    state.ownerCode = null;
  }
  if (id === 'formModal') state.editing = null;
  if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('no-scroll');
}

/* ---------- عرض الإعلانات ---------- */
function renderChips() {
  const cats = [['all', 'الكل'], ...CATEGORIES.map((c) => [c, c])];
  $('#categoryChips').innerHTML = cats
    .map(([v, label]) => `<button class="chip" data-cat="${esc(v)}" aria-pressed="${state.category === v}">${esc(label)}</button>`)
    .join('');
}

function cardHTML(it) {
  const img = it.image_url
    ? `<img src="${esc(it.image_url)}" alt="${esc(it.title)}" loading="lazy" />`
    : '<div class="ph" aria-hidden="true">📘</div>';
  const sold = it.status === 'تم البيع' ? '<div class="sold">تم البيع</div>' : '';
  return `
    <article class="card" data-id="${esc(it.id)}" tabindex="0">
      <div class="thumb">${img}${sold}</div>
      <div class="body">
        <div class="badges">
          <span class="badge" data-type="${esc(it.listing_type)}">${esc(it.listing_type)}</span>
          ${it.academic_year ? `<span class="badge soft">${esc(it.academic_year)}</span>` : ''}
        </div>
        <h3 class="title">${esc(it.title)}</h3>
        <div class="price">${esc(priceText(it))}</div>
        <div class="cond">${esc(it.condition)}</div>
      </div>
    </article>`;
}

function renderGrid() {
  $('#grid').innerHTML = state.items.map(cardHTML).join('');
  $('#resultsInfo').textContent = state.total ? `${state.total} إعلان` : '';
  $('#emptyState').hidden = state.items.length > 0 || state.loading;
  const more = $('#loadMore');
  more.hidden = state.items.length >= state.total;
  more.disabled = false;
}

async function loadPage() {
  const reqId = ++state.reqId;
  state.loading = true;
  $('#loader').hidden = false;
  $('#loadMore').disabled = true;

  let q = sb.from('listings').select(PUBLIC_COLUMNS, { count: 'exact' });
  if (state.category !== 'all') q = q.eq('category', state.category);
  if (state.type !== 'all') q = q.eq('listing_type', state.type);
  if (state.year !== 'all') q = q.in('academic_year', [state.year, 'الكل']);

  // إزالة الرموز التي تكسر صيغة or() في PostgREST
  const term = state.search.replace(/[,()*%._]/g, ' ').trim();
  if (term) q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%`);

  if (state.sort === 'price_asc') q = q.order('price', { ascending: true });
  else if (state.sort === 'price_desc') q = q.order('price', { ascending: false });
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

/* ---------- تفاصيل الإعلان ---------- */
function markSoldLabel() {
  $('#toggleSoldBtn').textContent =
    state.current.status === 'تم البيع' ? 'إعادة الإعلان للبيع' : 'وضع علامة "تم البيع"';
}

function openDetail(id) {
  const it = state.items.find((x) => x.id === id);
  if (!it) return;
  state.current = it;
  state.ownerCode = null;

  $('#detailBody').innerHTML = `
    <div class="detail-img">
      ${it.image_url ? `<img src="${esc(it.image_url)}" alt="${esc(it.title)}" />` : '<div class="ph" aria-hidden="true">📘</div>'}
    </div>
    <div class="badges">
      <span class="badge" data-type="${esc(it.listing_type)}">${esc(it.listing_type)}</span>
      <span class="badge soft">${esc(it.category)}</span>
      ${it.academic_year ? `<span class="badge soft">${esc(it.academic_year)}</span>` : ''}
    </div>
    <h3>${esc(it.title)}</h3>
    <p class="price big">${esc(priceText(it))}</p>
    <dl class="facts">
      <div><dt>الحالة</dt><dd>${esc(it.condition)}</dd></div>
      <div><dt>التصنيف</dt><dd>${esc(it.category)}</dd></div>
      <div><dt>نُشر في</dt><dd>${new Date(it.created_at).toLocaleDateString('ar')}</dd></div>
    </dl>
    ${it.description ? `<p class="desc">${esc(it.description).replace(/\n/g, '<br>')}</p>` : ''}
  `;

  const wa = $('#waBtn');
  const msg = `مرحباً، أنا مهتم بإعلانك "${it.title}" على سوق الطلاب`;
  wa.href = `https://wa.me/${toWaNumber(it.whatsapp_number)}?text=${encodeURIComponent(msg)}`;
  wa.hidden = it.status === 'تم البيع';

  $('#ownerCode').value = '';
  $('#ownerLogin').hidden = false;
  $('#ownerActions').hidden = true;
  $('#ownerPanel').open = false;

  openModal('detailModal');
}

/* ---------- إجراءات صاحب الإعلان ---------- */
async function verifyOwner() {
  const code = $('#ownerCode').value.trim();
  if (code.length < 4) return toast('أدخل كود الإعلان (4 أحرف على الأقل)');

  // استدعاء بيانات فارغة: يتحقق من الكود فقط دون تغيير أي شيء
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
  markSoldLabel();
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

async function toggleSold() {
  const newStatus = state.current.status === 'تم البيع' ? 'متاح' : 'تم البيع';
  if (!(await ownerUpdate({ status: newStatus }))) return;

  state.current.status = newStatus; // الكائن نفسه موجود في state.items
  $('#waBtn').hidden = newStatus === 'تم البيع';
  markSoldLabel();
  renderGrid();
  toast(newStatus === 'تم البيع' ? 'تم وضع علامة "تم البيع"' : 'تمت إعادة الإعلان للبيع');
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

/* ---------- نموذج النشر / التعديل ---------- */
function togglePriceField() {
  $('#priceField').hidden = formField('listing_type').value !== 'بيع';
}

function openForm(item = null) {
  state.editing = item;
  $('#listingForm').reset();
  $('#formError').hidden = true;
  $('#formTitle').textContent = item ? 'تعديل الإعلان' : 'إعلان جديد';
  $('#submitBtn').textContent = item ? 'حفظ التعديلات' : 'نشر الإعلان';
  $('#codeField').hidden = !!item;

  const img = $('#imgPreview');
  if (item) {
    ['title', 'description', 'category', 'listing_type', 'condition', 'academic_year', 'price', 'whatsapp_number']
      .forEach((k) => (formField(k).value = item[k] ?? ''));
    img.src = item.image_url || '';
    img.hidden = !item.image_url;
  } else {
    img.hidden = true;
  }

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
  const phone = formField('whatsapp_number').value.replace(/\D/g, '');
  const code = formField('delete_code').value.trim();
  const file = $('#imgInput').files[0];

  if (title.length < 3) return 'العنوان يجب أن يكون 3 أحرف على الأقل';
  if (type === 'بيع' && (price === '' || Number(price) < 0)) return 'أدخل سعراً صحيحاً للبيع';
  if (phone.length < 9 || phone.length > 15) return 'رقم الواتساب غير صحيح';
  if (!state.editing && code.length < 4) return 'كود الحذف يجب أن يكون 4 أحرف على الأقل';
  if (file && file.size > MAX_IMAGE_MB * 1024 * 1024) return `حجم الصورة يتجاوز ${MAX_IMAGE_MB} ميغابايت`;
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
    const file = $('#imgInput').files[0];
    const type = formField('listing_type').value;

    const payload = {
      title: formField('title').value.trim(),
      description: formField('description').value.trim() || null,
      category: formField('category').value,
      listing_type: type,
      condition: formField('condition').value,
      price: type === 'بيع' ? Number(formField('price').value || 0) : 0,
      academic_year: formField('academic_year').value,
      whatsapp_number: formField('whatsapp_number').value.replace(/\D/g, ''),
      image_url: file ? await uploadImage(file) : (target?.image_url ?? null),
    };

    if (target) {
      const { data: ok, error: rpcErr } = await sb.rpc('update_listing', {
        p_id: target.id,
        p_code: state.ownerCode,
        p_data: payload,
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

      toast('تم نشر إعلانك بنجاح 🎉');
      reload();
    }
    closeModal('formModal');
  } catch (err) {
    showFormError(err.message || 'حدث خطأ غير متوقع، حاول مجدداً');
  } finally {
    btn.disabled = false;
  }
}

/* ---------- التهيئة ---------- */
function init() {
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
  renderChips();

  // الفلاتر والبحث
  $('#categoryChips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    state.category = btn.dataset.cat;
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

  // البطاقات
  $('#grid').addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (card) openDetail(card.dataset.id);
  });
  $('#grid').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const card = e.target.closest('.card');
    if (card) openDetail(card.dataset.id);
  });
  $('#loadMore').addEventListener('click', () => loadPage());

  // النموذج
  $('#fab').addEventListener('click', () => openForm(null));
  $('#listingForm').addEventListener('submit', onSubmit);
  formField('listing_type').addEventListener('change', togglePriceField);
  $('#imgInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    const img = $('#imgPreview');
    if (file) {
      img.src = URL.createObjectURL(file);
      img.hidden = false;
    }
  });

  // أزرار صاحب الإعلان
  $('#ownerVerify').addEventListener('click', verifyOwner);
  $('#toggleSoldBtn').addEventListener('click', toggleSold);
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

  // تثبيت التطبيق كـ PWA
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    $('#installBtn').hidden = false;
  });
  $('#installBtn').addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    $('#installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', () => ($('#installBtn').hidden = true));

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  loadPage();
}

init();
