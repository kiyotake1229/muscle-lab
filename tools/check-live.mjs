// 公開中のマッスルラボ（GitHub Pages）を、通しで動かして確かめる（docs #0011。実運用のあいだ、push のあとに流す）
// 使い方: node tools/check-live.mjs（要 Node.js 22 以降と Google Chrome。ほかに入れるものは無い）
//         画面の写真も残すとき: node tools/check-live.mjs <画像の出力先のフォルダ>
//         ローカルで配っている版を確かめるとき: node tools/check-live.mjs http://localhost:8821/
// 見るもの: 公開中の本体が手元と同じ → はじめての設定 → 種目の説明と動きの見本 → 実験を最後のセットまで → 記録がつく
//           → 開き直しても残る → 通信なしで開ける → 記録の書き出しと読み込み → 記録の控えのお知らせ（docs #0012）
//           → まわりのファイル → ページのエラーが無い
// しくみ: Chrome を画面なし・音なし（--mute-audio）で起動し、毎回あたらしい一時フォルダを Chrome の保存場所にして、
//         公開中のページのボタンを順に押す。記録はその一時フォルダの中にだけできて、終わると消える。
//         ふだん使っているブラウザや端末の記録には触らない。外部に送るものも無い（公開中のページを読むだけ）。
// 結果: 1項目ずつ OK / NG を出し、最後に数をまとめる。NG が1つでもあれば終了コード 1、途中で止まったら 2。
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const urlArg = args.find(a => /^https?:\/\//.test(a));
const BASE = (urlArg || 'https://kiyotake1229.github.io/muscle-lab/').replace(/\/?$/, '/');
const SUPPORT = 'https://kiyotake1229.github.io/muscle-lab/support.html';   // アプリの中に書いてあるサポートのページ（公開中の場所）
const outArg = args.find(a => a !== urlArg);
const out = outArg ? path.resolve(outArg) : null;
if (out) fs.mkdirSync(out, { recursive: true });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');

if (!fs.existsSync(CHROME)) { console.log('Google Chrome が見つかりません: ' + CHROME); process.exit(2); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mlab-live-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--mute-audio',
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
let port = null;
for (let i = 0; i < 150 && !port; i++) { try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { await sleep(100); } }
if (!port) { chrome.kill(); fs.rmSync(profile, { recursive: true, force: true }); console.log('Chrome を起動できませんでした'); process.exit(2); }
const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let seq = 0;
const pending = new Map(), waiters = new Map(), errors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map(a => a.value || a.description).join(' '));
  else if (m.method && waiters.has(m.method)) { waiters.get(m.method)(m.params); waiters.delete(m.method); }
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const once = method => new Promise(r => waiters.set(method, r));
const nav = async url => { const loaded = once('Page.loadEventFired'); await send('Page.navigate', { url }); await Promise.race([loaded, sleep(20000)]); await sleep(1500); };
// ページの中で使う小道具（ボタンを押す・待つ）。M は確認用の入口（?debug=1 を付けたときだけある）
const HELP = `const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const $=s=>document.querySelector(s); const $$=s=>[...document.querySelectorAll(s)];
  const click=async(s,wait)=>{ const el=$(s); if(!el) throw new Error('ボタンが無い: '+s); el.click(); await sleep(wait||260); };
  const M=window.__mlab;`;
const ev = async body => {
  // userGesture: 人が押したのと同じ扱いにする（「コピーする」は、人の操作の中でしか動かない）
  const r = await send('Runtime.evaluate', { expression: `(async()=>{ ${HELP} ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const shot = async name => { if (!out) return; const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from(s.data, 'base64')); };
let ok = 0, ng = 0;
const check = (label, cond, detail) => {
  if (cond) ok++; else ng++;
  console.log((cond ? '  OK  ' : '  NG  ') + label + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const network = offline => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
// はじめての設定を、ボタンを押して進める（目的: 筋肉をつける、器具: ダンベル、あとは初期値）
const ONBOARD = name => `
  await click('[data-act="ob-next"]');
  await click('.opt[data-k="goal"][data-v="bulk"]'); await click('[data-act="ob-next"]');
  await click('.opt[data-k="equip"][data-v="dumbbell"]'); await click('[data-act="ob-next"]');
  await click('[data-act="ob-next"]'); await click('[data-act="ob-next"]');
  $('#ob-name').value=${JSON.stringify(name)}; await click('[data-act="ob-next"]', 1600);`;
const NAME = '公開版の確認';

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  // 「コピーする」を確かめるために、この一時の Chrome の中だけ、クリップボードへの書き込みを許す（画面なしの Chrome は、そのままだと断る）
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Browser.grantPermissions', { origin: new URL(BASE).origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  console.log('確かめる場所: ' + BASE);

  console.log('0. 公開中の本体が、手元の index.html と同じか');
  const local = sha(fs.readFileSync(path.join(root, 'index.html')));
  const live = sha(Buffer.from(await (await fetch(BASE + 'index.html?t=' + Date.now(), { cache: 'no-store' })).arrayBuffer()));
  check('公開中の本体が手元と同じ（違うときは、反映を待つか、push していない変更が無いかを見る）', local === live, live.slice(0, 12));

  console.log('1. 何も記録が無い状態で開く');
  await nav(BASE + '?debug=1');
  let r = await ev(`return {title:document.title, ob:!!$('#ob.on'), ver:M&&M.VERSION, onboarded:M&&M.S.onboarded, mv:!!(M&&M.moveSVG), n:M&&M.EX.length};`);
  check('ページが開く（題名）', /マッスルラボ/.test(r.title), r.title);
  check('はじめての設定の画面が出る', r.ob && r.onboarded === false);
  check('動きの見本が入った版である', r.mv && r.n > 0, 'v' + r.ver + '・種目 ' + r.n);
  await shot('1-first');

  console.log('2. はじめての設定を、ボタンを押して終える');
  r = await ev(`${ONBOARD(NAME)}
    if(M.S.cur.type!=='train'){ M.setTrainToday(); }
    return {onboarded:M.S.onboarded, name:M.S.profile.name, equip:M.S.profile.equip, type:M.S.cur.type, items:M.S.cur.plan?M.S.cur.plan.items.length:0, ob:!!$('#ob'), rows:$$('.exl-b').length, today:M.today()};`);
  check('設定が保存され、ホームに今日の実験が出る', r.onboarded && r.equip === 'dumbbell' && r.type === 'train' && r.items >= 3 && !r.ob, r);
  check('ホームの種目の行が、押せる行になっている', r.rows === r.items, r.rows + ' 行');
  const today = r.today;

  console.log('3. 種目を押して、やり方と動きの見本を見る');
  r = await ev(`await click('.exl-b', 700);
    const sv=$('.ov svg.mv'); const a=sv&&sv.lastElementChild.innerHTML; await sleep(900); const b=sv&&sv.lastElementChild.innerHTML;
    return {sheet:!!$('.ov'), fig:!!sv, moving:!!a&&a!==b, how:(($('.ov .how')||{}).innerText||'').length>10, tip:(($('.ov .tip')||{}).innerText||'').trim().length>3};`);
  check('説明が開き、動きの見本が動いている', r.sheet && r.fig && r.moving, r);
  check('やり方の文とコツの文が出ている', r.how && r.tip);
  await shot('3-detail');

  console.log('4. 実験を始めて、最後のセットまで押して進める');
  r = await ev(`while($('.ov')){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await sleep(450); }
    await click('[data-act="wk-open"]', 900);
    const list={figs:$$('svg.mv').length, live:$$('svg.mv-live').length, hows:$$('.wl-how').length};
    await click('[data-act="wk-start"]', 900);
    const set={fig:$$('.wk-fig svg.mv').length, how:$$('.how-c').length};
    let sets=0, rests=0, nextCards=0, guard=0;
    while(guard++<400){
      if($('[data-act="wk-feel"]')) break;
      if($('[data-act="wk-rest-skip"]')){ if($('.nx-c')) nextCards++; rests++; await click('[data-act="wk-rest-skip"]', 140); continue; }
      if($('[data-act="wk-done"]')){ sets++; await click('[data-act="wk-done"]', 160); continue; }
      await sleep(120);
    }
    return {list,set,sets,rests,nextCards,feel:!!$('[data-act="wk-feel"]')};`);
  check('今日のメニューに、種目ごとの動きの見本とやり方が並ぶ', r.list.figs >= 3 && r.list.live === r.list.figs && r.list.hows === r.list.figs, r.list);
  check('セットの画面に、動きの見本とやり方のカードが出る', r.set.fig === 1 && r.set.how >= 1, r.set);
  check('全部のセットを終えると、負荷の感想を聞かれる', r.feel && r.sets >= 6, { sets: r.sets, rests: r.rests, nextCards: r.nextCards });
  await shot('4-feel');
  r = await ev(`await click('[data-act="wk-feel"][data-v="ok"]', 1200);
    const res=!!$('[data-act="wk-end"]'); await click('[data-act="wk-end"]', 900);
    const S=M.S, d=S.days[${JSON.stringify(today)}]||{};
    return {res, done:d.done, sets:d.sets, sessions:S.totals.sessions, sum:Object.values(S.parts).reduce((a,p)=>a+p.exp,0), streak:S.streak.cur, finished:!!S.cur.finished, rp:S.rp};`);
  check('結果の画面が出て、今日の記録がつく', r.res && r.done && r.sessions === 1 && r.sum > 0 && r.streak === 1 && r.finished, r);
  const after = r;
  await sleep(1500);
  await shot('5-home-after');

  console.log('5. 開き直しても記録が残る／Service Worker が保存している');
  r = await ev(`const reg=await Promise.race([navigator.serviceWorker.ready, sleep(8000).then(()=>null)]);
    const mine=(await caches.keys()).filter(k=>k.startsWith('musclelab-'));
    const c=mine[0]?await caches.open(mine[0]):null; const n=c?(await c.keys()).length:0;
    return {reg:!!reg, caches:mine, files:n};`);
  check('Service Worker が登録され、ファイルを保存している', r.reg && r.caches.length === 1 && r.files >= 7, r);
  await nav(BASE);
  r = await ev(`const S=JSON.parse(localStorage.getItem('musclelab.v1')); return {ctl:!!navigator.serviceWorker.controller, sessions:S.totals.sessions, name:S.profile.name, ob:!!document.querySelector('#ob')};`);
  check('開き直しても、記録がそのまま出る', r.sessions === 1 && r.name === NAME && !r.ob && r.ctl, r);

  console.log('6. 通信を切って開く');
  await network(true);
  await nav(BASE);
  r = await ev(`let S=null; try{ S=JSON.parse(localStorage.getItem('musclelab.v1')); }catch(e){} return {online:navigator.onLine, title:document.title, view:!!$('#view')&&$('#view').children.length>0, sessions:S&&S.totals.sessions, tabs:$$('#tabs .tab').length};`);
  check('通信なしでもアプリが開き、記録が出る', r.online === false && /マッスルラボ/.test(r.title) && r.view && r.sessions === 1 && r.tabs === 3, r);
  await shot('6-offline');
  r = await ev(`await click('#tabs [data-tab="meal"]', 800); const t=$('#view').innerText; const meal=/kcal/.test(t)&&/たんぱく質/.test(t);
    await click('#tabs [data-tab="log"]', 800); const log=$('#view').innerText.length>40; await click('#tabs [data-tab="home"]', 500); return {meal, log};`);
  check('通信なしで、食事と記録のタブも開く', r.meal === true && r.log === true, r);
  await network(false);

  console.log('7. 記録の書き出しと読み込み（別の端末への引き継ぎ）');
  await nav(BASE + '?debug=1');
  r = await ev(`await click('[data-act="settings"]', 700); await click('[data-act="export"]', 600);
    const E=$('#ex-ta').value; let o=null; try{ o=JSON.parse(E); }catch(e){}
    return {E, okJson:!!o, same:E===JSON.stringify(M.S), len:E.length, st:(($('#bk-st')||{}).innerText||''), card:!!$('#bk-card')};`);
  check('書き出した文字が、いまの記録と同じ内容', r.okJson && r.same, r.len + ' 文字');
  check('使い始めた日は、控えのお知らせを出さない（設定には「まだ書き出していません」と出る）', !r.card && /まだ書き出していません/.test(r.st), r.st);
  const E = r.E;
  await ev(`M.reset(); return 1;`);   // 一時フォルダの中の記録を消して、別の端末のつもりにする
  await nav(BASE + '?debug=1');
  r = await ev(`const fresh=!!$('#ob.on')&&M.S.totals.sessions===0;
    ${ONBOARD('べつの端末')}
    await click('[data-act="settings"]', 700); await click('[data-act="import"]', 600);
    $('#im-ta').value=${JSON.stringify(E)}; await click('[data-act="import-go"]', 600); await click('[data-act="cf-ok"]', 1200);
    const S=M.S; return {fresh, name:S.profile.name, sessions:S.totals.sessions, done:!!(S.days[${JSON.stringify(today)}]||{}).done, sum:Object.values(S.parts).reduce((a,p)=>a+p.exp,0), sheets:$$('.ov').length, stored:JSON.parse(localStorage.getItem('musclelab.v1')).profile.name};`);
  check('消した状態（別の端末のつもり）に読み込むと、記録が戻る', r.fresh && r.name === NAME && r.sessions === 1 && r.done && r.sum === after.sum && r.stored === NAME, r);

  console.log('8. 記録の控えのお知らせ（日付を進めて確かめる。進めるのは、この一時フォルダの中の時計だけ）');
  // 読み込んだ直後は「控えがある」扱い。7日進めて記録を1日足すと、お知らせが出る
  const closeAll = `while($('.ov')){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await sleep(450); }`;
  r = await ev(`${closeAll}
    const first={at:M.S.bk.at, n:M.S.bk.n, card:!!$('#bk-card'), today:M.today()};
    M.shiftDays(7); await sleep(900); ${closeAll}
    const quiet=!$('#bk-card');                       // 記録が増えていないので、まだ出ない
    if(M.S.cur.type==='train') M.simulate('ok'); else M.restCheckIn();
    M.pending.week=null; M.pending.rank=null; M.shiftDays(0); await sleep(900); ${closeAll}
    const c=$('#bk-card'); const shown=!!c, text=c?c.innerText.replace(/\\s+/g,' '):'';
    await click('#bk-card [data-act="bk-later"]', 600);
    const later=!$('#bk-card')&&M.S.bk.later===M.today();
    M.shiftDays(3); await sleep(900); ${closeAll}
    return {first, quiet, shown, text, later, back:!!$('#bk-card'), info:M.backupInfo()};`);
  check('読み込んだ直後は「控えがある」扱いで、お知らせを出さない', r.first.at === r.first.today && r.first.n === 1 && !r.first.card, r.first);
  check('7日たっても、記録が増えていなければ出さない', r.quiet === true);
  check('7日たって記録が増えると、ラボの画面にお知らせが出る', r.shown && /控え/.test(r.text) && /前回/.test(r.text), r.text.slice(0, 80));
  check('「あとで」を押すと消えて、3日後にもう一度出る', r.later && r.back, r.info);
  await shot('8-backup');
  await ev(`await click('#bk-card [data-act="export"]', 700); return 1;`);
  r = await ev(`await click('[data-act="copy"]', 900);
    const marked=M.S.bk.at===M.today()&&M.S.bk.n===M.doneDays()&&M.S.bk.later===null;
    const saved=JSON.parse(localStorage.getItem('musclelab.v1')).bk.at===M.today();
    ${closeAll}
    const gone=!$('#bk-card');
    await click('[data-act="settings"]', 700); const st=(($('#bk-st')||{}).innerText||''); ${closeAll}
    return {marked, saved, gone, st, toast:(($('#toast')||{}).innerText||'')};`);
  check('「記録を書き出す」→「コピーする」で、お知らせが消える', r.marked && r.saved && r.gone, { marked: r.marked, saved: r.saved, gone: r.gone, toast: r.toast });
  check('設定の画面に、最後に書き出した日が出る', /最後に書き出したのは .+（今日）です/.test(r.st), r.st);

  console.log('9. まわりのファイル');
  for (const f of ['manifest.json', 'sw.js', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'icon.svg', 'support.html']) {
    const res = await fetch(BASE + f + '?t=' + Date.now(), { cache: 'no-store' });
    check(f + ' が取れる', res.status === 200, res.status + ' ' + (res.headers.get('content-type') || ''));
  }
  r = await ev(`await click('[data-act="settings"]', 700); const a=$$('.ov a').find(x=>/サポート/.test(x.textContent)); return {href:a&&a.href};`);
  check('設定からサポートのページへのリンクがある', r.href === SUPPORT, r.href);

  check('ページのエラーが無い', errors.length === 0, errors.length ? errors.join(' / ').slice(0, 600) : undefined);
  console.log(`\n結果: OK ${ok} ／ NG ${ng}`);
  process.exitCode = ng ? 1 : 0;
} catch (e) {
  console.log('途中で止まった: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | '));
  await shot('error').catch(() => {});
  if (errors.length) console.log('ページのエラー: ' + errors.join(' / ').slice(0, 600));
  process.exitCode = 2;
} finally {
  ws.close();
  chrome.kill();
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true });   // この中で作った Chrome の一時フォルダだけを消す
}
