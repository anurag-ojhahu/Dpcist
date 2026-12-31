'use strict';
const { Worker, isMainThread, workerData, parentPort } = require('node:worker_threads');

if (!isMainThread) {
  const WordExtractor = require('word-extractor');
  new WordExtractor().extract(Buffer.from(workerData))
    .then(doc => parentPort.postMessage(doc.getBody().trim()))
    .catch(() => parentPort.postMessage(''));
}

let active = 0;
async function extract(bytes) {
  if (active >= 2) return '';
  const worker = new Worker(__filename, {workerData:bytes,resourceLimits:{maxOldGenerationSizeMb:64}});
  active++;
  try {
    return await new Promise(resolve => {
      const timer = setTimeout(() => resolve(''), 5000);
      const finish = text => {clearTimeout(timer);resolve(text)};
      worker.once('message',finish);
      worker.once('error',()=>finish(''));
      worker.once('exit',()=>finish(''));
    });
  } finally {
    await worker.terminate();
    active--;
  }
}

module.exports = async function wordPreview(res,headers,row) {
  const text = await extract(row.document_bytes);
  const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const title = escape(row.title);
  headers(res,200,'text/html; charset=utf-8',{'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"});
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title} | DPCIST</title>
    <style>body{max-width:48rem;margin:3rem auto;padding:0 6%;color:#103d30;font:16px/1.6 system-ui;overflow-wrap:anywhere}
    a{color:inherit;font-weight:bold}article{border-top:2px solid #d9ab45;padding-top:1rem;white-space:pre-wrap;color:#222;font:18px/1.6 Georgia,serif}</style>
    <main><strong>DPCIST · Word preview</strong><h1>${title}</h1>
    <p>${text?'Text only. Download the original for images and formatting.':'Preview unavailable. Please download the original.'}</p>
    <p><a href="download" download>Download ${row.ext.toUpperCase()} ↓</a></p><article>${escape(text)}</article></main></html>`);
};
