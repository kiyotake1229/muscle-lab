// マッスルラボの自動チェック（画面なしで、ルールの部分だけを動かす）
// 使い方: node tools/check.mjs
// index.html の中のスクリプトを取り出して Node.js の中で実行し、
// メニュー作り・回復・レベル・食事の目安・研究発表を、設定の全組み合わせで確かめる。
// 最後に、iOS アプリの中だけ動く部分（記録の控え・触覚・お知らせの予約）を、Capacitor を模した環境で確かめる。
// あわせて、サポートページ（support.html）と、アプリの中からのリンク・計算式の出典が消えていないことも確かめる。
// iOS の起動画面の画像が、iOS の上限に収まる大きさであることも確かめる。
// iOS アプリの対象端末が iPhone だけのままであることも確かめる（iPad を入れて公開すると、あとから外せない）。
// 種目ごとの「動きの見本」が全種目にあり、手足が届く・床に沈まない・枠からはみ出さない・途中で関節が飛ばないことも確かめる。
// 記録の控えのお知らせ（7日たって記録が増えていたら出す・「あとで」で3日あける・書き出すと消える）も確かめる。
// 見た目のルール（共通の CLAUDE.md 11章。ずっと動く動き・光・グラデーション・文字のボタンのアイコンを使わない）が戻っていないことも確かめる。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(dir, '..', 'index.html'), 'utf8');
const m = html.match(/<script>\n([\s\S]*?)<\/script>\n<!-- @artifact-end -->/);
if (!m) { console.error('index.html の中にアプリのスクリプトが見つかりません'); process.exit(1); }

let api = null;
const store = {};
const ctx = {
  console, performance, setTimeout, clearTimeout, setInterval, clearInterval,
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  __MLAB_TEST__: a => { api = a; },
};
vm.createContext(ctx);
vm.runInContext(m[1], ctx, { filename: 'index.html<script>' });
if (!api) { console.error('テスト用の入口（__MLAB_TEST__）が呼ばれませんでした'); process.exit(1); }

let pass = 0, fail = 0;
const fails = [];
function ok(cond, msg) { if (cond) pass++; else { fail++; if (fails.length < 40) fails.push(msg); } }
const PART_IDS = api.PARTS.map(p => p.id);

// ---- 1. データの整合性 ----
{
  const ids = new Set();
  for (const e of api.EX) {
    ok(!ids.has(e.id), `種目IDの重複: ${e.id}`); ids.add(e.id);
    ok(PART_IDS.includes(e.part), `種目 ${e.id}: 部位が不正`);
    ok(e.sub.every(s => PART_IDS.includes(s) && s !== e.part), `種目 ${e.id}: 補助の部位が不正`);
    ok(['b', 'd', 'g'].includes(e.eq), `種目 ${e.id}: 器具が不正`);
    ok(e.lv >= 1 && e.df >= 1 && e.df <= 5 && e.base >= 3, `種目 ${e.id}: 数値が不正`);
    ok(e.how.length > 10 && e.tip.length > 3, `種目 ${e.id}: 説明が短すぎる`);
  }
  for (const p of PART_IDS) {
    const lv1 = api.EX.filter(e => e.part === p && e.eq === 'b' && e.lv === 1);
    ok(lv1.length >= 2, `部位 ${p}: 自重・Lv.1 の種目が2つ未満`);
  }
  for (const st of ['h', 'c', 'o']) for (const s of api.SLOTS) {
    const n = api.MEALS.filter(x => x.st === st && x.slots.includes(s.id)).length;
    ok(n >= 4, `食事の例が少ない: ${st}/${s.id} = ${n}`);
  }
  for (const x of api.MEALS) ok(x.k > 0 && x.p > 0 && x.items.length > 0, `食事の例の数値が不正: ${x.name}`);
  ok(api.lvInfo(0).lv === 1 && api.lvInfo(59).lv === 1 && api.lvInfo(60).lv === 2 && api.lvInfo(145).lv === 3, 'レベルの境目が想定と違う');
  let prev = 0; for (let e = 0; e < 20000; e += 37) { const l = api.lvInfo(e).lv; ok(l >= prev, 'レベルが経験値に対して単調でない'); prev = l; }
}

// ---- 2. 設定の全組み合わせで、毎日使った場合を 77日ぶん再現する ----
function fresh(profile) {
  api.reset();
  const S = api.defaults();
  Object.assign(S.profile, profile);
  S.onboarded = true; S.created = api.today();
  api.S = api.normalize(S);
}
function noNaN(obj) { return !/NaN|Infinity|null,"exp"/.test(JSON.stringify(obj.parts)) && Number.isFinite(obj.rp); }
const goals = ['bulk', 'cut', 'keep'], equips = ['body', 'dumbbell', 'gym'], mins = [10, 20, 30], freqs = [2, 3, 4, 5, 6];
const feels = ['ok', 'easy', 'ok', 'hard', 'ok'];
let combos = 0, sessionsTotal = 0;
for (const goal of goals) for (const equip of equips) for (const minutes of mins) for (const freq of freqs) {
  combos++;
  const tag = `${goal}/${equip}/${minutes}分/週${freq}`;
  fresh({ goal, equip, minutes, freq, sex: 'm', age: 30, height: 172, weight: 68 });
  const trained = [];
  let lastTotal = 0, weeks = 0;
  for (let day = 0; day < 77; day++) {
    api.startDay();
    const S = api.S, c = S.cur;
    ok(c && c.date === api.today(), `${tag} ${day}日目: 今日の状態が作られていない`);
    if (day === 0) ok(c.type === 'train', `${tag}: 初日が実験の日になっていない`);
    if (c.type === 'train') {
      const ids = c.plan.items.map(i => i.id);
      ok(ids.length >= 1, `${tag} ${day}日目: メニューが空`);
      ok(new Set(ids).size === ids.length, `${tag} ${day}日目: メニューに同じ種目が2回ある`);
      ok(c.plan.est > 0 && c.plan.est <= minutes * 2 + 6, `${tag} ${day}日目: 所要時間が不自然（${c.plan.est}分）`);
      for (const it of c.plan.items) {
        const e = api.EX.find(x => x.id === it.id);
        ok(api.isReady(e.part, c.date), `${tag} ${day}日目: 回復中の部位（${e.part}）がメニューに入っている`);
        ok(it.reps >= 3 && it.reps <= 120 && it.sets >= 2, `${tag} ${day}日目: 回数が不自然（${e.id} ${it.reps}）`);
        const rank = { body: 0, dumbbell: 1, gym: 2 }[equip], er = { b: 0, d: 1, g: 2 }[e.eq];
        ok(er <= rank, `${tag} ${day}日目: 器具の設定にない種目（${e.id}）`);
        ok(e.lv <= api.lvInfo(S.parts[e.part].exp).lv, `${tag} ${day}日目: まだ解放されていない種目（${e.id}）`);
      }
      const r = api.simulate(feels[day % feels.length]);
      ok(r && r.setsDone === r.setsAll && r.rp >= 50, `${tag} ${day}日目: 実験の集計が不正`);
      trained.push(day); sessionsTotal++;
    } else {
      const r = api.restCheckIn();
      ok(r && r.rp === 20, `${tag} ${day}日目: 回復の記録が不正`);
    }
    // 食事: 日によって 0〜4 回記録する
    const nMeal = (day * 7 + freq) % 5;
    api.SLOTS.slice(0, nMeal).forEach(s => api.toggleMeal(s.id));
    ok(noNaN(api.S), `${tag} ${day}日目: 数値が壊れている`);
    ok(api.S.streak.cur === day + 1, `${tag} ${day}日目: 連続日数が ${api.S.streak.cur}（想定 ${day + 1}）`);
    const total = PART_IDS.reduce((s, p) => s + api.S.parts[p].exp, 0);
    ok(total >= lastTotal, `${tag} ${day}日目: 経験値の合計が減った`); lastTotal = total;
    api.shiftDays(1);
  }
  // 続く7日間のどこを取っても、設定した回数を超えて鍛えさせない
  for (let d = 0; d + 7 <= 77; d++) {
    const n = trained.filter(x => x >= d && x < d + 7).length;
    ok(n <= freq, `${tag}: ${d}日目からの7日間に ${n}回（設定は週${freq}回）`);
  }
  // 逆に、少なすぎてもいけない（11週で、設定の8割以上）
  ok(trained.length >= Math.floor(freq * 11 * 0.8), `${tag}: 実験の回数が少ない（${trained.length}回 / 11週）`);
  // 全部位をまんべんなく鍛えている
  for (const p of PART_IDS) ok(api.S.parts[p].exp > 0, `${tag}: ${p} を一度も鍛えていない`);
  const lvs = PART_IDS.map(p => api.lvInfo(api.S.parts[p].exp).lv);
  ok(Math.max(...lvs) - Math.min(...lvs) <= Math.max(4, Math.max(...lvs) * 0.6), `${tag}: 部位のレベルの偏りが大きい（${lvs.join(',')}）`);
  // 研究発表が毎週つく
  weeks = Object.values(api.S.weeks).filter(w => !w.skip).length;
  ok(weeks >= 10, `${tag}: 研究発表が ${weeks}回しかない`);
  ok(Object.values(api.S.weeks).every(w => w.skip || 'SABC'.includes(w.g)), `${tag}: 研究発表の評価が不正`);
  // 保存して読み直しても同じ
  const snap = JSON.stringify(api.S);
  api.save(); api.load();
  ok(JSON.stringify(api.S) === snap, `${tag}: 保存して読み直すと内容が変わる`);
}

