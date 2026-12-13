import JSZip from 'jszip';
import { PDFDocument, rgb } from 'pdf-lib';
import { writeFile } from 'node:fs/promises';

const stories = [
  [
    'جایی میان کاج‌ها',
    'روایت‌های لوما',
    [
      [
        'آغاز راه',
        'به آخرین خانه که رسیدم، جاده تمام شد. دو رد باریک چرخ در گل مانده بود و میان آن‌ها علف‌هایی به سبزی شیشهٔ بطری قد کشیده بودند. از آنجا به بعد باید راه را از روی صدای آب پیدا می‌کردم.',
        'پیرمردی که صبح مرا تا پیچ ده رسانده بود، گفته بود هر وقت صدای آب را گم کردی، همان‌جا بایست. فکر کرده بودم منظورش این است که نفس تازه کنم.',
        'حالا میان کاج‌ها ایستاده بودم. باد از میان سوزن‌های خیس می‌گذشت و صدای هر چیز دیگری را می‌برد. کوله را زمین گذاشتم. از دور صدای افتادن یک میوهٔ کاج آمد و بعد، از جایی درست زیر پایم، صدایی شبیه ورق زدن کتاب.',
      ],
      [
        'زیر سنگ‌ها',
        'آب زیر سنگ‌ها می‌رفت. دستم را در شکاف باریکی فرو بردم و سرمایش تا شانه‌ام دوید. جوی را تا جایی دنبال کردم که از خاک بیرون می‌زد و آسمان را در خودش می‌گرفت.',
        'در ساحل کوچک آن، قایقی از کاغذ زرد به گِل نشسته بود. با نوک شاخه آزادش کردم. چند بار دور خودش چرخید و بعد راهش را میان ریشه‌های درخت‌ها پیدا کرد.',
        'روی یکی از بادبان‌ها چیزی نوشته بودند. خم شدم و پیش از آنکه قایق به پیچ رود برسد، تنها یک کلمه را خواندم. نام من بود.',
      ],
      [
        'خانه',
        'بعدازظهر، سقف شیروانی را دیدم. خواهرم کنار ایوان روی چهارپایهٔ قدیمی نشسته بود و از دفتر زرد پدرمان صفحه‌ای جدا می‌کرد. تمام ایوان پر از قایق‌های کاغذی بود.',
        'گفت «می‌دانستم بالاخره یکی‌شان را می‌بینی.» پرسیدم چند تا فرستاده. به رود نگاه کرد. «از روزی که نوشتی برمی‌گردی، هر صبح یکی.»',
        'کوله را روی پله گذاشتم. آخرین قایق را با هم ساختیم و این بار روی بادبانش، به خط هر دوی ما، نوشتیم خانه.',
      ],
    ],
  ],
  [
    'معماری سکوت',
    'جستارهای لوما',
    [
      [
        'یک اتاق خالی',
        'وقتی آخرین صندلی را از اتاق بیرون بردیم، صدای قدم‌هایمان عوض شد. ناگهان می‌شد فاصلهٔ دو دیوار را با گوش اندازه گرفت. خانه از همیشه بزرگ‌تر شده بود.',
        'ما اتاق را با اشیا به یاد می‌آوریم. جای پیانو، کتابخانهٔ کوتاه زیر پنجره و میزی که از راهرو به زحمت گذشته بود. اما اگر چشم‌هایمان را ببندیم، اتاق دیگری از همان خانه پیدا می‌شود. در آن اتاق، پرده صدای خیابان را نرم می‌کند و فرش، قدم‌های دیرهنگام را می‌پوشاند.',
      ],
      [
        'پنجره',
        'در خانهٔ مادربزرگم، درهای چوبی هر کدام آهنگ خودش را داشت. او از پشت دیوار می‌فهمید کدام‌یک از ما به حیاط رفته است. از میان همهٔ آن صداها، صدای باز شدن پنجرهٔ رو به باغ را دوست داشتم.',
        'سکوت آن خانه اندازه داشت. از لبهٔ قالی تا زیر پنجره امتداد می‌یافت و هر روز عصر، با کشیده شدن پرده، چند قدم به خیابان نزدیک‌تر می‌شد.',
      ],
    ],
  ],
  [
    'نقشهٔ ستارگان',
    'دفتر علم لوما',
    [
      [
        'آسمان در حرکت',
        'اگر در یک شب صاف دوربینی را ثابت رو به شمال قرار دهیم و چند ساعت از آسمان عکس بگیریم، ستاره‌ها روی تصویر کمان‌هایی روشن رسم می‌کنند. این کمان‌ها اثر چرخش زمین‌اند. هرچه ستاره به قطب آسمان نزدیک‌تر باشد، دایره‌ای که روی عکس می‌کشد کوچک‌تر است.',
        'در نیمکرهٔ شمالی، ستارهٔ قطبی نزدیک این مرکز دیده می‌شود. دریانوردان با اندازه‌گیری ارتفاع آن از افق، عرض جغرافیایی خود را به‌تقریب به دست می‌آوردند.',
      ],
      [
        'نورهای دور',
        'وقتی به ستاره‌ای در فاصلهٔ ده سال نوری نگاه می‌کنیم، نوری را می‌بینیم که ده سال پیش راه افتاده است. این فاصله را با زمانی بیان می‌کنیم که نور برای پیمودنش لازم دارد.',
        'دو ستاره که روی نقشه کنار هم دیده می‌شوند، ممکن است در عمق آسمان صدها سال نوری از یکدیگر دور باشند. صورت‌های فلکی نقشه‌هایی‌اند که از جای ما در فضا معنا پیدا می‌کنند.',
      ],
    ],
  ],
];

