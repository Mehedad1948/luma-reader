const { app, clipboard } = require('electron');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'luma-test-'));
app.setPath('userData', profile);
app.setPath('home', profile);
assert.equal(app.getPath('home'), profile);
process.env.CODEX_HOME = path.join(profile, '.codex');
process.env.CLAUDE_CONFIG_DIR = profile;
// Intercept all model calls in this process. No provider account is used.
let calls = 0;
let malformed = false;
let failSummary = false;
let summaryInstruction = '';
global.fetch = async (url, options) => {
  assert.equal(new URL(url).hostname, 'integrate.api.nvidia.com');
  const { messages } = JSON.parse(options.body);
  const [instruction, input] = messages;
  if (instruction.content.startsWith('Summarize')) {
    summaryInstruction = instruction.content;
    if (failSummary) return new Response(null, { status: 429 });
  }
  calls++;
  const message = input.content;
  if (message.startsWith('{"glossary":')) {
    if (malformed) return Response.json({ choices: [{ message: { content: '{}' } }] });
    const { units } = JSON.parse(message);
    const translations = units.map(({ id }) => ({ id, text: 'ترجمهٔ آزمایشی بند ' + id }));
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ translations: translations.reverse() }) } }],
    });
  }
  return Response.json({
    choices: [
      {
        message: {
          content:
            message === 'Hello'
              ? 'OK'
              : '## مسیر رودخانه\n\nراوی با دنبال کردن **صدای آب** به جویباری میان درختان می‌رسد. کنار جویبار، قایقی کاغذی به گِل نشسته است.\n\n- قایق را با شاخه‌ای آزاد می‌کند.\n- روی بادبان قایق نام خودش را می‌بیند.\n\nخروجی آزمایشی ' +
                calls,
        },
      },
    ],
  });
};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
app.once('browser-window-created', (_, win) => {
  const wc = win.webContents;
  wc.setBackgroundThrottling(false);
  const exceptions = [];
  wc.on('console-message', (info) => {
    if (info.message.startsWith('Uncaught')) exceptions.push(info.message);
    console.log(info.level, info.message.slice(0, 320), info.lineNumber);
  });
  wc.on('did-fail-load', (_, code, msg) => console.error(code, msg));
  wc.once('did-finish-load', async () => {
    const exec = (js) =>
      wc.executeJavaScript(js, true).catch((e) => {
        console.error(js);
        throw e;
      });
    async function until(js) {
      for (let n = 0; n < 420; n++) {
        if (await exec(js)) return;
        await delay(120);
      }
      console.log(await exec("document.body.innerText.slice(0,350)+' '+el('page').innerHTML.slice(0,200)"));
      throw Error('Timed out: ' + js);
    }
    async function importBooks(files) {
      wc.debugger.attach('1.3');
      const { root } = await wc.debugger.sendCommand('DOM.getDocument');
      const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '#files',
      });
      await wc.debugger.sendCommand('DOM.setFileInputFiles', {
        nodeId,
        files,
      });
      wc.debugger.detach();
    }
    const snap = async (name) => {
      try {
        await delay(300);
        const pic = await wc.capturePage(undefined, { stayHidden: true, stayAwake: true });
        fs.writeFileSync('out/' + name + '.png', pic.resize({ width: 1060 }).toPNG());
      } catch {
        console.log('no snapshot', name);
      }
    };
    try {
      fs.mkdirSync('out', { recursive: true });
      await exec('window.el=id=>document.getElementById(id);true');
      console.log('loaded');
      await delay(2100);
      await snap('shelf');
      await until("document.querySelectorAll('.card').length===2");
      assert(await exec("el('shelf').innerText.includes('Kahlil Gibran')"));
      await exec("el('resume').click()");
      await until("el('page').querySelector('.tr-line')?.textContent === 'دربارهٔ عشق'");
      assert.equal(await exec("el('page').querySelectorAll('.tr-line:not(.untranslated)').length"), 5);
      await exec("el('languageMode').value='source';el('languageMode').dispatchEvent(new Event('change'))");
      await until("document.querySelector('#page article[lang=en]')?.textContent.includes('For love is sufficient unto love.')");
      await snap('gibran');
      await exec("el('back').click()");
      await exec("[...document.querySelectorAll('.book')].find(b=>b.title.includes('Nic dwa razy')).click()");
      await until("el('page').querySelector('.tr-line')?.textContent.includes('ویسواوا شیمبورسکا')");
      const { id: samplePdf } = require('./sample-books.json').find(({ file }) => file.endsWith('.pdf'));
      const pdfTranslations = await exec(`window.luma.index({ action:'translation', op:'progress', id:${JSON.stringify(samplePdf)} })`);
      assert.deepEqual(pdfTranslations.value, [0, 1, 2].map((part) => ({ part, done: 1, total: 1 })));
      await exec("el('languageMode').value='source';el('languageMode').dispatchEvent(new Event('change'))");
      await until("!!document.querySelector('.pdf canvas')");
      await exec("el('back').click()");
      await importBooks([path.resolve('test/fixtures/pines.epub')]);
      await until("!el('add').disabled && document.querySelectorAll('.card').length===3");
      await exec(`window.pickFormat=format=>el('formatFilters').querySelector('[data-format="'+format+'"]').click();
        pickFormat('PDF')`);
      assert(await exec("!el('hero').hidden && el('shelf').querySelectorAll('.book').length===1"));
      assert(await exec("el('shelf').innerText.includes('Wisława Szymborska')"));
      await exec("el('query').value='کاج';el('query').dispatchEvent(new Event('input'))");
      assert.equal(await exec("el('shelf').querySelectorAll('.book').length"), 0);
      await exec("pickFormat('EPUB')");
      assert(await exec("el('shelf').querySelector('.book')?.title.includes('کاج') && el('formatFilters').querySelector('[aria-pressed=true]').dataset.format==='EPUB'"));
      await exec("pickFormat('all')");
      assert(await exec("el('query').value==='کاج' && el('shelf').querySelectorAll('.book').length===1"));
      await exec("el('query').value='';el('query').dispatchEvent(new Event('input'))");
      assert(await exec("!el('hero').hidden && el('shelf').querySelectorAll('.book').length===3 && el('formatFilters').querySelector('[aria-pressed=true]').dataset.format==='all'"));
      console.log(await exec("el('shelf').innerText"));
      await exec("document.querySelector('.card .more').click()");
      assert(await exec("el('panel').open && el('inside').children.length===3 && [...el('inside').children].every(button=>button.matches('button') && button.querySelector('svg'))"));
      await exec("el('panel').close();document.querySelector('.card .book-research').click()");
      assert(await exec("!el('settings').hidden && el('sourceFilter').value===document.querySelector('.card .book').title"));
      await exec("el('leaveSettings').click()");
      await until("el('settings').hidden && !el('shelfView').hidden");
      await exec("document.querySelector('.book[title*=کاج]').click()");
      await until("!!document.querySelector('#page article h1')");
      await exec("el('next').click()");
      await until("document.querySelector('#page article h1')?.textContent.includes('سنگ')");
      await snap('epub');
      await exec(`window.selectPiece=(target,n=21)=>{
        const text=document.querySelector(target).firstChild;
        const r=new Range();r.setStart(text,0);r.setEnd(text,Math.min(text.length,n));
        getSelection().removeAllRanges();getSelection().addRange(r);
      };
      window.hoverInk=key=>{
        const rect=[...CSS.highlights.get(key)][0].getClientRects()[0];
        el('viewport').dispatchEvent(new PointerEvent('pointermove',{clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2}));
        return !el('selectionBar').hidden;
      };
      window.ink=key=>el('selectionBar').querySelector('[data-color='+key+']').click();
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.copied=t}}, configurable:true});
      selectPiece('#page article p')`);
      await until("!el('selectionBar').hidden");
      await snap('palette');
      const selectedText = await exec('getSelection().toString()');
      await exec("ink('mint')");
      await delay(120);
      assert(await exec("hoverInk('mint')"), 'hover should show toolbar');
      await snap('hover');
      // The toolbar can time out while capturePage waits for the compositor.
      await exec("hoverInk('mint');ink('rose')");
      assert(await exec("!CSS.highlights.has('mint')&&hoverInk('rose')"));
      await exec("el('selectionBar').querySelector('.copyText').click()");
      assert.equal(await exec('window.copied'), selectedText);
      await exec("hoverInk('rose');el('selectionBar').querySelector('.eraseNote').click()");
      assert(await exec("!CSS.highlights.has('rose')"));
      assert.equal(await exec("el('selectionBar').querySelector('.copyText').textContent.trim()"), '');
      await exec("selectPiece('#page article p')");
      await until("!el('selectionBar').hidden");
      await exec(`(async () => {
        el('selectionBar').querySelector('.addNote').click();
        const form = el('panel').querySelector('form');
        form.querySelector('textarea').value = 'یادداشت آزمایشی';
        form.requestSubmit();
        const db = await new Promise(resolve => {
          const request = indexedDB.open('luma');
          request.onsuccess = () => resolve(request.result);
        });
        const books = await new Promise(resolve => {
          const request = db.transaction('books').objectStore('books').getAll();
          request.onsuccess = () => resolve(request.result);
        });
        db.close();
        window.savedNote = books.flatMap(book => book.notes || []).find(note => note.comment === 'یادداشت آزمایشی');
      })()`);
      assert.equal(await exec('window.savedNote.text'), selectedText);
      assert(await exec("!el('notesPane').hidden && el('notesPane').textContent.includes('یادداشت آزمایشی')"));
      await exec("el('back').click(); document.querySelector('[data-filter=highlights]').click()");
      assert.equal(await exec("el('shelf').querySelectorAll('.book').length"), 1);
      await exec("el('shelf').querySelector('.book').click()");
      await until("!el('highlightsPane').hidden && !!el('highlightsPane').querySelector('.highlight-row')");
      await exec("el('back').click(); document.querySelector('[data-filter=notes]').click()");
      assert.equal(await exec("el('shelf').querySelectorAll('.book').length"), 1);
      await exec("pickFormat('PDF')");
      assert.equal(await exec("el('shelf').querySelectorAll('.book').length"), 0);
      await exec("pickFormat('all')");
      assert.equal(await exec("el('shelf').querySelectorAll('.book').length"), 1);
      await snap('library-notes');
      await exec("el('shelf').querySelector('.book').click()");
      await until("!el('notesPane').hidden && el('notesPane').textContent.includes('یادداشت آزمایشی')");
      await exec("el('back').click(); document.querySelector('[data-filter=all]').click(); [...el('shelf').querySelectorAll('.book')].find(b=>b.title.includes('کاج')).click()");
      await until("el('reader').hidden === false && !!el('page').querySelector('article')");
      await exec("el('toc').click(); el('notesTab').click()");
      assert(await exec("el('sidebar').getBoundingClientRect().left >= el('viewport').getBoundingClientRect().right"));
      const sidebarWidth = await exec("el('sidebar').offsetWidth");
      const dragSidebar = async (delta) => {
        const { x, y } = await exec(`(() => {
          const grip = el('sidebarGrip').getBoundingClientRect();
          return { x: Math.round(grip.left + grip.width / 2), y: Math.round(grip.top + grip.height / 2) };
        })()`);
        wc.debugger.attach('1.3');
        try {
          await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, x, y, clickCount: 1 });
          assert(await exec("el('sidebar').classList.contains('resizing')"));
          await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: x + delta, y });
          await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, x: x + delta, y, clickCount: 1 });
          assert(await exec("!el('sidebar').classList.contains('resizing')"));
        } finally {
          wc.debugger.detach();
        }
      };
      await dragSidebar(-48);
      assert.equal(await exec("el('sidebar').offsetWidth"), sidebarWidth + 48);
      assert.equal(await exec("Number(localStorage.readerSidebarWidth)"), sidebarWidth + 48);
      await exec("el('hideSidebar').click(); el('toc').click(); el('notesTab').click()");
      assert.equal(await exec("el('sidebar').offsetWidth"), sidebarWidth + 48);
      await dragSidebar(48);
      assert.equal(await exec("el('sidebar').offsetWidth"), sidebarWidth);
      await snap('reader-notes');
      await exec("el('next').click()");
      await until("!!document.querySelector('#page article h1') && !CSS.highlights.has('notes')");
      await exec("el('notesPane').querySelector('button').click()");
      await until("CSS.highlights.has('notes') && document.querySelector('#page article h1')?.textContent.includes('سنگ')");
      await exec(`
        el('notesPane').querySelector('.reader-note-edit').click();
        const form = el('panel').querySelector('form');
        form.querySelector('textarea').value = 'یادداشت ویرایش‌شده';
        form.requestSubmit();
      `);
      assert(await exec("el('notesPane').textContent.includes('یادداشت ویرایش‌شده')"));
      await exec("el('notesPane').querySelector('.reader-note-edit').click(); el('panel').querySelector('.danger').click()");
      assert(await exec("!el('notesPane').querySelector('.reader-note') && CSS.highlights.has('notes')"));
      await exec("el('hideSidebar').click(); hoverInk('notes'); el('selectionBar').querySelector('.eraseNote').click()");
      console.log('Reader notes can be saved, revisited, edited, and removed independently of their highlight.');
      await exec("el('readingButton').click()");
      const checkColumnWidth = async (width) => {
        assert(
          await exec(
            `Math.abs(document.querySelector('#page article').getBoundingClientRect().width - Math.min(${width}, el('page').clientWidth - 40)) < 1`,
          ),
        );
      };
      for (const width of [240, 1600, 600]) {
        await exec(`el('columnWidth').value=${width};el('columnWidth').dispatchEvent(new Event('input'))`);
        await checkColumnWidth(width);
        assert.equal(await exec("el('widthValue').textContent"), width.toLocaleString('fa') + ' پیکسل');
      }
      await exec("el('toc').click()");
      assert(await exec("el('sidebar').offsetWidth > 0"));
      await checkColumnWidth(600);
      assert.equal(await exec('localStorage.columnWidthPx'), '600');
      await exec("el('hideSidebar').click()");
      await checkColumnWidth(600);
      await exec("el('larger').click()");
      assert.equal(
        await exec("getComputedStyle(document.querySelector('#page article')).fontSize"),
        '23px',
      );
      await snap('column');
      await exec("el('smaller').click()");
      await exec("el('widthDefault').click();el('readingOptions').hidePopover();el('toast').hidePopover()");
      assert.equal(await exec('localStorage.columnWidthPx'), '780');
      await exec("el('toc').click(); el('focusMode').click()");
      assert(
        await exec(
          "['.tools','#sidebar','footer'].every(s=>!document.querySelector('#reader '+s).getClientRects().length) && el('viewport').clientHeight===innerHeight",
        ),
      );
      await exec("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
      assert(await exec("!el('reader').hidden && el('sidebar').offsetWidth>0"));
      await exec("el('toc').click()");
      console.log('Selection, hover, change color, copy, delete and reader width passed.');
      await exec(
        "getSelection().selectAllChildren(document.querySelector('#page article p'));el('highlight').click()",
      );
      assert.equal(await exec("CSS.highlights.get('notes').size"), 1);
      await exec("el('prev').click()");
      await until("!!document.querySelector('#page article h1') && !CSS.highlights.has('notes')");
      await exec("selectPiece('#page article p')");
      await until("!el('selectionBar').hidden");
      await exec("ink('mint'); el('next').click()");
      await until("document.querySelector('#page article h1')?.textContent.includes('سنگ') && CSS.highlights.has('notes')");
      await exec("el('toc').click(); el('highlightsPane').style.maxHeight='96px'; el('highlightsTab').click()");
      assert.deepEqual(await exec("[...el('highlightsPane').querySelectorAll('section')].map(group => group.dataset.start)"), ['0', '1']);
      assert(await exec("el('highlightsPane').scrollTop > 0 && el('highlightsPane').querySelector('[aria-current]').textContent.includes('سنگ')"));
      await exec("el('highlightsPane').style.maxHeight=''");
      await snap('reader-highlights');
      await exec("el('highlightsPane').querySelector('.highlight-jump').click()");
      await until("CSS.highlights.has('mint') && el('highlightsPane').querySelector('[aria-current]').closest('section').dataset.start === '0'");
      await exec("el('highlightsPane').querySelector('.danger').click(); el('next').click()");
      await until("el('highlightsPane').querySelectorAll('.highlight-chapter').length === 1 && CSS.highlights.has('notes')");
      await exec("el('hideSidebar').click(); el('highlight').click()");
      assert(await exec("!el('highlightsPane').hidden"));
      await exec("el('hideSidebar').click()");
      await exec("el('toc').click()");
      assert(await exec("!el('mark') && !el('marksTab') && el('chapters').querySelector('.selected')"));
      await snap('chapters');
      await exec("el('toc').click();el('ai').click()");
      await until("el('assistant').open && el('engine').options.length===4");
      await exec("el('configure').click()");
      await until("!el('settings').hidden && el('serviceChoices').children.length===4");
      await snap('settings');
      await exec("el('secret').value=crypto.randomUUID();el('connect').click()");
      await until("el('settings').hidden && el('assistant').open");
      await until("!el('generate').disabled && el('generate').textContent.includes('شروع')");
      const readPrompt = () => exec("el('mcpTranslationPrompt').value");
      assert(await exec("['AI','MCP'].every(mode => el('translation'+mode).textContent === el('summary'+mode).textContent)"));
      const firstPrompt = await readPrompt();
      assert.match(firstPrompt, /^با ابزارهای MCP لوما، بندهای ترجمه‌نشدهٔ /);
      assert.match(firstPrompt, /را به فارسی ترجمه کن و در لوما ذخیره کن\./);
      assert.match(firstPrompt, /\nبخش \d+ \| bookId: [a-f0-9]{16}$/);
      assert.doesNotMatch(firstPrompt, /\?{2,}/);
      assert.doesNotMatch(firstPrompt, /get_translation_units|save_translations|missingOnly/);
      let copiedPrompt;
      const writeText = clipboard.writeText;
      clipboard.writeText = async (text) => { copiedPrompt = text; };
      try {
        assert(await exec("!el('readTranslation') && el('mcpTranslation').hidden && !el('providerRow').hidden"));
        await snap('translation-model');
        await exec("el('translationMCP').click()");
        assert(await exec("!el('mcpTranslation').hidden && el('providerRow').hidden && el('generate').hidden && el('notice').hidden"));
        await until("!el('mcpTranslationAccess').hidden && el('mcpTranslationAccess').textContent.includes('خاموش است')");
        assert.equal(await exec("el('mcpTranslationAccess').querySelector('svg')?.getAttribute('aria-hidden')"), 'true');
        assert(await exec(`(() => {
          const style = getComputedStyle(el('mcpTranslationAccess'));
          return parseFloat(style.borderInlineStartWidth) > parseFloat(style.borderInlineEndWidth);
        })()`));
        await snap('translation-agent');
        await exec(`(async () => {
          const db = await new Promise(resolve => {
            const request = indexedDB.open('luma');
            request.onsuccess = () => resolve(request.result);
          });
          const books = await new Promise(resolve => {
            const request = db.transaction('books').objectStore('books').getAll();
            request.onsuccess = () => resolve(request.result);
          });
          db.close();
          const { id, title, author, format, count } = books.find(book =>
            el('mcpTranslationPrompt').value.endsWith(book.id.slice(0, 16)));
          window.promptBookId = id;
          await window.luma.index({ action: 'add', id, title, author, format, total: count });
          await window.luma.index({ action: 'settings', key: 'enabled', value: true });
          await window.luma.index({ action: 'grant', id, key: 'shared', value: true });
          await window.luma.index({ action: 'grant', id, key: 'translations', value: true });
        })()`);
        await exec("el('copyMcpTranslation').click()");
        await until("el('mcpTranslationFeedback').textContent === 'پرامپت کپی شد.'");
        assert(await exec("el('mcpTranslationAccess').hidden"));
        assert.equal(copiedPrompt, firstPrompt);
      } finally {
        clipboard.writeText = writeText;
        await exec(`(async () => {
          if (!window.promptBookId) return;
          await window.luma.index({ action: 'remove', id: window.promptBookId });
          await window.luma.index({ action: 'settings', key: 'enabled', value: false });
        })()`);
      }
      await exec("window.firstPart=el('part').selectedIndex;el('part').selectedIndex=(firstPart+1)%el('part').options.length;el('part').dispatchEvent(new Event('change'))");
      await until("!el('copyMcpTranslation').disabled");
      assert.notEqual(await readPrompt(), firstPrompt);
      await exec("el('translationAI').click();el('part').selectedIndex=firstPart;el('part').dispatchEvent(new Event('change'))");
      assert(await exec("!el('generate').hidden && !el('providerRow').hidden && el('mcpTranslation').hidden"));
      await until("!el('generate').disabled");
      assert.equal(await readPrompt(), firstPrompt);
      console.log('MCP translation prompt scope and clipboard passed.');
      await exec("el('terms').value='sun = خورشید';el('generate').click()");
      await until("el('answer').value.includes('آزمایشی') && !el('answer').disabled");
      assert(await exec("!el('trCount') && el('assistant').contains(el('translationStatus'))"));
      assert(await exec("el('translationStatus').innerText.includes('۴ از ۴')"));
      await snap('translate');
      await exec("el('assistant').querySelector('.close').click()");
      await until("!!document.querySelector('.tr-line') && el('languageMode').value==='fa'");
      assert(await exec("document.querySelector('h1 .tr-line').textContent.endsWith('1')"));
      await exec("document.querySelector('p .tr-action').click()");
      await until("!!document.querySelector('p .tr-original:not([hidden])')");
      await snap('translated');
      await exec("el('readingButton').click(); el('readingTheme').querySelector('[value=sepia]').click()");
      assert(await exec("document.documentElement.dataset.theme==='sepia' && localStorage.theme==='sepia'"));
      await exec("el('readingTheme').querySelector('[value=dark]').click(); el('readingOptions').hidePopover()");
      assert(await exec("document.documentElement.classList.contains('dark') && localStorage.theme==='dark'"));
      await snap('reader-dim');
      await exec("el('readingTheme').querySelector('[value=light]').click()");
      await exec("selectPiece('#page p .tr-line',8)");
      await until("!el('selectionBar').hidden");
      await exec("ink('sky')");
      await exec("el('languageMode').value='both';el('languageMode').dispatchEvent(new Event('change'))");
      await until(
        "CSS.highlights.get('sky')?.size===1 && CSS.highlights.has('notes') && !!document.querySelector('p .tr-original:not([hidden])')",
      );
      await exec("el('languageMode').value='fa';el('languageMode').dispatchEvent(new Event('change'))");
      await until(
        "CSS.highlights.get('sky')?.size===1 && !!document.querySelector('p .tr-original[hidden]')",
      );
      await exec("selectPiece('#page p .tr-line',8)");
      await until("!el('selectionBar').hidden");
      await exec(`
        el('selectionBar').querySelector('.addNote').click();
        const editor = el('panel').querySelector('form');
        editor.querySelector('textarea').value = 'یادداشت روی ترجمه';
        editor.requestSubmit();
      `);
      assert(await exec("el('notesPane').textContent.includes('یادداشت روی ترجمه')"));
      await exec("el('languageMode').value='source'; el('languageMode').dispatchEvent(new Event('change'))");
      await until("!!document.querySelector('article h1') && !document.querySelector('.tr-line')");
      await exec("el('notesPane').querySelector('button').click()");
      await until("el('languageMode').value==='fa' && CSS.highlights.get('sky')?.size===1");
      await exec("el('notesPane').querySelector('.reader-note-edit').click(); el('panel').querySelector('.danger').click(); el('hideSidebar').click()");
      await exec(
        "document.querySelector('p .tr-actions button:last-child').click(); el('trInput').value='ویرایش دستی';el('saveUnit').click()",
      );
      await until("document.querySelector('p .tr-line')?.textContent==='ویرایش دستی'");
      await exec("el('languageMode').value='source';el('languageMode').dispatchEvent(new Event('change'))");
      await until("!document.querySelector('.tr-line')&&!!document.querySelector('article h1')");
      await exec("el('summary').click()");
      await until("!el('summaryComposer').hidden && !el('generate').disabled");
      await snap('summary-composer');
      failSummary = true;
      assert(await exec(`
        if (getComputedStyle(el('summaryFocus')).textAlign !== 'right') throw Error('Summary placeholder is not right aligned');
        el('summaryFocus').value='نقش رودخانه';
        el('summaryLength').querySelector('input[value="1"]').closest('label').click();
        if (el('summaryLength').querySelector('input:checked').value !== '1') throw Error('Summary length card was not selected');
        el('generate').click();
        el('summaryState').dataset.state === 'busy'
      `));
      await until("el('summaryState').dataset.state==='error' && !el('generate').disabled");
      assert(await exec("el('summaryStateDetail').textContent.includes('سهمیه') && el('summaryFocus').value==='نقش رودخانه'"));
      failSummary = false;
      await exec("el('generate').click()");
      await until(
        "el('part').hidden && el('summaryTitle').textContent.includes('سنگ') && el('answer').value.includes('3')",
      );
      await until(
        "el('answer').hidden && !!el('summaryContent').querySelector('strong') && !el('editSummary').hidden",
      );
      assert(summaryInstruction.includes('نقش رودخانه'));
      assert(summaryInstruction.includes('exactly one short paragraph'));
      assert(await exec("el('summaryState').dataset.state==='saved'"));
      await snap('summary');
      await exec("el('editSummary').click();el('answer').value='لغو';el('cancelEdit').click()");
      assert(await exec("el('answer').hidden && el('summaryContent').textContent.includes('آزمایشی')"));
      await exec(
        "el('editSummary').click();el('answer').value+='\\n\\n**یادداشت من** <img src=x> ![photo](https://invalid.local/x)';el('saveSummary').click()",
      );
      await until("el('answer').hidden && el('summaryContent').textContent.includes('یادداشت من')");
      assert(await exec("!el('summaryContent').querySelector('img')"));
      await exec("el('openSummaries').click()");
      await until(
        "!el('summariesPane').hidden && el('summariesPane').children.length===1 && !!el('summariesPane').querySelector('button')",
      );
      await snap('summaries');
      await exec("el('summariesPane').querySelector('button').click()");
      await until("!el('summaryPage').hidden && el('readerSummaryContent').textContent.includes('یادداشت من') && !el('assistant').open");
      assert(await exec("!el('summaryBadge').hidden && !el('returnToText').hidden && el('page').hidden && !el('readerSummaryContent').querySelector('img')"));
      await snap('reader-summary');
      await exec("el('manageSummary').click()");
      await until("el('summaryContent').textContent.includes('یادداشت من') && el('answer').hidden");
      await until("el('answer').value.includes('آزمایشی') && !el('answer').disabled");
      assert(await exec("el('summaryLength').querySelector('input:checked').value==='1'"));
      assert.equal(calls, 3);
      await exec("el('summaryFullscreen').click()");
      await until("!el('assistant').open && !el('summaryPage').hidden");
      await exec("el('returnToText').click()");
      await until("el('summaryPage').hidden && document.querySelector('#page article h1')?.textContent.includes('سنگ')");
      await exec("el('summary').click()");
      await until("el('answer').value.includes('3') && !el('answer').disabled");
      assert.equal(calls, 3);
      await exec("el('summaryOptions').click();el('configure').click()");
      await until("!el('settings').hidden && !el('forget').hidden");
      await exec("el('forget').click()");
      await until("el('forget').hidden");
      await exec(
        "el('leaveSettings').click();el('assistant').close();el('back').click();el('resume').click()",
      );
      await until(
        "document.querySelector('#page article h1')?.textContent.includes('سنگ')",
      );
      await until("CSS.highlights.get('notes')?.size===1");
      await exec(
        "el('back').click();pickFormat('PDF');document.querySelector('.book').click()",
      );
      await until("!!document.querySelector('.pdf canvas')");
      await exec(`window.pdfPage = part => document.querySelector('[data-pdf-page="' + part + '"]');
        window.currentPdf = () => pdfPage(el('chapters').querySelector('[aria-current]')?.dataset.part);
        true;`);
      await snap('pdf');
      await exec("selectPiece('.textLayer span')");
      await until("!el('selectionBar').hidden");
      await exec("ink('lilac')");
      await delay(120);
      assert(await exec("hoverInk('lilac')"));
      await snap('pdf-ink');
      await exec("el('highlight').click()");
      await until("el('highlightsPane').querySelector('[aria-current]')?.textContent.includes('صفحه')");
      await exec("el('hideSidebar').click()");
      await until("CSS.highlights.has('lilac')");
      assert(await exec("hoverInk('lilac')"));
      await exec("el('selectionBar').querySelector('.eraseNote').click()");
      assert(await exec("!CSS.highlights.has('lilac')"));
      await exec("el('toc').click();el('summariesTab').click()");
      await until("!!el('summariesPane').querySelector('.hint')");
      await exec("el('hideSidebar').click()");
      await until("document.querySelector('.textLayer')?.textContent.includes('Nic dwa razy')");
      await exec(`(async()=>{
        const db=await new Promise(resolve=>{const r=indexedDB.open('luma');r.onsuccess=()=>resolve(r.result)});
        const books=await new Promise(resolve=>{const r=db.transaction('books').objectStore('books').getAll();r.onsuccess=()=>resolve(r.result)});
        const pdf=books.find(book=>book.title.includes('Nic dwa razy'));
        const tx=db.transaction('drafts','readwrite');
        tx.objectStore('drafts').put({text:'**خلاصهٔ قدیمی**',partial:0},pdf.id+':0:summary:Gemini:old-model');
        await new Promise(resolve=>tx.oncomplete=resolve);
        db.close();
      })()`);
      await exec("el('summary').click()");
      await until(
        "el('summaryContent').querySelector('strong')?.textContent.includes('قدیمی') && el('answer').hidden",
      );
      assert.equal(calls, 3);
      await exec("el('summaryFullscreen').click()");
      await until("!el('summaryPage').hidden && el('readerSummaryContent').textContent.includes('قدیمی')");
      await exec("el('returnToText').click()");
      await until("el('summaryPage').hidden && currentPdf() === pdfPage(0) && !!pdfPage(0)?.querySelector('canvas')");
      await exec("el('toc').click()");
      await until("pdfPage(1)?.querySelector('canvas')");
      await exec("window.firstPdfCanvas=pdfPage(0).querySelector('canvas');el('viewport').scrollTop=pdfPage(1).offsetTop+5");
      await until("currentPdf() === pdfPage(1) && currentPdf()?.textContent.includes('szkole')");
      assert(await exec("pdfPage(0).querySelector('canvas')===window.firstPdfCanvas && el('where').title.includes('۲ از ۳')"));
      await exec("el('back').click();document.querySelector('.book').click()");
      await until("currentPdf() === pdfPage(1) && currentPdf()?.textContent.includes('szkole')");
      await exec(`el('toc').click();el('chapters').querySelector('[data-part="0"]').click()`);
      await until("currentPdf() === pdfPage(0) && el('viewport').scrollTop===0");
      await exec("el('next').click()");
      await until("currentPdf() === pdfPage(1) && pdfPage(1) && Math.abs(el('viewport').scrollTop-pdfPage(1).offsetTop)<=1");
      await exec(
        "el('searchBook').click();let q=el('bookQuery');q.value='godzino';q.dispatchEvent(new Event('input'))",
      );
      assert.equal(await exec("el('scope').value"), 'part');
      await until("el('searchStatus').textContent==='نتیجه‌ای پیدا نشد.'");
      await exec("el('scope').value='book';el('scope').dispatchEvent(new Event('change'))");
      await until("!!el('matches').querySelector('.result')");
      await exec("document.querySelector('.result').click()");
      await until("currentPdf()?.textContent.includes('godzino') && CSS.highlights.get('found')?.size");
      await exec("el('viewport').focus({preventScroll:true})");
      assert(await exec("el('clearBookQuery').getClientRects().length > 0 && document.activeElement!==el('bookQuery')"));
      await exec("el('clearBookQuery').click()");
      assert(await exec("!el('bookQuery').value && !el('matches').children.length && !CSS.highlights.has('found') && el('clearBookQuery').getClientRects().length===0 && document.activeElement===el('bookQuery')"));
      await exec(
        "el('semantic').click();el('bookQuery').value='چرا هیچ روزی تکرار نمی‌شود و هیچ دو شبی شبیه هم نیستند؟';el('lookup').requestSubmit()",
      );
      const start = Date.now();
      await until("el('stopSearch').hidden && !!el('matches').firstChild");
      console.log(
        'Semantic cold ms',
        Date.now() - start,
        await exec("el('matches').firstChild.innerText.slice(0,95)"),
      );
      assert(await exec("el('matches').firstChild.textContent.includes('szkole')"));
      await snap('semantic');
      const warm = Date.now();
      await exec("el('lookup').requestSubmit()");
      await until("el('stopSearch').hidden && !!el('matches').firstChild");
      console.log('Semantic warm ms', Date.now() - warm);
      await exec("el('matches').firstChild.click()");
      await until(
        "currentPdf()?.textContent.includes('szkole') && CSS.highlights.get('found')?.size",
      );
      await exec("el('back').click();pickFormat('all')");
      const original = process.argv.find((arg) => arg.endsWith('.epub'));
      const { PDFDocument, PDFName, PDFString } = require('pdf-lib');
      const fixture = await PDFDocument.create();
      for (let i = 0; i < 12; i++) {
        fixture.addPage(i % 2 ? [800, 400] : [400, 800]).drawText(i === 0 ? 'A new PDF' : `Page ${i + 1}`);
      }
      const outline = fixture.context.nextRef();
      const first = fixture.context.nextRef();
      const second = fixture.context.nextRef();
      fixture.context.assign(outline, fixture.context.obj({ Type: 'Outlines', First: first, Last: second, Count: 2 }));
      fixture.context.assign(first, fixture.context.obj({
        Title: PDFString.of('First chapter'), Parent: outline, Next: second, Dest: [fixture.getPage(2).ref, 'Fit'],
      }));
      fixture.context.assign(second, fixture.context.obj({
        Title: PDFString.of('Second chapter'), Parent: outline, Prev: first, Dest: [fixture.getPage(7).ref, 'Fit'],
      }));
      fixture.catalog.set(PDFName.of('Outlines'), outline);
      fixture.setTitle('Fresh Import');
      const pdf = path.join(profile, 'new.pdf');
      fs.writeFileSync(pdf, await fixture.save());
      await importBooks([pdf, path.resolve('dist/Nic-dwa-razy.pdf'), ...(original ? [original] : [])]);
      await until(
        "!el('add').disabled && document.querySelectorAll('.card').length===" + (original ? 5 : 4),
      );
      console.log(await exec("el('toast').textContent"));
      await exec("[...document.querySelectorAll('.book')].find(b=>b.title==='Fresh Import').click()");
      await until("document.querySelector('.textLayer')?.textContent.includes('A new PDF')");
      await exec(`el('toc').click();window.filterContents=term=>{
        el('filterSections').value=term;el('filterSections').dispatchEvent(new Event('input'));
      };true`);
      assert.deepEqual(await exec("[...el('chapters').querySelectorAll('button')].map(row=>[row.dataset.part,row.dataset.end])"), [['0','2'],['2','7'],['7','12']]);
      await exec("filterContents('second');el('chapters').querySelector('button').click()");
      await until("pdfPage(7)?.textContent.includes('Page 8') && el('chapters').querySelector('[aria-current]')?.dataset.part==='7'");
      await exec("filterContents('');el('viewport').scrollTop=pdfPage(8).offsetTop+5");
      await until("el('where').title.includes('۹ از ۱۲') && el('chapters').querySelector('[aria-current]')?.dataset.part==='7'");
      await exec("filterContents('۱۲');el('chapters').querySelector('button').click()");
      await until("pdfPage(11)?.textContent.includes('Page 12') && el('viewport').scrollTop >= pdfPage(11).offsetTop-1");
      assert(await exec("!pdfPage(0).querySelector('canvas') && pdfPage(11).offsetHeight < pdfPage(10).offsetHeight"));
      await exec("filterContents('')");
      assert.equal(await exec("el('chapters').querySelector('[aria-current]')?.dataset.part"), '7');
      await exec("el('back').click()");
      if (original) {
        await exec("document.querySelector('.book').click()");
        await until("!!document.querySelector('#page article')");
        await exec("el('toc').click()");
        console.log(await exec("el('chapters').innerText.slice(0,200)"));
        await exec(
          "const chapters=[...el('chapters').querySelectorAll('button')]; (chapters.find(b=>b.querySelector('span').textContent==='Introduction')||chapters[1]).click()",
        );
        await until(
          "!!document.querySelector('#page article') && document.querySelector('#page article').childElementCount>0",
        );
        await snap('imported');
        const legacy = process.argv.find((arg) => arg.endsWith('02-introduction.fa.txt'));
        if (legacy) {
          await exec("el('ai').click();window.confirm=()=>true;true");
          await until("el('assistant').open && !el('assistant').querySelector('section').inert");
          wc.debugger.attach('1.3');
          const start = await wc.debugger.sendCommand('DOM.getDocument');
          const target = await wc.debugger.sendCommand('DOM.querySelector', {
            nodeId: start.root.nodeId,
            selector: '#translatedFile',
          });
          await wc.debugger.sendCommand('DOM.setFileInputFiles', {
            nodeId: target.nodeId,
            files: [path.resolve(legacy)],
          });
          wc.debugger.detach();
          await until("el('job').textContent.includes('وارد شد')");
          console.log('Legacy translation:', await exec("el('translationStatus').textContent"));
          await exec("el('assistant').querySelector('.close').click()");
          await until(
            "document.querySelector('.translated-page')?.innerText.includes('فلسفه علم سنجش ارزش‌هاست')",
          );
          await exec("document.querySelector('p .tr-action[aria-expanded]').click()");
          await until("!!document.querySelector('p .tr-original:not([hidden])')");
          await until("!!el('chapters').querySelector('.selected .chapter-translation:not([hidden])')");
          assert.equal(await exec("el('chapters').querySelectorAll('.chapter-translation:not([hidden])').length"), 1);
          await snap('chapter-translation-badge');
          await snap('introduction-fa');
          await exec(
            "el('seek').value=45000;el('seek').dispatchEvent(new Event('input'));el('seek').dispatchEvent(new Event('change'))",
          );
          assert(
            await exec(
              "el('viewport').scrollTop>1000&&el('where').textContent==='فصل ۴۵٪' && !el('where').childElementCount",
            ),
          );
          await exec("el('where').click()");
          assert(
            await exec(
              "el('where').dataset.scale==='book'&&el('seek').value<45000 && /^کتاب [۰-۹]+٪$/.test(el('where').textContent) && el('where').title.includes('بخش')",
            ),
          );
          await exec("el('toast').hidePopover()");
          await snap('book-progress');
          await exec("el('where').click()");
          assert.equal(await exec("el('where').textContent"), 'فصل ۴۵٪');
          await snap('chapter-progress');
          await exec("el('focusMode').click()");
          await delay(2000);
          await snap('focus-reader');
          await exec("el('exitFocus').click()");
          assert.equal(await exec("el('where').textContent"), 'فصل ۴۵٪');
          await exec("el('viewport').scrollTop=0");
          await until("el('seek').value==='0'");
          await delay(150);
          await exec("el('toast').hidePopover();selectPiece('#page p .tr-line',27)");
          await until("!el('selectionBar').hidden");
          await exec("ink('mint')");
          await delay(150);
          assert(await exec("hoverInk('mint')"));
          await snap('persian-highlight');
          await exec("el('selectionBar').querySelector('.eraseNote').click()");
          await exec(
            "el('languageMode').value='source';el('languageMode').dispatchEvent(new Event('change'))",
          );
          await until("document.querySelector('article') && !document.querySelector('.tr-line')");
        }
        await exec(
          "el('findTab').click(); el('semantic').click();el('bookQuery').value='فلسفه و ارزش شناخت حقیقت';el('lookup').requestSubmit()",
        );
        const chapterStart = Date.now();
        await until("el('stopSearch').hidden && !!el('matches').firstChild");
        assert(
          await exec(
            "[...el('matches').children].every(row=>row.querySelector('strong').textContent===el('chapters').querySelector('.selected span').textContent)",
          ),
        );
        console.log('EPUB chapter ms', Date.now() - chapterStart);
        await exec("el('matches').firstChild.click()");
        await until("!!CSS.highlights.get('found')?.size");
        await exec("el('back').click()");
      }
      await exec(
        "document.querySelector('.heart').click();document.querySelector('[data-filter=star]').click();el('list').click()",
      );
      assert.equal(await exec("document.querySelectorAll('.rows .card').length"), 1);
      wc.reload();
      await delay(1100);
      await until("document.querySelectorAll('.card').length===" + (original ? 5 : 4));
      await exec(
        "window.el=id=>document.getElementById(id);[...document.querySelectorAll('.book')].find(b=>b.title.includes('کاج')).click()",
      );
      await until("!!document.querySelector('#page article')");
      await exec("el('toc').click();el('summariesTab').click()");
      await until("!!el('summariesPane').querySelector('button')");
      await exec("el('summariesPane').querySelector('button').click()");
      await until("el('readerSummaryContent').textContent.includes('یادداشت من') && !el('summaryPage').hidden");
      assert.equal(calls, 3);
      await exec("el('back').click();el('openResearch').click()");
      assert(await exec("!el('research').hidden && el('settings').hidden"));
      await exec("el('tabSources').click()");
      await until("!el('settings').hidden && el('sourceRows').children.length>=4");
      await exec(
        "window.srcRow=()=>[...el('sourceRows').children].find(r=>r.querySelector('strong').textContent.includes('کاج'));srcRow().querySelector('button').click()",
      );
      await until("srcRow().querySelector('small').textContent.startsWith('آماده')");
      await snap('sources');
      const config = await exec("window.luma.index({action:'config'}).then(r=>r.value)");
      const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
      const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
      const client = new Client({ name: 'luma-test', version: '1' });
      await client.connect(new StdioClientTransport(config));
      const tool = (name, args = {}) => client.callTool({ name, arguments: args });
      assert.equal((await client.listTools()).tools.length, 14);
      assert((await tool('list_books')).isError);
      await exec("el('goAgents').click();el('enableAgents').click()");
      await until("!el('checkMcp').disabled");
      assert.equal((await tool('list_books')).structuredContent.results.length, 0);
      await exec("el('pickBooks').click();srcRow().querySelector('[data-grant=shared]').click()");
      await until("!!srcRow().querySelector('[data-grant=summaries]')");
      const [{ bookId }] = (await tool('list_books')).structuredContent.results;
      assert(bookId);
      assert((await tool('get_translation_units', { bookId, section: 2 })).isError);
      await exec("window.confirm=()=>true;srcRow().querySelector('[data-grant=translations]').click()");
      await until("srcRow().querySelector('.translation-state')?.textContent.includes('آماده است')");
      const translated = (await tool('get_translation_units', { bookId, section: 2 })).structuredContent
        .results;
      assert.equal(translated.glossary, 'sun = خورشید');
      assert(translated.units.some((u) => u.translation === 'ویرایش دستی'));
      const pages = (await tool('list_translation_sections', { bookId })).structuredContent.results;
      assert.equal(pages.prepared, 3);
      const units = (await tool('get_translation_units', { bookId, section: 1 })).structuredContent.results
        .units;
      const agentEntry = { unitId: units[0].unitId, translation: 'ترجمهٔ ایجنت' };
      const shortId = bookId.slice(0, 16);
      const batch = (await tool('get_translation_units', { bookId: shortId, section: 1, missingOnly: true })).structuredContent.results;
      assert.match(batch.guidance, /glossary/);
      assert(batch.units.some(unit => unit.unitId === agentEntry.unitId));
      const submit = (entries) => tool('save_translations', { bookId: shortId, section: 1, entries });
      assert(
        (await submit([agentEntry, { unitId: translated.units[0].unitId, translation: 'خطا' }])).isError,
      );
      assert.equal((await submit([agentEntry])).structuredContent.results.saved, 1);
      assert((await submit([agentEntry])).isError);
      assert((await tool('get_highlights', { bookId })).isError);
      assert((await tool('get_summaries', { bookId })).isError);
      await exec("srcRow().querySelector('[data-grant=summaries]').click()");
      await until(
        "srcRow().querySelector('[data-grant=summaries]').checked&&!srcRow().querySelector('[data-grant=summaries]').disabled",
      );
      await exec("srcRow().querySelector('[data-grant=highlights]').click()");
      await delay(400);
      assert(
        (await tool('get_summaries', { bookId })).structuredContent.results[0].text.includes('یادداشت من'),
      );
      assert((await tool('get_highlights', { bookId })).structuredContent.results.length);
      assert((await tool('get_chapters', { bookId })).structuredContent.results.length > 1);
      const [hit] = (await tool('search_books', { query: 'سنگ' })).structuredContent.results;
      assert(hit.text.includes('سنگ'));
      assert((await tool('search_exact', { query: 'سنگ' })).structuredContent.results.length);
      const { passageId, section } = hit;
      assert.equal((await tool('get_passage', { passageId })).structuredContent.results[0].text, hit.text);
      assert.equal(
        (await tool('get_citation', { passageId })).structuredContent.results[0].section,
        section,
      );
      assert(
        (await tool('search_chapter', { bookId, section, query: 'آب' })).structuredContent.results.every(
          (r) => r.section === section,
        ),
      );
      await exec("el('goAgents').click();el('checkMcp').click()");
      await until("el('testResult').textContent.includes('برقرار شد')");
      await until("el('clientList').children.length===3");
      for (const client of ['codex', 'claude', 'antigravity']) {
        const selector = "el('clientList').querySelector('[data-client=" + client + "]')";
        assert.equal(await exec(selector + '.dataset.status'), 'available');
        await exec(selector + ".querySelector('button').click()");
        await until(selector + ".dataset.status==='configured'");
      }
      assert.equal(
        JSON.parse(fs.readFileSync(path.join(profile, '.gemini/config/mcp_config.json'), 'utf8')).mcpServers
          .luma.command,
        process.execPath,
      );
      await exec("el('toast').hidePopover()");
      await snap('agents');
      await exec(
        "el('pickBooks').click(); el('sourceMode').value='shared';el('sourceMode').dispatchEvent(new Event('change'))",
      );
      assert.equal(await exec("el('sourceRows').children.length"), 1);
      await exec("el('goAgents').click()");
      await exec("el('manage').click()");
      await snap('preferences');
      win.setSize(840, 600);
      await delay(400);
      await exec("el('goAgents').click()");
      await exec("document.querySelector('.theme').click()");
      await snap('smallAgents');
      await exec("document.querySelector('.theme').click()");
      assert(await exec("el('prefScroll').scrollWidth===el('prefScroll').clientWidth"));
      win.setSize(1260, 850);
      await delay(300);
      await exec("el('pickBooks').click();srcRow().querySelector('[data-grant=shared]').click()");
      await until("!srcRow().querySelector('[data-grant=summaries]')");
      assert((await tool('get_passage', { passageId })).isError);
      assert((await submit([{ unitId: units[1].unitId, translation: 'آزمایش' }])).isError);
      assert.equal((await tool('search_exact', { query: 'سنگ' })).structuredContent.results.length, 0);
      await exec("el('goAgents').click();el('enableAgents').click()");
      await until("el('checkMcp').disabled");
      assert((await tool('list_books')).isError);
      await client.close();
      await exec("window.luma.connect('NVIDIA',crypto.randomUUID(),'mock',false)");
      await exec(
        "el('openResearch').click();el('researchQuery').value='سنگ';el('researchForm').requestSubmit()",
      );
      await until("!el('askBar').hidden && !!el('excerpts').children.length");
      await snap('discover');
      await exec("el('ask').click()");
      await until("!!el('groundedAnswer').querySelector('strong')");
      assert.equal(calls, 5);
      assert(await exec("!!el('excerpts').querySelector('mark')"));
      await exec("el('groundedAnswer').querySelector('.r-citations button').click()");
      assert(await exec("document.activeElement.classList.contains('r-hit')"));
      await exec("el('excerpts').querySelector('button').click()");
      await until("!el('reader').hidden&&!!CSS.highlights.get('found')?.size");
      wc.reload();
      await delay(1200);
      await exec("window.el=id=>document.getElementById(id);el('openResearch').click()");
      await until("!el('discover').hidden && el('searchSource').options.length===2");
      await exec(
        "el('tabSources').click();window.pdfRow=()=>[...el('sourceRows').children].find(r=>r.querySelector('strong').textContent.includes('Nic dwa razy'));pdfRow().querySelector('button').click()",
      );
      await until("pdfRow().querySelector('small').textContent.startsWith('آماده')");
      await exec(
        "el('goFind').click();el('researchLanguage').value='source';el('researchQuery').value='Żaden dzień się nie powtórzy';el('researchForm').requestSubmit()",
      );
      await until("el('excerpts').firstChild?.querySelector('strong').textContent.includes('Nic dwa razy')");
      await exec("el('excerpts').querySelector('button').click()");
      await until(
        "[...(CSS.highlights.get('found') || [])].some(range => range.startContainer.parentElement.closest('.textLayer')?.textContent.includes('szkole'))",
      );
      // Exercise the existing fallback and generation flow with an untranslated PDF page.
      const { DatabaseSync } = require('node:sqlite');
      const sampleDb = new DatabaseSync(path.join(profile, 'research-e5-v1.sqlite'));
      try {
        sampleDb.prepare(
          "UPDATE translation_units SET fa=NULL,origin=NULL,revision=0,updated=NULL WHERE book=? AND part=1",
        ).run(samplePdf);
      } finally {
        sampleDb.close();
      }
      console.log(
        'Research, persistence, multi-book retrieval, grounded Q&A, MCP stdio, grants and revocation passed.',
      );
      await exec(`window.pdfPage = part => document.querySelector('[data-pdf-page="' + part + '"]');
        window.currentPdf = () => pdfPage(el('chapters').querySelector('[aria-current]')?.dataset.part);
        true;`);
      await exec("el('languageMode').value='fa';el('languageMode').dispatchEvent(new Event('change'))");
      await until("!!document.querySelector('#page article .tr-line.untranslated')");
      const sourceStyle = () => exec(`
        (() => {
          const line = document.querySelector('#page article p .tr-line.untranslated');
          const article = line.closest('article');
          const style = getComputedStyle(line);
          return [line.lang, style.direction, style.color === getComputedStyle(article).color];
        })()
      `);
      assert.deepEqual(await sourceStyle(), ['en', 'ltr', true]);
      await exec("el('languageMode').value='both';el('languageMode').dispatchEvent(new Event('change'))");
      await until("document.querySelector('.pdf-bilingual .tr-line.untranslated')?.textContent === 'این بند هنوز ترجمه نشده است.'");
      await until("pdfPage(2)?.querySelector('.pdf-bilingual .tr-line') && !!pdfPage(1)?.querySelector('.pdf-bilingual canvas')");
      await exec("window.scrollPdfTo = part => { el('viewport').scrollTop = pdfPage(part).offsetTop; };scrollPdfTo(2)");
      await until("currentPdf() === pdfPage(2) && el('where').title.includes('۳ از ۳') && el('languageMode').value === 'both'");
      await exec("el('languageMode').value='fa';el('languageMode').dispatchEvent(new Event('change'))");
      await until("!!pdfPage(2)?.querySelector('.translated-page .tr-line') && !pdfPage(2).querySelector('.pdf')");
      await until("!!pdfPage(1)?.querySelector('.translated-page .tr-line')");
      await exec("scrollPdfTo(1)");
      await until("currentPdf() === pdfPage(1) && el('where').title.includes('۲ از ۳') && el('languageMode').value === 'fa'");
      assert(await exec("!pdfPage(1).querySelector('.pdf') && !!pdfPage(2)?.querySelector('.translated-page')"));
      await exec("el('ai').click()");
      await until("el('assistant').open && !el('generate').disabled");
      await exec("el('generate').click()");
      await until("el('answer').value.includes('آزمایشی')");
      await exec("el('assistant').querySelector('.close').click()");
      // The old Persian-only page stays mounted until the dialog's close handler
      // reloads the newly saved translation. Wait for that content before switching modes.
      await until(
        "currentPdf() === pdfPage(1) && currentPdf()?.querySelector('.translated-page .tr-line')?.textContent.includes('آزمایشی') && !currentPdf().querySelector('.pdf')",
      );
      await exec("el('languageMode').value='both';el('languageMode').dispatchEvent(new Event('change'))");
      await until(
        "!!currentPdf()?.querySelector('.pdf-bilingual .pdf') && !!currentPdf()?.querySelector('.tr-line:not(.untranslated)')",
      );
      await snap('pdfTranslation');
      await exec(
        "el('back').click();document.querySelector('[data-filter=all]').click();[...document.querySelectorAll('.book')].find(b=>b.title.includes('کاج')).click()",
      );
      await until("!!document.querySelector('#page article')");
      await exec("el('languageMode').value='fa';el('languageMode').dispatchEvent(new Event('change'))");
      await until("!!document.querySelector('#page article .tr-line')");
      await exec("el('where').click();el('seek').value=0;el('seek').dispatchEvent(new Event('change'))");
      await until("document.querySelector('h1 .tr-line')?.textContent==='ترجمهٔ ایجنت'");
      assert.deepEqual(await sourceStyle(), ['fa', 'rtl', true]);
      await exec("el('ai').click()");
      await until(
        "el('assistant').open && !el('generate').disabled && el('generate').textContent.includes('ادامه')",
      );
      assert.equal(await exec("el('terms').value"), 'sun = خورشید');
      malformed = true;
      await exec("el('generate').click()");
      await until("el('job').textContent.includes('تطابق')");
      assert.equal(await exec("el('answer').value"), 'ترجمهٔ ایجنت');
      malformed = false;
      await exec("el('generate').click()");
      await until("el('generate').disabled && el('generate').textContent.includes('کامل')");
      await exec("el('assistant').querySelector('.close').click()");
      await until("document.querySelector('p .tr-line')?.textContent.includes('آزمایشی')");
      assert.equal(await exec("document.querySelector('h1 .tr-line').textContent"), 'ترجمهٔ ایجنت');
      console.log('Malformed responses were rejected. API resumed without overwriting MCP content.');
      console.log(
        'Translation tests passed for API, manual edit, MCP writes, persistence, conflicts, revocation, EPUB and PDF.',
      );
      await exec("window.luma.index({action:'settings',key:'enabled',value:true})");
      await exec("el('summary').click()");
      await until("el('assistant').open && !el('summaryMCP').disabled");
      await exec("el('summaryMCP').click()");
      await until("el('copyMcpSummary').disabled && el('mcpSummaryAccess').textContent.includes('فعال نیست')");
      await snap('mcp-summary-access');
      await exec(`window.luma.index({action:'grant',id:${JSON.stringify(bookId)},key:'shared',value:true})`);
      await until("!el('copyMcpSummary').disabled && el('mcpSummaryAccess').textContent.includes('مجاز است')");
      assert(await exec("el('summaryFullscreen').hidden"));
      let copiedSummaryPrompt;
      clipboard.writeText = async (text) => { copiedSummaryPrompt = text; };
      try {
        await exec("el('copyMcpSummary').click()");
        await until("el('mcpSummaryStatus').textContent.includes('در انتظار')");
      } finally {
        clipboard.writeText = writeText;
      }
      const requestId = copiedSummaryPrompt?.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/)?.[0];
      assert(requestId, 'Summary prompt is copied with a request ID');
      const summaryClient = new Client({ name: 'luma-summary-test', version: '1' });
      await summaryClient.connect(new StdioClientTransport(config));
      try {
        const summaryTool = (name, args) => summaryClient.callTool({ name, arguments: args });
        const getSource = (id) => summaryTool('get_summary_source', { requestId: id });
        assert((await getSource(require('node:crypto').randomUUID())).isError);
        assert((await getSource(requestId)).structuredContent.text.trim());
        const save = (text) => summaryTool('save_chapter_summary', { requestId, text });
        assert((await save('**خلاصهٔ فصل از ایجنت**')).structuredContent.saved);
        assert((await save('بازنویسی')).isError);
        assert((await getSource(requestId)).isError);
        await until("el('summaryContent').textContent.includes('خلاصهٔ فصل از ایجنت')");
        assert(await exec("getComputedStyle(el('summaryContent')).fontSize === getComputedStyle(document.querySelector('#page article')).fontSize"));
        await exec("el('summaryFullscreen').click()");
        await until("!el('assistant').open && !el('summaryPage').hidden && el('readerSummaryContent').textContent.includes('خلاصهٔ فصل از ایجنت')");
        assert(await exec("el('mcpSummary').closest('dialog').open === false && !el('summaryBadge').hidden"));
        await exec("el('summariesTab').click()");
        await until("[...el('summariesPane').querySelectorAll('button')].some(b=>b.textContent.includes('MCP'))");
        await exec("el('back').click(); document.querySelector('[data-filter=summaries]').click()");
        await until("!!el('shelf').querySelector('.book[title=\"جایی میان کاج‌ها\"]')");
        await exec("el('shelf').querySelector('.book[title=\"جایی میان کاج‌ها\"]').click()");
        await until("!el('summariesPane').hidden && [...el('summariesPane').querySelectorAll('button')].some(b=>b.textContent.includes('MCP'))");
      } finally {
        await summaryClient.close();
      }
      assert.deepEqual(exceptions, []);
      console.log('SMOKE PASS');
      app.exit(0);
    } catch (error) {
      console.error(error);
      await snap('failure');
      app.exit(1);
    }
  });
});
setTimeout(() => app.exit(2), 190000);
require('./dist/main.js');