// ---- 3. 気まぐれな使い方（休む・サボる・やり直す）でも壊れない ----
{
  fresh({ goal: 'bulk', equip: 'body', minutes: 20, freq: 3, sex: 'x', age: 25, height: 165, weight: 60 });
  let r = 12345;
  const rand = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
  for (let day = 0; day < 200; day++) {
    api.startDay();
    const c = api.S.cur, x = rand();
    if (x < 0.25) { /* 開いただけで何もしない */ }
    else if (c.type === 'train') {
      if (x < 0.35) { ok(api.setRestToday(), '「今日は休む」に切り替えられない'); api.restCheckIn(); }
      else if (x < 0.5) {
        // 途中までやって、感想を答えずに閉じる（翌日に自動で集計される）
        const pr = api.initProg(); pr.sets[0].push(c.plan.items[0].reps);
      } else { api.swapItem(0); api.simulate(['easy', 'ok', 'hard'][day % 3]); }
    } else {
      if (x < 0.45 && api.setTrainToday()) api.simulate('ok'); else api.restCheckIn();
    }
    if (rand() < 0.5) api.toggleMeal('b');
    if (rand() < 0.2) api.toggleMeal('b');
    ok(noNaN(api.S), `気まぐれ ${day}日目: 数値が壊れている`);
    ok(api.S.rp >= 0 && PART_IDS.every(p => api.S.parts[p].exp >= 0), `気まぐれ ${day}日目: マイナスの値がある`);
    api.shiftDays(rand() < 0.15 ? 3 : 1);
  }
  ok(api.S.totals.sessions > 20, '気まぐれ: 実験の回数が数えられていない');
  ok(api.S.streak.best >= api.S.streak.cur, '気まぐれ: 最長記録が現在の連続より短い');
}

// ---- 4. 食事の目安 ----
{
  for (const sex of ['m', 'f', 'x']) for (const goal of goals) for (const weight of [40, 55, 70, 95, 130]) for (const age of [15, 30, 70]) {
    fresh({ goal, equip: 'body', minutes: 20, freq: 3, sex, age, height: sex === 'f' ? 158 : 172, weight });
    api.startDay();
    const n = api.nutrition(), tag = `${sex}/${goal}/${weight}kg/${age}歳`;
    ok(n.k >= 1200 && n.k <= 4500, `${tag}: カロリーが範囲外（${n.k}）`);
    ok(n.k >= n.bmr - 25, `${tag}: 基礎代謝を下回っている`);
    ok(n.p >= 55 && n.p <= 200 && n.f >= 30 && n.c >= 50, `${tag}: 栄養素が不自然（P${n.p} F${n.f} C${n.c}）`);
    ok(Math.abs(n.p * 4 + n.f * 9 + n.c * 4 - n.k) <= 60, `${tag}: 栄養素の合計がカロリーと合わない`);
    if (goal === 'cut' && age < 18) ok(n.k >= n.tdee - 30, `${tag}: 18歳未満なのに減らしている`);
    for (const st of ['h', 'c', 'o']) for (const s of api.SLOTS) {
      const tg = api.slotTarget(s.id);
      for (let k = 0; k < 3; k++) {
        const o = api.mealPick(s.id, st, api.today(), k);
        ok(o && o.k > 0 && o.p > 0 && o.items.length > 0, `${tag}: 食事の例が出ない（${st}/${s.id}）`);
      }
      // いちばん合う例は、目安から大きく外れない（間食は幅を広めに見る）
      const best = api.mealOptions(s.id, st)[0], tolK = s.id === 's' ? 1.0 : 0.6;
      ok(Math.abs(best.k - tg.k) / tg.k <= tolK, `${tag}: ${st}/${s.id} の例がカロリーの目安から遠い（${best.k} / ${Math.round(tg.k)}）`);
    }
  }
}

