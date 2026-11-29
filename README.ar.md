<div align="center" dir="rtl">

[English](README.md) · **العربية**

<img src="docs/hero-banner.png" alt="DevAnvil — استوديو مطورين محلي بالكامل بدون أي مكتبات خارجية" width="100%" />

<br />

[![Live Playground](https://img.shields.io/badge/Live_Playground-Try_in_Browser-f59e0b?style=for-the-badge)](https://abd77o.github.io/devanvil/)
[![Zero Runtime Deps](https://img.shields.io/badge/Runtime_Deps-0-10b981?style=for-the-badge)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge)](LICENSE)

**توقّف عن لصق الـ JWT ومفاتيح `.env` وملفات OpenAPI وسجلات الإنتاج في مواقع مليئة بالإعلانات والتتبع.**  
**DevAnvil v2.1** هو منصة مطورين محلية **أوفلاين 100%** مع **صفر مكتبات تشغيل خارجية (`0 dependencies`)**، تجمع **18 استوديو احترافيًا** + **خادم MCP لوكلاء الذكاء الاصطناعي (16 أداة)** + **كاشف OpenAPI Contract Drift + مسجّل ترافيك API** + **محلّل OAuth2 PKCE و Protobuf الثنائي** + **اختبار ضغط HTTP ببوابات CI** + **محلل SQL EXPLAIN** + **محلل Logs** + **إضافات محلية معزولة بـ Worker Threads + VM**!

<br />

<img src="docs/demo.gif" alt="استعراض متحرك لأداة DevAnvil" width="92%" />

</div>

---

<div dir="rtl">

## جرّب فورًا في 10 ثوانٍ

### 1. التشغيل الفوري عبر `npx` / `npm` أو `Homebrew` (الأسرع — Node.js 20+)

```bash
npx devanvil serve
# أو التثبيت العالمي:
npm install -g devanvil && devanvil serve
# أو على macOS / Linux عبر Homebrew:
brew install abd77o/tap/devanvil && devanvil serve
```

### 2. تجربة فورية في المتصفح (بدون تثبيت)
👉 **[افتح DevAnvil Live Playground](https://abd77o.github.io/devanvil/)** — يعمل بالكامل داخل متصفحك بدون إرسال أي بيانات للإنترنت.

### 3. التثبيت المحلي بسطر واحد أو عبر Docker المُحصّن

```bash
curl -fsSL https://raw.githubusercontent.com/abd77o/devanvil/main/install.sh | bash
# أو Docker:
git clone https://github.com/abd77o/devanvil.git && cd devanvil && docker compose up -d
```

ثم افتح **`http://127.0.0.1:4321`** واضغط **`⌘K`** أو **`Ctrl+K`** للتنقل الفوري بين الـ **18 استوديو**.

---

## لقطات من استوديوهات DevAnvil

### تحويل OpenAPI إلى Live Mock Server بضغطة زر
<div align="center">
  <img src="docs/studio-openapi.png" alt="استوديو OpenAPI إلى Live Mock في DevAnvil" width="100%" />
</div>

### فاحص الأسرار وملفات `.env` أوفلاين + إخفاء فوري
<div align="center">
  <img src="docs/studio-secrets.png" alt="استوديو فحص وإخفاء الأسرار في DevAnvil" width="100%" />
</div>

### استوديو حساب توكنز وتكلفة نماذج الذكاء الاصطناعي (LLM)
<div align="center">
  <img src="docs/studio-llm.png" alt="استوديو توكنز وتكلفة نماذج الذكاء الاصطناعي" width="100%" />
</div>

---

## الـ 17 استوديو المدمجة (إصدار v2.0)

1. **Load Bench & SQL Explain (جديد في v2.0)**: **مختبر ضغط HTTP متزامن (`devanvil load`)** لحساب RPS و P50/P90/P95/P99 ومخطط Histogram بحماية SSRF + **محلّل ومصوّر خطط استعلامات PostgreSQL و SQLite (`devanvil explain`)** لكشف Seq Scans و Disk Sorts وأخطاء التقدير تلقائيًا!
2. **Log Analyzer & Zero-Trust Plugins (جديد في v2.0)**: **محلّل ملفات NDJSON / Server Logs (`devanvil logs`)** مع توحيد بصمات الأخطاء (Error Fingerprinting) وحساب P95 وكشف الأسرار المسربة + **نظام إضافات محلية معزول بـ `node:vm` (`~/.devanvil/plugins`)** بدون صلاحيات ملفات أو شبكة وبمهلة 500ms.
3. **Workspaces, Import & MCP**: مساحات عمل متوافقة مع Git (`devanvil.json`) تدعم **`{{env.VAR}}`** و **`devanvil.local.json`** + تدقيق أسرار تلقائي + **نسخ مشفّرة `.anvil` (AES-256-GCM)** + **مشغّل اختبارات Collections مع Request Chaining و JUnit XML (`devanvil run`)** + استيراد **Postman/HAR/`.http`** + خادم **MCP (`devanvil mcp` — 14 أداة أوفلاين)**.
4. **TLS, GraphQL & WebSocket**: فاحص شهادات **X.509 / SSL** (أوفلاين PEM أو حي محمي بـ SSRF) + استوديو **GraphQL** مع Schema Introspection + مختبر **WebSocket (RFC 6455)**.
5. **OpenAPI -> Mock Server**: تحويل OpenAPI 3.x / Swagger إلى سيرفر Mock حي على `/mock/*` بضغطة زر.
6. **Secret & `.env` Guard**: فاحص أوفلاين لـ 18 نوعًا من الأسرار + **`devanvil scan --staged --sarif`** + `.devanvilignore` + `devanvil-ignore` + فاحص `.env`.
7. **LLM Token & Context Budget Studio**: تقدير أوفلاين للتوكنز وتكلفة Claude/GPT/Gemini/Llama مع ضغط السياق.
8. **API Studio**: عميل HTTP/HTTPS بدون قيود CORS + **Record-as-Mock** + **SSE Stream Tester (TTFT)** + متغيرات البيئة وتوليد كود بـ 4 لغات.
9. **Live Mock & SSE Webhooks**: سيرفر Mock ديناميكي + ملتقط Webhooks لحظي عبر SSE مع Replay -> API Studio.
10. **JWT Studio**: فك التشفير، تدقيق أمني آلي، توقيع/تحقق HS/RS/ES وتوليد مفاتيح.
11. **Crypto, Encoding & IDs**: تشفير AES-256-GCM، هاشات SHA/BLAKE2/HMAC، كلمات مرور CSPRNG، UUIDv7/ULID/NanoID و 10 ترميزات.
12. **Data Studio**: تحويل JSON ↔ YAML ↔ TOML ↔ CSV ↔ Query + **مستكشف شجرة JSON التفاعلي** + TypeScript & JSON Schema + JSONPath + SQL Formatter.
13. **Diff Studio**: مقارنة سطور LCS + مقارنة هيكلية ذكية للـ JSON.
14. **Regex & ReDoS Lab**: اختبار Regex مع كشف ReDoS وعزل `node:vm` بمهلة 250ms.
15. **Pipeline Lab**: ربط حتى 25 خطوة من 31 عملية مع وصفات جاهزة.
16. **Cron & Time Studio**: شرح وتوقع Cron + محوّل طوابع زمنية تلقائي.
17. **Network, Chmod & Color**: حاسبة CIDR، مصفوفة `chmod`، فاحص تباين WCAG 2.1 وأكواد HTTP.

---

## المعمارية والأمان والأداء

<div align="center">
  <img src="docs/architecture.png" alt="معمارية DevAnvil المكونة من 4 طبقات" width="100%" />
</div>

- **صفر مكتبات خارجية (`dependencies: {}`)** و **0 ثغرات** في `npm audit`.
- **حماية SSRF + DNS Pinning**، **Strict CSP بدون أي `innerHTML`**، حماية **Prototype Pollution**، وحماية **Slowloris** و **ReDoS**.
- **29/29 اختبار آلي ناجح** تشمل اختبارات اختراق أمني وتكامل SSE و CLI.
- نتائج قياس حقيقية (`npm run bench`): **279 ألف UUIDv7/ثانية**، **60 ألف فحص أسرار/ثانية**، **44 ألف تحقق JWT/ثانية**، و **17 ألف ملف OpenAPI/ثانية**.

---

<div align="center">
  <img src="docs/logo.png" alt="شعار DevAnvil الرسمي" width="84" />
  <br />
  إذا أعجبتك الأداة، لا تنسَ دعم المشروع بـ <strong>نجمة (Star ★)</strong> على GitHub ومشاركته مع فريقك!
</div>

</div>
