# لوما · Luma

کتاب‌خوان محلی فارسی و انگلیسی برای ویندوز و مک، با کتابخانهٔ شخصی و دستیار اختیاری هوش مصنوعی.

## مطالعه

از «افزودن کتاب» استفاده کنید یا فایل‌های EPUB و PDF را روی کتابخانه رها کنید. لوما یک کپی محلی از هر فایل نگه می‌دارد. دکمهٔ سه‌نقطه برای حذف نسخهٔ کتابخانه و ثبت پایان مطالعه است. نمونه‌های آغازین، سه داستان و جستار کوتاه فارسی و یک PDF انگلیسی، در زمان ساخت تولید می‌شوند.

- با Ctrl یا Cmd و کلید O کتاب اضافه کنید. کلید F با همان میان‌بر، در کتابخانه یا متن کتاب جست‌وجو می‌کند.
- برای هایلایت، متن را انتخاب کنید و ماژیک را بزنید. با زدن ماژیک بدون انتخاب متن، فهرست هایلایت‌ها باز می‌شود.
- کلیدهای چپ و راست به بخش بعد و قبل می‌روند. Escape پنجرهٔ باز را می‌بندد یا به کتابخانه برمی‌گردد.
- خوانش صوتی به صدای محلی زبان متن نیاز دارد. PDF اسکن‌شده برای جست‌وجو و ترجمه به لایهٔ متنی نیاز دارد.

## دستیار

در «اتصال هوش مصنوعی» سرویس را انتخاب و کلید شخصی خود را وارد کنید. برای استفادهٔ موقت، یادآوری کلید را خاموش کنید. آزمایش اتصال یک پیام کوتاه به همان سرویس می‌فرستد. درخواست‌ها ممکن است هزینه داشته باشند. برنامه با انتخاب «شروع» متن بخش EPUB یا صفحهٔ PDF انتخابی را برای خلاصه یا ترجمه به ارائه‌دهنده می‌فرستد. سرویس‌ها شامل NVIDIA، Gemini، DeepSeek و OpenAI هستند. امکان تغییر نام مدل در تنظیمات وجود دارد.

کتاب‌ها، پیشرفت، نشانک‌ها، هایلایت‌ها و پیش‌نویس‌ها در IndexedDB نمایهٔ برنامه روی دستگاه هستند. کلیدها در صورت انتخاب یادآوری با Electron safeStorage در نمایهٔ کاربر ذخیره می‌شوند. حذف کتاب، نسخهٔ محلی و یادداشت‌ها و پیش‌نویس‌های مرتبط را حذف می‌کند. خروجی متنی دلخواه را پیش از حذف کتاب ذخیره کنید.

## Development

Use Node.js 22.12+ and npm on Windows or macOS.

```sh
npm ci
npm start
npm test
npm run make
```

The smoke test opens a temporary Electron profile, exercises both formats and simulates provider replies locally. The renderer uses PDF.js and a restricted EPUB renderer based on JSZip. EPUB presentation is reflowed using reader typography. It supports text, internal section links and local raster images. Fixed layout, scripted books, DRM, password-protected PDFs and OCR are outside this version. Imports are limited to 300 MiB per file.

Electron Forge writes native packages under `out/make`. GitHub Actions can build Windows x64, Apple Silicon and Intel macOS artifacts manually or on a version tag. Configure signing and macOS notarization for a public release. The default builds are unsigned.

The original source, artwork and sample books are MIT licensed. Third-party notices are collected in `dist/NOTICES.txt` at build time. Imported books belong to the user’s local profile.