// ---- 5. iOS アプリの中の動き（Capacitor を模した環境で確かめる。実機の通知・振動そのものは確かめられない） ----
// アプリ本体を、にせものの window.Capacitor がある環境でもう一度動かし、呼び出しの中身を記録して確かめる。
// 時刻は 2026-11-19 10:00 に固定する（お知らせの予約が、実行した時刻によって変わらないようにするため）。
function makeNative(opt = {}) {
  const calls = [], ls = {}, prefs = Object.assign({}, opt.prefs);
  const state = { perm: opt.perm || 'prompt', grantOnAsk: opt.grantOnAsk !== false, failSchedule: false };
  const rec = (plugin, method, arg, ret) => { calls.push({ plugin, method, arg }); return Promise.resolve(ret); };
  const Plugins = opt.noPlugins ? {} : {
    Haptics: { impact: a => rec('Haptics', 'impact', a) },
    Preferences: {
      get: a => (opt.hang ? new Promise(() => {}) : rec('Preferences', 'get', a, { value: a.key in prefs ? prefs[a.key] : null })),
      set: a => { prefs[a.key] = a.value; return rec('Preferences', 'set', a); },
      remove: a => { delete prefs[a.key]; return rec('Preferences', 'remove', a); },
    },
    LocalNotifications: {
      checkPermissions: () => rec('LocalNotifications', 'checkPermissions', null, { display: state.perm }),
      requestPermissions: () => { if (state.perm === 'prompt') state.perm = state.grantOnAsk ? 'granted' : 'denied'; return rec('LocalNotifications', 'requestPermissions', null, { display: state.perm }); },
      cancel: a => rec('LocalNotifications', 'cancel', a),
      schedule: a => { calls.push({ plugin: 'LocalNotifications', method: 'schedule', arg: a }); return state.failSchedule ? Promise.reject(new Error('fail')) : Promise.resolve({ notifications: a.notifications.map(n => ({ id: n.id })) }); },
    },
  };
  const FIXED = new Date(2026, 10, 19, 10, 0, 0).getTime();
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(FIXED); } static now() { return FIXED; } }
  let napi = null;
  const nctx = {
    console, performance, setTimeout, clearTimeout, setInterval, clearInterval, Date: FakeDate,
    localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => { delete ls[k]; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    window: { Capacitor: { isNativePlatform: () => true, Plugins }, webkit: opt.noPlugins ? undefined : { messageHandlers: { launchDone: { postMessage: a => { rec('App', 'launchDone', a); } } } } },
    __MLAB_TEST__: a => { napi = a; },
  };
  if (opt.raf) nctx.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 16);
  vm.createContext(nctx);
  vm.runInContext(m[1], nctx, { filename: 'index.html<script>' });
  const of = (plugin, method) => calls.filter(c => c.plugin === plugin && (!method || c.method === method));
  return { api: napi, calls, of, ls, prefs, state, FIXED, ctx: nctx };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KEY = 'musclelab.v1';
