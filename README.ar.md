<div align="center" dir="rtl">

[English](README.md) · **العربية**

<img src="docs/hero-banner.png" alt="DevAnvil — استوديو مطورين محلي بالكامل بدون أي مكتبات خارجية" width="100%" />

<br />

[![Live Playground](https://img.shields.io/badge/Live_Playground-Try_in_Browser-f59e0b?style=for-the-badge)](https://abd77o.github.io/devanvil/)
[![npm](https://img.shields.io/npm/v/devanvil?style=for-the-badge&color=cb3837&label=npm)](https://www.npmjs.com/package/devanvil)
[![Tests Passing](https://img.shields.io/badge/tests-111%2F111%20passing-10b981?style=for-the-badge)](tests/)
[![Zero Runtime Deps](https://img.shields.io/badge/Runtime_Deps-0-10b981?style=for-the-badge)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge)](LICENSE)

**توقّف عن لصق الـ JWT ومفاتيح `.env` وملفات OpenAPI وسجلات الإنتاج في مواقع مليئة بالإعلانات والتتبع.**  
**DevAnvil v2.2** هو منصة مطورين محلية **أوفلاين 100%** مع **صفر مكتبات تشغيل خارجية (`0 dependencies`)**، تجمع **18 استوديو احترافيًا** + **خادم MCP لوكلاء الذكاء الاصطناعي (16 أداة)** + **كاشف OpenAPI Contract Drift + مسجّل ترافيك API** + **محلّل OAuth2 PKCE و Protobuf الثنائي** + **اختبار ضغط HTTP ببوابات CI** + **محلل SQL EXPLAIN** + **محلل Logs** + **إضافات محلية معزولة بـ Worker Threads + VM**!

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

### 3. التثبيت المحلي بسطر واحد (مثبّت على الإصدار مع تحقق SHA-256) أو عبر Docker المُحصّن

```bash
curl -fsSL https://raw.githubusercontent.com/abd77o/devanvil/v2.2.0/install.sh | bash
# أو Docker (مع ملاحظة ربط Volume قابل للكتابة عند استخدام --workspace مع read_only: true):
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

## الـ 18 استوديو المدمجة (إصدار v2.2)

1. **Contract, Auth & Protobuf (منذ v2.1)**: **كاشف OpenAPI Contract Drift (`devanvil drift`)** بمقياس توافق 0–100 وبوابات CI + **مسجّل الترافيك الحي -> OpenAPI 3.0.3 / Mocks / Collection** (مع إخفاء الترويسات الحساسة تلقائيًا) + **مختبر OAuth 2.0 / OIDC PKCE (`devanvil pkce`)** + **فك تشفير Protobuf الثنائي الخام مع `.proto` Mapper (`devanvil proto`)**!
2. **Load Bench & SQL Explain**: **مختبر ضغط HTTP متزامن (`devanvil load`)** مع بوابات CI (`--max-p95` / `--min-rps` / `--max-error-rate`) لحساب RPS و P50/P90/P95/P99 ومخطط Histogram بحماية SSRF + **محلّل ومصوّر خطط استعلامات PostgreSQL و SQLite (`devanvil explain`)** لكشف Seq Scans و Disk Sorts وأخطاء التقدير تلقائيًا!
3. **Log Analyzer & Zero-Trust Plugins**: **محلّل ملفات NDJSON / Server Logs (`devanvil logs`)** مع توحيد بصمات الأخطاء (Error Fingerprinting) وحساب P95 وكشف الأسرار المسربة + **نظام إضافات محلية معزول بـ `worker_threads + node:vm` (`~/.devanvil/plugins`)** بدون صلاحيات ملفات أو شبكة (سقف 48MB ومهلة 500ms).
4. **Workspaces, Import & MCP**: مساحات عمل متوافقة مع Git (`devanvil.json`) تدعم **`{{env.VAR}}`** و **`devanvil.local.json`** + تدقيق أسرار تلقائي + **نسخ مشفّرة `.anvil` (AES-256-GCM)** + **مشغّل اختبارات Collections مع Request Chaining و JUnit XML (`devanvil run`)** + استيراد **Postman/HAR/`.http`** + خادم **MCP (`devanvil mcp` over `stdio` و `POST /mcp` Streamable HTTP — 16 أداة أوفلاين)**.
5. **TLS, GraphQL & WebSocket**: فاحص شهادات **X.509 / SSL** (أوفلاين PEM أو حي محمي بـ SSRF) + استوديو **GraphQL** مع Schema Introspection + مختبر **WebSocket (RFC 6455)**.
6. **OpenAPI -> Mock Server**: تحويل OpenAPI 3.x / Swagger إلى سيرفر Mock حي على `/mock/*` بضغطة زر.
7. **Secret & `.env` Guard**: فاحص أوفلاين لـ 18 نوعًا من الأسرار + **`devanvil scan --staged --sarif`** + `.devanvilignore` + `devanvil-ignore` + فاحص `.env`.
8. **LLM Token & Context Budget Studio**: تقدير أوفلاين للتوكنز وتكلفة Claude/GPT/Gemini/Llama مع ضغط السياق.
9. **API Studio**: عميل HTTP/HTTPS بدون قيود CORS + **Record-as-Mock** + **Multipart Builder** + **SSE Stream Tester (TTFT)** + متغيرات البيئة وتوليد كود بـ 4 لغات.
10. **Live Mock & SSE Webhooks**: سيرفر Mock ديناميكي + ملتقط Webhooks لحظي عبر SSE مع Replay -> API Studio.
11. **JWT Studio**: فك التشفير، تدقيق أمني آلي، توقيع/تحقق HS/RS/ES وتوليد مفاتيح.
12. **Crypto, Encoding & IDs**: تشفير AES-256-GCM، هاشات SHA/BLAKE2/HMAC، كلمات مرور CSPRNG، UUIDv7/ULID/NanoID و 10 ترميزات.
13. **Data Studio**: تحويل ثنائي الاتجاه **JSON ↔ YAML ↔ TOML ↔ CSV ↔ XML ↔ Query** + **مستكشف شجرة JSON التفاعلي** + TypeScript & JSON Schema + JSONPath + SQL Formatter.
14. **Diff Studio**: مقارنة سطور LCS + مقارنة هيكلية ذكية للـ JSON.
15. **Regex & ReDoS Lab**: اختبار Regex مع كشف ReDoS وعزل `node:vm` بمهلة 250ms.
16. **Pipeline Lab**: ربط حتى 25 خطوة من 31 عملية مع وصفات جاهزة.
17. **Cron & Time Studio**: شرح وتوقع Cron + محوّل طوابع زمنية تلقائي.
18. **Network, Chmod & Color**: حاسبة CIDR، مصفوفة `chmod`، فاحص تباين WCAG 2.1 وأكواد HTTP.

---

## المعمارية والأمان والأداء

<div align="center">
  <img src="docs/architecture.png" alt="معمارية DevAnvil المكونة من 4 طبقات" width="100%" />
</div>

### الأمان بالتصميم (التفاصيل الكاملة في [SECURITY.md](SECURITY.md) · [المعمارية](docs/architecture.md) · [مرجع API](docs/API_REFERENCE.md) · [دليل الإضافات](docs/PLUGINS.md) · [بوابات الجودة](docs/QUALITY_GATES.md) · [دليل الإصدار](docs/RELEASE.md))

- **صفر مكتبات تشغيل خارجية (`dependencies: {}`)** و **0 ثغرات** في `npm audit`.
- **حماية شاملة ضد DNS Rebinding و CSRF وعزل `process.env` ومصادقة اختيارية**:
  - يرتبط بـ `127.0.0.1` افتراضيًا مع فحص صارم لترويسة `Host` (`--allow-host`) عبر كل مسارات `/api/*` و `/mcp` و `/mock/*` و `/hook/*`، وفحص `Origin` على `/api/*` و `/mcp` وطلبات المتصفح لـ `/hook/*`.
  - يعزل متغيرات بيئة النظام (`process.env`) عن طلبات HTTP افتراضيًا (ولا تُفعّل إلا صراحةً عبر `--allow-process-env` أو قائمة محددة `--env-allow`).
  - يقيّد `devanvil_scan_directory` عبر HTTP `/mcp` داخل مجلد مساحة العمل فقط (ويعطّله تمامًا عند الربط على `0.0.0.0` بدون `--auth-token`).
  - يدعم حماية التوكن (`--auth-token auto` أو `DEVANVIL_AUTH_TOKEN`) بمقارنة زمنية ثابتة، مع نافذة مصادقة داخلية نظيفة (بدون `window.prompt`) ودعم `?token=` لبث Webhooks عبر SSE.
- **حماية SSRF + تثبيت الـ IP المزدوج (Dual-Stack IPv6→IPv4 Pinning)**: يحظر الشبكات الخاصة و `169.254.169.254`، ويزيل `Authorization`/`Cookie` عند إعادة التوجيه عبر نطاقات مختلفة (RFC 9110) مع عرض تحذير واضح للمطور في API Studio.
- **سقوف صارمة للذاكرة وحماية الاستقرار**: سقف `64 KB` لكل Webhook و `8 MB` إجماليًا مع إغلاق فوري لاتصالات SSE، سقف `256 KB` لمسارات Mock مع تنقيح تلقائي للأسرار في `recordAsMock`، سقف `4 MB` لمنع التضخم الأسي في Pipelines، دعم استيراد HAR حتى `25 MB`، وتنقيح استجابات الخطأ `500` دون تسريب مسارات النظام (مع `--verbose` لتسجيل التفاصيل في `stderr`).
- **111/111 اختبار آلي ناجح** عبر 19 حزمة تشمل اختبارات اختراق أمني، تحصين وموثوقية، تحقق DOM/UI للـ 18 استوديو، وتكامل MCP و SSE و CLI و Playwright E2E.

### قياسات الأداء الحقيقية (`npm run bench`)

| العملية | السرعة (ops/sec) |
| --- | ---: |
| توليد معرّفات `UUIDv7` (RFC 9562) | **~279,000 / ثانية** |
| فحص وتنقيح الأسرار أوفلاين (`scanSecrets`) | **~60,000 / ثانية** |
| التحقق من تواقيع `JWT HS256` | **~44,000 / ثانية** |
| تحليل مواصفات `OpenAPI 3.0 YAML` وتوليد Mocks | **~17,000 / ثانية** |

### المساهمة وخارطة الطريق

تعرّف على [خارطة الطريق (ROADMAP.md)](docs/ROADMAP.md) ودليل المساهمة [CONTRIBUTING.md](CONTRIBUTING.md). نرحّب بالمساهمات في الاستوديوهات الجديدة، اختبارات الأداء، التوثيق، والتدقيق الأمني!

---

## الترخيص

مُرخّص تحت [رخصة MIT](LICENSE) © 2026 [abd77o](https://github.com/abd77o).

---

<div align="center">
  <img src="docs/logo.png" alt="شعار DevAnvil الرسمي" width="84" />
  <br />
  إذا أعجبتك الأداة، لا تنسَ دعم المشروع بـ <strong>نجمة (Star ★)</strong> على GitHub ومشاركته مع فريقك!
</div>

</div>