export async function samples() {
  for (const [index, [title, author, chapters]] of stories.entries()) {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file(
      'META-INF/container.xml',
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    );
    let items = '',
      refs = '',
      links = '';
    chapters.forEach(([heading, ...paragraphs], i) => {
      const file = 'p' + i + '.xhtml';
      zip.file(
        file,
        '<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl" lang="fa"><head><title>' +
          heading +
          '</title></head><body><h1>' +
          heading +
          '</h1><p>' +
          paragraphs.join('</p><p>') +
          '</p></body></html>',
      );
      items += '<item id="p' + i + '" href="' + file + '" media-type="application/xhtml+xml"/>';
      refs += '<itemref idref="p' + i + '"/>';
      links += '<li><a href="' + file + '">' + heading + '</a></li>';
    });
    zip.file(
      'nav.xhtml',
      '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>' +
        title +
        '</title></head><body><nav epub:type="toc"><ol>' +
        links +
        '</ol></nav></body></html>',
    );
    zip.file(
      'book.opf',
      '<package version="3.0" unique-identifier="uid" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">org.luma.story.' +
        index +
        '</dc:identifier><dc:title>' +
        title +
        '</dc:title><dc:language>fa</dc:language><dc:creator>' +
        author +
        '</dc:creator><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/>' +
        items +
        '</manifest><spine>' +
        refs +
        '</spine></package>',
    );
    await writeFile('dist/' + index + '.epub', await zip.generateAsync({ type: 'nodebuffer' }));
  }
  const doc = await PDFDocument.create();
  doc.setTitle('Tidal Notes');
  doc.setAuthor('Luma Field Guides');
  for (const [i, [heading, body]] of [
    [
      'The edge of the sea',
      'Walk the same beach at sunrise on two consecutive days and the water may meet you in a different place. Look for a dark band of seaweed, driftwood and shells. This is the wrack line, a record of how far the water travelled.',
    ],
    [
      'A moving clock',
      'The pull of the Moon and the Sun shapes the tides. Many coasts have two high tides in a lunar day, which lasts about 24 hours and 50 minutes. Local geography changes their timing and height.',
    ],
    [
      'A small observatory',
      'Choose a fixed point above the shore. Sketch the edge of the water at the same hour over a week. Include the weather, the shape of the Moon and one permanent landmark in every drawing.',
    ],
  ].entries()) {
    const page = doc.addPage([480, 640]);
    const ink = rgb(0.07, 0.22, 0.28);
    page.drawRectangle({ width: 480, height: 640, color: rgb(0.98, 0.96, 0.89) });
    page.drawCircle({ x: 330, y: 460, size: 65, color: rgb(0.94, 0.48, 0.28) });
    for (let n = 0; n < 16; n++)
      page.drawLine({
        start: { x: 45, y: 440 - n * 6 },
        end: { x: 435, y: 460 - n * 8 },
        color: ink,
        thickness: 2,
      });
    page.drawText('TIDAL NOTES     /     0' + (i + 1), { x: 45, y: 574, size: 12, color: ink });
    page.drawText(heading, { x: 45, y: 270, size: 31, color: ink });
    page.drawText(body, { x: 45, y: 215, maxWidth: 380, lineHeight: 24, size: 16, color: ink });
  }
  await writeFile('dist/3.pdf', await doc.save());
}