function startNative(n, profile) {
  const S = n.api.defaults();
  Object.assign(S.profile, { goal: 'bulk', equip: 'body', minutes: 20, freq: 3, sex: 'm', age: 30, height: 172, weight: 68 }, profile);
  S.onboarded = true;
  n.api.S = n.api.normalize(S);
  n.api.startDay();
}
{
  // Web（Capacitor なし）では何も呼ばない
  ok(api.NATIVE === false, 'Web なのに NATIVE が true になっている');
  ok(api.defaults().set.remind === false && api.defaults().set.remindAt === '19:00', 'お知らせの初期値が OFF・19:00 でない');
  const bad = api.defaults(); bad.set.remind = 'yes'; bad.set.remindAt = '25:99';
  const fixed = api.normalize(JSON.parse(JSON.stringify(bad)));
  ok(fixed.set.remind === false && fixed.set.remindAt === '19:00', 'お知らせの設定の壊れた値が既定値に直らない');
  ok((await api.restoreNative()) === false, 'Web なのに控えから戻そうとした');
  await api.syncRemind();   // 何も起きず、例外も出ないこと

  // 記録の二重保存
  const n = makeNative();
  ok(n.api.NATIVE === true, 'にせものの Capacitor を NATIVE と判定できていない');
  startNative(n);
  const sets = n.of('Preferences', 'set');
  ok(sets.length >= 1 && sets[sets.length - 1].arg.key === KEY, '保存したのに Preferences.set が呼ばれていない');
  ok(n.prefs[KEY] === n.ls[KEY] && n.ls[KEY] === JSON.stringify(n.api.S), 'localStorage と Preferences の中身が同じでない');
  n.api.S.rp = 777; n.api.save();
  ok(JSON.parse(n.prefs[KEY] || '{}').rp === 777, '保存し直した内容が Preferences に入っていない');
  await sleep(1000);   // 保存のあと 0.9秒でお知らせを合わせに行く。OFF なので取り消しだけが呼ばれる
  ok(n.of('LocalNotifications', 'schedule').length === 0 && n.of('LocalNotifications', 'cancel').length === 1, 'お知らせが OFF なのに予約した（または取り消しを呼んでいない）');
  ok(n.of('LocalNotifications', 'requestPermissions').length === 0, '起動しただけで通知の許可をたずねた');

  // localStorage が空のときだけ、控えから戻す
  const snap = n.prefs[KEY];
  const r1 = makeNative({ prefs: { [KEY]: snap } });
  r1.api.load();
  ok(r1.api.S.onboarded === false, '空の localStorage から読んだのに初期状態でない');
  ok((await r1.api.restoreNative()) === true, '控えがあるのに戻せなかった');
  ok(r1.api.S.onboarded === true && r1.api.S.rp === 777 && r1.ls[KEY] === JSON.stringify(r1.api.S), '控えから戻した内容が正しくない（または localStorage に書き戻していない）');
  const r2 = makeNative({ prefs: { [KEY]: snap } });
  startNative(r2); r2.api.S.rp = 5; r2.api.save(); r2.api.load();
  ok((await r2.api.restoreNative()) === false && r2.api.S.rp === 5, 'localStorage に記録があるのに控えで上書きした');
  const r3 = makeNative({ prefs: { [KEY]: '{こわれた' } });
  r3.api.load();
  ok((await r3.api.restoreNative()) === false && r3.api.S.onboarded === false, 'こわれた控えを読み込んだ');
  const r4 = makeNative();
  r4.api.load();
  ok((await r4.api.restoreNative()) === false, '控えが無いのに戻したことになっている');
  const r5 = makeNative({ noPlugins: true });
  r5.api.load();
  ok((await r5.api.restoreNative()) === false, '部品が無いときに控えの読み込みが止まる');
  startNative(r5); r5.api.buzz([30, 50, 30]); await r5.api.syncRemind();
  ok(r5.ls[KEY] === JSON.stringify(r5.api.S), '部品が無いときに localStorage への保存ができない');
  const r6 = makeNative({ hang: true });
  r6.api.load();
  const t0 = performance.now(), back = await r6.api.restoreNative(), waited = performance.now() - t0;
  ok(back === false && waited >= 1500 && waited < 4000, `控えの返事が来ないときに、待ちすぎるか待たずに進む（${Math.round(waited)}ms）`);

  // 記録の消去で、控えも消える
  n.api.reset();
  ok(!(KEY in n.prefs) && !(KEY in n.ls) && n.of('Preferences', 'remove').length === 1, '記録を消しても Preferences に控えが残っている');

  // 触覚: 振動の長さを強さに読み替える
  const h = makeNative();
  startNative(h);
  h.api.buzz(12); h.api.buzz(25); h.api.buzz(60);
  ok(h.of('Haptics').map(c => c.arg.style).join(',') === 'LIGHT,MEDIUM,HEAVY', '振動の強さの読み替えが想定と違う');
  h.calls.length = 0;
  h.api.buzz([30, 50, 30, 50, 80]);
  ok(h.of('Haptics').length === 1, '続けて振動させるとき、最初の1回がすぐ出ていない');
  await sleep(300);
  ok(h.of('Haptics').map(c => c.arg.style).join(',') === 'MEDIUM,MEDIUM,HEAVY', '続けて振動させるときの回数か強さが想定と違う');
  h.calls.length = 0; h.api.S.set.haptic = false; h.api.buzz([60, 60, 60]); await sleep(200);
  ok(h.of('Haptics').length === 0, '振動を OFF にしても Haptics を呼んでいる');

  // お知らせ: 許可・予約・取り消し
  const q = makeNative({ perm: 'prompt' });
  startNative(q);
  await sleep(1000); q.calls.length = 0;
  ok((await q.api.remindAllow()) === true && q.of('LocalNotifications', 'requestPermissions').length === 1, '許可がまだのときに、許可をたずねていない');
  q.api.S.set.remind = true; q.api.S.set.remindAt = '19:00'; q.api.save();
  await q.api.syncRemind();
  let sch = q.of('LocalNotifications', 'schedule');
  ok(sch.length === 1, 'お知らせを ON にしたのに予約していない');
  const list = sch.length ? sch[0].arg.notifications : [];
  ok(list.length === 14 && list.every((x, i) => x.id === 4100 + i), `予約の件数か番号が想定と違う（${list.length}件）`);
  ok(list.every(x => typeof x.title === 'string' && x.title && typeof x.body === 'string' && x.body && !/%/.test(x.title + x.body)), '予約の題名か本文が空（または % を含む）');
  ok(list.every(x => Object.prototype.toString.call(x.schedule.at) === '[object Date]'), '予約の時刻が日付の形（Date）で渡されていない');
  ok(list.every(x => x.sound === ''), '通知音の指定が無い（iOS では指定が無いと無音になる。空の文字を渡すと標準の通知音になる）');
  ok(list.every((x, i) => x.schedule.at.getHours() === 19 && x.schedule.at.getMinutes() === 0 && Math.round((x.schedule.at.getTime() - new Date(2026, 10, 19, 19, 0, 0).getTime()) / 86400000) === i), '予約の日時が「今日から14日ぶんの19:00」になっていない');
  ok(list.length > 0 && list[0].title === '実験の時間です' && /種目（約\d+分）/.test(list[0].body) && list[0].body.includes(q.api.S.profile.name), '今日のぶんの文面に、今日のメニューが入っていない');
  ok(list.length > 1 && list[1].body === '今日のメニューができています。', '明日以降の文面が想定と違う');
  ok(q.of('LocalNotifications', 'cancel').length === 1 && q.of('LocalNotifications', 'cancel')[0].arg.notifications.length === 14, '予約し直す前に、前の予約（14件）を取り消していない');
  // 同じ内容なら、呼び直さない
  q.calls.length = 0; await q.api.syncRemind(false);
  ok(q.of('LocalNotifications').length === 0, '内容が変わっていないのに予約し直している');
  // 今日の実験を始めたら、今日のぶんは入れない
  q.api.initProg().sets[0].push(q.api.S.cur.plan.items[0].reps); q.api.save();
  await q.api.syncRemind(false);
  sch = q.of('LocalNotifications', 'schedule');
  ok(sch.length === 1 && sch[0].arg.notifications.length === 13 && sch[0].arg.notifications[0].id === 4101, '実験を始めたあとも、今日のお知らせを予約している');
  // 記録を済ませても同じ（内容が変わらないので呼び直さない）
  q.calls.length = 0; q.api.simulate('ok'); await q.api.syncRemind(false);
  ok(q.api.S.cur.done === true && q.of('LocalNotifications', 'schedule').length === 0, '記録を済ませたあとの予約が想定と違う');
  ok(q.api.remindList().length === 13 && q.api.remindList()[0].id === 4101, '記録を済ませたあとも、今日のお知らせが一覧に入っている');
  // 時刻を過ぎていれば、今日のぶんは入れない（今は 10:00 に固定してある）
  const q2 = makeNative({ perm: 'granted' });
  startNative(q2); q2.api.S.set.remind = true; q2.api.S.set.remindAt = '09:30';
  ok(q2.api.remindList().length === 13 && q2.api.remindList()[0].schedule.at.getTime() > q2.FIXED, '過ぎた時刻のお知らせを予約しようとしている');
  q2.api.S.set.remindAt = '10:00';
  ok(q2.api.remindList().every(x => x.schedule.at.getTime() > q2.FIXED + 59000), '直前の時刻のお知らせを予約しようとしている');
  // 回復日の文面
  q2.api.S.set.remindAt = '21:15'; ok(q2.api.setRestToday(), '回復日に切り替えられない');
  const rl = q2.api.remindList();
  ok(rl.length === 14 && rl[0].title === '今日は回復日です' && rl[0].schedule.at.getHours() === 21 && rl[0].schedule.at.getMinutes() === 15, '回復日の今日のぶんの文面か時刻が想定と違う');
  q2.api.restCheckIn();
  ok(q2.api.remindList().length === 13, '回復を記録したあとも、今日のお知らせが一覧に入っている');
  // 名前に % が入っていても、通知の文面には入れない（iOS が書式の記号として読むおそれがあるため）
  const q3 = makeNative({ perm: 'granted' });
  startNative(q3); q3.api.S.profile.name = '100%マッスル'; q3.api.S.set.remind = true;
  ok(!/%/.test(q3.api.remindList()[0].body) && q3.api.remindList()[0].body.includes('100％マッスル'), '名前の % が通知の文面に残っている');
  // OFF にしたら取り消すだけ
  q.calls.length = 0; q.api.S.set.remind = false; q.api.save(); await q.api.syncRemind();
  ok(q.of('LocalNotifications', 'cancel').length === 1 && q.of('LocalNotifications', 'schedule').length === 0, 'OFF にしたのに取り消していない（または予約した）');
  // 端末の設定で通知を切られていたら、アプリの中の設定も OFF にして、予約しない
  const d = makeNative({ perm: 'denied' });
  startNative(d); d.api.S.set.remind = true; d.api.save();
  await d.api.syncRemind();
  ok(d.api.S.set.remind === false && (JSON.parse(d.prefs[KEY] || '{}').set || {}).remind === false && d.of('LocalNotifications', 'schedule').length === 0, '通知が許可されていないのに、設定が ON のまま（または予約した）');
  ok(d.of('LocalNotifications', 'requestPermissions').length === 0, '起動時の確認で、許可をたずねている');
  ok((await d.api.remindAllow()) === false, '許可されていないのに、許可されたことになっている');
  const d2 = makeNative({ perm: 'prompt', grantOnAsk: false });
  startNative(d2);
  ok((await d2.api.remindAllow()) === false && d2.api.S.set.remind === false, '許可を断られたのに、許可されたことになっている');
  // 予約に失敗しても止まらず、次の機会にやり直す
  const f = makeNative({ perm: 'granted' });
  startNative(f); f.api.S.set.remind = true; f.state.failSchedule = true;
  await f.api.syncRemind();
  f.state.failSchedule = false; f.calls.length = 0;
  await f.api.syncRemind(false);
  ok(f.of('LocalNotifications', 'schedule').length === 1 && f.of('LocalNotifications', 'schedule')[0].arg.notifications.length === 14, '予約に失敗したあと、やり直していない');
}

