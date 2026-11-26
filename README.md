# radiofm

منظومة **راديو المنجلية الأرثوذكسية** — إذاعة كنسية تعمل على مدار ٢٤ ساعة بتوقيت مصر (`Africa/Cairo`) بمعمارية مجانية ١٠٠٪ (Supabase Metadata + GitHub Releases Audio Hosting + Vercel Admin Studio + Google Play Android App).

## المكونات الرئيسية

1. **تطبيق المستمع للأندرويد (`android-listener` | `org.marbotrs.radio`):**
   - تشغيل مستمر في الخلفية عبر `RadioAudioService` (`ExoPlayer` + `mediaPlayback` Foreground Service) مع إشعار تحكم دائم.
   - مزامنة متدرّجة خفيفة بدون اتصالات WebSocket دائمة لتستوعب آلاف المستمعين المتزامنين على الباقة المجانية.
   - مشاركة رابط Google Play الرسمي مباشرة، ووضع انتظار صامت في الفترات الخالية.
2. **غرفة إدارة الإذاعة للويب والأندرويد (`dist-admin` / `android-admin`):**
   - واجهة ويب جاهزة للنشر على **Vercel** (محمية بـ `StudioLoginGate` وSupabase Auth + RLS) ليتمكن خادم الإذاعة من إدارة جدول الصلوات اليومية وملفات ما بين الصلوات والبث المباشر الاستثنائي من اللابتوب أو الهاتف.
   - ضغط صوتي ذكي وآمن للذاكرة (`64kbps Mono MP3` مع OOM Guard للملفات الضخمة) ورفع ثنائي مباشر إلى **GitHub Releases** مع حفظ الرابط العام فقط في قاعدة البيانات.
3. **سياسة الخصوصية والدعم (`/privacy.html` و`/privacy`):**
   - صفحة رسمية متاحة عبر Vercel لتلبية متطلبات Google Play Console.

## الأوامر الأساسية

```bash
npm install

# التطوير المحلي
npm run dev:listener
npm run dev:admin

# الفحص والبناء
npm run lint
npm run build:all
npm run build:admin
```

## متغيرات البيئة المطلوبة على Vercel

أضف المتغيرين التاليين في **Vercel > Project Settings > Environment Variables**:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

راجع [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md) للتفاصيل الكاملة حول إعداد قاعدة البيانات وتفعيل حساب المشرف.
