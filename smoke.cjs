const { app } = require('electron');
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
global.fetch = async (url, options) => {
  assert.equal(new URL(url).hostname, 'integrate.api.nvidia.com');
  calls++;
  const message = JSON.parse(options.body).messages[1].content;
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
      await until("document.querySelectorAll('.card').length===4");
      console.log(await exec("el('shelf').innerText"));
      await exec("el('resume').click()");
      await until("!!document.querySelector('#page article h1')");
      await exec("el('next').click(); el('mark').click()");
      await until("document.querySelector('#page article h1')?.textContent.includes('سنگ')");
      await snap('epub');
      await exec(
        "getSelection().selectAllChildren(document.querySelector('#page article p'));el('highlight').click()",
      );
      assert.equal(await exec("CSS.highlights.get('notes').size"), 1);
      await exec("el('toc').click(); el('marksTab').click()");
      assert.equal(await exec("el('chapters').querySelectorAll('button').length"), 1);
      await exec("el('chaptersTab').click()");
      await snap('chapters');
      await exec("el('toc').click();el('ai').click()");
      await until("el('assistant').open && el('engine').options.length===4");
      await exec("el('configure').click()");
      await until("!el('settings').hidden && el('serviceChoices').children.length===4");
      await snap('settings');
      await exec("el('secret').value=crypto.randomUUID();el('connect').click()");
      await until("el('settings').hidden && el('assistant').open");
      await exec("el('generate').click()");
      await until("el('answer').value.includes('آزمایشی') && !el('answer').disabled");
      await exec("el('assistant').close();el('summary').click()");
      await until(
        "el('part').hidden && el('summaryTitle').textContent.includes('سنگ') && el('answer').value.includes('3')",
      );
      await until(
        "el('answer').hidden && !!el('summaryContent').querySelector('strong') && !el('editSummary').hidden",
      );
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
      await until("el('summaryContent').textContent.includes('یادداشت من') && el('answer').hidden");
      await until("el('answer').value.includes('آزمایشی') && !el('answer').disabled");
      assert.equal(calls, 3);
      await exec("el('assistant').close();el('summary').click()");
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
        "document.querySelector('#page article h1')?.textContent.includes('سنگ') && el('mark').classList.contains('on')",
      );
      await until("CSS.highlights.get('notes')?.size===1");
      await exec(
        "el('back').click();document.querySelector('[data-filter=PDF]').click();document.querySelector('.book').click()",
      );
      await until("!!document.querySelector('.pdf canvas')");
      await snap('pdf');
      await exec("el('toc').click();el('summariesTab').click()");
      await until("!!el('summariesPane').querySelector('.hint')");
      await exec("el('hideSidebar').click()");
      await until("document.querySelector('.textLayer')?.textContent.includes('sea')");
      await exec(`(async()=>{
        const db=await new Promise(resolve=>{const r=indexedDB.open('luma');r.onsuccess=()=>resolve(r.result)});
        const books=await new Promise(resolve=>{const r=db.transaction('books').objectStore('books').getAll();r.onsuccess=()=>resolve(r.result)});
        const pdf=books.find(book=>book.format==='PDF');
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
      await exec("el('assistant').close();el('next').click()");
      await until("document.querySelector('.textLayer')?.textContent.includes('moving')");
      await exec(
        "el('searchBook').click();let q=el('bookQuery');q.value='observatory';q.dispatchEvent(new Event('input'))",
      );
      await until("!!document.querySelector('.result')");
      await exec("document.querySelector('.result').click()");
      await until("document.querySelector('.textLayer')?.textContent.includes('observatory')");
      await exec(
        "el('semantic').click();el('bookQuery').value='چرا سطح آب دریا با حرکت ماه تغییر می‌کند؟';el('lookup').requestSubmit()",
      );
      const start = Date.now();
      await until("el('stopSearch').hidden && !!el('matches').firstChild");
      console.log(
        'Semantic cold ms',
        Date.now() - start,
        await exec("el('matches').firstChild.innerText.slice(0,95)"),
      );
      assert(await exec("el('matches').firstChild.textContent.includes('moving clock')"));
      await snap('semantic');
      const warm = Date.now();
      await exec("el('lookup').requestSubmit()");
      await until("el('stopSearch').hidden && !!el('matches').firstChild");
      console.log('Semantic warm ms', Date.now() - warm);
      await exec("el('matches').firstChild.click()");
      await until(
        "document.querySelector('.textLayer')?.textContent.includes('moving') && CSS.highlights.get('found')?.size",
      );
      await exec("el('back').click();document.querySelector('[data-filter=all]').click()");
      const original = process.argv.find((arg) => arg.endsWith('.epub'));
      const { PDFDocument } = require('pdf-lib');
      const fixture = await PDFDocument.create();
      fixture.addPage().drawText('A new PDF');
      fixture.setTitle('Fresh Import');
      const pdf = path.join(profile, 'new.pdf');
      fs.writeFileSync(pdf, await fixture.save());
      wc.debugger.attach('1.3');
      const { root } = await wc.debugger.sendCommand('DOM.getDocument');
      const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '#files',
      });
      await wc.debugger.sendCommand('DOM.setFileInputFiles', {
        nodeId,
        files: [pdf, path.resolve('dist/3.pdf'), ...(original ? [original] : [])],
      });
      wc.debugger.detach();
      await until(
        "!el('add').disabled && document.querySelectorAll('.card').length===" + (original ? 6 : 5),
      );
      console.log(await exec("el('toast').textContent"));
      await exec("[...document.querySelectorAll('.book')].find(b=>b.title==='Fresh Import').click()");
      await until("document.querySelector('.textLayer')?.textContent.includes('A new PDF')");
      await exec("el('back').click()");
      if (original) {
        await exec("document.querySelector('.book').click()");
        await until("!!document.querySelector('#page article')");
        await exec("el('toc').click()");
        console.log(await exec("el('chapters').innerText.slice(0,200)"));
        await exec(
          "const chapters=[...el('chapters').querySelectorAll('button')]; (chapters.find(b=>b.textContent==='Introduction')||chapters[1]).click()",
        );
        await until(
          "!!document.querySelector('#page article') && document.querySelector('#page article').childElementCount>0",
        );
        await snap('imported');
        await exec(
          "el('findTab').click(); el('semantic').click();el('scope').value='part';el('bookQuery').value='فلسفه و ارزش شناخت حقیقت';el('lookup').requestSubmit()",
        );
        const chapterStart = Date.now();
        await until("el('stopSearch').hidden && !!el('matches').firstChild");
        assert(
          await exec(
            "[...el('matches').children].every(row=>row.querySelector('strong').textContent===el('chapters').querySelector('.selected').textContent)",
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
      await until("document.querySelectorAll('.card').length===" + (original ? 6 : 5));
      await exec(
        "window.el=id=>document.getElementById(id);[...document.querySelectorAll('.book')].find(b=>b.title.includes('کاج')).click()",
      );
      await until("!!document.querySelector('#page article')");
      await exec("el('toc').click();el('summariesTab').click()");
      await until("!!el('summariesPane').querySelector('button')");
      await exec("el('summariesPane').querySelector('button').click()");
      await until("el('summaryContent').textContent.includes('یادداشت من') && el('answer').hidden");
      assert.equal(calls, 3);
      await exec("el('assistant').close();el('back').click();el('openResearch').click()");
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
      assert.equal((await client.listTools()).tools.length, 9);
      assert((await tool('list_books')).isError);
      await exec("el('goAgents').click();el('enableAgents').click()");
      await until("!el('checkMcp').disabled");
      assert.equal((await tool('list_books')).structuredContent.results.length, 0);
      await exec("el('pickBooks').click();srcRow().querySelector('[data-grant=shared]').click()");
      await until("!!srcRow().querySelector('[data-grant=summaries]')");
      const [{ bookId }] = (await tool('list_books')).structuredContent.results;
      assert(bookId);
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
        "el('tabSources').click();window.pdfRow=()=>[...el('sourceRows').children].find(r=>r.querySelector('strong').textContent.includes('Tidal'));pdfRow().querySelector('button').click()",
      );
      await until("pdfRow().querySelector('small').textContent.startsWith('آماده')");
      await exec(
        "el('goFind').click();el('researchQuery').value='چرا سطح آب دریا با حرکت ماه تغییر می‌کند؟';el('researchForm').requestSubmit()",
      );
      await until("el('excerpts').firstChild?.querySelector('strong').textContent.includes('Tidal')");
      await exec("el('excerpts').querySelector('button').click()");
      await until(
        "document.querySelector('.textLayer')?.textContent.includes('moving') && !!CSS.highlights.get('found')?.size",
      );
      console.log(
        'Research, persistence, multi-book retrieval, grounded Q&A, MCP stdio, grants and revocation passed.',
      );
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