// ---- 6. サポートページと、アプリの中からのリンク・計算式の出典（App Store の審査で要るもの。消えていないことを確かめる） ----
{
  const SUPPORT = 'https://kiyotake1229.github.io/muscle-lab/support.html';
  ok(html.includes(`const SUPPORT_URL='${SUPPORT}';`), 'サポートページの URL（SUPPORT_URL）が想定と違う');
  ok(html.includes(`href="'+SUPPORT_URL+'" target="_blank" rel="noopener"`), '設定の画面に、サポート・プライバシーポリシーへのリンクが無い（または別の画面で開く形になっていない）');
  ok(html.includes('Am J Clin Nutr. 1990;51(2):241-247'), '「計算のしかた」に、基礎代謝の式の出典が無い');
  const sp = path.join(dir, '..', 'support.html');
  const sup = fs.existsSync(sp) ? fs.readFileSync(sp, 'utf8') : '';
  ok(sup.length > 0, 'support.html が無い');
  for (const id of ['about', 'howto', 'faq', 'notice', 'health', 'privacy', 'contact']) ok(new RegExp(`<section[^>]* id="${id}"`).test(sup), `support.html に ${id} の章が無い`);
  ok(sup.includes(`<link rel="canonical" href="${SUPPORT}">`), 'support.html の正式な URL（canonical）が想定と違う');
  ok(sup.includes('href="https://github.com/kiyotake1229/muscle-lab/issues"'), 'support.html に問い合わせ先（GitHub の Issues）が無い');
  ok(sup.includes('doi:10.1093/ajcn/51.2.241'), 'support.html に基礎代謝の式の出典が無い');
  // 読み込むのは同じフォルダのファイルだけ（外部のスクリプト・スタイル・フォント・画像を読まない）
  ok(!/<script\b/i.test(sup) && !/<(?:link|img|iframe|source)\b[^>]*(?:href|src)="(?:https?:)?\/\/(?!kiyotake1229\.github\.io\/muscle-lab\/)/i.test(sup) && !/url\(\s*["']?(?:https?:)?\/\//i.test(sup) && !/@import/i.test(sup), 'support.html が外部のファイルを読み込んでいる（またはスクリプトを含んでいる）');
  // リンク先は、このアプリのページと、このアプリの GitHub だけ
  const outs = [...sup.matchAll(/<a\b[^>]*\bhref="(https?:[^"]+)"/g)].map(x => x[1]);
  ok(outs.length > 0 && outs.every(u => u.startsWith('https://kiyotake1229.github.io/muscle-lab/') || u.startsWith('https://github.com/kiyotake1229/muscle-lab/')), 'support.html に、想定していない外部へのリンクがある');
  ok(!/mailto:/i.test(sup), 'support.html にメールアドレスへのリンクがある（載せるかどうかは清武が決める）');
}

// ---- 7. iOS の起動画面の画像の大きさ（大きすぎると、iOS が起動画面を作れず、起動のときに真っ黒になる。docs #0008） ----
// iOS 27.2 では、起動画面に使う画像を広げたときの大きさ（幅 × 高さ × 4バイト）が 25,000,000 バイトを超えると作られない。
// @capacitor/assets が作る 2732×2732（約29.9MB）は超えるので、npm run icons の最後に 2048px へ縮めている。
{
  const sdir = path.join(dir, '..', 'ios-app', 'ios', 'App', 'App', 'Assets.xcassets', 'Splash.imageset');
  const pngs = fs.existsSync(sdir) ? fs.readdirSync(sdir).filter(f => f.endsWith('.png')) : [];
  ok(pngs.length === 6, `起動画面の画像が 6枚ではない（${pngs.length}枚）`);
  for (const f of pngs) {
    const b = fs.readFileSync(path.join(sdir, f));
    const isPng = b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR';
    const w = isPng ? b.readUInt32BE(16) : 0, h = isPng ? b.readUInt32BE(20) : 0;
    ok(isPng && w > 0 && h > 0 && w * h * 4 <= 20000000, `起動画面の画像 ${f} が大きすぎる（${w}×${h}。iOS の上限 25,000,000 バイトに余裕をもって収めるため、幅 × 高さ × 4 を 20,000,000 以下にする。npm run icons を使えば 2048px に縮まる）`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, '..', 'ios-app', 'package.json'), 'utf8'));
  ok(/sips -Z 2048 ios\/App\/App\/Assets\.xcassets\/Splash\.imageset\/\*\.png/.test((pkg.scripts || {}).icons || ''), 'ios-app/package.json の icons に、起動画面の画像を 2048px に縮める手順（sips -Z 2048）が無い');
}

