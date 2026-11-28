<div align="center" dir="rtl">

[English](README.md) · **العربية**

<img src="docs/hero-banner.png" alt="DevAnvil — استوديو مطورين محلي بالكامل بدون أي مكتبات خارجية" width="100%" />

<br />

[![Live Playground](https://img.shields.io/badge/Live_Playground-Try_in_Browser-f59e0b?style=for-the-badge)](https://abd77o.github.io/devanvil/)
[![Zero Runtime Deps](https://img.shields.io/badge/Runtime_Deps-0-10b981?style=for-the-badge)](package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge)](LICENSE)

**توقّف عن لصق الـ JWT ومفاتيح `.env` وملفات OpenAPI وسجلات الإنتاج في مواقع مليئة بالإعلانات والتتبع.**  
**DevAnvil** هو استوديو مطورين محلي **أوفلاين 100%** مع **صفر مكتبات تشغيل خارجية (`0 dependencies`)**، يجمع **14 أداة احترافية** في واجهة ويب سريعة + أداة سطر أوامر (CLI) + **خادم MCP لوكلاء الذكاء الاصطناعي** + مكتبة TypeScript SDK.

<br />

<img src="docs/demo.gif" alt="استعراض متحرك لأداة DevAnvil" width="92%" />

</div>

---

<div dir="rtl">

## جرّب فورًا في 10 ثوانٍ

### 1. تجربة فورية في المتصفح (بدون تثبيت)
👉 **[افتح DevAnvil Live Playground](https://abd77o.github.io/devanvil/)** — يعمل بالكامل داخل متصفحك بدون إرسال أي بيانات للإنترنت.

### 2. التثبيت المحلي بسطر واحد (Linux / macOS — Node.js 20+)

```bash
curl -fsSL https://raw.githubusercontent.com/abd77o/devanvil/main/install.sh | bash
devanvil serve
```

### 3. التشغيل عبر Docker Compose المُحصّن

```bash
git clone https://github.com/abd77o/devanvil.git && cd devanvil
docker compose up -d
```

ثم افتح **`http://127.0.0.1:4321`** واضغط **`⌘K`** أو **`Ctrl+K`** للتنقل الفوري بين الاستوديوهات.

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

## الـ 14 استوديو المدمجة (إصدار v1.2)

1. **Workspaces, Import & MCP (جديد في v1.2)**: مساحات عمل محلية متوافقة مع Git (`devanvil.json`) لحفظ المجموعات والمتغيرات (`{{VAR}}`) والـ Mocks، مع **استيراد Postman v2.1 و HAR 1.2 و `.http`** بضغطة زر، وإعداد فوري لخادم **MCP (`devanvil mcp`)** لربط **Claude Code / Claude Desktop / Cursor / Windsurf** بـ 11 أداة أوفلاين.
2. **OpenAPI -> Mock Server**: الصق أي ملف OpenAPI 3.x / Swagger (YAML أو JSON) وحوّله بضغطة زر إلى سيرفر Mock حقيقي يعمل على `/mock/*` — أو من الطرفية بـ `devanvil openapi spec.yaml --serve`.
3. **Secret & `.env` Guard**: فاحص أوفلاين يكتشف **18 نوعًا من الأسرار والمفاتيح المسربة** + تحليل Entropy، مع **فحص المستودع بالكامل مع احترام `.gitignore` وتقارير SARIF 2.1.0 (`devanvil scan . --sarif`)**، وإخفاء فوري بضغطة زر، وفاحص فروقات `.env` مقابل `.env.example`.
4. **LLM Token & Context Budget Studio**: تقدير أوفلاين للتوكنز (يدعم العربية والإنجليزية والكود) وتكلفة أشهر النماذج (Claude 4, GPT-4.1, Gemini 2.5, Llama 3.3) مع أداة ضغط السياق.
5. **API Studio**: عميل HTTP/HTTPS بدون قيود CORS مع **تسجيل الردود كـ Live Mock تلقائيًا**، **فاحص بث SSE المباشر (مع قياس TTFT)**، متغيرات البيئة `{{VAR}}`، مساعد المصادقة، استيراد cURL وتوليد كود بـ 4 لغات.
6. **Live Mock & SSE Webhooks**: سيرفر Mock ديناميكي + ملتقط Webhooks لحظي عبر SSE مع زر **Replay -> API Studio**.
7. **JWT Studio**: فك التشفير، تدقيق أمني آلي، وتوقيع/تحقق **HS256/384/512, RS256, ES256** وتوليد مفاتيح RSA/EC.
8. **Crypto, Encoding & IDs**: تشفير **AES-256-GCM**، هاشات SHA/BLAKE2/HMAC، مولد كلمات مرور CSPRNG، و **UUIDv7 / ULID / NanoID** و 10 ترميزات.
9. **Data Studio**: تحويل ثنائي بين **JSON ↔ YAML ↔ TOML ↔ CSV ↔ Query**، **مستكشف شجرة JSON التفاعلي مع نسخ JSONPath بضغطة زر**، توليد TypeScript & JSON Schema، محرك JSONPath ومنسّق SQL.
10. **Diff Studio**: مقارنة سطور عالية السرعة + مقارنة هيكلية ذكية للـ JSON.
11. **Regex & ReDoS Lab**: اختبار التعبيرات النمطية مع فحص ReDoS الثابت وعزل التنفيذ داخل `node:vm` بمهلة 250ms.
12. **Pipeline Lab**: ربط حتى 25 خطوة معالجة من أصل 31 عملية (منها `redact_secrets` و `json_to_yaml`) مع وصفات جاهزة.
13. **Cron & Time Studio**: شرح وتوقع مواعيد Cron القادمة + محوّل طوابع زمنية تلقائي.
14. **Network, Chmod & Color**: حاسبة شبكات IPv4 CIDR، مصفوفة صلاحيات Linux `chmod`، فاحص تباين الألوان WCAG 2.1 ومرجع أكواد HTTP.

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
