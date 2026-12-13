const { app } = require('electron');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'luma-test-'));
app.setPath('userData', profile);
// Intercept all model calls in this process. No provider account is used.
let calls = 0;
global.fetch = async (url, options) => {
  assert.equal(new URL(url).hostname, 'integrate.api.nvidia.com');
  calls++;
  const message = JSON.parse(options.body).messages[1].content;
  return Response.json({
    choices: [{ message: { content: message === 'Hello' ? 'OK' : 'خروجی آزمایشی ' + calls } }],
  });
};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
app.once('browser-window-created', (_, win) => {
  const wc = win.webContents;
  wc.setBackgroundThrottling(false);
  wc.on('console-message', (info) => console.log(info.level, info.message.slice(0, 320), info.lineNumber));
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
      await until("!!document.querySelector('article h1')");
      await exec("el('next').click(); el('mark').click()");
      await until("document.querySelector('article h1')?.textContent.includes('سنگ')");
      await snap('epub');
      await exec(
        "getSelection().selectAllChildren(document.querySelector('article p'));el('highlight').click()",
      );
      assert.equal(await exec("CSS.highlights.get('notes').size"), 1);
      await exec("el('toc').click(); el('marksTab').click()");
      assert.equal(await exec("el('chapters').querySelectorAll('button').length"), 1);
      await exec("el('chaptersTab').click()");
      await snap('chapters');
      await exec("el('toc').click();el('ai').click()");
      await until("el('assistant').open && el('engine').options.length===4");
      await exec("el('configure').click()");
      await until("el('settings').open");
      await snap('settings');
      await exec("el('secret').value=crypto.randomUUID();el('connect').click()");
      await until("!el('settings').open");
      await exec("el('generate').click()");
      await until("el('answer').value.includes('آزمایشی') && !el('answer').disabled");
      await exec("el('assistant').close();el('summary').click()");
      await until(
        "el('part').hidden && el('summaryTitle').textContent.includes('سنگ') && el('answer').value.includes('3')",
      );
      await snap('summary');
      await until("el('answer').value.includes('آزمایشی') && !el('answer').disabled");
      assert.equal(calls, 3);
      await exec("el('assistant').close();el('summary').click()");
      await until("el('answer').value.includes('3') && !el('answer').disabled");
      assert.equal(calls, 3);
      await exec("el('configure').click()");
      await until("el('settings').open && !el('forget').hidden");
      await exec("el('forget').click()");
      await until("el('forget').hidden");
      await exec("el('settings').close();el('assistant').close();el('back').click();el('resume').click()");
      await until(
        "document.querySelector('article h1')?.textContent.includes('سنگ') && el('mark').classList.contains('on')",
      );
      await until("CSS.highlights.get('notes')?.size===1");
      await exec(
        "el('back').click();document.querySelector('[data-filter=PDF]').click();document.querySelector('.book').click()",
      );
      await until("!!document.querySelector('.pdf canvas')");
      await snap('pdf');
      assert(await exec("document.querySelector('.textLayer').textContent.includes('sea')"));
      await exec("el('next').click()");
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
        await until("!!document.querySelector('article')");
        await exec("el('toc').click()");
        console.log(await exec("el('chapters').innerText.slice(0,200)"));
        await exec(
          "const chapters=[...el('chapters').querySelectorAll('button')]; (chapters.find(b=>b.textContent==='Introduction')||chapters[1]).click()",
        );
        await until(
          "!!document.querySelector('article') && document.querySelector('article').childElementCount>0",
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
      console.log('SMOKE PASS');
      app.exit(0);
    } catch (error) {
      console.error(error);
      await snap('failure');
      app.exit(1);
    }
  });
});
setTimeout(() => app.exit(2), 120000);
require('./dist/main.js');