// ---- 8. iOS アプリが iPhone 専用のままであること（docs #0009） ----
// iPad を対象に入れた版を公開すると、あとの更新で iPad を外せない（対応する端末を減らす更新は、App Store にアップロードできない）。
// `npx cap add ios` でプロジェクトを作り直すと iPhone と iPad の両方（"1,2"）に戻るので、気づかずに公開しないよう、ここで止める。
// iPad を足すと決めたときは、この8番を直す（手順は docs #0009）。
{
  const iosDir = path.join(dir, '..', 'ios-app', 'ios', 'App');
  const pbx = fs.readFileSync(path.join(iosDir, 'App.xcodeproj', 'project.pbxproj'), 'utf8');
  const fams = [...pbx.matchAll(/TARGETED_DEVICE_FAMILY = ([^;]+);/g)].map(x => x[1].replace(/"/g, '').trim());
  ok(fams.length === 2, `プロジェクトの対象端末の設定（TARGETED_DEVICE_FAMILY）が 2か所ではない（${fams.length}か所）`);
  ok(fams.length > 0 && fams.every(f => f === '1'), `iOS アプリの対象端末が iPhone だけではない（TARGETED_DEVICE_FAMILY = ${fams.join(' / ')}。iPhone 専用は 1。iPad を入れて公開すると外せない）`);
  const plist = fs.readFileSync(path.join(iosDir, 'App', 'Info.plist'), 'utf8');
  ok(!plist.includes('UISupportedInterfaceOrientations~ipad'), 'Info.plist に iPad 用の向きの設定（UISupportedInterfaceOrientations~ipad）が残っている');
  const om = plist.match(/<key>UISupportedInterfaceOrientations<\/key>\s*<array>([\s\S]*?)<\/array>/);
  const ori = om ? [...om[1].matchAll(/<string>([^<]+)<\/string>/g)].map(x => x[1]) : [];
  ok(ori.length === 1 && ori[0] === 'UIInterfaceOrientationPortrait', `Info.plist の向きが縦向き固定ではない（${ori.join(' / ') || '設定なし'}）`);
  ok(!fs.existsSync(path.join(dir, '..', 'ios-app', 'screenshots', 'ipad-13')), 'ios-app/screenshots/ に iPad 用の画像（ipad-13）が残っている（iPhone 専用なので、App Store には入れない）');
}

// ---- 9. 動きの見本（docs #0010） ----
// 全103種目に、人形が動く見本がある。姿勢は数字で書いてあるので、書き間違えると手足が届かなかったり、床に沈んだりする。
// 目で見なくても分かる崩れを、ここで止める（見た目の確認は tools/motion-gallery.html）。
{
  const exIds = new Set(api.EX.map(e => e.id));
  for (const id of Object.keys(api.MV)) {
    ok(exIds.has(id), `動きの見本 ${id}: その種目が無い`);
    const like = api.MV[id].like;
    if (like) ok(!!api.MV[like] && !api.MV[like].like, `動きの見本 ${id}: もとにする動き（like: ${like}）が無いか、さらに別の動きを指している`);
  }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let motions = 0;
  for (const e of api.EX) {
    const c = api.mvGet(e.id);
    ok(!!c, `種目 ${e.id}: 動きの見本が無い`);
    if (!c) continue;
    motions++;
    // 姿勢ごと: 手と足首が、決めた位置に届いていること
    c.K.forEach((K, ki) => {
      for (let i = 0; i < 2; i++) {
        if (K.arm[i].ik) ok(dist(K.arm[i].ik, K.J.hn[i]) <= .3, `動き ${e.id}: 姿勢${ki} の手（${i}）が届かない（あと ${dist(K.arm[i].ik, K.J.hn[i]).toFixed(1)}）`);
        if (K.leg[i].ik && !c.nl) ok(dist(K.leg[i].ik, K.J.an[i]) <= .3, `動き ${e.id}: 姿勢${ki} の足首（${i}）が届かない（あと ${dist(K.leg[i].ik, K.J.an[i]).toFixed(1)}）`);
      }
    });
    ok(c.K.length > 1 || !!e.sec, `動き ${e.id}: 姿勢が1つだけ（止まった絵）なのに、秒を数える種目ではない`);
    ok(c.T > 0 && c.T <= 12000, `動き ${e.id}: 1周の長さがおかしい（${c.T} ミリ秒）`);
    // 1周ぶんを細かくたどる: 数になっている・床に沈まない・映す範囲からはみ出さない・ちゃんと動く
    const v = c.vb, J0 = c.K[0].J;
    ok(v.length === 3 && v.every(Number.isFinite) && v[2] >= 60 && v[2] <= 110, `動き ${e.id}: 映す範囲がおかしい（${v}）`);
    let move = 0, sunk = 0, out = 0, nan = false;
    for (let ms = 0; ms < c.T || ms === 0; ms += 40) {
      const J = api.mvFrame(c, ms);
      const pts = [[J.head, 6], [J.p, 3], [J.s0, 3], ...J.el.map(q => [q, 2.6]), ...J.hn.map(q => [q, 2.7]),
        ...(c.nl ? [] : [...J.kn.map(q => [q, 3.3]), ...J.an.map(q => [q, 2.8]), ...J.toe.map(q => [q, 2.1])])];
      for (const [q, r] of pts) {
        if (!Number.isFinite(q[0]) || !Number.isFinite(q[1])) nan = true;
        sunk = Math.max(sunk, q[1] - 92.6);
        out = Math.max(out, v[0] - (q[0] - r), (q[0] + r) - (v[0] + v[2]), v[1] - (q[1] - r), (q[1] + r) - (v[1] + v[2]));
      }
      for (const k of ['hn', 'an', 'el', 'kn']) for (let i = 0; i < 2; i++) move = Math.max(move, dist(J[k][i], J0[k][i]));
      move = Math.max(move, dist(J.s0, J0.s0), dist(J.p, J0.p));
      if (c.K.length < 2) break;
    }
    ok(!nan, `動き ${e.id}: 関節の位置が数にならない`);
    ok(sunk <= 0, `動き ${e.id}: 体が床の下に出る（${sunk.toFixed(1)}）`);
    ok(out <= 0, `動き ${e.id}: 映す範囲からはみ出す（${out.toFixed(1)}）`);
    if (c.K.length > 1) ok(move >= 3, `動き ${e.id}: ほとんど動かない（${move.toFixed(1)}）`);
    // 姿勢と姿勢のあいだで、関節が急に飛ばないこと（ひじ・ひざの曲がる向きが途中で裏返ると飛ぶ）
    let jump = 0;
    if (c.K.length > 1) for (const st of c.st) {
      let prev = null;
      for (let i = 0; i <= 40; i++) {
        const J = api.mvSolve(c, api.mvBlend(c.K[st.a], c.K[st.b], i / 40));
        if (prev) for (const k of ['el', 'hn', 'kn', 'an']) for (let s = 0; s < 2; s++) {
          if (c.nl && (k === 'kn' || k === 'an')) continue;
          jump = Math.max(jump, dist(J[k][s], prev[k][s]));
        }
        prev = J;
      }
    }
    ok(jump <= 6, `動き ${e.id}: 途中で関節が飛ぶ（1コマで ${jump.toFixed(1)}）`);
    // 絵として出したもの
    const svgs = [api.moveSVG(e), ...c.K.map((K, i) => api.moveSVG(e, { k: i }))];
    for (const svg of svgs) {
      const vb = (svg.match(/viewBox="([^"]+)"/) || [])[1] || '';
      ok(/^<svg class="mv/.test(svg) && svg.endsWith('</svg>') && !/NaN|undefined|Infinity/.test(svg), `動き ${e.id}: 絵の中身がおかしい`);
      ok(vb.split(' ').length === 4 && vb.split(' ').every(x => Number.isFinite(Number(x))), `動き ${e.id}: 絵の映す範囲（viewBox）がおかしい（${vb}）`);
      ok(svg.includes('data-mv="' + e.id + '"') && svg.includes('aria-label="' + e.name + ' の動き"'), `動き ${e.id}: 絵に種目の名前が付いていない`);
    }
  }
  ok(motions === api.EX.length && Object.keys(api.MV).length === api.EX.length, `動きの見本の数が種目の数と合わない（種目 ${api.EX.length}／書いてある動き ${Object.keys(api.MV).length}／描ける動き ${motions}）`);
  // 画面のつなぎ: メニュー・セット・休憩・くわしい説明に図を出し、出したあとに動かし始めていること
  const src = m[1];
  ok(/class="wl-mv">'\+moveSVG\(e\)/.test(src) && src.includes('class="wl-how"'), '今日のメニューの行に、動きの図とやり方の文が出ていない');
  ok(/class="wk-fig">'\+moveSVG\(e\)/.test(src) && /\+howCard\(e\)\+/.test(src), 'セットの画面に、動きの図とやり方のカードが出ていない');
  ok(/\+nextHint\(\)\+/.test(src) && /\+poseCard\(e\)\+/.test(src), '休憩の画面（つぎの種目）か、秒を数える画面に、動きの図が出ていない');
  ok(/class="exd-mv">'\+moveSVG\(e\)/.test(src), '種目のくわしい説明に、動きの図が出ていない');
  ok(/el\.innerHTML=wkHTML\(\);[\s\S]{0,80}mvKick\(\)/.test(src), '実験の画面を描いたあとに、動きの図を動かし始めていない（mvKick）');
  ok(/SHEETS\.push\(el\);[\s\S]{0,160}mvKick\(\)/.test(src) && /function setSheet\([^)]*\)\{[^}]*mvKick\(\)/.test(src), 'シートを開いたあとに、動きの図を動かし始めていない（mvKick）');
}

// ---- 10. 記録の控えのお知らせ（docs #0012） ----
// 記録は端末の中だけにあるので、控え（書き出し）を忘れないよう、ラボの画面で知らせる。
// 出しすぎても出なくても困るので、出る日・出ない日を日付を進めながら確かめる（画面そのものは tools/check-live.mjs）。
{
  const BK0 = '{"at":null,"n":0,"later":null}';
  api.reset();
  ok(JSON.stringify(api.defaults().bk) === BK0, '新しい記録に、控えの欄（bk）が無い');
  // 前の版の記録（控えの欄が無い）や、壊れた値でも読める
  const old = api.defaults(); delete old.bk; old.onboarded = true;
  ok(JSON.stringify(api.normalize(old).bk) === BK0, '控えの欄が無い記録を読んだときに、欄が足されない');
  const bad = api.defaults(); bad.bk = { at: 'きのう', n: -3, later: 20261216 };
  ok(JSON.stringify(api.normalize(bad).bk) === BK0, '控えの欄の壊れた値が直らない');
  const good = api.defaults(); good.bk = { at: '2026-12-01', n: 5, later: '2026-12-10' };
  ok(JSON.stringify(api.normalize(good).bk) === '{"at":"2026-12-01","n":5,"later":"2026-12-10"}', '控えの欄の正しい値が変わってしまう');

  const begin = () => { api.reset(); const S = api.defaults(); S.onboarded = true; api.S = api.normalize(S); api.startDay(); };
  const record = () => { api.startDay(); if (api.S.cur.type === 'train') api.simulate('ok'); else api.restCheckIn(); };
  const next = () => { api.shiftDays(1); api.startDay(); };
  // 前の版でつけた記録（控えの欄が無い。実験・回復・食事・体重が入っている）を読んでも、ほかの欄は1つも変わらない
  {
    const flat = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)) ? Object.fromEntries(Object.keys(x).sort().map(q => [q, x[q]])) : x);
    begin();
    for (let i = 0; i < 9; i++) { record(); api.SLOTS.slice(0, 1 + i % 3).forEach(sl => api.toggleMeal(sl.id)); if (i % 3 === 0) api.logWeight(62 + i * 0.1); next(); }
    const prev = JSON.parse(JSON.stringify(api.S)); delete prev.bk;
    const read = JSON.parse(JSON.stringify(api.normalize(JSON.parse(JSON.stringify(prev)))));
    const bk = JSON.stringify(read.bk); delete read.bk;
    ok(Object.keys(prev.days).length >= 9 && prev.weights.length === 3 && prev.totals.sessions > 0, '前の版の記録を作れていない（点検の前提）');
    ok(flat(read) === flat(prev) && bk === BK0, '控えの欄が無い記録を読むと、ほかの欄が変わる');
  }
  // 記録が1日も無ければ、何日たっても出さない
  begin();
  ok(!api.backupInfo().show && api.backupInfo().fresh === 0, '記録が無いのに、控えのお知らせが出る');
  api.shiftDays(30); api.startDay();
  ok(!api.backupInfo().show && !api.backupInfo().due, '記録が1日も無いまま日がたっただけで、控えのお知らせが出る');
  // 使い始めてから BK_EVERY 日は出さず、その日から出す
  begin(); record();
  ok(api.backupInfo().fresh === 1 && !api.backupInfo().show, '使い始めた日に、控えのお知らせが出る');
  for (let i = 1; i < api.BK_EVERY; i++) { next(); record(); ok(!api.backupInfo().show, `使い始めて ${i}日目に、控えのお知らせが出る`); }
  next();
  let b = api.backupInfo();
  ok(b.show && b.due && b.at === null && b.since === api.BK_EVERY && b.fresh === api.BK_EVERY, `使い始めて ${api.BK_EVERY}日たっても、控えのお知らせが出ない（${JSON.stringify(b)}）`);
  // 「あとで」を押すと BK_LATER 日のあいだ出さない
  api.S.bk.later = api.today();
  ok(!api.backupInfo().show && api.backupInfo().due, '「あとで」を押したのに、お知らせが消えない');
  for (let i = 1; i < api.BK_LATER; i++) { next(); ok(!api.backupInfo().show, `「あとで」から ${i}日で、お知らせが戻る`); }
  next();
  ok(api.backupInfo().show, `「あとで」から ${api.BK_LATER}日たっても、お知らせが戻らない`);
  // 控えを取ると消えて、取った日が保存される
  record();
  const n = api.doneDays();
  api.markBackup();
  b = api.backupInfo();
  ok(!b.show && !b.due && b.fresh === 0 && b.since === 0 && api.S.bk.at === api.today() && api.S.bk.n === n && api.S.bk.later === null, '控えを取ったのに、お知らせの状態が変わらない');
  ok(JSON.parse(store['musclelab.v1']).bk.at === api.today(), '控えを取った日が保存されていない');
  // 記録が増えていないあいだは、何日たっても出さない
  api.shiftDays(api.BK_EVERY + 5); api.startDay();
  ok(!api.backupInfo().show && api.backupInfo().fresh === 0, '記録が増えていないのに、控えのお知らせが出る');
  // 記録が増えたら出す
  record();
  b = api.backupInfo();
  ok(b.show && b.fresh === 1 && b.at !== null && b.since === api.BK_EVERY + 5, '控えのあとに記録が増えたのに、お知らせが出ない');
  // 端末の時計が戻っても、おかしな日数にならない
  api.shiftDays(-60);
  b = api.backupInfo();
  ok(b.since === 0 && !b.show, '時計が戻ったときに、控えのお知らせの日数がおかしくなる');
  api.reset();
  // 画面のつなぎ
  const src = m[1];
  ok(src.includes('const cardsHTML=()=>todayCard()+backupCard()+'), 'ラボの画面に、控えのお知らせのカードがつながっていない');
  ok(/const copied=\(\)=>\{\s*markBackup\(\);/.test(src) && src.includes('navigator.clipboard.writeText(ta.value).then(copied,fallback)'), '「コピーする」で、控えを取った日を覚えていない');
  ok(/startDay\(\);\s*S\.bk=\{at:today\(\),n:doneDays\(\),later:null\};/.test(src), '記録を読み込んだときに、控えを取った日を覚えていない');
  ok(src.includes('id="bk-st"') && src.includes('data-act="bk-later"') && src.includes('id="bk-card"'), '設定の画面の控えの日付か、お知らせのカード・「あとで」のボタンが無い');
}

// ---- 11. 起動画面の絵を、ホームが描けるまで残す（iOS アプリの中だけ。docs #0015） ----
{
  api.launchDone();   // Web では何も起きず、例外も出ないこと
  // 画面の上の余白（safe-area）は、最初の1コマには届いていない。pad で、届く前（0）と届いたあと（62）を作る
  const open = opt => { const n = makeNative(opt); n.pad = 0; n.ctx.document = { documentElement: {} }; n.ctx.getComputedStyle = () => ({ paddingTop: n.pad + 'px' }); n.api.launchDone(); return n; };
  const told = n => n.of('App', 'launchDone').length;
  const a = open({ raf: true }), b = open({}), c = open({ raf: true }), d = open({ noPlugins: true, raf: true });
  ok(told(a) === 0, '画面を描く前に、起動画面の絵を消す合図を送った');
  await sleep(300);
  ok(told(a) === 0, '上の余白が届く前に、起動画面の絵を消す合図を送った（画面が下へずれるのが見える）');
  a.pad = 62; d.pad = 62;
  await sleep(150);
  ok(told(a) === 1, 'ホームが描けて余白も届いたのに、起動画面の絵を消す合図を送っていない');
  await sleep(2000);
  ok(told(b) === 0 && told(c) === 0, '3秒たつ前に、待つのをやめた');
  await sleep(900);
  ok(told(b) === 1, '描けた合図（requestAnimationFrame）が来ないときに、3秒で起動画面の絵を消していない');
  ok(told(c) === 1, '余白が届かないときに、3秒で起動画面の絵を消していない');
  ok(told(a) === 1, '起動画面の絵を消す合図を、2回送った');
  ok(d.calls.length === 0, '受け取る側が無いのに、合図を送ろうとした');
  ok(/started=true;\s*launchDone\(\);[^\n]*\n\s*renderTabs\(\);/.test(m[1]), '起動の処理（start）のはじめで launchDone を呼んでいない（描くところで失敗すると、絵が残ったままになる）');
  // 重ねる側（Swift）。最初の1コマから重ねること、合図の名前が同じこと、合図が届かなくても自分で消えること
  const sw = fs.readFileSync(path.join(dir, '..', 'ios-app', 'ios', 'App', 'App', 'SceneDelegate.swift'), 'utf8');
  ok(/willConnectTo session[^\n]*\{\n\s*launchCover\.put\(on: window\?\.rootViewController\)/.test(sw), 'SceneDelegate の willConnectTo のはじめで、起動画面の絵を重ねていない（最初の1コマに間に合わず、またたいて見える）');
  ok(sw.includes('UIStoryboard(name: "LaunchScreen"'), '重ねる絵が、起動画面（LaunchScreen）と別のものになっている');
  const sig = (sw.match(/signal = "(\w+)"/) || [])[1], lim = +(sw.match(/limit: TimeInterval = (\d+)/) || [])[1];
  ok(!!sig && m[1].includes(`messageHandlers.${sig}.postMessage(`), `合図の名前が、index.html と SceneDelegate.swift で違う（${sig}）`);
  ok(lim >= 5 && lim <= 20 && /asyncAfter\(deadline: \.now\(\) \+ LaunchCover\.limit\)[^\n]*lift\(\)/.test(sw), `合図が届かないときに、起動画面の絵を自分で消す作りになっていない（${lim}秒）`);
}

// --- 見た目のルール（共通の CLAUDE.md 11章「AIっぽさを出さない」。docs #0014）: あとから足した画面で戻ってしまわないように見張る ---
{
  const src = m[1], css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
  ok(css.length > 10000, '見た目の定義（<style>）を読めない');
  ok(!/\binfinite\b/.test(css), 'ずっと動き続ける動き（infinite）がある。動くのは、押した時と何かが起きた時だけにする');
  ok(!/backdrop-filter|blur\(/.test(css) && !/feGaussianBlur|radialGradient/.test(src), '光るぼかし・すりガラスがある');
  const rest = css.replace(/linear-gradient\((90deg,)?rgba\(8,122,85,\.085\) 1px,transparent 1px\)/g, '')   // 方眼の線
    .replace(/linear-gradient\(transparent \d+%,var\(--hl\) \d+%\)/g, '')                                  // 蛍光ペン
    .replace(/repeating-linear-gradient/g, '');                                                             // 記録の無い日の斜線
  ok(!/linear-gradient\(/.test(rest), 'グラデーションの面がある（使ってよいのは、方眼の線・蛍光ペン・斜線だけ）');
  ok(!/<(button|a) class="btn[^>]*>'\+ic\(/.test(src), '文字のボタンにアイコンが付いている（文字で分かるなら付けない）');
  ok(!/ようこそ|ましょう|しよう！|さあ、/.test(src), '宣伝のような言い回しがある');
  ok(/classList\.add\('down'\)/.test(src) && /\.btn:active,\.btn\.down\{/.test(css), '触れた瞬間に沈むボタンの仕組みが無い');
  // 判子の音と振動は、紙に当たる瞬間（動きの 65% のところ）に合わせてある
  const hit = +(src.match(/const STAMP_HIT=([\d.]+)/) || [])[1], dur = +(css.match(/animation:stamp ([\d.]+)s/) || [])[1], at = +(css.match(/@keyframes stamp\{[^@]*?(\d+)%\{scale:\.95\}/) || [])[1];
  ok(hit > 0 && Math.abs(hit - dur * at / 100) < .005, `判子の音の時刻（${hit}秒）と、動きが紙に当たる時刻（${dur * at / 100}秒）がずれている`);
}

console.log(`組み合わせ ${combos} 通り × 77日、実験 ${sessionsTotal} 回ぶんを再現`);
if (fail) {
  console.log(`FAIL ${fail} 件（PASS ${pass} 件）`);
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log(`PASS ${pass} 項目`);
