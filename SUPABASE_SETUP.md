# دليل تشغيل Supabase وبناء تطبيقي الأندرويد (Google Play) - راديو المنجلية الأرثوذكسية

هذا الدليل يوضح المعمارية الإنتاجية الكاملة لراديو المنجلية الأرثوذكسية، والتي تفصل تطبيق الشعب (Listener App) عن تطبيق الإدارة (Admin Studio App) مع قاعدة بيانات Supabase واحدة بمعمارية مجانية ١٠٠٪.

---

## ١. معمارية التطبيقين المنفصلين (Dual Standalone Apps)

| التطبيق | ملف البداية | مجلد البناء | معرّف الأندرويد (Capacitor) | الاستخدام |
| --- | --- | --- | --- | --- |
| **راديو المنجلية الأرثوذكسية (الشعب)** | `index.html` | `dist-listener` | `org.marbotrs.radio` | للنشر العام على **Google Play Store** (خالٍ تماماً من أي كود أو مسار إدارة) |
| **غرفة إذاعة راديو المنجلية الأرثوذكسية (الإدارة)** | `admin.html` | `dist-admin` | `org.marbotrs.radio.admin` | APK خاص لخادم الإذاعة فقط لإدارة جدول الصلوات وملفات الفراغ والبث المباشر |

### أوامر التشغيل والبناء

```bash
# تشغيل تطبيق الشعب محلياً (المنفذ 5173)
npm run dev:listener

# تشغيل تطبيق الإدارة محلياً (المنفذ 5174)
npm run dev:admin

# بناء تطبيق الشعب فقط -> dist-listener
npm run build:listener

# بناء تطبيق الإدارة فقط -> dist-admin
npm run build:admin

# بناء التطبيقين معاً
npm run build:all
```

---

## ٢. قاعدة البيانات على Supabase (`gbizgbaolizgmaiichwq`)

المشروع مربوط بحساب الكنيسة (`MrBotrs / radio`) ويعتمد على الجداول التالية من [`supabase_schema.sql`](./supabase_schema.sql):

- **`public.daily_schedule`**: جدول الصلوات اليومية بتوقيت مصر (`Africa/Cairo`) مع دعم تتابع عدة صلوات في نفس الساعة (`sequence_order`) — مثل صلاة نصف الليل (١ -> ٢ -> ٣ -> تسبحة نصف الليل) وصلاة الغروب والنوم الساعة ٥:٠٠ م.
- **`public.filler_tracks`**: ملفات أوقات الفراغ التي تشتغل تلقائياً في حلقة مستمرة فقط في الفترات الفارغة بين مواعيد الصلوات.
- **`public.radio_state`**: مفتاح البث المباشر الاستثنائي (`is_live` مغلق افتراضياً) مع العنوان ورابط البث المؤمّن (`https://`).
- **`public.admin_users`**: حماية عمليات الإضافة والتعديل والحذف بسياسات **Row Level Security (RLS)**.

### قابلية التوسع لآلاف المستمعين على الباقة المجانية
تطبيق الشعب لا يفتح اتصال WebSocket دائم (المحدود بـ ٢٠٠ مستخدم متزامن على الباقة المجانية)، بل يعتمد على **Smart Polling** خفيف عبر REST كل ٣٠ ثانية وعند عودة التركيز للتطبيق، مما يتيح استيعاب آلاف المستمعين المتزامنين من Google Play بدون أي تكلفة.

---

## ٣. تفعيل أول مشرف لغرفة الإذاعة

1. من لوحة تحكم **Supabase** افتح **Authentication > Users** واضغط **Add user > Create new user** (مع تفعيل **Auto Confirm User**).
2. افتح **SQL Editor** ونفّذ الأمر التالي مرة واحدة:

```sql
insert into public.admin_users (user_id, email)
select id, email from auth.users where email = 'admin@church.org'
on conflict (user_id) do nothing;
```

---

## ٤. مكتبة الصوت السحابية والرفع المباشر من تطبيق الإدارة (GitHub Releases + Edge Function)

يتم استضافة جميع الملفات الصوتية (الصلوات اليومية وملفات أوقات الفراغ) مجاناً بالكامل عبر **GitHub Releases** دون استهلاك أي مساحة من Supabase، مع واجهة رفع مباشرة داخل تطبيق الإدارة (**`اختر ملف صوتي من جهازك (MP3)`**) تخفي الروابط التقنية تماماً عن خادم الإذاعة:

- دالة Edge Function المنشورة: `github-audio-manager` (تقرأ المتغيرات السرية `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_RELEASE_TAG` من Supabase Edge Function Secrets فقط — ولا تُكتب أبداً داخل الكود أو `.env`).
- تتحقق الدالة من رمز الدخول (JWT) وعضوية المستخدم في `public.admin_users` قبل أي عملية رفع (`POST`) أو حذف (`DELETE`).
- عند استبدال ملف صوتي أو حذف موعد/ترنيمة في تطبيق الإدارة، يتم حذف الملف القديم تلقائياً من GitHub Releases باستخدام `github_asset_id`.
- تم تجهيز السكربت [`scripts/download-prayers.sh`](./scripts/download-prayers.sh) لتحويل تسجيلات الصلوات الرسمية إلى `MP3 128K` متوافق مع سياسات Google Play.

---

## ٥. تجهيز ملفات Android APK / AAB عبر Capacitor

تم تجهيز ملفَي الإعداد الجاهزين في جذر المشروع:
- [`capacitor.listener.config.ts`](./capacitor.listener.config.ts) لتطبيق الشعب (`org.marbotrs.radio`)
- [`capacitor.admin.config.ts`](./capacitor.admin.config.ts) لتطبيق الإدارة (`org.marbotrs.radio.admin`)

---

## ٦. قائمة مراجعة النشر على Vercel (للنسخة الويب)

أضف المتغيرين التاليين في **Vercel > Settings > Environment Variables**:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (مفتاح `sb_publishable_...` العام فقط)
