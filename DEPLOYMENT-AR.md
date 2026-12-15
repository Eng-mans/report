# التشغيل والنشر

## معاينة الواجهة محليًا
من داخل مجلد source، باستخدام Python 3:
```bash
python3 -m http.server 8000 --directory web
```
افتح http://localhost:8000 . هذه معاينة واجهة فقط لا تشمل بوابة الدخول الخلفية. لا تفتح HTML مباشرة بنظام file:// لأن الموقع يستخدم ES modules. لا تستخدم خادم المعاينة للنشر العام. البيانات المحلية هنا منفصلة عن بيانات نطاق الموقع القديم.

## بناء نسخة الخادم
استخدم إصدار Node.js LTS مدعومًا:
```bash
node build.mjs
```
الناتج dist/server/index.js ويتضمن أصول الواجهة. لا توجد اعتماديات npm لازمة للبناء. ملف prepare-template.py لا يلزم للتشغيل.

## نشر مستقل على Cloudflare Workers
هذه تعليمات نقل، ولم ننفذ إنشاء موارد أو نشرًا في حسابك. من داخل source:
```bash
cp wrangler.jsonc.example wrangler.jsonc
npx wrangler login
npx wrangler d1 create kbs-production
```
انسخ database_id الناتج إلى wrangler.jsonc بدل REPLACE_WITH_DATABASE_ID. اسم الربط DB يجب أن يظل مطابقًا لما يستخدمه worker/index.js. ثم:
```bash
npx wrangler d1 migrations apply kbs-production --remote
npx wrangler secret put KBS_SITE_PIN
npx wrangler secret put KBS_SESSION_KEY
npx wrangler deploy
```
الأمر الأول للأسرار يطلب كود الدخول الخاص بك (أربع خانات). الثاني يطلب مفتاح توقيع عشوائيًا جديدًا؛ يمكن توليده محليًا بالأمر التالي وحفظه لديك ثم إدخاله عند الطلب، دون نسخه في السورس:
```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```
قد يطلب Wrangler إنشاء Worker أول مرة عند ضبط الأسرار؛ اتبع مطالبته. الإعداد يحدد أمر البناء تلقائيًا. استخدم HTTPS كما في workers.dev لأن جلسة الدخول Secure. قاعدة D1 الجديدة لمحاولات الدخول فقط ولن تستورد بيانات الإنتاج.

## تطوير الخادم محليًا
انسخ .dev.vars.example إلى .dev.vars داخل source واضبط القيم محليًا. بعد تجهيز wrangler.jsonc:
```bash
npx wrangler d1 migrations apply kbs-production --local
npx wrangler dev
```
الجلسة تستخدم Secure cookies؛ تحقق من الدخول على بيئة HTTPS عند اختبار النشر النهائي. لا تضمّن .dev.vars أو مفاتيح حساب Cloudflare في مستودع عام.

## الملفات المضافة للنقل
wrangler.jsonc.example و.dev.vars.example أمثلة إضافية. .openai/hosting.json من المصدر الأصلي يخص Sites وليس مطلوبًا للنشر المستقل. لا تحتاج أي صلاحيات ChatGPT لتشغيل الواجهة أو نشر Worker بحساب مستقل.

## مصادر إعداد النشر الرسمية
- https://developers.cloudflare.com/workers/wrangler/configuration/
- https://developers.cloudflare.com/d1/reference/migrations/
- https://developers.cloudflare.com/d1/wrangler-commands/
- https://developers.cloudflare.com/workers/configuration/secrets/
