import Phaser from 'phaser';
import { Telemetry, detectSource, detectPlatform } from './ui/telemetry';

// 《霓虹墨域 Ink Frontier》领地扩张 .io — SPEC.md 数值写死
const N = 180;                 // 网格 180×180
const SS = 4;                  // 领地纹理每格子像素（720²，NEAREST 清晰边缘+墨迹纹理）
const TEX = N * SS;
const CELL = 24;               // 单格 px
const WORLD = N * CELL;
const PLAYER_SPEED = 7;        // 格/秒
const SPAWN = 5;               // 出生领地 5×5
const BIG_LOOP = 0.03;         // 大圈 ≥3% 全屏墨浪
const DOMINANCE = 0.25;        // 25% 墨域主宰
const WIN_PCT = 0.40;
const TIME_LIMIT = 300;        // 5 分钟结算
const BOT_COUNT = 7;
// QA P1 平衡（2026-12-25）：5 分钟全力仅 5.6%，15/25/40 不可达。
// 机器人降速缩圈+闭合后休整；玩家闭合墨扩加成（新占格数×倍率向外扩散）、
// 玩家切尾划转 75%（机器人互切仍 50%）。目标认真玩 5 分钟 12–18%、高手 25% 可达。
const BOT_SPEED: Record<BotKind, number> = { greedy: 5.5, hunter: 5.9, safe: 5.2 };
const PLAYER_CUT_SHARE = 0.75;
const inkBonusRate = (frac: number) => frac >= 0.03 ? 2.7 : frac >= 0.015 ? 2.3 : frac >= 0.008 ? 1.9 : 1.7;
const idx = (x: number, y: number) => y * N + x;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const angDiff = (a: number, b: number) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const params = new URLSearchParams(location.search);

// ---------- i18n（?lang=zh 试玩默认中文，切换保留；单文件版注入 lang=en）----------
type Lang = 'zh' | 'en';
const STR = {
  zh: {
    title: '霓虹墨域', sub: '圈地 · 切尾 · 一击翻盘', start: '▶ 开始圈地', daily: '每日挑战', skins: '皮肤', maps: '地图',
    boost: '分享得⚡30秒加速', boostOn: '⚡加速已备好', missionOccupy: '占领 15%', missionKill: '切尾 ×3', missionSurvive: '存活 3 分钟',
    reward2x: '🪙×2', guideOut: '👆 拖动出门，绕一圈回来！', guideCut: '✂️ 切它的尾巴！', guideDone: '🎉 领地扩大！贪大圈更赚',
    rank: (r: number) => `第 ${r} 名`, kills: (k: number) => `✂️ ×${k}`, you: '你',
    bigLoop: '🌊 大圈闭合！', killBanner: '✂️ 切尾击杀！', dominance: '👑 墨域主宰！', died: '💥 尾巴被切了',
    selfDied: '💥 撞上自己的尾巴', revive: '📤 分享战绩 · 保留50%复活', settle: '结算', again: '▶ 再来一局', home: '🏠 主页',
    double: '📤 分享 · 金币×2', doubled: '🪙×2 已到账', copied: '📋 战绩已复制，去分享吧', shared: '✅ 分享成功',
    resultWin: '🏆 墨域之王！', resultMission: '🎯 任务完成！', resultTime: '⏰ 时间到', resultDead: '💀 本局结束',
    resultQuit: '🏠 已放弃本局', noReward: '放弃或不足 30 秒不发金币、不计最佳',
    statPct: '占领', statKills: '切尾', statTime: '存活', statCoins: '金币', best: '最佳', newBest: '🌟 新纪录！',
    pause: '⏸ 暂停', resume: '▶ 继续', quit: '🏠 放弃本局', lockedBest: (v: number) => `最佳 ${v}% 解锁`,
    buy: (c: number) => `🪙${c}`, owned: '已拥有', selected: '使用中', notEnough: '🪙 不够，先去圈地！',
    unlocked: '🎉 已解锁', dailyTitle: '📅 每日挑战', dailySub: '固定地图+任务，冲过目标线', dailyBest: '今日最佳',
    dailyTarget: (v: number) => `🎯 目标线 ${v}%`, dailyReached: '✔ 已冲过', dailyNone: '今天还没成绩，来打第一局',
    dailyStart: '▶ 挑战今日', promoTitle: '📤 分享你的墨域', promoSub: '喊朋友来切尾巴', promoBtn: '分享战绩', promoSkip: '继续',
    mapNames: ['方域', '圆域', '群岛', '墨环', '迷宫边', '双子岛'],
    skinNames: ['霓虹青', '樱花粉', '熔岩橙', '翡翠绿', '电光紫', '黄金墨', '冰蓝', '玫红', '青柠', '星云', '白昼', '彩虹'],
    titleNames: ['墨点', '圈地新手', '尾迹猎手', '墨浪行者', '领地大亨', '霓虹霸主', '墨域主宰', '墨域之王'],
    nextTitle: (t: string, v: number) => `称号「${t}」· 最佳 ${v}%`,
    shareText: (p: string, k: number) => `我在《霓虹墨域》占领了 ${p}，切尾 ${k} 人！来切我尾巴试试`,
    missionHud: { occupy: (_p: string) => `🎯 占领目标 15%`, kill: (k: number) => `🎯 ✂️${k}/3`, survive: (s: string) => `🎯 ⏱${s}/3:00` },
    chaseSkin: (n: string, have: number, cost: number) => `🎨 差 ${cost - have}🪙 解锁「${n}」`,
    chaseMap: (n: string, best: number, need: number) => `🗺️ 最佳差 ${(need - best).toFixed(1)}% 解锁「${n}」`,
    chaseTitle: (n: string, best: number, need: number) => `🏅 最佳差 ${(need - best).toFixed(1)}% 升「${n}」`,
    chaseDaily: (best: number, need: number) => `📅 今日差 ${(need - best).toFixed(1)}% 冲过 ${need}% 目标线`,
    chaseAll: '🏆 全部解锁，你就是墨域之王',
    dailyTodo: '今日未打', dailyDoneToday: '今日已打 ✔',
    streak: (d: number) => `🔥 连打 ${d} 天`,
    milestone: (v: number) => `📈 占领 ${v}%！`,
    botBig: (n: string, p: string) => `${n} 大圈 ${p}`,
    newUnlockMap: (n: string) => `🎉 新地图「${n}」已解锁！`,
    newUnlockTitle: (n: string) => `🎉 新称号「${n}」！`,
    affordSkin: (n: string) => `🎨 金币够了，可解锁「${n}」`,
    titleHud: (cur: string, next: string, _p: string, _need: number) => `🏅 ${cur} → ${next}`,
    titleHudMax: (cur: string) => `🏅 ${cur}`,
    skinSkills: ['⚡疾行 速度+4%·墨扩-8%', '🌊扩墨 墨扩+18%·速度-2%', '✂️猎手 划转82%·墨扩-8%', '💖守域 复活保留65%·金币+10%',
      '🌀电光 转向+30%·速度+3%·墨扩-10%', '🪙黄金 金币+30%·速度-3%', '🌊深扩 墨扩+28%·速度-4%', '✂️玫猎 划转88%·墨扩-12%',
      '⚡疾行II 速度+7%·墨扩-14%', '🌊星云扩 墨扩+38%·速度-5%', '💖白昼守 复活保留75%·金币+20%·速度-2%',
      '🌈全能 速度+3%·墨扩+15%·划转85%·金币+15%'],
    missionPerks: { occupy: '🌊 本局墨扩+15%', kill: '✂️ 本局划转+7%·速度+3%', survive: '🌀 转向+20%·复活保留+15%' },
    boostKinds: { speed: '⚡疾风+20%', ink: '🌊墨扩+40%', cut: '✂️划转+10%' },
    boostPick: '选一种加速，分享后开局 30 秒生效',
    draftTitle: '🎴 构筑三选一', draftSub: (p: string) => `占领 ${p} · 选一个强化，本局生效`,
    buffGot: (n: string) => `🎴 ${n}！`, shieldSaved: '🛡️ 护尾挡下致命一击！',
    buffs: [['疾风', '速度 +6%'], ['扩墨', '墨扩 +25%'], ['猎手', '切尾划转 +7%'], ['灵转', '转向 +30%'],
      ['护尾', '挡一次被切尾'], ['富墨', '本局金币 +30%'], ['主宰提前', '主宰门槛 -4%'], ['复活强化', '复活保留 +15%'], ['燃速', '立刻加速 12 秒']],
    achTitle: '🏆 成就', achBtn: '成就',
    achSub: (a: number, b: number) => `已解锁 ${a}/${b} · 达成自动发金币`,
    achGot: (n: string, c: number) => `🏆 成就「${n}」+🪙${c}`,
    achNames: ['初露锋芒·最佳3%', '占领者·最佳10%', '墨域主宰·最佳25%', '墨域之王·最佳40%', '首切·切尾1人', '猎手·累计切尾10',
      '屠尾者·累计切尾30', '一局三切', '圈地百次', '大圈十次', '连打三天', '收藏家·6款皮肤'],
    chaseAch: (n: string, cur: number, tgt: number) => `🏆 成就「${n}」${cur}/${tgt}`,
    unlockCount: (a: number, b: number) => `🔓 解锁 ${a}/${b}`,
    chain: (n: number, c: number) => `🔥 连杀 ×${n}！+🪙${c}`,
    escape: (c: number) => `💨 险逃！+🪙${c}`,
    bigLoop1: '🌊 大圈！', bigLoop2: '🌊🌊 墨浪大圈！', bigLoop3: '🌊🌊🌊 墨域海啸！',
    rivalTag: '🎯复仇', rivalTitle: (n: string) => `🎯 宿敌 ${n} · 切掉它 +🪙100`,
    revenge: (n: string, c: number) => `🎯 复仇成功！${n} +🪙${c}`,
    rivalSet: (n: string) => `🎯 ${n} 成了你的宿敌，下局切掉它 +🪙100！`,
    ghostBest: (b: string) => `👻 最佳 ${b}%`,
    ghostDiff: (d: string) => `👻 距最佳还差 ${d}%`,
    ghostBeat: (d: string) => `👻 超越最佳 +${d}%！`,
    weekly: '周挑战', weeklyTitle: '🏆 周挑战',
    weeklySub: (w: string) => `${w} · 本周固定地图+任务，完成 +🪙300`,
    weeklyBest: '本周最佳', weeklyTodo: '本周未完成 · 🪙300', weeklyDone: '本周已完成 ✔',
    weeklyStart: '▶ 挑战本周', weeklyReward: (c: number) => `🏆 周挑战完成 +🪙${c}`,
    weeklyMission: (m: string, map: string) => `任务 ${m} · 地图 ${map}`,
    bonusLine: (c: number) => `✨ 本局奖励 +🪙${c}（连杀/险逃/复仇）`,
    more: '更多 · 加速 / 每日 / 皮肤 / 地图', moreClose: '收起 ▴',
    help: '图鉴', helpTitle: '📖 图鉴 · 玩法',
    helpBody: '拖动出领地，绕一圈回家占地；圈越大赚越多。切断对手尾巴夺其领地，别让自己的尾巴被切，也别撞上它。选任务、备加速、追解锁都在这里。',
    archTitle: '🧬 流派组合（集齐两个强化激活质变）',
    archNames: ['✂️ 断尾猎手', '🌊 墨潮扩散', '💨 疾风尾迹', '🛡️ 守域不灭'],
    archEffects: ['切尾大溅射占领 + 连杀窗口45秒', '闭合后墨潮再扩 55%', '拉尾迹时移速 +20%', '护尾30秒后重新充能'],
    archOn: (n: string) => `🧬 流派激活 · ${n}！`,
    archTag: (n: string) => `🧬 激活${n}`,
    archHud: (n: string) => `🧬 ${n}`,
    archHint: '🧬 集齐两个强化激活流派', missionPick: '🎯 本局任务',
    botTag: { greedy: '💰贪', hunter: '✂️猎', safe: '🛡️稳' },
    moodTag: { agg: '🔥激进', calm: '🧊保守' },
  },
  en: {
    title: 'INK FRONTIER', sub: 'Loop. Cut tails. Flip it.', start: '▶ START', daily: 'Daily', skins: 'Skins', maps: 'Maps',
    boost: 'Share for ⚡30s boost', boostOn: '⚡ Boost ready', missionOccupy: 'Claim 15%', missionKill: 'Cut ×3', missionSurvive: 'Survive 3:00',
    reward2x: '🪙×2', guideOut: '👆 Drag out, loop back home!', guideCut: '✂️ Cut its tail!', guideDone: '🎉 Claimed! Bigger loops pay more',
    rank: (r: number) => `#${r}`, kills: (k: number) => `✂️ ×${k}`, you: 'YOU',
    bigLoop: '🌊 BIG LOOP!', killBanner: '✂️ TAIL CUT!', dominance: '👑 INK DOMINATOR!', died: '💥 Your tail was cut',
    selfDied: '💥 You hit your own tail', revive: '📤 Share · Revive with 50%', settle: 'Results', again: '▶ PLAY AGAIN', home: '🏠 Home',
    double: '📤 Share · Coins ×2', doubled: '🪙×2 claimed', copied: '📋 Result copied — go share it', shared: '✅ Shared',
    resultWin: '🏆 INK ROYALTY!', resultMission: '🎯 Mission complete!', resultTime: '⏰ Time up', resultDead: '💀 Run over',
    resultQuit: '🏠 Run quit', noReward: 'Quitting or under 30s earns no coins and no best',
    statPct: 'Claimed', statKills: 'Cuts', statTime: 'Survived', statCoins: 'Coins', best: 'Best', newBest: '🌟 New record!',
    pause: '⏸ Paused', resume: '▶ Resume', quit: '🏠 Quit run', lockedBest: (v: number) => `Best ${v}% to unlock`,
    buy: (c: number) => `🪙${c}`, owned: 'Owned', selected: 'Equipped', notEnough: '🪙 Not enough — go claim land!',
    unlocked: '🎉 Unlocked', dailyTitle: '📅 Daily Challenge', dailySub: 'Fixed map + mission. Beat the target lines!', dailyBest: "Today's best",
    dailyTarget: (v: number) => `🎯 Target ${v}%`, dailyReached: '✔ Beaten', dailyNone: 'No score yet today — play your first run',
    dailyStart: "▶ Play today's", promoTitle: '📤 Share your ink', promoSub: 'Invite friends to cut tails', promoBtn: 'Share result', promoSkip: 'Continue',
    mapNames: ['Square', 'Circle', 'Islands', 'Ink Ring', 'Maze Edge', 'Twin Isles'],
    skinNames: ['Neon Cyan', 'Sakura', 'Lava', 'Jade', 'Volt Violet', 'Gold Ink', 'Ice', 'Rose', 'Lime', 'Nebula', 'Daylight', 'Rainbow'],
    titleNames: ['Ink Dot', 'Looper', 'Tail Hunter', 'Wave Rider', 'Land Baron', 'Neon Tyrant', 'Dominator', 'Ink Royalty'],
    nextTitle: (t: string, v: number) => `Title "${t}" · best ${v}%`,
    shareText: (p: string, k: number) => `I claimed ${p} in Ink Frontier with ${k} tail cuts! Come cut mine`,
    missionHud: { occupy: (_p: string) => `🎯 Claim goal 15%`, kill: (k: number) => `🎯 ✂️${k}/3`, survive: (s: string) => `🎯 ⏱${s}/3:00` },
    chaseSkin: (n: string, have: number, cost: number) => `🎨 ${cost - have}🪙 to unlock "${n}"`,
    chaseMap: (n: string, best: number, need: number) => `🗺️ ${(need - best).toFixed(1)}% best to unlock "${n}"`,
    chaseTitle: (n: string, best: number, need: number) => `🏅 ${(need - best).toFixed(1)}% best to reach "${n}"`,
    chaseDaily: (best: number, need: number) => `📅 ${(need - best).toFixed(1)}% to beat today's ${need}% line`,
    chaseAll: '🏆 Everything unlocked — Ink Royalty!',
    dailyTodo: 'Not played today', dailyDoneToday: 'Played today ✔',
    streak: (d: number) => `🔥 ${d}-day streak`,
    milestone: (v: number) => `📈 ${v}% claimed!`,
    botBig: (n: string, p: string) => `${n} big loop ${p}`,
    newUnlockMap: (n: string) => `🎉 New map "${n}" unlocked!`,
    newUnlockTitle: (n: string) => `🎉 New title "${n}"!`,
    affordSkin: (n: string) => `🎨 Enough coins for "${n}"`,
    titleHud: (cur: string, next: string, _p: string, _need: number) => `🏅 ${cur} → ${next}`,
    titleHudMax: (cur: string) => `🏅 ${cur}`,
    skinSkills: ['⚡Swift +4% speed · -8% ink', '🌊Ink +18% ink · -2% speed', '✂️Hunter 82% cut share · -8% ink', '💖Guard revive keeps 65% · +10% coins',
      '🌀Volt +30% turn · +3% speed · -10% ink', '🪙Gold +30% coins · -3% speed', '🌊Deep Ink +28% ink · -4% speed', '✂️Rose Hunter 88% cut · -12% ink',
      '⚡Swift II +7% speed · -14% ink', '🌊Nebula Ink +38% ink · -5% speed', '💖Day Guard revive 75% · +20% coins · -2% speed',
      '🌈All-round +3% speed · +15% ink · 85% cut · +15% coins'],
    missionPerks: { occupy: '🌊 +15% ink this run', kill: '✂️ +7% cut · +3% speed', survive: '🌀 +20% turn · revive +15%' },
    boostKinds: { speed: '⚡Speed+20%', ink: '🌊Ink+40%', cut: '✂️Cut+10%' },
    boostPick: 'Pick a boost — share to arm it for the first 30s',
    draftTitle: '🎴 Pick 1 of 3', draftSub: (p: string) => `${p} claimed · one upgrade for this run`,
    buffGot: (n: string) => `🎴 ${n}!`, shieldSaved: '🛡️ Tail shield blocked the cut!',
    buffs: [['Tailwind', '+6% speed'], ['Ink Surge', '+25% ink spread'], ['Hunter', '+7% cut share'], ['Agile', '+30% turn rate'],
      ['Tail Shield', 'Block one tail cut'], ['Rich Ink', '+30% coins this run'], ['Early Dominance', 'Dominance at -4%'], ['Strong Revive', 'Revive keeps +15%'], ['Ignite', 'Speed boost 12s now']],
    achTitle: '🏆 Achievements', achBtn: 'Trophies',
    achSub: (a: number, b: number) => `${a}/${b} unlocked · coins paid automatically`,
    achGot: (n: string, c: number) => `🏆 "${n}" +🪙${c}`,
    achNames: ['First Steps · best 3%', 'Claimer · best 10%', 'Dominator · best 25%', 'Ink Royalty · best 40%', 'First Cut', 'Hunter · 10 cuts total',
      'Tail Reaper · 30 cuts total', 'Triple Cut in a run', '100 loops closed', '10 big loops', '3-day streak', 'Collector · 6 skins'],
    chaseAch: (n: string, cur: number, tgt: number) => `🏆 "${n}" ${cur}/${tgt}`,
    unlockCount: (a: number, b: number) => `🔓 ${a}/${b} unlocked`,
    chain: (n: number, c: number) => `🔥 ${n}-KILL CHAIN! +🪙${c}`,
    escape: (c: number) => `💨 CLOSE ESCAPE! +🪙${c}`,
    bigLoop1: '🌊 BIG LOOP!', bigLoop2: '🌊🌊 INK WAVE!', bigLoop3: '🌊🌊🌊 INK TSUNAMI!',
    rivalTag: '🎯REVENGE', rivalTitle: (n: string) => `🎯 Rival ${n} · cut it for +🪙100`,
    revenge: (n: string, c: number) => `🎯 REVENGE! ${n} +🪙${c}`,
    rivalSet: (n: string) => `🎯 ${n} is now your rival — cut it next run for +🪙100!`,
    ghostBest: (b: string) => `👻 Best ${b}%`,
    ghostDiff: (d: string) => `👻 ${d}% below your best`,
    ghostBeat: (d: string) => `👻 New best by +${d}%!`,
    weekly: 'Weekly', weeklyTitle: '🏆 Weekly Challenge',
    weeklySub: (w: string) => `${w} · fixed map + mission all week, finish for +🪙300`,
    weeklyBest: 'Best this week', weeklyTodo: 'Not done · 🪙300', weeklyDone: 'Done this week ✔',
    weeklyStart: "▶ Play this week's", weeklyReward: (c: number) => `🏆 Weekly complete +🪙${c}`,
    weeklyMission: (m: string, map: string) => `Mission ${m} · Map ${map}`,
    bonusLine: (c: number) => `✨ Run bonuses +🪙${c} (chains/escapes/revenge)`,
    more: 'More · Boost / Daily / Skins / Maps', moreClose: 'Less ▴',
    help: 'Help', helpTitle: '📖 Help · How to play',
    helpBody: 'Drag out of your land and loop back home to claim it — bigger loops pay more. Cut a rival tail to steal land; guard your own tail and never cross it. Missions, boosts and unlocks live here.',
    archTitle: '🧬 Archetypes (collect both upgrades to transform)',
    archNames: ['✂️ Tail Hunter', '🌊 Ink Tide', '💨 Slipstream', '🛡️ Undying Guard'],
    archEffects: ['Big cut splash-claim + 45s chain window', 'Closing sends a 55% second ink tide', '+20% speed while trailing', 'Tail shield recharges after 30s'],
    archOn: (n: string) => `🧬 Archetype · ${n}!`,
    archTag: (n: string) => `🧬 Activates ${n}`,
    archHud: (n: string) => `🧬 ${n}`,
    archHint: '🧬 Collect both upgrades to activate an archetype', missionPick: '🎯 Mission',
    botTag: { greedy: '💰Greedy', hunter: '✂️Hunter', safe: '🛡️Safe' },
    moodTag: { agg: '🔥AGGRO', calm: '🧊CALM' },
  },
} as const;
type Str = typeof STR.zh;

// ---------- 存档 ----------
interface Save {
  coins: number; best: number; games: number; totalKills: number;
  skinsOwned: number[]; skin: number; map: number; lang: Lang; sound: boolean;
  dailyDate: string; dailyBest: number; firstDone: boolean;
  dailyStreak: number; lastDailyDate: string; // 每日连打（复玩钩子）
  achDone: number[]; maxKills: number; totalLoops: number; bigLoops: number;
  revives: number; missionsDone: number; maxStreak: number; boostKind: 'speed' | 'ink' | 'cut';
  rival: string; weeklyWeek: string; weeklyBest: number; weeklyDoneWeek: string;
}
const SAVE_KEY = 'ink-frontier:save-v1';
function loadSave(): Save {
  const dflt: Save = { coins: 0, best: 0, games: 0, totalKills: 0, skinsOwned: [0], skin: 0, map: 0, lang: 'zh', sound: true, dailyDate: '', dailyBest: 0, firstDone: false, dailyStreak: 0, lastDailyDate: '', achDone: [], maxKills: 0, totalLoops: 0, bigLoops: 0, revives: 0, missionsDone: 0, maxStreak: 0, boostKind: 'speed', rival: '', weeklyWeek: '', weeklyBest: 0, weeklyDoneWeek: '' };
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) { const p = JSON.parse(raw) as Partial<Save>; Object.assign(dflt, p); }
  } catch { /* 坏存档回默认 */ }
  dflt.coins = clamp(Math.floor(dflt.coins) || 0, 0, 1e9);
  dflt.best = clamp(dflt.best || 0, 0, 100);
  if (!Array.isArray(dflt.skinsOwned) || !dflt.skinsOwned.includes(0)) dflt.skinsOwned = [0];
  dflt.skin = clamp(dflt.skin | 0, 0, 11); if (!dflt.skinsOwned.includes(dflt.skin)) dflt.skin = 0;
  dflt.map = clamp(dflt.map | 0, 0, 5);
  dflt.dailyStreak = clamp(dflt.dailyStreak | 0, 0, 3650);
  if (typeof dflt.lastDailyDate !== 'string') dflt.lastDailyDate = '';
  if (!Array.isArray(dflt.achDone)) dflt.achDone = [];
  dflt.achDone = dflt.achDone.filter(i => Number.isInteger(i) && i >= 0 && i < 12);
  for (const k of ['maxKills', 'totalLoops', 'bigLoops', 'revives', 'missionsDone', 'maxStreak'] as const)
    dflt[k] = clamp(Math.floor(dflt[k]) || 0, 0, 1e9);
  if (!['speed', 'ink', 'cut'].includes(dflt.boostKind)) dflt.boostKind = 'speed';
  // 宿敌/周挑战坏档清洗：名字不在机器人名单、周键非字符串一律回空
  if (typeof dflt.rival !== 'string' || !['Momo', 'Kite', 'Rex', 'Luna', 'Bolt', 'Ivy', 'Zed'].includes(dflt.rival)) dflt.rival = '';
  if (typeof dflt.weeklyWeek !== 'string') dflt.weeklyWeek = ''; else dflt.weeklyWeek = dflt.weeklyWeek.slice(0, 16);
  if (typeof dflt.weeklyDoneWeek !== 'string') dflt.weeklyDoneWeek = ''; else dflt.weeklyDoneWeek = dflt.weeklyDoneWeek.slice(0, 16);
  dflt.weeklyBest = clamp(dflt.weeklyBest || 0, 0, 100);
  const q = params.get('lang');
  if (q === 'zh' || q === 'en') dflt.lang = q;
  return dflt;
}

// ---------- 内容：6 地图 / 12 皮肤 / 8 称号（解锁 ≥26）----------
const MAP_UNLOCK_BEST = [0, 5, 10, 15, 20, 25];
const SKIN_COST = [0, 100, 150, 200, 300, 500, 400, 600, 800, 1000, 1200, 2000];
const SKIN_COLORS = [0x22d3ee, 0xff8fc7, 0xff7847, 0x2ee6a8, 0xa78bfa, 0xffd75d, 0x7dd3fc, 0xfb2c6d, 0xb6f34a, 0xe879f9, 0xf8fafc, 0xff5d8f];
const TITLE_BEST = [0, 3, 6, 10, 15, 20, 25, 40];
const BOT_COLORS = [0xff5d8f, 0xffb020, 0x7dffb2, 0xb18cff, 0xff7847, 0x4cc9f0, 0xf72585];
const BOT_NAMES = ['Momo', 'Kite', 'Rex', 'Luna', 'Bolt', 'Ivy', 'Zed'];
// 美术资产（public/art，生图统一深色霓虹墨风）：主视觉/墨灵/12皮肤图腾/6 UI图标
const ART = 'art/';
const skinArt = (i: number) => `${ART}skins/skin-${i}.webp`;
const BOT_TOTEM = [7, 5, 8, 9, 2, 6, 1]; // 机器人图腾与 BOT_COLORS 同色系
type Mission = 'occupy' | 'kill' | 'survive';
type BoostKind = 'speed' | 'ink' | 'cut';
// 皮肤技能差异（2026-12-25 构筑补强）：每款皮肤一种打法，有得必有失，贵的不全方位碾压
interface Skill { speed: number; ink: number; cut: number; turn: number; coins: number; revive: number }
const SK = (p: Partial<Skill>): Skill => ({ speed: 1, ink: 1, cut: PLAYER_CUT_SHARE, turn: 1, coins: 1, revive: 0.5, ...p });
const SKIN_SKILLS: Skill[] = [
  SK({ speed: 1.04, ink: 0.92 }), SK({ speed: 0.98, ink: 1.18 }), SK({ ink: 0.92, cut: 0.82 }),
  SK({ coins: 1.1, revive: 0.65 }), SK({ speed: 1.03, ink: 0.90, turn: 1.3 }), SK({ speed: 0.97, coins: 1.3 }),
  SK({ speed: 0.96, ink: 1.28 }), SK({ ink: 0.88, cut: 0.88 }), SK({ speed: 1.07, ink: 0.86 }),
  SK({ speed: 0.95, ink: 1.38 }), SK({ speed: 0.98, coins: 1.2, revive: 0.75 }),
  SK({ speed: 1.03, ink: 1.15, cut: 0.85, coins: 1.15 }),
];
// 局内构筑三选一：占领跨过门槛触发，强化只在本局、可叠加（护尾限 1 层）
const DRAFT_AT = [0.018, 0.045, 0.09, 0.14]; // 第三打磨轮：首选提前到 1.8%，流派开局预置半个（见 startRun）
const BUFFS = [
  { id: 'speed', icon: '⚡', max: 3 }, { id: 'ink', icon: '🌊', max: 3 }, { id: 'cut', icon: '✂️', max: 2 },
  { id: 'turn', icon: '🌀', max: 2 }, { id: 'shield', icon: '🛡️', max: 1 }, { id: 'coins', icon: '🪙', max: 3 },
  { id: 'dominance', icon: '👑', max: 2 }, { id: 'revive', icon: '💖', max: 2 }, { id: 'ignite', icon: '🔥', max: 3 },
] as const;
type BuffId = typeof BUFFS[number]['id'];
// 流派组合（第二打磨轮）：集齐特定两个强化激活质变效果，强化不再只是百分比
const ARCHETYPES: { id: string; need: [BuffId, BuffId] }[] = [
  { id: 'hunter', need: ['cut', 'turn'] },      // 断尾猎手：切尾溅射占领+连杀窗口延长
  { id: 'tide', need: ['ink', 'dominance'] },   // 墨潮扩散：闭合墨潮再扩一波
  { id: 'wind', need: ['speed', 'ignite'] },    // 疾风尾迹：拉尾迹加速带
  { id: 'guard', need: ['shield', 'revive'] },  // 守域不灭：护尾充能
];
// 成就 12 个（解锁总量 6 图+12 皮肤+8 称号+12 成就=38），达成自动发金币
const ACH_TARGET = [3, 10, 25, 40, 1, 10, 30, 3, 100, 10, 3, 6];
const ACH_REWARD = [50, 100, 300, 800, 50, 150, 400, 200, 150, 200, 200, 300];
function achValue(i: number, s: Save): number {
  return [s.best, s.best, s.best, s.best, s.totalKills, s.totalKills, s.totalKills,
    s.maxKills, s.totalLoops, s.bigLoops, s.maxStreak, s.skinsOwned.length][i];
}
type BotKind = 'greedy' | 'hunter' | 'safe';

// ---------- 音效：WebAudio 合成，并发上限防破音 + BGM 分层 ----------
class AudioEngine {
  ctx: AudioContext | null = null; master: GainNode | null = null;
  voices = 0; enabled = true; bgmTimer = 0; step = 0; intensity = 0;
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      const comp = this.ctx.createDynamicsCompressor();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.5;
      this.master.connect(comp); comp.connect(this.ctx.destination);
      this.startBgm();
    } catch { /* 无音频环境静默 */ }
  }
  tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0) {
    if (!this.ctx || !this.master || !this.enabled || this.voices >= 10) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.master); this.voices++;
    o.onended = () => { this.voices--; };
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  noise(dur: number, vol: number) {
    if (!this.ctx || !this.master || !this.enabled || this.voices >= 10) return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master); this.voices++;
    src.onended = () => { this.voices--; };
    src.start();
  }
  click() { this.tone(660, 0.07, 'triangle', 0.12, 220); }
  close(tier: number) { const b = 392 * Math.pow(2, tier * 2 / 12); [0, 4, 7].forEach((s, i) => this.tone(b * Math.pow(2, s / 12), 0.22, 'triangle', 0.16, 0, i * 0.05)); if (tier >= 2) this.noise(0.35, 0.12); }
  kill() { this.noise(0.3, 0.25); this.tone(880, 0.3, 'sawtooth', 0.1, -520); this.tone(1320, 0.25, 'triangle', 0.14, 0, 0.06); }
  death() { this.tone(320, 0.6, 'sawtooth', 0.16, -240); this.noise(0.5, 0.2); }
  unlock() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.15, 0, i * 0.08)); }
  chain(n: number) { // 连杀音阶上行：连得越多起音越高
    const base = 523 * Math.pow(2, Math.min(8, (n - 2) * 2 + 2) / 12);
    [0, 4, 7, 12].forEach((s, i) => this.tone(base * Math.pow(2, s / 12), 0.22, 'triangle', 0.16, 0, i * 0.055));
    this.noise(0.25, 0.18);
  }
  tick(whole: number) { // 占领跨整点：音高随整点上行（12 个半音一循环）
    const f = 587 * Math.pow(2, (whole % 12) / 12);
    this.tone(f, 0.1, 'triangle', 0.1); this.tone(f * 2, 0.07, 'sine', 0.045, 0, 0.02);
  }
  escape() { this.noise(0.22, 0.1); this.tone(740, 0.28, 'sine', 0.13, 520); }
  startBgm() {
    if (this.bgmTimer) return;
    const chords = [[110, 220, 261.6, 329.6], [87.3, 174.6, 220, 261.6], [98, 196, 246.9, 293.7], [130.8, 196, 261.6, 392]];
    this.bgmTimer = window.setInterval(() => {
      if (!this.enabled || !this.ctx) return;
      const bar = Math.floor(this.step / 8) % 4, beat = this.step % 8;
      const ch = chords[bar];
      if (beat === 0) { this.tone(ch[0], 1.6, 'sine', 0.16); this.tone(ch[2], 1.6, 'triangle', 0.045); this.tone(ch[3], 1.6, 'triangle', 0.04); }
      if (beat % 2 === 0) this.tone(ch[0] * 2, 0.18, 'sine', 0.07);
      if (this.intensity > 0.25 && beat % 2 === 1) this.tone(ch[1 + (beat % 3)] * 2, 0.14, 'triangle', 0.05);
      if (this.intensity > 0.6) this.tone(ch[1 + (this.step % 3)] * 4, 0.1, 'sine', 0.035);
      this.step++;
    }, 240);
  }
}

// ---------- 实体与世界 ----------
interface Ent {
  id: number; name: string; color: number; kind: BotKind | 'player';
  x: number; y: number; angle: number; desired: number; speed: number;
  alive: boolean; trail: number[]; homeX: number; homeY: number;
  tx: number; ty: number; phase: 'out' | 'loop' | 'home' | 'hunt' | 'script';
  wp: { x: number; y: number }[]; think: number; respawnAt: number; restUntil: number;
  scripted: boolean; invulnUntil: number; lastCell: number;
  // 每局随机性格（±30% 扰动）+ 中局形势修正（落后激进/领先保守），eff* 为当下有效倍率
  pLoop: number; pHunt: number; pSafe: number; effLoop: number; effHunt: number; effSafe: number; mood: number;
}
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: number; size: number; shape: number } // shape 0 圆点 1 菱形碎片 2 环境浮尘
interface Wave { x: number; y: number; r: number; color: number; alpha: number }

const $ = (id: string) => document.getElementById(id)!;
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pctStr = (f: number) => `${(f * 100).toFixed(1)}%`;

class Game {
  save = loadSave();
  t: Str = STR[this.save.lang] as Str;
  audio = new AudioEngine();
  telemetry: Telemetry;
  deviceId: string;
  scene!: Phaser.Scene;
  owner = new Int8Array(N * N).fill(-1);       // -2 void, -1 empty, 0..7 owner
  trailOwner = new Int8Array(N * N).fill(-1);
  counts = new Array(8).fill(0);
  playable = 0;
  ents: Ent[] = [];
  state: 'title' | 'playing' | 'paused' | 'dead' | 'settled' | 'draft' = 'title';
  rng = mulberry32(12345);
  time = 0; timeScale = 1; slowmoUntil = 0;
  mission: Mission = 'occupy';
  mode: 'normal' | 'daily' | 'weekly' = 'normal';
  mapId = this.save.map;
  kills = 0; maxLoop = 0; firstCloseAt = -1; reviveUsed = false; boostUntil = 0; boostReady = false;
  dominanceOn = false; missionDone = false; settledCoins = 0; doubled = false;
  settleForfeit = false; panelKind: 'title' | 'sub' | 'pause' | 'death' | 'settle' | 'promo' | 'draft' = 'title';
  firstRun = false; scriptSpawned = false; guideStage = 0;
  particles: Particle[] = []; waves: Wave[] = [];
  dirtyTex = true; dirtyCells = new Set<number>(); fullDirty = true; texImage: ImageData | null = null; onTexRefresh: (() => void) | null = null; hudAt = 0; minimapAt = 0;
  keys = new Set<string>();
  joyId = -1; joyOX = 0; joyOY = 0; joyAngle: number | null = null;
  texCanvas = document.createElement('canvas');
  gfx!: Phaser.GameObjects.Graphics;
  nameTexts: Phaser.GameObjects.Text[] = [];
  headSprites: Phaser.GameObjects.Image[] = [];
  arrow!: Phaser.GameObjects.Triangle;
  simMode = false; simExpert = false; simSerious = false; simRun = 0; applyZoom: (() => void) | null = null;
  deathCause: 'cut' | 'self' = 'cut';
  milestoneHit = 0; settlePrevBest = 0; settlePrevCoins = 0; ambientAt = 0;
  buffs: Partial<Record<BuffId, number>> = {}; draftIdx = 0; shieldUsed = false;
  titleMoreOpen = false; archActive: string[] = []; seedArch = 1; simPref = 0; shieldRechargeAt = 0; boardCache = ''; hudCache = new Map<string, string>();
  boostKind: BoostKind = 'speed'; settleAch: string[] = [];
  // 打磨轮（纯增量，不碰平衡）：连杀连锁/险逃/宿敌/周挑战/整点滴答
  chain = 0; lastKillAt = -999; runBonus = 0; escapes = 0;
  dangerArmedAt = -999; escapeCdUntil = 0; dangerCheckAt = 0; lastWholePct = 0;
  rivalAtStart = ''; lastKillerName = ''; weeklyRewardGot = 0;
  // 地面烘焙（arena 墨浪采样）：空地/void 底色 + 领地墨迹明暗纹样，预计算后 paint 只查表
  groundEmpty: Uint8ClampedArray | null = null; groundVoid: Uint8ClampedArray | null = null;
  shadePat: Uint8Array[] = []; boardAt = 0; staticDrawn = false;

  constructor() {
    this.texCanvas.width = TEX; this.texCanvas.height = TEX;
    let did = '';
    try { did = localStorage.getItem('ink-frontier:device') || ''; } catch { /* noop */ }
    if (!did) { did = 'd' + Math.random().toString(36).slice(2, 10); try { localStorage.setItem('ink-frontier:device', did); } catch { /* noop */ } }
    this.deviceId = did;
    this.telemetry = new Telemetry(did);
    this.audio.enabled = this.save.sound;
    document.documentElement.lang = this.save.lang === 'zh' ? 'zh-CN' : 'en';
    document.title = this.save.lang === 'zh' ? '霓虹墨域 Ink Frontier' : 'Ink Frontier';
  }
  persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch { /* noop */ } }
  track(type: Parameters<Telemetry['track']>[0], data: Record<string, unknown> = {}) {
    if (this.simMode) return;
    this.telemetry.track(type, { source: detectSource(), platform: detectPlatform(), lang: this.save.lang, internal: params.has('qa') || undefined, ...data });
  }

  // ----- 地图形状 -----
  buildMap(mapId: number) {
    this.owner.fill(-2); this.trailOwner.fill(-1); this.counts.fill(0); this.playable = 0; this.fullDirty = true;
    const cx = N / 2, cy = N / 2;
    const inCircle = (x: number, y: number, ox: number, oy: number, r: number) => (x - ox) ** 2 + (y - oy) ** 2 <= r * r;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let ok = false;
      if (mapId === 0) ok = x >= 6 && x < N - 6 && y >= 6 && y < N - 6;
      else if (mapId === 1) ok = inCircle(x, y, cx, cy, 84);
      else if (mapId === 2) ok = inCircle(x, y, 55, 55, 42) || inCircle(x, y, 125, 50, 38) || inCircle(x, y, 90, 115, 46) || inCircle(x, y, 40, 130, 30) || inCircle(x, y, 140, 130, 32);
      else if (mapId === 3) { const d = Math.hypot(x - cx, y - cy); ok = d <= 84 && d >= 36; }
      else if (mapId === 4) {
        ok = x >= 6 && x < N - 6 && y >= 6 && y < N - 6;
        // 迷宫边：交错墨墙（留缺口，保证连通）
        if (ok && x % 36 === 18 && y > 18 && y < N - 18 && (y % 54) > 10) ok = false;
        if (ok && y % 36 === 18 && x > 18 && x < N - 18 && (x % 54) > 10) ok = false;
      } else ok = inCircle(x, y, 48, cy, 44) || inCircle(x, y, 132, cy, 44) || (x >= 48 && x <= 132 && Math.abs(y - cy) <= 9);
      if (ok) { this.owner[idx(x, y)] = -1; this.playable++; }
    }
    this.dirtyTex = true;
  }
  isPlayable(x: number, y: number) { return x >= 0 && y >= 0 && x < N && y < N && this.owner[idx(x, y)] !== -2; }
  pct(id: number) { return this.playable ? this.counts[id] / this.playable : 0; }
  rankOf(id: number) { return 1 + this.counts.filter((c, i) => i !== id && c > this.counts[id]).length; }

  setOwner(cell: number, id: number) {
    const old = this.owner[cell];
    if (old === id) return;
    if (old >= 0) this.counts[old]--;
    this.owner[cell] = id;
    if (id >= 0) this.counts[id]++;
    this.dirtyTex = true;
    // 半径 1 邻格重绘足够：高光描边/外圈光边只依赖直接邻格（原半径 3 脏格量 5 倍，拖帧）
    const cx = cell % N, cy = (cell / N) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx, ny = cy + dy;
      if (nx >= 0 && nx < N && ny >= 0 && ny < N) this.dirtyCells.add(ny * N + nx);
    }
  }
  grantSpawn(e: Ent, cx: number, cy: number) {
    const h = Math.floor(SPAWN / 2);
    for (let y = cy - h; y <= cy + h; y++) for (let x = cx - h; x <= cx + h; x++)
      if (this.isPlayable(x, y)) { this.setOwner(idx(x, y), e.id); if (this.trailOwner[idx(x, y)] >= 0) this.trailOwner[idx(x, y)] = -1; }
    e.homeX = cx; e.homeY = cy; e.x = cx + 0.5; e.y = cy + 0.5; e.lastCell = idx(cx, cy);
  }
  findSpawn(nearX: number, nearY: number, minDistFrom: Ent[]): { x: number; y: number } {
    let best = { x: 90, y: 90 }, bestScore = -1e9;
    for (let i = 0; i < 220; i++) {
      const x = 12 + Math.floor(this.rng() * (N - 24)), y = 12 + Math.floor(this.rng() * (N - 24));
      if (!this.isPlayable(x, y)) continue;
      let clear = true;
      for (let dy = -3; dy <= 3 && clear; dy++) for (let dx = -3; dx <= 3; dx++)
        if (!this.isPlayable(x + dx, y + dy) || this.owner[idx(x + dx, y + dy)] >= 0) { clear = false; break; }
      if (!clear) continue;
      const dNear = Math.hypot(x - nearX, y - nearY);
      let dMin = 999;
      for (const e of minDistFrom) if (e.alive) dMin = Math.min(dMin, Math.hypot(x - e.x, y - e.y));
      const score = Math.min(dMin, 70) * 2 - dNear;
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    return best;
  }

  newEnt(id: number, kind: Ent['kind'], name: string, color: number): Ent {
    return { id, kind, name, color, x: 90, y: 90, angle: 0, desired: 0, speed: PLAYER_SPEED, alive: false,
      trail: [], homeX: 90, homeY: 90, tx: 90, ty: 90, phase: 'out', wp: [], think: 0, respawnAt: 0, restUntil: 0, scripted: false, invulnUntil: 0, lastCell: -1,
      pLoop: 1, pHunt: 1, pSafe: 1, effLoop: 1, effHunt: 1, effSafe: 1, mood: 0 };
  }

  // 本局有效修正 = 皮肤技能 × 任务加成 × 构筑叠加 × 加速（选什么就打什么流派）
  mods(): Skill & { dominanceAt: number } {
    const sk = SKIN_SKILLS[this.save.skin], b = this.buffs;
    const boostOn = this.state !== 'title' && this.time < this.boostUntil;
    return {
      speed: sk.speed * (this.mission === 'kill' ? 1.03 : 1) * Math.pow(1.06, b.speed || 0) * (boostOn && this.boostKind === 'speed' ? 1.2 : 1),
      ink: sk.ink * (this.mission === 'occupy' ? 1.15 : 1) * Math.pow(1.25, b.ink || 0) * (boostOn && this.boostKind === 'ink' ? 1.4 : 1),
      cut: clamp(sk.cut + (this.mission === 'kill' ? 0.07 : 0) + 0.07 * (b.cut || 0) + (boostOn && this.boostKind === 'cut' ? 0.10 : 0), 0.5, 0.95),
      turn: sk.turn * (this.mission === 'survive' ? 1.2 : 1) * Math.pow(1.3, b.turn || 0),
      coins: sk.coins * Math.pow(1.3, b.coins || 0),
      revive: clamp(sk.revive + (this.mission === 'survive' ? 0.15 : 0) + 0.15 * (b.revive || 0), 0.5, 0.9),
      dominanceAt: Math.max(0.15, DOMINANCE - 0.04 * (b.dominance || 0)),
    };
  }
  // 流派：由已选强化推导，集齐两个组件即激活（质变效果在击杀/闭合/移动/护尾处生效）
  archState() {
    return ARCHETYPES.map((a, i) => {
      const have = a.need.filter(n => (this.buffs[n] || 0) > 0).length;
      return { ...a, i, have, active: have >= 2 };
    });
  }
  archOn(id: string) { return this.archActive.includes(id); }
  applyBuff(id: BuffId): string | null {
    let freshArch: string | null = null;
    this.buffs[id] = (this.buffs[id] || 0) + 1;
    if (id === 'ignite') { // 立刻燃速：无加速在身给 12 秒疾风，有则延长
      if (this.time >= this.boostUntil) this.boostKind = 'speed';
      this.boostUntil = Math.max(this.boostUntil, this.time + 12);
    }
    if (id === 'dominance') this.checkDominance();
    this.track('draft_pick', { buff: id, level: this.draftIdx, pct: +(this.pct(0) * 100).toFixed(1) });
    // 新激活流派：横幅+音效（模拟里只记状态，分布含流派效应）
    for (const a of this.archState()) {
      if (a.active && !this.archActive.includes(a.id)) {
        this.archActive.push(a.id); freshArch = a.id;
        this.track('archetype_on', { arch: a.id, pct: +(this.pct(0) * 100).toFixed(1) });
        if (!this.simMode) {
          this.banner(this.t.archOn(this.t.archNames[a.i]));
          this.audio.unlock();
          const p = this.ents[0];
          if (p) { this.burst(p.x, p.y, 0xffd75d, 90, 2); this.waves.push({ x: p.x, y: p.y, r: 1.5, color: 0xffd75d, alpha: 0.8 }); }
        }
      }
    }
    return freshArch;
  }
  // 构筑三选一：占领跨门槛暂停选强化；模拟代打自动选（分布含构筑效应）
  checkDraft() {
    if (this.state !== 'playing' || this.draftIdx >= DRAFT_AT.length) return;
    if (this.pct(0) < DRAFT_AT[this.draftIdx]) return;
    const pool = BUFFS.filter(bf => (this.buffs[bf.id] || 0) < bf.max);
    if (!pool.length) { this.draftIdx++; return; }
    // 去趋同发牌：凑半流派的另一半必进（至多两条），其余槽位优先给未出现过的流派方向，
    // 首选三卡必含 ≥2（实际 3）个不同流派方向，玩家每局都有真实分叉而非固定一条
    const offer: typeof BUFFS[number][] = [];
    const dirOf = (id: BuffId) => ARCHETYPES.findIndex(a => a.need.includes(id));
    const pushBuff = (id: BuffId) => {
      const bf = BUFFS.find(x => x.id === id);
      if (bf && pool.includes(bf) && !offer.includes(bf) && offer.length < 3) offer.push(bf);
    };
    // 已激活一个流派后不再保送另一半：本局身份已定，第二流派只能靠随机抽到
    const halves = this.archActive.length ? [] : this.archState().filter(a => a.have === 1);
    // 模拟时偏好流派的另一半排最前，保证它一定进三选一（真人局无偏好，按流派序）
    halves.sort((a, b) => (this.simMode && b.i === this.simPref ? 1 : 0) - (this.simMode && a.i === this.simPref ? 1 : 0));
    for (const h of halves.slice(0, 2)) pushBuff(h.need.find(n => !((this.buffs[n] || 0) > 0))!);
    const otherDirs = ARCHETYPES.map((a, i) => i)
      .filter(i => !offer.some(bf => dirOf(bf.id) === i) && this.archState()[i].have === 0);
    // 其它方向随机抽（不固定陪跑流派），出主动半边
    while (offer.length < 3 && otherDirs.length) {
      const di = otherDirs.splice(Math.floor(this.rng() * otherDirs.length), 1)[0];
      pushBuff(ARCHETYPES[di].need[0]);
    }
    const bag = pool.filter(bf => !offer.includes(bf));
    while (offer.length < Math.min(3, pool.length) && bag.length)
      offer.push(bag.splice(Math.floor(this.rng() * bag.length), 1)[0]);
    // 洗牌：激活卡不固定在某个位置
    for (let i = offer.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [offer[i], offer[j]] = [offer[j], offer[i]]; }
    if (this.simMode) { // 代打按局随机偏好选卡：偏好流派优先，其次能激活的，再带随机抖动
      const score = (bf: typeof BUFFS[number]) => {
        const d = dirOf(bf.id);
        let v = this.rng() * 1.2;
        if (d === this.simPref) v += this.archState()[d].have === 1 ? 3 : 2;
        else if (d >= 0 && this.archState()[d].have === 1) v += 0.6;
        return v;
      };
      const pick = [...offer].sort((a, b) => score(b) - score(a))[0];
      this.applyBuff(pick.id); this.draftIdx++; this.checkDraft(); return;
    }
    this.state = 'draft'; this.syncHud();
    const t = this.t;
    // 面板简化：只露 3 卡 + 一行流派提示，4 流派说明收进「?」展开（首局不砸说明墙）
    const halfArch = this.archState().find(a => a.have === 1);
    const hintTx = this.archActive.length
      ? `${t.archHint} · ${t.archHud(this.archActive.map(id => t.archNames[ARCHETYPES.findIndex(a => a.id === id)]).join(' '))}`
      : halfArch ? `${t.archHint} · ${t.archNames[halfArch.i]} 1/2` : t.archHint;
    const archHtml = `<div class="arch-hint"><span>${hintTx}</span><button id="btn-arch-help" aria-label="?">?</button></div>
      <div id="arch-detail" style="display:none">
      <div class="sub" style="margin:8px 0 0">${t.archTitle}</div>
      <div class="arch-grid">${this.archState().map(a => `<div class="arch ${a.active ? 'on' : ''}" data-arch="${a.id}">
        <div class="an">${t.archNames[a.i]} ${a.active ? '✔' : `${a.have}/2`}</div>
        <div class="ap">${a.need.map(n => `${(this.buffs[n] || 0) > 0 ? '✔' : '○'} ${t.buffs[BUFFS.findIndex(x => x.id === n)][0]}`).join(' + ')}</div>
        <div class="ae">${t.archEffects[a.i]}</div></div>`).join('')}</div></div>`;
    this.panel(`<h2>${t.draftTitle}</h2><div class="sub">${t.draftSub(pctStr(this.pct(0)))}</div>
      <div class="cards draft">${offer.map(bf => {
        const bi = BUFFS.indexOf(bf), lv = this.buffs[bf.id] || 0;
        const completes = this.archState().find(a => a.have === 1 && a.need.includes(bf.id));
        return `<button class="card" data-buff="${bf.id}"><span class="ic" style="font-size:40px">${bf.icon}</span>
          <span class="tx">${t.buffs[bi][0]}${lv ? ' Lv' + (lv + 1) : ''}</span><span class="perk">${t.buffs[bi][1]}</span>
          ${completes ? `<span class="arch-tag">${t.archTag(t.archNames[completes.i])}</span>` : ''}</button>`;
      }).join('')}</div>${archHtml}`, 'draft');
    this.on('btn-arch-help', () => {
      const d = $('arch-detail');
      d.style.display = d.style.display === 'none' ? 'block' : 'none';
    });
    document.querySelectorAll('[data-buff]').forEach(el => el.addEventListener('click', () => {
      this.audio.init(); this.audio.unlock();
      const id = (el as HTMLElement).dataset.buff as BuffId;
      const freshArch = this.applyBuff(id); this.draftIdx++;
      if (!freshArch) this.banner(this.t.buffGot(this.t.buffs[BUFFS.findIndex(x => x.id === id)][0]));
      this.closePanel(); this.state = 'playing'; this.syncHud();
      this.checkDraft(); // 一跳跨两档：接着选下一张
    }));
  }
  unlockedCount() {
    return this.save.skinsOwned.length + MAP_UNLOCK_BEST.filter(v => this.save.best >= v).length
      + (this.titleIdx() + 1) + this.save.achDone.length;
  }
  // 成就达成自动发金币（只发一次，落存档）；返回本轮新达成文案
  checkAchievements(): string[] {
    if (this.simMode) return [];
    const fresh: string[] = [];
    ACH_TARGET.forEach((tgt, i) => {
      if (!this.save.achDone.includes(i) && achValue(i, this.save) >= tgt) {
        this.save.achDone.push(i); this.save.coins += ACH_REWARD[i];
        fresh.push(this.t.achGot(this.t.achNames[i], ACH_REWARD[i]));
        this.track('achievement', { id: i, reward: ACH_REWARD[i] });
      }
    });
    if (fresh.length) this.persist();
    return fresh;
  }

  weeklyKey(d = new Date()): string { // ISO 周键，如 2026-W52（周挑战种子）
    const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
  }
  challengeFor(seedStr: string) { // 每日/周挑战共用：种子定地图+任务，整段时间内固定
    let h = 0; for (const c of seedStr) h = (h * 31 + c.charCodeAt(0)) | 0;
    return { hash: h, mapId: Math.abs(h) % 6,
      mission: (['occupy', 'kill', 'survive'] as Mission[])[Math.abs(h >> 3) % 3] };
  }
  weeklyState() {
    const key = this.weeklyKey(), c = this.challengeFor(key);
    return { key, mapId: c.mapId, mission: c.mission,
      done: this.save.weeklyDoneWeek === key,
      best: this.save.weeklyWeek === key ? this.save.weeklyBest : 0 };
  }

  startRun(mode: 'normal' | 'daily' | 'weekly' = 'normal') {
    this.mode = mode;
    if (mode === 'daily' || mode === 'weekly') {
      const seedStr = mode === 'daily' ? new Date().toISOString().slice(0, 10) : this.weeklyKey();
      const c = this.challengeFor(seedStr);
      this.rng = mulberry32(c.hash);
      this.mapId = c.mapId;
      this.mission = c.mission;
    } else {
      this.rng = mulberry32(this.simMode ? 12345 + this.simRun * 7919
        : params.has('seed') ? Number(params.get('seed')) : (Math.random() * 1e9) | 0);
      this.mapId = this.save.map;
    }
    this.buildMap(this.mapId);
    this.time = 0; this.kills = 0; this.maxLoop = 0; this.firstCloseAt = -1; this.milestoneHit = 0;
    this.reviveUsed = false; this.dominanceOn = false; this.missionDone = false; this.doubled = false;
    this.firstRun = !this.save.firstDone && mode === 'normal';
    this.scriptSpawned = false; this.guideStage = 0;
    this.boostUntil = this.boostReady ? 30 : 0; this.boostReady = false;
    this.boostKind = this.save.boostKind;
    // 开局预置半个流派（主动半边，开局就打得出流派手感）：按任务加权在 4 流派间轮换——
    // 任务对应流派权重 2、其余各 1（占领偏墨潮/切尾偏猎手/存活偏守域，疾风靠随机），不再人人墨潮；
    // 首选三选一必出另一半且含其它流派方向，1.8% 即可分叉激活
    const missionArch = this.mission === 'occupy' ? 1 : this.mission === 'kill' ? 0 : 3;
    let roll = this.rng() * 5;
    this.seedArch = missionArch;
    for (let i = 0; i < 4; i++) { roll -= i === missionArch ? 2 : 1; if (roll < 0) { this.seedArch = i; break; } }
    this.simPref = Math.floor(this.rng() * 4); // 模拟代打本局偏好流派（真人局不用）
    this.buffs = { [ARCHETYPES[this.seedArch].need[0]]: 1 };
    this.shieldUsed = false; this.archActive = []; this.shieldRechargeAt = 0;
    this.chain = 0; this.lastKillAt = -999; this.runBonus = 0; this.escapes = 0;
    this.dangerArmedAt = -999; this.escapeCdUntil = 0; this.dangerCheckAt = 0;
    this.rivalAtStart = this.save.rival; this.lastKillerName = ''; this.weeklyRewardGot = 0;
    this.draftIdx = 0; // 首局也 1.8% 首选：流派激活要早，暂停选卡本身就是教学
    this.particles = []; this.waves = [];
    // 玩家出生：靠近中心的可玩点
    const pSpawn = this.mapId === 3 ? { x: 90, y: 28 } : this.findSpawn(90, 90, []);
    const player = this.newEnt(0, 'player', this.t.you, SKIN_COLORS[this.save.skin]);
    player.alive = true; player.angle = -Math.PI / 2; player.desired = player.angle;
    this.grantSpawn(player, pSpawn.x, pSpawn.y);
    this.ents = [player];
    const kinds: BotKind[] = ['greedy', 'greedy', 'greedy', 'hunter', 'hunter', 'safe', 'safe'];
    kinds.forEach((kind, i) => {
      const bot = this.newEnt(i + 1, kind, BOT_NAMES[i], BOT_COLORS[i]);
      bot.speed = BOT_SPEED[kind];
      // 每局随机性格：贪心圈距/猎手耐心/保守半径各 ±30% 扰动（均值 1，不动平衡带）
      bot.pLoop = 0.7 + this.rng() * 0.6;
      bot.pHunt = 0.7 + this.rng() * 0.6;
      bot.pSafe = 0.7 + this.rng() * 0.6;
      bot.effLoop = bot.pLoop; bot.effHunt = bot.pHunt; bot.effSafe = bot.pSafe;
      const delayed = this.firstRun && i === 6; // 首局第 7 只 28 秒路过引导切尾
      if (!delayed) {
        const s = this.findSpawn(90 + Math.cos(i / 7 * Math.PI * 2) * 55, 90 + Math.sin(i / 7 * Math.PI * 2) * 55, this.ents);
        bot.alive = true; this.grantSpawn(bot, s.x, s.y);
        bot.angle = this.rng() * Math.PI * 2; bot.desired = bot.angle;
      }
      this.ents.push(bot);
    });
    this.lastWholePct = Math.floor(this.pct(0) * 100);
    this.state = 'playing';
    this.track('run_start', { map: this.mapId, mission: this.mission, mode, first: this.firstRun });
    this.track('mission_choice', { mission: this.mission, mode });
  }

  // ----- 闭合占领 flood fill -----
  closeLoop(e: Ent) {
    const barrier = (c: number) => this.owner[c] === e.id || this.trailOwner[c] === e.id;
    const visited = new Uint8Array(N * N);
    const stack = new Int32Array(N * N); let sp = 0;
    // 种子：与 void/边界相邻的可玩非屏障格（外海）
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const c = idx(x, y);
      if (this.owner[c] === -2 || barrier(c)) continue;
      if (x === 0 || y === 0 || x === N - 1 || y === N - 1 ||
          this.owner[idx(x - 1, y)] === -2 || this.owner[idx(x + 1, y)] === -2 ||
          this.owner[idx(x, y - 1)] === -2 || this.owner[idx(x, y + 1)] === -2) {
        visited[c] = 1; stack[sp++] = c;
      }
    }
    while (sp > 0) {
      const c = stack[--sp], x = c % N, y = (c / N) | 0;
      const nb = [x > 0 ? c - 1 : -1, x < N - 1 ? c + 1 : -1, y > 0 ? c - N : -1, y < N - 1 ? c + N : -1];
      for (const n of nb) if (n >= 0 && !visited[n] && this.owner[n] !== -2 && !barrier(n)) { visited[n] = 1; stack[sp++] = n; }
    }
    let gained = 0, gx = 0, gy = 0;
    const gainedCells: number[] = [];
    for (let c = 0; c < N * N; c++) {
      if (this.owner[c] === -2 || visited[c]) continue;
      if (this.owner[c] !== e.id) { gained++; gx += c % N; gy += (c / N) | 0; if (e.id === 0) gainedCells.push(c); }
      if (this.trailOwner[c] >= 0 && this.trailOwner[c] !== e.id) {
        const other = this.ents[this.trailOwner[c]];
        if (other) other.trail = other.trail.filter(t => t !== c);
      }
      this.trailOwner[c] = -1;
      this.setOwner(c, e.id);
    }
    for (const c of e.trail) this.trailOwner[c] = -1;
    e.trail = [];
    if (gained > 0) { e.homeX = gx / gained; e.homeY = gy / gained; }
    // 玩家墨扩加成：新墨向外扩散，圈越大扩得越多（不踩任何人尾迹）
    if (e.id === 0 && gained >= 24) {
      const baseBudget = Math.round(gained * inkBonusRate(gained / this.playable) * this.mods().ink);
      // 墨潮扩散流派：第一波墨扩完后，墨潮再扩一波（预算为第一波 30%）
      const waves = this.archOn('tide') ? [baseBudget, Math.round(baseBudget * 0.55)] : [baseBudget];
      for (const waveBudget of waves) {
        let budget = waveBudget;
        const seen = new Uint8Array(N * N);
        let frontier = gainedCells;
        for (const c of frontier) seen[c] = 1;
        while (budget > 0 && frontier.length) {
          const next: number[] = [];
          for (const c of frontier) {
            if (budget <= 0) break;
            const x = c % N, y = (c / N) | 0;
            const nb = [x > 0 ? c - 1 : -1, x < N - 1 ? c + 1 : -1, y > 0 ? c - N : -1, y < N - 1 ? c + N : -1];
            for (const n of nb) {
              if (budget <= 0) break;
              if (n < 0 || seen[n] || this.owner[n] === -2 || this.owner[n] === 0) continue;
              seen[n] = 1;
              if (this.trailOwner[n] >= 0) continue; // 尾迹格不扩、不误杀
              this.setOwner(n, 0); gained++; budget--; next.push(n);
            }
          }
          frontier = next;
        }
      }
      if (waves.length > 1 && !this.simMode)
        this.waves.push({ x: e.x, y: e.y, r: 2.5, color: e.color, alpha: 0.65 });
    }
    // 机器人闭合后休整一会再出门，压低占领速度；落后休整短（激进追赶）、领先休整长（保守）
    if (e.id !== 0 && gained > 0)
      e.restUntil = this.time + ((e.kind === 'greedy' ? 2.4 : e.kind === 'safe' ? 4.0 : 3.0) + this.rng() * 2.0)
        * (e.mood > 0 ? 0.65 : e.mood < 0 ? 1.35 : 1) / Math.max(0.7, e.pLoop);
    const frac = gained / this.playable;
    if (e.id === 0) this.onPlayerClose(frac, gained);
    else if (!this.simMode && gained >= 24) this.onBotClose(e, frac); // 机器人事件演出分级（纯表现）
    return frac;
  }

  onPlayerClose(frac: number, gained: number) {
    const p = this.ents[0];
    this.maxLoop = Math.max(this.maxLoop, frac);
    if (this.firstCloseAt < 0) {
      this.firstCloseAt = this.time;
      this.track('first_close', { t: Math.round(this.time), frac: +frac.toFixed(4) });
      if (this.firstRun && this.guideStage === 0) { this.guideStage = 1; this.showGuide(this.t.guideDone, 2600); }
    }
    const tier = frac >= BIG_LOOP ? 2 : frac >= 0.008 ? 1 : 0;
    // 大圈三档演出：≥1.5% 大圈 / ≥3% 墨浪 / ≥6% 海啸，横幅文案+墨浪层数+震屏分级
    const loopTier = frac >= 0.06 ? 3 : frac >= BIG_LOOP ? 2 : frac >= 0.015 ? 1 : 0;
    this.burst(p.x, p.y, p.color, [18, 48, 150][tier] + (loopTier === 3 ? 90 : 0), tier);
    this.audio.close(Math.max(tier, loopTier));
    if (tier === 1 && loopTier === 0 && !this.simMode) this.waves.push({ x: p.x, y: p.y, r: 1.5, color: p.color, alpha: 0.45 });
    if (loopTier >= 1 && !this.simMode) {
      for (let i = 0; i < loopTier; i++)
        this.waves.push({ x: p.x, y: p.y, r: 2 - i * 0.65, color: i === loopTier - 1 && loopTier > 1 ? 0xffffff : p.color, alpha: 0.85 - i * 0.18 });
      const label = [this.t.bigLoop1, this.t.bigLoop2, this.t.bigLoop3][loopTier - 1];
      this.banner(`${label} +${pctStr(frac)} · ${this.t.rank(this.rankOf(0))}`);
      this.scene.cameras.main.shake(130 + loopTier * 90, 0.003 + loopTier * 0.0027);
    }
    if (frac >= BIG_LOOP)
      this.track('big_loop', { frac: +frac.toFixed(4), pct: +pctStr(this.pct(0)).slice(0, -1), rank: this.rankOf(0), loopTier });
    if (gained >= 8) this.floatText(p.x, p.y - 2, `+${pctStr(frac)}`, '#7dffb2');
    // 险逃：敌头逼近尾迹后安全回家，+金币浮字，25 秒冷却防刷
    if (!this.simMode && this.dangerArmedAt > 0 && this.time - this.dangerArmedAt <= 14 && this.time >= this.escapeCdUntil) {
      this.escapes++; this.runBonus += 20; this.escapeCdUntil = this.time + 25; this.dangerArmedAt = -999;
      this.floatText(p.x, p.y - 4.6, this.t.escape(20), '#ffd75d');
      this.burst(p.x, p.y, 0xffd75d, 36, 1);
      this.audio.escape();
      this.track('escape', { escapes: this.escapes, pct: +(this.pct(0) * 100).toFixed(1) });
    } else if (this.time - this.dangerArmedAt > 14) this.dangerArmedAt = -999;
    this.checkPctTick();
    this.checkMilestone();
    this.checkDominance();
    this.checkMission();
    if (!this.simMode && gained >= 8) {
      this.save.totalLoops++; if (frac >= BIG_LOOP) this.save.bigLoops++;
    }
    this.checkDraft();
  }
  // 占领里程碑 5/10/15/20% 分级演出（25% 走主宰、40% 走结算，不重复）
  checkMilestone() {
    if (this.simMode) return;
    const pct100 = this.pct(0) * 100;
    for (const v of [5, 10, 15, 20]) {
      if (pct100 >= v && this.milestoneHit < v) {
        this.milestoneHit = v;
        const p = this.ents[0];
        this.banner(this.t.milestone(v));
        this.burst(p.x, p.y, 0xffd75d, 70, 1);
        this.waves.push({ x: p.x, y: p.y, r: 2, color: 0xffd75d, alpha: 0.7 });
        this.audio.unlock();
      }
    }
  }
  // 占领%跨整点滴答，音高随整点上行
  checkPctTick() {
    if (this.simMode) return;
    const whole = Math.floor(this.pct(0) * 100);
    if (whole > this.lastWholePct) this.audio.tick(whole);
    this.lastWholePct = Math.max(this.lastWholePct, whole);
  }
  // 机器人闭合：中圈小爆点、大圈墨浪+浮字（不抢横幅，玩家事件优先）
  onBotClose(e: Ent, frac: number) {
    if (frac >= BIG_LOOP) {
      this.burst(e.x, e.y, e.color, 80, 1);
      this.waves.push({ x: e.x, y: e.y, r: 2, color: e.color, alpha: 0.55 });
      this.floatText(e.x, e.y - 2, this.t.botBig(e.name, pctStr(frac)), '#ffb3cd');
    } else if (frac >= 0.008) {
      this.burst(e.x, e.y, e.color, 22, 0);
    }
  }
  checkDominance() {
    if (!this.dominanceOn && this.pct(0) >= this.mods().dominanceAt) {
      this.dominanceOn = true;
      this.banner(this.t.dominance);
      this.audio.unlock();
      this.burst(this.ents[0].x, this.ents[0].y, 0xffd75d, 160, 2);
    }
  }
  checkMission() {
    if (this.missionDone || this.state !== 'playing') return;
    const done = this.mission === 'occupy' ? this.pct(0) >= 0.15
      : this.mission === 'kill' ? this.kills >= 3 : this.time >= 180;
    if (done) {
      this.missionDone = true;
      if (!this.simMode) this.save.missionsDone++;
      this.track('mission_complete', { mission: this.mission, t: Math.round(this.time) });
      this.settle(this.mission === 'survive' ? 'mission' : 'mission');
    }
  }

  // ----- 击杀 / 死亡 -----
  killEnt(victim: Ent, killer: Ent | null, selfCut = false) {
    if (!victim.alive) return;
    victim.alive = false;
    for (const c of victim.trail) this.trailOwner[c] = -1;
    victim.trail = [];
    this.burst(victim.x, victim.y, victim.color, 110, 2);
    if (victim.id === 0) {
      // 护尾构筑：挡一次被切（自切不挡），回老家保领地
      if (!selfCut && (this.buffs.shield || 0) > 0 && !this.shieldUsed && this.state === 'playing') {
        this.shieldUsed = true; victim.alive = true; victim.trail = [];
        if (this.archOn('guard')) this.shieldRechargeAt = this.time + 30; // 守域不灭：护尾 30 秒后重新充能
        victim.invulnUntil = this.time + 3;
        const hx = clamp(Math.round(victim.homeX), 4, N - 5), hy = clamp(Math.round(victim.homeY), 4, N - 5);
        this.grantSpawn(victim, this.isPlayable(hx, hy) ? hx : 90, this.isPlayable(hx, hy) ? hy : 90);
        victim.angle = -Math.PI / 2; victim.desired = victim.angle;
        if (!this.simMode) { this.banner(this.t.shieldSaved); this.audio.unlock(); }
        this.burst(victim.x, victim.y, 0x7dd3fc, 90, 1);
        return;
      }
      this.deathCause = selfCut ? 'self' : 'cut';
      this.lastKillerName = killer && killer.id > 0 ? killer.name : '';
      // 宿敌：杀死玩家的机器人记名落存档，下局标复仇目标
      if (!selfCut && killer && killer.id > 0 && !this.simMode) {
        this.save.rival = killer.name; this.persist();
      }
      this.audio.death();
      this.scene.cameras.main.shake(300, 0.01);
      this.track('death', { pct: +(this.pct(0) * 100).toFixed(1), t: Math.round(this.time), cause: this.deathCause, killer: killer?.name });
      this.state = 'dead';
      window.setTimeout(() => { if (this.state === 'dead') this.showDeath(); }, 850);
      return; // 领地保留，等复活/结算决定
    }
    // 被切者领地划给击杀者（近击杀者的一份）：玩家击杀 75%，机器人互切 50%，其余清空
    const cells: number[] = [];
    for (let c = 0; c < N * N; c++) if (this.owner[c] === victim.id) cells.push(c);
    if (killer) {
      const kx = killer.x, ky = killer.y;
      cells.sort((a, b) => ((a % N - kx) ** 2 + (((a / N) | 0) - ky) ** 2) - ((b % N - kx) ** 2 + (((b / N) | 0) - ky) ** 2));
    }
    const share = Math.floor(cells.length * (killer && killer.id === 0 ? this.mods().cut : 0.5));
    cells.forEach((c, i) => this.setOwner(c, killer && i < share ? killer.id : -1));
    // 断尾猎手流派：切尾溅射——被切者头周围一圈墨溅占领（不踩尾迹、不误杀）
    if (killer && killer.id === 0 && this.archOn('hunter')) {
      const vx = Math.round(victim.x), vy = Math.round(victim.y);
      for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
        if (dx * dx + dy * dy > 26) continue; // 大溅射半径 5 格（原 3），切尾质变肉眼可见
        const nx = vx + dx, ny = vy + dy;
        if (!this.isPlayable(nx, ny)) continue;
        const c = idx(nx, ny);
        if (this.owner[c] !== 0 && this.trailOwner[c] < 0) this.setOwner(c, 0);
      }
      if (!this.simMode) this.waves.push({ x: victim.x, y: victim.y, r: 1, color: killer.color, alpha: 0.9 });
    }
    victim.respawnAt = this.time + 6;
    if (killer && killer.id === 0) {
      this.kills++;
      // 连杀连锁：30 秒内连切计数，×2 起横幅+金币加成+音阶上行
      this.chain = this.time - this.lastKillAt <= (this.archOn('hunter') ? 45 : 30) ? this.chain + 1 : 1;
      this.lastKillAt = this.time;
      const chainBonus = this.chain >= 2 ? Math.min(120, 30 * (this.chain - 1)) : 0;
      this.runBonus += chainBonus;
      const revenge = !!this.rivalAtStart && victim.name === this.rivalAtStart;
      if (revenge) {
        this.runBonus += 100; this.rivalAtStart = '';
        if (!this.simMode && this.save.rival === victim.name) { this.save.rival = ''; this.persist(); }
      }
      this.slowmoUntil = performance.now() + 300; // 慢动作 0.3s
      this.banner(revenge ? this.t.revenge(victim.name, 100) + (this.chain >= 2 ? ` · 🔥×${this.chain}` : '')
        : this.chain >= 2 ? this.t.chain(this.chain, chainBonus)
        : `${this.t.killBanner} ${victim.name}`);
      if (this.chain >= 2) this.audio.chain(this.chain); else this.audio.kill();
      if (revenge) this.audio.unlock();
      this.scene.cameras.main.shake(200, 0.007);
      if (!this.simMode) {
        this.waves.push({ x: victim.x, y: victim.y, r: 1.5, color: victim.color, alpha: 0.8 });
        this.burst(killer.x, killer.y, killer.color, 50, 1);
        this.floatText(victim.x, victim.y - 2.5, `✂️ ×${this.kills}`, '#f0abfc');
        if (chainBonus) this.floatText(victim.x, victim.y - 5, `+🪙${chainBonus}`, '#ffd75d');
      }
      this.track('kill', { victim: victim.name, kills: this.kills, pct: +(this.pct(0) * 100).toFixed(1), chain: this.chain, revenge });
      this.checkPctTick();
      this.checkMilestone();
      this.checkDominance(); this.checkMission(); this.checkDraft();
    } else if (killer && !this.simMode) {
      // 机器人互切：小墨浪提示局势变化，不抢横幅
      this.waves.push({ x: victim.x, y: victim.y, r: 1.5, color: victim.color, alpha: 0.45 });
      this.floatText(victim.x, victim.y - 2, `✂️ ${killer.name}`, '#9db8d6');
    }
  }
  revivePlayer() {
    const p = this.ents[0];
    const cells: number[] = [];
    for (let c = 0; c < N * N; c++) if (this.owner[c] === 0) cells.push(c);
    cells.sort((a, b) => ((a % N - p.homeX) ** 2 + (((a / N) | 0) - p.homeY) ** 2) - ((b % N - p.homeX) ** 2 + (((b / N) | 0) - p.homeY) ** 2));
    const half = Math.floor(cells.length * this.mods().revive);
    cells.forEach((c, i) => { if (i >= half) this.setOwner(c, -1); });
    p.alive = true; p.trail = []; p.invulnUntil = this.time + 2;
    const hx = clamp(Math.round(p.homeX), 4, N - 5), hy = clamp(Math.round(p.homeY), 4, N - 5);
    this.grantSpawn(p, this.isPlayable(hx, hy) ? hx : 90, this.isPlayable(hx, hy) ? hy : 90);
    p.angle = -Math.PI / 2; p.desired = p.angle;
    this.reviveUsed = true; if (!this.simMode) { this.save.revives++; this.persist(); }
    this.state = 'playing';
    this.burst(p.x, p.y, p.color, 90, 1);
    this.audio.unlock();
  }

  // ----- 机器人 AI：3 贪心 / 2 猎手 / 2 保守 -----
  botThink(e: Ent) {
    const player = this.ents[0];
    const noHuntPlayer = this.firstRun && this.time < 60;
    // 中局行为切换（只对机器人）：落后更激进（圈更大/猎更远/更不怕），领先更保守（圈更小/早回家）
    if (e.id !== 0) {
      const myPct = this.pct(e.id), pPct = this.pct(0), rank = this.rankOf(e.id);
      e.mood = this.time < 60 ? 0
        : (rank >= 6 || myPct < pPct * 0.45) ? 1
        : (rank === 1 && myPct > pPct + 0.03) ? -1 : 0;
      e.effLoop = e.pLoop * (e.mood > 0 ? 1.28 : e.mood < 0 ? 0.78 : 1);
      e.effHunt = e.pHunt * (e.mood > 0 ? 1.35 : e.mood < 0 ? 0.7 : 1);
      e.effSafe = e.pSafe * (e.mood > 0 ? 0.75 : e.mood < 0 ? 1.3 : 1);
    }
    // 威胁：敌头靠近我的尾迹 → 回家
    if (e.trail.length > 6) {
      for (const o of this.ents) {
        if (o.id === e.id || !o.alive) continue;
        if (o.id === 0 && noHuntPlayer) continue;
        const d = Math.hypot(o.x - e.x, o.y - e.y);
        if (d < 17 * e.effSafe && e.phase !== 'home') { e.phase = 'home'; e.wp = []; }
        if (d < 26 * e.effSafe && e.trail.length > 10 && e.phase !== 'home') {
          const mid = e.trail[Math.floor(e.trail.length / 2)];
          const toTrail = Math.atan2(((mid / N) | 0) - o.y, (mid % N) - o.x);
          if (Math.abs(angDiff(o.angle, toTrail)) < 0.7) { e.phase = 'home'; e.wp = []; }
        }
        // 代打玩家：敌头逼近尾迹任意段就收圈（真人看得见）
        if (e.id === 0 && this.simMode && e.phase !== 'home') {
          for (let i = 0; i < e.trail.length; i += 4) {
            const c = e.trail[i];
            if (Math.hypot((c % N) - o.x, ((c / N) | 0) - o.y) < 13) { e.phase = 'home'; e.wp = []; break; }
          }
        }
      }
    }
    if (e.phase === 'script') return;
    if (e.trail.length === 0 && this.time < e.restUntil) { e.tx = e.homeX; e.ty = e.homeY; e.phase = 'out'; return; }
    if (e.phase === 'home') {
      e.tx = e.homeX; e.ty = e.homeY;
      if (e.trail.length === 0) e.phase = 'out';
      return;
    }
    // 猎手 / 主宰围攻：追最近敌尾迹
    const aggressive = e.kind === 'hunter' || (this.dominanceOn && this.time > 60) || (e.id === 0 && this.simExpert);
    if (aggressive && e.trail.length < (e.id === 0 && this.simExpert ? 16 : Math.round(26 * e.effHunt))) {
      let bestC = -1, bestD = e.id === 0 && this.simExpert ? 24
        : this.dominanceOn ? 36 * Math.min(e.effHunt, 1.15) : 15 * e.effHunt;
      for (const o of this.ents) {
        if (o.id === e.id || !o.alive || o.trail.length < (e.id === 0 ? 4 : 8)) continue;
        if (o.id === 0 && noHuntPlayer) continue;
        if (this.dominanceOn && e.id !== 0 && o.id !== 0 && this.rng() < 0.7) continue;
        for (let i = 0; i < o.trail.length; i += 3) {
          const c = o.trail[i], d = Math.hypot((c % N) - e.x, ((c / N) | 0) - e.y);
          if (d < bestD) { bestD = d; bestC = c; }
        }
      }
      if (bestC >= 0) { e.phase = 'hunt'; e.tx = (bestC % N) + 0.5; e.ty = ((bestC / N) | 0) + 0.5; return; }
      if (e.phase === 'hunt') e.phase = e.trail.length ? 'home' : 'out';
    }
    if (e.phase === 'hunt') { e.phase = e.trail.length ? 'home' : 'out'; }
    if (e.trail.length === 0 && e.phase !== 'loop') {
      // 出门圈地：选方向+距离，按类型贪心程度
      const dist = (e.id === 0 && this.simExpert ? 18 + this.rng() * 14
        : e.id === 0 && this.simSerious ? 13 + this.rng() * 8
        : e.kind === 'greedy' ? 10 + this.rng() * 8 : e.kind === 'safe' ? 6 + this.rng() * 5 : 8 + this.rng() * 6)
        * (e.id === 0 ? 1 : e.kind === 'safe' ? e.effSafe : e.effLoop);
      let ang = this.rng() * Math.PI * 2;
      // 朝地图中心偏置，避免贴边
      const toC = Math.atan2(90 - e.y, 90 - e.x);
      if (Math.hypot(e.x - 90, e.y - 90) > 52) ang = toC + (this.rng() - 0.5) * 1.6;
      const turn = this.rng() < 0.5 ? 1 : -1;
      const ex = clamp(e.x + Math.cos(ang) * dist, 10, N - 10), ey = clamp(e.y + Math.sin(ang) * dist, 10, N - 10);
      const px = -Math.sin(ang) * turn, py = Math.cos(ang) * turn;
      e.wp = [
        { x: ex, y: ey },
        { x: clamp(ex + px * dist * 0.85, 10, N - 10), y: clamp(ey + py * dist * 0.85, 10, N - 10) },
        { x: clamp(e.x + px * dist * 0.85, 10, N - 10), y: clamp(e.y + py * dist * 0.85, 10, N - 10) },
      ];
      e.phase = 'loop';
    }
    if (e.phase === 'loop') {
      const cap = (e.id === 0 && this.simExpert ? 130 : e.id === 0 && this.simSerious ? 80 : e.kind === 'greedy' ? 55 : e.kind === 'safe' ? 32 : 45) * (e.id === 0 ? 1 : e.kind === 'safe' ? e.effSafe : e.effLoop);
      if (e.trail.length > cap) { e.phase = 'home'; e.wp = []; return; }
      while (e.wp.length && Math.hypot(e.wp[0].x - e.x, e.wp[0].y - e.y) < 3.2) e.wp.shift();
      if (!e.wp.length) { e.phase = 'home'; return; }
      e.tx = e.wp[0].x; e.ty = e.wp[0].y;
    }
  }

  stepEnt(e: Ent, dt: number) {
    if (!e.alive) return;
    // 转向平滑插值
    const turnRate = e.id === 0 ? 5.2 * this.mods().turn : 3.6;
    e.angle += clamp(angDiff(e.desired, e.angle), -turnRate * dt, turnRate * dt);
    let speed = e.speed;
    if (e.id === 0) {
      speed *= this.mods().speed;
      if (this.dominanceOn) speed *= 1.15;
      if (this.archOn('wind') && e.trail.length > 0) speed *= 1.20; // 疾风尾迹：尾迹加速带 +20%
    }
    if (e.scripted) speed = 3.2;
    const steps = Math.max(1, Math.ceil(speed * dt / 0.4));
    const sdt = dt / steps;
    for (let s = 0; s < steps && e.alive; s++) {
      let nx = e.x + Math.cos(e.angle) * speed * sdt;
      let ny = e.y + Math.sin(e.angle) * speed * sdt;
      // void/边界：滑墙转向
      if (!this.isPlayable(Math.floor(nx), Math.floor(ny))) {
        const toC = Math.atan2(90 - e.y, 90 - e.x);
        e.angle += clamp(angDiff(toC, e.angle), -2.4 * sdt * 4, 2.4 * sdt * 4);
        if (e.id !== 0) e.desired = toC;
        nx = e.x + Math.cos(e.angle) * speed * sdt;
        ny = e.y + Math.sin(e.angle) * speed * sdt;
        if (!this.isPlayable(Math.floor(nx), Math.floor(ny))) { nx = e.x; ny = e.y; e.angle += 0.6; if (e.id !== 0) e.desired = e.angle; }
      }
      e.x = clamp(nx, 1, N - 1); e.y = clamp(ny, 1, N - 1);
      const cell = idx(Math.floor(e.x), Math.floor(e.y));
      if (cell === e.lastCell) continue;
      const prev = e.lastCell; e.lastCell = cell;
      this.enterCell(e, cell, prev);
    }
  }

  enterCell(e: Ent, cell: number, prev: number) {
    if (this.owner[cell] === -2) return;
    const tOwner = this.trailOwner[cell];
    // 切尾：踩到他人尾迹
    if (tOwner >= 0 && tOwner !== e.id) {
      const victim = this.ents[tOwner];
      const noHuntPlayer = this.firstRun && this.time < 60;
      if (victim.id === 0 && e.id !== 0 && noHuntPlayer) {
        // 首局 60 秒机器人不猎杀玩家：绕开（不判定）
      } else if (victim.alive && this.time >= victim.invulnUntil) {
        this.killEnt(victim, e);
        if (!e.alive) return;
      }
    }
    // 自切：踩到自己旧尾迹（非相邻格）
    if (tOwner === e.id && cell !== prev && this.time >= e.invulnUntil) {
      const posInTrail = e.trail.indexOf(cell);
      if (posInTrail >= 0 && posInTrail < e.trail.length - 3) { this.killEnt(e, null, true); return; }
    }
    if (this.owner[cell] === e.id) {
      if (e.trail.length > 0) this.closeLoop(e);
    } else if (tOwner !== e.id) {
      this.trailOwner[cell] = e.id;
      e.trail.push(cell);
    }
  }

  updateSim(dt: number) {
    if (this.state !== 'playing') return;
    this.time += dt;
    if (this.shieldUsed && this.shieldRechargeAt > 0 && this.time >= this.shieldRechargeAt) {
      this.shieldUsed = false; this.shieldRechargeAt = 0;
      if (!this.simMode) { this.toast('🛡️'); this.audio.unlock(); }
    }
    // 首局 28 秒：慢速机器人路过玩家领地边，引导切尾
    if (this.firstRun && !this.scriptSpawned && this.time >= 28) {
      this.scriptSpawned = true;
      const bot = this.ents[7]; const p = this.ents[0];
      const sx = clamp(Math.round(p.homeX) - 22, 10, N - 40);
      const sy = clamp(Math.round(p.homeY) - 13, 10, N - 10);
      bot.alive = true; bot.scripted = true; bot.phase = 'script';
      this.grantSpawn(bot, sx, sy);
      bot.angle = 0; bot.desired = 0; bot.tx = sx + 46; bot.ty = sy;
      if (this.guideStage < 2) { this.guideStage = 2; this.showGuide(this.t.guideCut, 6000); }
    }
    for (const e of this.ents) {
      if (!e.alive) {
        if (e.id !== 0 && this.time >= e.respawnAt && e.respawnAt > 0) {
          const s = this.findSpawn(90, 90, this.ents);
          e.alive = true; e.scripted = false; e.phase = 'out'; e.wp = [];
          this.grantSpawn(e, s.x, s.y);
          e.angle = this.rng() * Math.PI * 2; e.desired = e.angle;
        }
        continue;
      }
      if (e.id !== 0 || this.simMode) {
        e.think -= dt;
        if (e.think <= 0) { e.think = 0.22; this.botThink(e); }
        if (e.scripted) {
          e.desired = Math.atan2(e.ty - e.y, e.tx - e.x);
          if (Math.hypot(e.tx - e.x, e.ty - e.y) < 3) { e.scripted = false; e.phase = 'home'; }
        } else {
          e.desired = Math.atan2(e.ty - e.y, e.tx - e.x);
        }
        // 机器人避开他人尾迹（猎手猎杀中除外）：别白送、别误切玩家
        if (e.id !== 0 && e.phase !== 'hunt' && !e.scripted) {
          for (const ahead of [1.6, 2.8, 4.0]) {
            const ax = Math.floor(e.x + Math.cos(e.desired) * ahead), ay = Math.floor(e.y + Math.sin(e.desired) * ahead);
            if (!this.isPlayable(ax, ay)) continue;
            const to = this.trailOwner[idx(ax, ay)];
            if (to >= 0 && to !== e.id) { e.desired += 1.15; break; }
          }
        }
        // 模拟代打玩家避开尾迹（真人看得见尾迹，不会直撞自切；代打不避=分布失真）
        if (e.id === 0 && this.simMode && e.phase !== 'hunt') {
          for (const ahead of [1.6, 2.8, 4.0]) {
            const ax = Math.floor(e.x + Math.cos(e.desired) * ahead), ay = Math.floor(e.y + Math.sin(e.desired) * ahead);
            if (!this.isPlayable(ax, ay)) continue;
            const to = this.trailOwner[idx(ax, ay)];
            if (to >= 0 && !(to === 0 && e.trail.length <= 4)) { e.desired += 1.25; break; }
          }
        }
        // 首局机器人避开玩家尾迹（不主动猎杀的执行层）
        if (e.id !== 0 && this.firstRun && this.time < 60) {
          const aheadX = Math.floor(e.x + Math.cos(e.desired) * 3), aheadY = Math.floor(e.y + Math.sin(e.desired) * 3);
          if (this.isPlayable(aheadX, aheadY) && this.trailOwner[idx(aheadX, aheadY)] === 0) e.desired += 1.2;
        }
      }
      this.stepEnt(e, dt);
      if (this.state !== 'playing') return;
    }
    // 险逃布防：敌头逼近玩家尾迹（≤8 格、尾迹≥10）记一笔，安全回家时发奖
    if (!this.simMode && this.time - this.dangerCheckAt >= 0.25) {
      this.dangerCheckAt = this.time;
      const pl = this.ents[0];
      if (pl?.alive && pl.trail.length >= 10 && this.time >= this.escapeCdUntil) {
        let best = 999;
        for (const o of this.ents) {
          if (o.id === 0 || !o.alive) continue;
          for (let i = 0; i < pl.trail.length; i += 2) {
            const c = pl.trail[i];
            best = Math.min(best, Math.hypot((c % N) - o.x, ((c / N) | 0) - o.y));
          }
        }
        if (best <= 8) this.dangerArmedAt = this.time;
      }
    }
    if (this.pct(0) >= WIN_PCT) { this.settle('win'); return; }
    this.checkMission();
    if (this.state === 'playing' && this.time >= TIME_LIMIT) this.settle('time');
  }

  settle(reason: 'win' | 'mission' | 'time' | 'dead' | 'quit') {
    if (this.state === 'settled') return;
    // 防刷币：放弃本局、或不足 30 秒（胜/任务除外）不发币、不计最佳/每日最佳、不给双倍
    const forfeit = reason === 'quit' || (this.time < 30 && reason !== 'win' && reason !== 'mission');
    this.settleForfeit = forfeit;
    this.settlePrevBest = this.save.best; this.settlePrevCoins = this.save.coins;
    this.state = 'settled';
    const p = this.pct(0);
    let coins = Math.round(p * 1000) + this.kills * 50 + Math.round(this.maxLoop * 500);
    if (reason === 'dead') coins = Math.round(coins * 0.6); // 失败发币打折，防刷
    coins = Math.round(coins * this.mods().coins);
    if (this.missionDone) coins *= 2;
    if (reason === 'win') coins += 300;
    coins += this.runBonus; // 连杀/险逃/复仇奖励金币
    this.weeklyRewardGot = 0;
    if (!forfeit && this.mode === 'weekly' && (this.missionDone || reason === 'win')
        && this.save.weeklyDoneWeek !== this.weeklyKey()) {
      this.save.weeklyDoneWeek = this.weeklyKey();
      this.weeklyRewardGot = 300; coins += 300; // 周挑战完成发金币（每周一次）
      this.track('weekly_complete', { week: this.weeklyKey(), mission: this.mission });
    }
    if (forfeit) coins = 0;
    this.settledCoins = coins; this.doubled = false;
    const pct100 = p * 100;
    let isBest = false;
    if (!forfeit) {
      this.save.coins += coins;
      this.save.games++;
      this.save.totalKills += this.kills;
      isBest = pct100 > this.save.best;
      if (isBest) this.save.best = Math.round(pct100 * 10) / 10;
      if (this.mode === 'daily') {
        const today = new Date().toISOString().slice(0, 10);
        if (this.save.dailyDate !== today) { this.save.dailyDate = today; this.save.dailyBest = 0; }
        this.save.dailyBest = Math.max(this.save.dailyBest, Math.round(pct100 * 10) / 10);
        // 每日连打：昨天打过续上，断了重记，今天重复打不重复加
        const yday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        if (this.save.lastDailyDate === yday) this.save.dailyStreak++;
        else if (this.save.lastDailyDate !== today) this.save.dailyStreak = 1;
        this.save.lastDailyDate = today;
        this.save.maxStreak = Math.max(this.save.maxStreak, this.save.dailyStreak);
      }
      if (this.mode === 'weekly') {
        const key = this.weeklyKey();
        if (this.save.weeklyWeek !== key) { this.save.weeklyWeek = key; this.save.weeklyBest = 0; }
        this.save.weeklyBest = Math.max(this.save.weeklyBest, Math.round(pct100 * 10) / 10);
      }
      this.save.firstDone = true;
      this.save.maxKills = Math.max(this.save.maxKills, this.kills);
    }
    this.settleAch = forfeit ? [] : this.checkAchievements();
    this.persist();
    this.track('run_end', { reason, pct: +pct100.toFixed(1), kills: this.kills, t: Math.round(this.time),
      maxLoop: +(this.maxLoop * 100).toFixed(1), mission: this.mission, missionDone: this.missionDone, mode: this.mode, coins, forfeit });
    if (!this.simMode) { this.syncHud(); this.showSettle(reason, isBest); }
  }
  syncHud() { this.hudAt = 0; this.boardAt = 0; this.minimapAt = 0; this.updateHud(performance.now()); }

  // ----- 特效（分级：小圈克制、大圈/切尾炸）-----
  burst(x: number, y: number, color: number, count: number, tier: number) {
    if (this.simMode) return;
    for (let i = 0; i < count && this.particles.length < 420; i++) {
      const a = Math.random() * Math.PI * 2, sp = (2 + Math.random() * (5 + tier * 5));
      // 分级：小圈圆点 / 中圈混菱形碎片 / 大圈碎片+金白火花
      const shape = tier >= 1 && Math.random() < 0.35 + tier * 0.15 ? 1 : 0;
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: 0.5 + Math.random() * (0.5 + tier * 0.35),
        color: Math.random() < 0.25 ? 0xffffff : tier >= 2 && Math.random() < 0.2 ? 0xffd75d : color,
        size: 2.5 + Math.random() * (3 + tier * 2.5), shape });
    }
  }
  floatText(x: number, y: number, text: string, color: string) {
    if (this.simMode || !this.scene) return;
    const ft = this.scene.add.text(x * CELL, y * CELL, text, { fontSize: '30px', fontStyle: 'bold', color })
      .setOrigin(0.5).setDepth(30).setShadow(0, 0, '#000', 6, true, true);
    this.scene.tweens.add({ targets: ft, y: ft.y - 70, alpha: 0, duration: 1100, onComplete: () => ft.destroy() });
  }
  banner(text: string) {
    if (this.simMode) return;
    const b = $('banner'); b.textContent = text;
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  }
  toast(text: string) {
    const el = $('toast'); el.textContent = text; el.classList.add('on');
    window.setTimeout(() => el.classList.remove('on'), 2400);
  }
  guideTimer = 0;
  showGuide(text: string, ms: number) {
    const g = $('guide'); g.textContent = text; g.classList.add('on');
    window.clearTimeout(this.guideTimer);
    this.guideTimer = window.setTimeout(() => g.classList.remove('on'), ms);
  }

  // ----- 渲染 -----
  // 地面烘焙（只跑一次）：arena 墨浪底图采样进 720² 子像素表——空地=深靛渐变+墨浪低透明垫底
  // +星点/墨点，领地=主人色×墨迹明暗纹样（同色板同质感，与标题一致）；不叠全屏图层，零额外帧成本。
  buildGround(arena?: CanvasImageSource | null) {
    const cv = document.createElement('canvas'); cv.width = TEX; cv.height = TEX;
    const c2 = cv.getContext('2d')!;
    let src: Uint8ClampedArray | null = null;
    if (arena) {
      try { c2.drawImage(arena, 0, 0, TEX, TEX); src = c2.getImageData(0, 0, TEX, TEX).data; }
      catch { src = null; } // 采样失败走程序化墨浪，不许黑屏
    }
    const empty = new Uint8ClampedArray(TEX * TEX * 3);
    const voidG = new Uint8ClampedArray(TEX * TEX * 3);
    const pat: Uint8Array[] = [0, 1, 2, 3].map(() => new Uint8Array(TEX * TEX));
    const hash = (x: number, y: number) => { let h = (x * 73856093) ^ (y * 19349663); h = Math.imul(h ^ (h >> 13), 1274126177); return ((h ^ (h >> 16)) >>> 0) / 4294967296; };
    for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
      const i = y * TEX + x, p3 = i * 3;
      let ar: number, ag: number, ab: number;
      if (src) { const p4 = i * 4; ar = src[p4]; ag = src[p4 + 1]; ab = src[p4 + 2]; }
      else { // 程序化墨浪兜底：青/品红双波
        const w1 = 0.5 + 0.5 * Math.sin(x * 0.012 + Math.sin(y * 0.009) * 2.4);
        const w2 = 0.5 + 0.5 * Math.sin((x - y) * 0.008 + 1.7);
        ar = 30 + w2 * 90; ag = 50 + w1 * 110; ab = 110 + w1 * 90;
      }
      const lum = (ar * 0.3 + ag * 0.59 + ab * 0.11) / 255;
      const blotch = Math.sin(x * 0.021 + y * 0.013) * Math.cos(y * 0.017 - x * 0.009);
      const shade = clamp(0.84 + 0.34 * lum + blotch * 0.04, 0.76, 1.14); // 降对比：纹样退后，墨浪透出
      // 四种墨迹纹样（按主人 id%4）：斜纹/反斜纹/墨点阵/波纹，幅度 ±8% 看得见不抢色
      const pf = [ // 纹样幅度 ±8%→±3%：只留质感，不盖墨浪
        (((x + y) >> 3) & 1) ? 1.015 : 0.985,
        (((x - y) >> 3) & 1) ? 1.015 : 0.985,
        (x % 13 < 3 && y % 13 < 3) ? 0.97 : 1.008,
        Math.sin(x * 0.16 + Math.sin(y * 0.05) * 1.6) > 0.45 ? 1.02 : 0.99,
      ];
      for (let t = 0; t < 4; t++) pat[t][i] = Math.round(clamp(shade * pf[t], 0.5, 1.45) * 160);
      // 空地：深靛径向渐变（中心亮、边缘沉）+ arena 墨浪约三成透出 + 星点/墨点
      const d = Math.hypot(x - TEX / 2, y - TEX / 2) / (TEX / 2);
      const glow = Math.max(0, 1 - d) * 16;
      let r = 12 + glow + ar * 0.30, g = 20 + glow + ag * 0.32, b = 58 + glow * 1.6 + ab * 0.40;
      const h = hash(x, y);
      if (h > 0.9986) { r += 130; g += 165; b += 185; }        // 星点
      else if (h < 0.0012) { r *= 0.62; g *= 0.62; b *= 0.72; } // 墨点（稀疏，别成脏噪）
      empty[p3] = r; empty[p3 + 1] = g; empty[p3 + 2] = b;
      let vr = 6 + ar * 0.13, vg = 8 + ag * 0.14, vb = 30 + ab * 0.20;
      if (h > 0.9962) { vr += 90; vg += 110; vb += 140; }
      voidG[p3] = vr; voidG[p3 + 1] = vg; voidG[p3 + 2] = vb;
    }
    this.groundEmpty = empty; this.groundVoid = voidG; this.shadePat = pat;
  }
  refreshTerritoryTexture() {
    if (!this.groundEmpty) this.buildGround(null);
    const ctx = this.texCanvas.getContext('2d')!;
    if (!this.texImage) this.texImage = ctx.createImageData(TEX, TEX);
    const img = this.texImage, data = img.data;
    const empty = this.groundEmpty!, voidG = this.groundVoid!;
    const sat = this.ents.map(e => { // 提饱和 1.3×，与标题霓虹同色板
      const r = (e.color >> 16) & 255, g = (e.color >> 8) & 255, b = e.color & 255;
      const m = (r + g + b) / 3;
      return [m + (r - m) * 1.3, m + (g - m) * 1.3, m + (b - m) * 1.3];
    });
    const paint = (c: number) => {
      const o = this.owner[c], cx = c % N, cy = (c / N) | 0;
      const lo = cx > 0 ? this.owner[c - 1] : -2, ro = cx < N - 1 ? this.owner[c + 1] : -2;
      const uo = cy > 0 ? this.owner[c - N] : -2, do_ = cy < N - 1 ? this.owner[c + N] : -2;
      const base = o >= 0 ? sat[o] : null;
      const pat = o >= 0 ? this.shadePat[o & 3] : null;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const px = cx * SS + sx, py = cy * SS + sy, i = py * TEX + px, p = i * 4, p3 = i * 3;
        // 本子像素贴着哪条异主边界（高光描边/光边/void  rim 都靠它，1 子像素宽=清晰不糊）
        const edgeL = sx === 0 && lo !== o, edgeR = sx === SS - 1 && ro !== o;
        const edgeU = sy === 0 && uo !== o, edgeD = sy === SS - 1 && do_ !== o;
        if (o >= 0 && base && pat) {
          const f = pat[i] / 160;
          // 领地色混 30% 地面墨浪：纹样降透明，底图波纹透出来（主人色仍一眼可辨）
          let r = base[0] * f * 0.70 + empty[p3] * 0.30;
          let g = base[1] * f * 0.70 + empty[p3 + 1] * 0.30;
          let b = base[2] * f * 0.70 + empty[p3 + 2] * 0.30;
          if (edgeL || edgeR || edgeU || edgeD) {
            // 1px 柔边：贴边子像素向地面色化开（拐角化得更多，抹掉像素阶梯的直角），再叠一层薄高光
            const corner = (edgeL || edgeR) && (edgeU || edgeD);
            const soft = corner ? 0.52 : 0.26;
            r = r * (1 - soft) + empty[p3] * soft;
            g = g * (1 - soft) + empty[p3 + 1] * soft;
            b = b * (1 - soft) + empty[p3 + 2] * soft;
            const w = o === 0 ? 0.30 : 0.20;
            r += (255 - r) * w; g += (255 - g) * w; b += (255 - b) * w;
          } else if ((sx === 1 && lo !== o) || (sx === SS - 2 && ro !== o) ||
                     (sy === 1 && uo !== o) || (sy === SS - 2 && do_ !== o)) {
            r += (255 - r) * 0.10; g += (255 - g) * 0.10; b += (255 - b) * 0.10; // 内圈柔光
          }
          data[p] = r; data[p + 1] = g; data[p + 2] = b;
        } else if (o === -1) {
          let r = empty[p3], g = empty[p3 + 1], b = empty[p3 + 2];
          // 领地外两级柔边（贴边子像素 0.34 + 次子像素 0.14）：1px 级梯度抹掉像素阶梯，不糊整图
          const nb = edgeL && lo >= 0 ? lo : edgeR && ro >= 0 ? ro : edgeU && uo >= 0 ? uo : edgeD && do_ >= 0 ? do_ : -1;
          const nb2 = nb < 0 ? (sx === 1 && lo >= 0 ? lo : sx === SS - 2 && ro >= 0 ? ro
            : sy === 1 && uo >= 0 ? uo : sy === SS - 2 && do_ >= 0 ? do_ : -1) : -1;
          const glowId = nb >= 0 ? nb : nb2, w = nb >= 0 ? 0.34 : 0.14;
          if (glowId >= 0 && sat[glowId]) {
            const [hr, hg, hb] = sat[glowId];
            r = r * (1 - w) + hr * w; g = g * (1 - w) + hg * w; b = b * (1 - w) + hb * w;
          }
          data[p] = r; data[p + 1] = g; data[p + 2] = b;
        } else { // void：深空星点 + 贴可玩区一侧品红 rim 读地图形状
          let r = voidG[p3], g = voidG[p3 + 1], b = voidG[p3 + 2];
          if ((edgeL && lo !== -2) || (edgeR && ro !== -2) || (edgeU && uo !== -2) || (edgeD && do_ !== -2)) {
            r = r * 0.2 + 205 * 0.8; g = g * 0.2 + 92 * 0.8; b = b * 0.2 + 245 * 0.8;
          }
          data[p] = r; data[p + 1] = g; data[p + 2] = b;
        }
        data[p + 3] = 255;
      }
    };
    if (this.fullDirty || this.dirtyCells.size > 9000) {
      for (let c = 0; c < N * N; c++) paint(c);
      this.fullDirty = false;
      ctx.putImageData(img, 0, 0);
    } else if (this.dirtyCells.size) {
      let minX = N, minY = N, maxX = -1, maxY = -1;
      for (const c of this.dirtyCells) {
        paint(c);
        const cx = c % N, cy = (c / N) | 0;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      }
      // 脏区局部上传（原整图 putImageData+整图拷贝每脏帧都跑）
      ctx.putImageData(img, 0, 0, minX * SS, minY * SS, (maxX - minX + 1) * SS, (maxY - minY + 1) * SS);
    }
    this.dirtyCells.clear();
    if (this.onTexRefresh) this.onTexRefresh();
    this.dirtyTex = false;
  }
  drawWorld(dt: number) {
    const g = this.gfx; g.clear();
    // 尾迹发光
    for (const e of this.ents) {
      if (!e.alive || e.trail.length === 0) continue;
      // 尾迹折线共线合并：只留拐点，描边段数降六成、画面不变
      const pts: { x: number; y: number }[] = [];
      let pdx = 99, pdy = 99;
      for (let i = 0; i < e.trail.length; i++) {
        const c = e.trail[i], cx = c % N, cy = (c / N) | 0;
        if (i > 0) {
          const pc = e.trail[i - 1], dx = cx - (pc % N), dy = cy - ((pc / N) | 0);
          if (dx === pdx && dy === pdy && i < e.trail.length - 1) continue;
          pdx = dx; pdy = dy;
        }
        pts.push({ x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL });
      }
      pts.push({ x: e.x * CELL, y: e.y * CELL });
      // 粗霓虹带：光晕+彩带+白芯（第三打磨轮减一遍描边：Graphics 每遍全长粗描边是帧率主犯之一）
      const glowW = e.id === 0 && this.dominanceOn ? 36 : 27;
      const passes = e.id === 0 ? [[glowW, 0.18, e.color], [14, 1, e.color]] as const
        : [[22, 0.35, e.color], [13, 1, e.color]] as const;
      for (const [w, a, col] of passes) {
        g.lineStyle(w, col, a); g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
        for (const pt of pts) g.lineTo(pt.x, pt.y);
        g.strokePath();
      }
      g.fillStyle(e.color, 1);
      for (const pt of pts) g.fillCircle(pt.x, pt.y, 6.5); // 只在拐点填圆
      g.lineStyle(4, 0xffffff, 0.9); g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
      for (const pt of pts) g.lineTo(pt.x, pt.y);
      g.strokePath();
    }
    // 墨浪
    this.waves = this.waves.filter(w => w.alpha > 0.02);
    for (const w of this.waves) {
      w.r += dt * 55; w.alpha *= Math.pow(0.25, dt);
      g.lineStyle(26, w.color, w.alpha * 0.5); g.strokeCircle(w.x * CELL, w.y * CELL, w.r * CELL);
      g.lineStyle(8, 0xffffff, w.alpha * 0.7); g.strokeCircle(w.x * CELL, w.y * CELL, w.r * CELL);
    }
    // 头
    for (const e of this.ents) {
      const nt = this.nameTexts[e.id];
      const hs = this.headSprites[e.id];
      if (!e.alive) { if (nt) nt.setVisible(false); if (hs) hs.setVisible(false); continue; }
      const x = e.x * CELL, y = e.y * CELL;
      const blink = this.time < e.invulnUntil && Math.floor(this.time * 8) % 2 === 0;
      // 主宰/连锁状态玩家光环强化：金色脉冲双环；宿敌红环标记
      const chainOn = e.id === 0 && this.chain >= 2 && this.time - this.lastKillAt <= 30;
      if (e.id === 0 && (this.dominanceOn || chainOn)) {
        const pulse = 1 + Math.sin(performance.now() / 170) * 0.13;
        g.lineStyle(5, 0xffd75d, 0.85); g.strokeCircle(x, y, 50 * pulse);
        g.lineStyle(3, chainOn ? 0xf0abfc : 0xffffff, 0.6); g.strokeCircle(x, y, 60 * pulse);
        g.fillStyle(0xffd75d, 0.12); g.fillCircle(x, y, 52 * pulse);
      }
      if (e.id > 0 && this.rivalAtStart && e.name === this.rivalAtStart) {
        const pulse = 1 + Math.sin(performance.now() / 200) * 0.12;
        g.lineStyle(5, 0xff2d55, 0.9); g.strokeCircle(x, y, 50 * pulse);
      }
      g.fillStyle(e.color, blink ? 0.3 : 0.4); g.fillCircle(x, y, 38);
      g.lineStyle(4, e.color, blink ? 0.4 : 1); g.strokeCircle(x, y, 37);
      if (e.id === 0) { g.lineStyle(2, 0xffffff, blink ? 0.3 : 0.8); g.strokeCircle(x, y, 41); }
      if (hs) {
        const want = e.id === 0 ? `skin-${this.save.skin}` : `skin-${BOT_TOTEM[e.id - 1]}`;
        if (hs.texture.key !== want && this.scene.textures.exists(want)) hs.setTexture(want);
        const bob = 1 + Math.sin(performance.now() / 240 + e.id * 1.7) * 0.05;
        hs.setVisible(true).setPosition(x, y - 2).setDisplaySize(68 * bob, 68 * bob)
          .setAlpha(blink ? 0.45 : 1).setRotation(Math.sin(performance.now() / 300 + e.id) * 0.06);
      }
      if (nt) { nt.setVisible(true); nt.setPosition(x, y - 54);
        // 机器人性格可见：名字牌带贪/猎/稳标签，中局激进/保守状态后缀+变色（橙=激进追赶，冰蓝=保守守成）
        const isRival = e.id > 0 && !!this.rivalAtStart && e.name === this.rivalAtStart;
        const moodTx = e.id > 0 && e.mood > 0 ? ' ' + this.t.moodTag.agg
          : e.id > 0 && e.mood < 0 ? ' ' + this.t.moodTag.calm : '';
        const nm = e.id === 0 ? this.t.you
          : `${isRival ? this.t.rivalTag + ' ' : ''}${this.t.botTag[e.kind as BotKind]} ${e.name}${moodTx}`;
        if (nt.text !== nm) nt.setText(nm);
        const hex = isRival ? '#ff5d8f' : e.mood > 0 ? '#ffb020' : e.mood < 0 ? '#7dd3fc'
          : '#' + e.color.toString(16).padStart(6, '0');
        if (nt.style.color !== hex) nt.setColor(hex); }
      // 移动粒子拖尾：出领地（拉尾迹）更密，主宰/加速金色火花
      const exposed = e.trail.length > 0;
      const rate = exposed ? 0.5 : 0.22;
      if (Math.random() < rate && this.particles.length < 380)
        this.particles.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 1.2, vy: (Math.random() - 0.5) * 1.2,
          life: 0, max: exposed ? 0.6 : 0.45,
          color: e.id === 0 && (this.dominanceOn || this.time < this.boostUntil) && Math.random() < 0.4 ? 0xffd75d : e.color,
          size: 2 + Math.random() * 2.5, shape: 0 });
    }
    // 环境浮尘：镜头附近缓慢漂移的墨点，画面不空（纯表现，上限克制）
    const nowMs = performance.now();
    if (nowMs - this.ambientAt > 280 && this.particles.length < 300 && this.ents[0]) {
      this.ambientAt = nowMs;
      const c = this.ents[0];
      this.particles.push({ x: c.x + (Math.random() - 0.5) * 44, y: c.y + (Math.random() - 0.5) * 36,
        vx: (Math.random() - 0.5) * 0.7, vy: -0.25 - Math.random() * 0.5,
        life: 0, max: 2.6 + Math.random() * 2, color: Math.random() < 0.3 ? 0xf0abfc : 0x22d3ee,
        size: 1.4 + Math.random() * 1.8, shape: 2 });
    }
    // 粒子
    this.particles = this.particles.filter(p => p.life < p.max);
    for (const p of this.particles) {
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.shape !== 2) { p.vx *= 0.94; p.vy *= 0.94; }
      const fade = 1 - p.life / p.max;
      g.fillStyle(p.color, p.shape === 2 ? fade * 0.4 : fade);
      const px = p.x * CELL, py = p.y * CELL, s = p.size * (1 - p.life / p.max * 0.5);
      if (p.shape === 1) { // 菱形碎片，旋转着飞
        const a = p.life * 9 + p.x;
        g.fillPoints([
          { x: px + Math.cos(a) * s * 1.5, y: py + Math.sin(a) * s * 1.5 },
          { x: px + Math.cos(a + 1.57) * s * 0.7, y: py + Math.sin(a + 1.57) * s * 0.7 },
          { x: px - Math.cos(a) * s * 1.5, y: py - Math.sin(a) * s * 1.5 },
          { x: px - Math.cos(a + 1.57) * s * 0.7, y: py - Math.sin(a + 1.57) * s * 0.7 },
        ], true);
      } else g.fillRect(px - s, py - s, s * 2, s * 2); // 方点比圆便宜，火花感不变
    }
    // 首局箭头引导
    const p = this.ents[0];
    let showArrow = false;
    if (this.state === 'playing' && this.firstRun && p?.alive) {
      let tx = 0, ty = 0;
      if (this.guideStage === 0 && this.firstCloseAt < 0) { tx = p.homeX + 9; ty = p.homeY - 9; showArrow = true; }
      else if (this.guideStage === 2 && this.ents[7]?.alive && this.ents[7].trail.length > 3) {
        const c = this.ents[7].trail[Math.floor(this.ents[7].trail.length / 2)];
        tx = (c % N) + 0.5; ty = ((c / N) | 0) + 0.5; showArrow = true;
      }
      if (showArrow) {
        const a = Math.atan2(ty - p.y, tx - p.x);
        const ax = (p.x + Math.cos(a) * 3.4) * CELL, ay = (p.y + Math.sin(a) * 3.4) * CELL;
        this.arrow.setVisible(true); this.arrow.setPosition(ax, ay); this.arrow.setRotation(a + Math.PI / 2);
        this.arrow.setScale(1 + Math.sin(performance.now() / 160) * 0.18);
      }
    }
    if (!showArrow) this.arrow.setVisible(false);
  }

  updateHud(now: number) {
    if (now - this.hudAt < 250) return;
    this.hudAt = now;
    const p = this.pct(0);
    const setTx = (id: string, tx: string) => {
      if (this.hudCache.get(id) !== tx) { this.hudCache.set(id, tx); $(id).textContent = tx; }
    };
    setTx('pct', pctStr(p));
    // 左上只留大%+排名（最佳/任务当前值不再重复报数）；样式写入全部走缓存，DOM 重绘是帧率主犯
    const pctCol = this.dominanceOn ? '#ffd75d' : '';
    if (this.hudCache.get('pctCol') !== pctCol) { this.hudCache.set('pctCol', pctCol); ($('pct') as HTMLElement).style.color = pctCol; }
    setTx('rank', this.t.rank(this.rankOf(0)));
    setTx('timer', fmtTime(Math.max(0, TIME_LIMIT - this.time)));
    setTx('kills', this.t.kills(this.kills));
    setTx('mission', (this.mission === 'occupy' ? this.t.missionHud.occupy(pctStr(p))
      : this.mission === 'kill' ? this.t.missionHud.kill(this.kills)
      : this.t.missionHud.survive(fmtTime(Math.min(180, this.time))))
      + (this.time < this.boostUntil ? ` · ${this.t.boostKinds[this.boostKind]} ${Math.ceil(this.boostUntil - this.time)}s` : '')
      + ((this.buffs.shield || 0) > 0 && !this.shieldUsed ? ' · 🛡️' : ''));
    setTx('coins-hud', `🪙 ${this.save.coins}`);
    // HUD 合并一条进度（原任务/称号/幽灵三条重复）：任务文案为主，同一轨道上
    // 金刻度=任务线、绿刻度=下一称号、紫刻度=最佳幽灵线，填充=本局占领%
    {
      const ti = this.titleIdx();
      const titleNeed = ti < 7 ? TITLE_BEST[ti + 1] : 0;
      const scale = Math.max(15, titleNeed, this.save.best, p * 100);
      const fillW = `${Math.round(clamp(p * 100 / scale * 100, 0, 100))}%`;
      if (this.hudCache.get('fillW') !== fillW) { this.hudCache.set('fillW', fillW); ($('hud-fill') as HTMLElement).style.width = fillW; }
      const tick = (id: string, v: number, show: boolean) => {
        const key = show ? `${Math.round(clamp(v / scale * 100, 0, 100))}%` : 'hide';
        if (this.hudCache.get(id) === key) return;
        this.hudCache.set(id, key);
        const el = $(id) as HTMLElement;
        el.style.display = show ? 'block' : 'none';
        if (show) el.style.left = key;
      };
      tick('tick-mission', 15, this.mission === 'occupy');
      tick('tick-title', titleNeed, ti < 7);
      tick('tick-ghost', this.save.best, this.save.best > 0);
      const titleTx = ti >= 7 ? this.t.titleHudMax(this.t.titleNames[ti])
        : this.t.titleHud(this.t.titleNames[ti], this.t.titleNames[ti + 1],
            Math.max(p * 100, this.save.best).toFixed(1), titleNeed);
      const ghostTx = this.save.best <= 0 ? ''
        : p * 100 >= this.save.best ? this.t.ghostBeat((p * 100 - this.save.best).toFixed(1))
        : this.t.ghostDiff((this.save.best - p * 100).toFixed(1));
      const halfArch = this.archState().find(a => a.have === 1);
      const archTx = this.archActive.length
        ? this.t.archHud(this.archActive.map(id => this.t.archNames[ARCHETYPES.findIndex(a => a.id === id)]).join(' '))
        : halfArch ? this.t.archHud(`${this.t.archNames[halfArch.i]} 1/2`) : ''; // 预置半个流派常驻可见
      setTx('hud-sub', [titleTx, ghostTx, archTx].filter(Boolean).join(' · '));
    }
    // 危险预警：敌头逼近玩家尾迹时红晕渐强（纯表现，不改判定）
    {
      const pl = this.ents[0]; let danger = 0;
      if (pl?.alive && pl.trail.length > 4 && this.state === 'playing') {
        let best = 999;
        for (const o of this.ents) {
          if (o.id === 0 || !o.alive) continue;
          for (let i = 0; i < pl.trail.length; i += 3) {
            const c = pl.trail[i];
            best = Math.min(best, Math.hypot((c % N) - o.x, ((c / N) | 0) - o.y));
          }
        }
        danger = clamp((16 - best) / 16, 0, 1);
      }
      const dg = $('danger') as HTMLElement;
      const dOp = String(Math.round(danger * 0.85 * 20) / 20);
      if (this.hudCache.get('danger') !== dOp) {
        this.hudCache.set('danger', dOp);
        dg.style.opacity = dOp;
        dg.style.visibility = danger > 0 ? 'visible' : 'hidden'; // 无危险时整层退出合成
      }
      const pulse = danger > 0.35 ? '1' : '0';
      if (this.hudCache.get('dangerPulse') !== pulse) {
        this.hudCache.set('dangerPulse', pulse);
        dg.classList.toggle('pulse', danger > 0.35); // 危险时边缘红 vignette 脉冲
      }
    }
    // 排行榜/小地图降到 800ms 一刷（innerHTML 重建+图片层是 DOM 重绘大头）
    if (now - this.boardAt > 800) {
      this.boardAt = now;
      const sorted = [...this.ents].sort((a, b) => this.counts[b.id] - this.counts[a.id]).slice(0, 5);
      const boardHtml = sorted.map((e, i) =>
        `<div class="${i === 0 ? 'first' : ''}" style="${e.id === 0 ? 'color:#fff' : 'color:#9db8d6'}"><span>${i === 0 ? '👑 ' : ''}${e.id === 0 ? this.t.you : `${this.t.botTag[e.kind as BotKind]} ${e.name}`}</span>` +
        `<img src="${skinArt(e.id === 0 ? this.save.skin : BOT_TOTEM[e.id - 1])}" alt="" />` +
        `<span>${pctStr(this.pct(e.id))}</span></div>`).join('');
      if (boardHtml !== this.boardCache) { this.boardCache = boardHtml; $('board').innerHTML = boardHtml; }
    }
    if (now - this.minimapAt > 800) {
      this.minimapAt = now;
      const mm = $('minimap') as HTMLCanvasElement;
      const mctx = mm.getContext('2d')!;
      mctx.imageSmoothingEnabled = true;
      mctx.drawImage(this.texCanvas, 0, 0, mm.width, mm.height);
      for (const e of this.ents) if (e.alive) {
        mctx.fillStyle = '#fff';
        mctx.beginPath(); mctx.arc(e.x / N * mm.width, e.y / N * mm.height, e.id === 0 ? 3.4 : 2.2, 0, 7); mctx.fill();
      }
    }
    this.audio.intensity = clamp(p / DOMINANCE, 0, 1);
  }

  // ----- 面板 UI（图标+数字，文字克制）-----
  panel(html: string, kind: Game['panelKind'] = 'title') {
    this.panelKind = kind;
    $('panel-root').innerHTML = `<div class="panel on" id="panel"><div class="sheet">${html}</div></div>`;
    // 点遮罩关子面板（皮肤/地图/每日）回标题
    $('panel').addEventListener('click', (e) => {
      if (e.target === e.currentTarget && this.panelKind === 'sub') this.showTitle();
    });
  }
  closePanel() { $('panel-root').innerHTML = ''; }
  on(id: string, fn: () => void) { const el = document.getElementById(id); if (el) el.addEventListener('click', () => { this.audio.init(); this.audio.click(); fn(); }); }
  topBar() {
    return `<div class="topbar"><span class="coin-pill">🪙 ${this.save.coins}</span>
      <span><button class="mini-btn" id="btn-lang">${this.save.lang === 'zh' ? 'EN' : '中文'}</button>
      <button class="mini-btn" id="btn-sound2">${this.save.sound ? '🔊' : '🔇'}</button></span></div>`;
  }
  bindTopBar(refresh: () => void) {
    this.on('btn-lang', () => {
      this.save.lang = this.save.lang === 'zh' ? 'en' : 'zh';
      this.t = STR[this.save.lang] as Str;
      document.documentElement.lang = this.save.lang === 'zh' ? 'zh-CN' : 'en';
      this.persist(); this.track('lang_switch', { lang: this.save.lang });
      refresh();
    });
    this.on('btn-sound2', () => { this.toggleSound(); refresh(); });
  }
  toggleSound() {
    this.save.sound = !this.save.sound;
    this.audio.enabled = this.save.sound;
    this.persist();
    $('btn-sound').textContent = this.save.sound ? '🔊' : '🔇';
  }
  titleIdx() { let i = 0; TITLE_BEST.forEach((v, j) => { if (this.save.best >= v) i = j; }); return i; }
  // ----- 复玩钩子：解锁追赶（最近一个可达目标 + 进度条，标题/结算常驻可见）-----
  dailyState() {
    const today = new Date().toISOString().slice(0, 10);
    const yday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const playedToday = this.save.lastDailyDate === today;
    // 连打数：今天已打显示当前值；昨天打过显示待续值；断了归零
    const streak = playedToday || this.save.lastDailyDate === yday ? this.save.dailyStreak : 0;
    return { today, playedToday, streak, myBest: this.save.dailyDate === today ? this.save.dailyBest : 0 };
  }
  nextChase(): { text: string; frac: number; go: 'skins' | 'maps' | 'daily' | 'ach' | 'none' } {
    const t = this.t, s = this.save;
    const cands: { text: string; frac: number; go: 'skins' | 'maps' | 'daily' | 'ach' }[] = [];
    const skinIdx = SKIN_COST.map((c, i) => ({ c, i })).filter(o => !s.skinsOwned.includes(o.i)).sort((a, b) => a.c - b.c)[0];
    if (skinIdx) cands.push({ text: s.coins >= skinIdx.c ? t.affordSkin(t.skinNames[skinIdx.i]) : t.chaseSkin(t.skinNames[skinIdx.i], s.coins, skinIdx.c),
      frac: clamp(s.coins / skinIdx.c, 0, 1), go: 'skins' });
    const mapIdx = MAP_UNLOCK_BEST.findIndex(v => s.best < v);
    if (mapIdx > 0) cands.push({ text: t.chaseMap(t.mapNames[mapIdx], s.best, MAP_UNLOCK_BEST[mapIdx]),
      frac: clamp(s.best / MAP_UNLOCK_BEST[mapIdx], 0, 1), go: 'maps' });
    const ti = this.titleIdx();
    if (ti < 7) cands.push({ text: t.chaseTitle(t.titleNames[ti + 1], s.best, TITLE_BEST[ti + 1]),
      frac: clamp(s.best / TITLE_BEST[ti + 1], 0, 1), go: 'maps' });
    const d = this.dailyState();
    const target = [5, 10, 15, 25].find(v => d.myBest < v);
    if (target) cands.push({ text: t.chaseDaily(d.myBest, target), frac: clamp(d.myBest / target, 0, 1), go: 'daily' });
    const achIdx = ACH_TARGET.map((tgt, i) => ({ tgt, i, frac: clamp(achValue(i, s) / tgt, 0, 1) }))
      .filter(o => !s.achDone.includes(o.i)).sort((a, b) => b.frac - a.frac)[0];
    if (achIdx) cands.push({ text: t.chaseAch(t.achNames[achIdx.i], Math.floor(achValue(achIdx.i, s) * 10) / 10, achIdx.tgt),
      frac: achIdx.frac, go: 'ach' });
    if (!cands.length) return { text: t.chaseAll, frac: 1, go: 'none' };
    cands.sort((a, b) => b.frac - a.frac);
    return cands[0];
  }
  chaseHtml(id: string, clickable = true) {
    const c = this.nextChase();
    const inner = `<span>${this.t.unlockCount(this.unlockedCount(), 38)} · ${c.text}</span><span class="bar"><i style="width:${Math.round(c.frac * 100)}%"></i></span>`;
    return clickable ? `<button class="chase" id="${id}">${inner}</button>` : `<div class="chase" id="${id}">${inner}</div>`;
  }
  bindChase(id: string) {
    this.on(id, () => {
      const go = this.nextChase().go;
      if (go === 'skins') this.showSkins();
      else if (go === 'maps') this.showMaps();
      else if (go === 'daily') this.showDaily();
      else if (go === 'ach') this.showAch();
    });
  }

  showTitle() {
    this.state = 'title'; this.applyZoom?.();
    const retroAch = this.checkAchievements(); // 老存档回溯成就，一次性补发
    if (retroAch.length) window.setTimeout(() => this.toast(retroAch[0]), 400);
    $('hero-bg').classList.remove('off'); $('hero-shade').classList.remove('off');
    $('hud').classList.remove('on');
    const t = this.t;
    // 首屏文字预算：只许游戏名+一句副标题+主按钮+4 图标按钮（禁副文案）；
    // 任务/追赶/加速/称号最佳宿敌/周挑战/成就/金币语言音效全移进图鉴（showHelp）
    this.panel(`
      <img class="mascot-hero" src="${ART}mascot.webp" alt="" />
      <h1>${t.title}</h1>
      <div class="sub">${t.sub}</div>
      <button class="big-btn hero-start" id="btn-start">${t.start}</button>
      <div class="mission-row"><span class="mission-label">${t.missionPick}</span>
        ${([['occupy', 'occupy', t.missionOccupy], ['kill', 'kill', t.missionKill], ['survive', 'survive', t.missionSurvive]] as [Mission, string, string][])
          .map(([m, ic, tx]) => `<button class="mission-chip ${this.mission === m ? 'sel' : ''}" data-mission="${m}"><img src="${ART}icons/${ic}.webp" alt="" />${tx}</button>`).join('')}
      </div>
      <div class="title-icons">
        <button id="btn-daily"><span class="ic"><img src="${ART}icons/daily.webp" alt="" /></span>${t.daily}</button>
        <button id="btn-skins"><span class="ic"><img src="${ART}icons/palette.webp" alt="" /></span>${t.skins}</button>
        <button id="btn-maps"><span class="ic"><img src="${ART}icons/map.webp" alt="" /></span>${t.maps}</button>
        <button id="btn-help"><span class="ic">📖</span>${t.help}</button>
      </div>`);
    this.on('btn-start', () => this.beginRun('normal'));
    document.querySelectorAll('[data-mission]').forEach(el => el.addEventListener('click', () => {
      this.audio.init(); this.audio.click();
      this.mission = (el as HTMLElement).dataset.mission as Mission;
      this.showTitle();
    }));
    this.on('btn-daily', () => this.showDaily());
    this.on('btn-skins', () => this.showSkins());
    this.on('btn-maps', () => this.showMaps());
    this.on('btn-help', () => this.showHelp());
  }
  showHelp() {
    const t = this.t, ti = this.titleIdx();
    const ds = this.dailyState();
    const dailyBadge = `<span class="badge ${ds.playedToday ? 'done' : ''}">${ds.playedToday ? t.dailyDoneToday : t.dailyTodo}${ds.streak > 0 ? ' · ' + t.streak(ds.streak) : ''}</span>`;
    const ws = this.weeklyState();
    const weeklyBadge = `<span class="badge ${ws.done ? 'done' : ''}">${ws.done ? t.weeklyDone : t.weeklyTodo}</span>`;
    const missions: [Mission, string, string][] = [
      ['occupy', 'occupy', t.missionOccupy], ['kill', 'kill', t.missionKill], ['survive', 'survive', t.missionSurvive]];
    this.panel(`${this.topBar()}<h2>${t.helpTitle}</h2>
      <div class="sub" style="text-align:left;line-height:1.55">${t.helpBody}</div>
      <div class="sub">🏅 ${t.titleNames[ti]}${this.save.best > 0 ? ' · ' + t.ghostBest(this.save.best.toFixed(1)) : ''}${this.save.rival ? ' · ' + t.rivalTitle(this.save.rival) : ''}</div>
      <div class="cards missions">${missions.map(([m, ic, tx]) =>
        `<button class="card ${this.mission === m ? 'sel' : ''}" data-mission="${m}"><span class="ic"><img src="${ART}icons/${ic}.webp" alt="" /></span><span class="tx">${tx}</span><span class="rw">${t.reward2x}</span><span class="perk">${t.missionPerks[m]}</span></button>`).join('')}
      </div>
      ${this.chaseHtml('btn-chase')}
      <div class="sub skill-line">🎨 ${t.skinNames[this.save.skin]} · ${t.skinSkills[this.save.skin]}</div>
      ${this.save.firstDone ? `<div class="sub" style="margin:2px 0 0">${t.boostPick}</div>
      <div class="cards boost-cards">${(['speed', 'ink', 'cut'] as BoostKind[]).map(k =>
        `<button class="card ${this.save.boostKind === k ? 'sel' : ''}" data-boost="${k}"><span class="tx">${t.boostKinds[k]}</span></button>`).join('')}</div>
      <button class="ghost-btn slim" id="btn-boost">${this.boostReady ? t.boostOn + ' · ' + t.boostKinds[this.save.boostKind] : '📤 ' + t.boost}</button>` : ''}
      <div class="title-icons">
        <button id="btn-daily"><span class="ic"><img src="${ART}icons/daily.webp" alt="" /></span>${t.daily}${dailyBadge}</button>
        <button id="btn-weekly"><span class="ic">🏆</span>${t.weekly}${weeklyBadge}</button>
        <button id="btn-skins"><span class="ic"><img src="${ART}icons/palette.webp" alt="" /></span>${t.skins}</button>
        <button id="btn-maps"><span class="ic"><img src="${ART}icons/map.webp" alt="" /></span>${t.maps}</button>
        <button id="btn-ach"><span class="ic">🎖️</span>${t.achBtn}<span class="badge done">${this.save.achDone.length}/12</span></button>
      </div>
      <button class="ghost-btn" id="btn-back">← ${t.home}</button>`, 'sub');
    this.bindTopBar(() => this.showHelp());
    document.querySelectorAll('[data-mission]').forEach(el => el.addEventListener('click', () => {
      this.audio.init(); this.audio.click();
      this.mission = (el as HTMLElement).dataset.mission as Mission;
      this.showHelp();
    }));
    this.on('btn-boost', async () => {
      if (this.boostReady) return;
      if (await this.shareResult()) { this.boostReady = true; this.track('share_reward', { kind: 'boost', boostKind: this.save.boostKind }); this.showHelp(); }
    });
    document.querySelectorAll('[data-boost]').forEach(el => el.addEventListener('click', () => {
      this.audio.init(); this.audio.click();
      this.save.boostKind = (el as HTMLElement).dataset.boost as BoostKind;
      this.boostReady = false; this.persist(); this.showHelp();
    }));
    this.on('btn-ach', () => this.showAch());
    this.on('btn-daily', () => this.showDaily());
    this.on('btn-weekly', () => this.showWeekly());
    this.on('btn-skins', () => this.showSkins());
    this.on('btn-maps', () => this.showMaps());
    this.on('btn-back', () => this.showTitle());
    this.bindChase('btn-chase');
  }
  beginRun(mode: 'normal' | 'daily' | 'weekly') {
    this.state = 'playing'; this.applyZoom?.();
    $('hero-bg').classList.add('off'); $('hero-shade').classList.add('off');
    this.closePanel();
    $('hud').classList.add('on');
    this.startRun(mode);
    this.syncHud();
    if (this.firstRun) this.showGuide(this.t.guideOut, 9000);
    this.snapCamera();
  }
  showSkins() {
    const t = this.t;
    this.panel(`${this.topBar()}<h2><img src="${ART}icons/palette.webp" alt="" style="width:38px;height:38px;object-fit:contain;vertical-align:-9px" /> ${t.skins}</h2>
      <div class="grid">${SKIN_COLORS.map((c, i) => {
        const owned = this.save.skinsOwned.includes(i);
        void c;
        const bar = owned ? '' : `<span class="bar"><i style="width:${Math.round(clamp(this.save.coins / SKIN_COST[i], 0, 1) * 100)}%"></i></span>`;
        return `<button class="tile ${this.save.skin === i ? 'sel' : ''} ${owned ? '' : 'lock'}" data-skin="${i}">
          <img class="totem" src="${skinArt(i)}" alt="" />${t.skinNames[i]}<br><span class="skill">${t.skinSkills[i]}</span><br>
          <span class="cost">${this.save.skin === i ? '✔ ' + t.selected : owned ? t.owned : t.buy(SKIN_COST[i])}</span>${bar}</button>`;
      }).join('')}</div>
      <button class="ghost-btn" id="btn-back">← ${t.home}</button>`, 'sub');
    this.bindTopBar(() => this.showSkins());
    document.querySelectorAll('[data-skin]').forEach(el => el.addEventListener('click', () => {
      this.audio.init();
      const i = Number((el as HTMLElement).dataset.skin);
      if (this.save.skinsOwned.includes(i)) { this.save.skin = i; this.audio.click(); this.setupTitleWorld(); }
      else if (this.save.coins >= SKIN_COST[i]) {
        this.save.coins -= SKIN_COST[i]; this.save.skinsOwned.push(i); this.save.skin = i;
        this.audio.unlock(); this.toast(`${this.t.unlocked} 🎨 ${this.t.skinNames[i]}`);
        this.track('unlock', { kind: 'skin', id: i });
        const ach = this.checkAchievements();
        if (ach.length) window.setTimeout(() => this.toast(ach[0]), 600);
      } else { this.toast(this.t.notEnough); return; }
      this.persist(); this.syncHud(); this.showSkins();
    }));
    this.on('btn-back', () => this.showTitle());
  }
  showMaps() {
    const t = this.t, icons = ['⬛', '⭕', '🏝️', '💍', '🧩', '🏝️🏝️'];
    this.panel(`${this.topBar()}<h2><img src="${ART}icons/map.webp" alt="" style="width:38px;height:38px;object-fit:contain;vertical-align:-9px" /> ${t.maps}</h2>
      <div class="grid maps">${icons.map((ic, i) => {
        const unlocked = this.save.best >= MAP_UNLOCK_BEST[i];
        const bar = unlocked ? '' : `<span class="bar"><i style="width:${Math.round(clamp(this.save.best / MAP_UNLOCK_BEST[i], 0, 1) * 100)}%"></i></span>`;
        return `<button class="tile ${this.save.map === i ? 'sel' : ''} ${unlocked ? '' : 'lock'}" data-map="${i}">
          <div style="font-size:34px">${unlocked ? ic : '🔒'}</div>${t.mapNames[i]}<br>
          <span class="cost">${this.save.map === i ? '✔ ' + t.selected : unlocked ? '' : t.lockedBest(MAP_UNLOCK_BEST[i])}</span>${bar}</button>`;
      }).join('')}</div>
      <button class="ghost-btn" id="btn-back">← ${t.home}</button>`, 'sub');
    this.bindTopBar(() => this.showMaps());
    document.querySelectorAll('[data-map]').forEach(el => el.addEventListener('click', () => {
      this.audio.init();
      const i = Number((el as HTMLElement).dataset.map);
      if (this.save.best >= MAP_UNLOCK_BEST[i]) {
        this.save.map = i; this.persist(); this.audio.click();
        this.buildMap(i); this.setupTitleWorld();
        this.showMaps();
      } else this.toast(this.t.lockedBest(MAP_UNLOCK_BEST[i]));
    }));
    this.on('btn-back', () => this.showTitle());
  }
  showAch() {
    const t = this.t;
    this.panel(`${this.topBar()}<h2>${t.achTitle}</h2>
      <div class="sub">${t.achSub(this.save.achDone.length, 12)} · ${t.unlockCount(this.unlockedCount(), 38)}</div>
      ${ACH_TARGET.map((tgt, i) => {
        const done = this.save.achDone.includes(i), cur = achValue(i, this.save);
        return `<div class="lb-row ${done ? 'me' : ''}"><span>${done ? '✔' : '🔒'} ${t.achNames[i]}</span>
          <span>${done ? '🪙' + ACH_REWARD[i] : `${Math.floor(cur * 10) / 10}/${tgt} · 🪙${ACH_REWARD[i]}`}</span>
          <span class="bar wide"><i style="width:${Math.round(clamp(cur / tgt, 0, 1) * 100)}%"></i></span></div>`;
      }).join('')}
      <button class="ghost-btn" id="btn-back">← ${t.home}</button>`, 'sub');
    this.bindTopBar(() => this.showAch());
    this.on('btn-back', () => this.showTitle());
  }
  showDaily() {
    const t = this.t;
    const ds = this.dailyState(), myBest = ds.myBest;
    // 只显示自己今日最佳 + 明确标注的目标线，不拿机器人冒充真人成绩
    const targets = [5, 10, 15, 25];
    this.panel(`${this.topBar()}<h2>${t.dailyTitle}</h2>
      <div class="sub">${t.dailySub}${ds.streak > 0 ? ' · ' + t.streak(ds.streak) : ''} · ${ds.playedToday ? t.dailyDoneToday : t.dailyTodo}</div>
      <div class="lb-row me"><span>⭐ ${t.dailyBest}</span><span>${myBest > 0 ? myBest.toFixed(1) + '%' : '—'}</span></div>
      ${myBest > 0 ? '' : `<div class="sub">${t.dailyNone}</div>`}
      ${targets.map(v => `<div class="lb-row"><span>${t.dailyTarget(v)}</span><span>${myBest >= v ? t.dailyReached : `${myBest.toFixed(1)} / ${v}%`}</span><span class="bar wide"><i style="width:${Math.round(clamp(myBest / v, 0, 1) * 100)}%"></i></span></div>`).join('')}
      <button class="big-btn" id="btn-daily-start">${t.dailyStart}</button>
      <button class="ghost-btn" id="btn-back">← ${t.home}</button>`, 'sub');
    this.bindTopBar(() => this.showDaily());
    this.on('btn-daily-start', () => this.beginRun('daily'));
    this.on('btn-back', () => this.showTitle());
  }
  showWeekly() {
    const t = this.t, ws = this.weeklyState();
    const missionTx = ws.mission === 'occupy' ? t.missionOccupy : ws.mission === 'kill' ? t.missionKill : t.missionSurvive;
    this.panel(`${this.topBar()}<h2>${t.weeklyTitle}</h2>
      <div class="sub">${t.weeklySub(ws.key)}<br>${t.weeklyMission(missionTx, t.mapNames[ws.mapId])} · ${ws.done ? t.weeklyDone : t.weeklyTodo}</div>
      <div class="lb-row me"><span>⭐ ${t.weeklyBest}</span><span>${ws.best > 0 ? ws.best.toFixed(1) + '%' : '—'}</span></div>
      <button class="big-btn" id="btn-weekly-start">${t.weeklyStart}</button>
      <button class="ghost-btn" id="btn-back">← ${t.home}</button>`, 'sub');
    this.bindTopBar(() => this.showWeekly());
    this.on('btn-weekly-start', () => this.beginRun('weekly'));
    this.on('btn-back', () => this.showTitle());
  }
  showPause() {
    const t = this.t;
    this.panel(`<h2>${t.pause}</h2>
      <button class="big-btn" id="btn-resume">${t.resume}</button>
      <button class="ghost-btn" id="btn-sound3">${this.save.sound ? '🔊' : '🔇'}</button>
      <button class="ghost-btn" id="btn-quit">${t.quit}</button>`, 'pause');
    this.on('btn-resume', () => { this.closePanel(); this.state = 'playing'; });
    this.on('btn-sound3', () => { this.toggleSound(); this.showPause(); });
    this.on('btn-quit', () => this.settle('quit'));
  }
  showDeath() {
    const t = this.t;
    this.panel(`<img class="mascot-mini" src="${ART}mascot.webp" alt="" /><h2>${this.deathCause === 'self' ? t.selfDied : t.died}</h2>
      ${this.lastKillerName ? `<div class="sub rival-line">${t.rivalSet(this.lastKillerName)}</div>` : ''}
      <div class="stats">
        <div class="stat"><div class="v">${pctStr(this.pct(0))}</div><div class="k">${t.statPct}</div></div>
        <div class="stat"><div class="v">✂️${this.kills}</div><div class="k">${t.statKills}</div></div>
        <div class="stat"><div class="v">${fmtTime(this.time)}</div><div class="k">${t.statTime}</div></div>
      </div>
      ${this.chaseHtml('btn-chase3', false)}
      ${this.reviveUsed ? '' : `<button class="big-btn pink" id="btn-revive">${t.revive}</button>`}
      <button class="ghost-btn" id="btn-settle">${t.settle}</button>`, 'death');
    this.on('btn-revive', async () => {
      this.track('revive_click', { pct: +(this.pct(0) * 100).toFixed(1) });
      if (await this.shareResult()) {
        this.track('share_reward', { kind: 'revive' });
        this.closePanel(); this.revivePlayer();
      }
    });
    this.on('btn-settle', () => this.settle('dead'));
  }
  showSettle(reason: string, isBest: boolean) {
    const t = this.t;
    const title = reason === 'win' ? t.resultWin : reason === 'mission' ? t.resultMission
      : reason === 'time' ? t.resultTime : reason === 'quit' ? t.resultQuit : t.resultDead;
    const ti = this.titleIdx();
    // 本局新跨过的解锁线（地图/称号）+ 每日连打，结算页直接报喜
    const fresh: string[] = [];
    if (!this.settleForfeit) {
      MAP_UNLOCK_BEST.forEach((v, i) => { if (v > 0 && this.settlePrevBest < v && this.save.best >= v) fresh.push(t.newUnlockMap(t.mapNames[i])); });
      TITLE_BEST.forEach((v, i) => { if (v > 0 && this.settlePrevBest < v && this.save.best >= v) fresh.push(t.newUnlockTitle(t.titleNames[i])); });
      if (this.mode === 'daily' && this.save.dailyStreak > 0) fresh.push(t.streak(this.save.dailyStreak));
      if (this.weeklyRewardGot > 0) fresh.push(t.weeklyReward(this.weeklyRewardGot));
      if (this.runBonus > 0) fresh.push(t.bonusLine(this.runBonus));
      fresh.push(...this.settleAch);
    }
    // 幽灵线结算常显（放弃/短局也显示距最佳差多少）
    if (this.settlePrevBest > 0) {
      const diff = this.pct(0) * 100 - this.settlePrevBest;
      fresh.push(diff >= 0 ? t.ghostBeat(diff.toFixed(1)) : t.ghostDiff((-diff).toFixed(1)));
    }
    this.panel(`<img class="mascot-mini" src="${ART}mascot.webp" alt="" /><h2>${title}</h2>
      <div class="sub">🏅 ${t.titleNames[ti]}${isBest ? ' · ' + t.newBest : ''} · ${t.best} ${this.save.best.toFixed(1)}% · 🪙 ${this.save.coins}</div>
      ${fresh.length ? `<div class="sub fresh">${fresh.join(' · ')}</div>` : ''}
      ${this.settleForfeit ? `<div class="sub">${t.noReward}</div>` : ''}
      <div class="stats">
        <div class="stat"><div class="v" id="st-pct">${pctStr(this.pct(0))}</div><div class="k">${t.statPct}</div></div>
        <div class="stat"><div class="v">✂️${this.kills}</div><div class="k">${t.statKills}</div></div>
        <div class="stat"><div class="v">${fmtTime(this.time)}</div><div class="k">${t.statTime}</div></div>
        <div class="stat"><div class="v" id="st-coins" style="color:#ffd75d">🪙${this.settledCoins}</div><div class="k">${t.statCoins}</div></div>
      </div>
      ${this.chaseHtml('btn-chase2')}
      <button class="big-btn" id="btn-again">${t.again}</button>
      ${this.doubled || this.settleForfeit || this.settledCoins <= 0 ? '' : `<button class="ghost-btn" id="btn-double">${t.double}</button>`}
      <div class="row">
        <button class="ghost-btn" id="btn-settle-skins">🎨 ${t.skins}</button>
        <button class="ghost-btn" id="btn-settle-home">${t.home}</button>
      </div>`, 'settle');
    this.syncHud();
    this.audio.unlock();
    this.burst(this.ents[0].x, this.ents[0].y, 0xffd75d, 80, 1);
    this.on('btn-again', () => {
      this.track('restart', { games: this.save.games });
      // 插屏位：每 2 局结算后 1 次（无 SDK 改分享卡，可跳过）
      if (!this.settleForfeit && this.save.games > 0 && this.save.games % 2 === 0) this.showPromo(() => this.beginRun(this.mode));
      else this.beginRun(this.mode);
    });
    this.on('btn-double', async () => {
      if (this.doubled || this.settleForfeit || this.settledCoins <= 0) return;
      if (await this.shareResult()) {
        this.doubled = true;
        this.save.coins += this.settledCoins;
        this.settledCoins *= 2;
        this.persist();
        this.syncHud();
        this.track('share_reward', { kind: 'double' });
        this.toast(t.doubled);
        this.showSettle(reason, isBest);
      }
    });
    this.on('btn-settle-skins', () => this.showSkins());
    this.on('btn-settle-home', () => { this.setupTitleWorld(); this.showTitle(); });
    this.bindChase('btn-chase2');
  }
  showPromo(next: () => void) {
    const t = this.t;
    this.panel(`<h2>${t.promoTitle}</h2><div class="sub">${t.promoSub}</div>
      <div class="stats"><div class="stat"><div class="v">${pctStr(this.pct(0))}</div><div class="k">${t.statPct}</div></div>
      <div class="stat"><div class="v">✂️${this.kills}</div><div class="k">${t.statKills}</div></div></div>
      <button class="big-btn pink" id="btn-promo-share">📤 ${t.promoBtn}</button>
      <button class="ghost-btn" id="btn-promo-skip">${t.promoSkip}</button>`, 'promo');
    this.on('btn-promo-share', async () => { await this.shareResult(); this.track('share_reward', { kind: 'promo' }); next(); });
    this.on('btn-promo-skip', next);
  }
  async shareResult(): Promise<boolean> {
    const text = this.t.shareText(pctStr(this.pct(0)), this.kills);
    const url = location.href.split('?')[0];
    try {
      if (navigator.share) { await navigator.share({ title: 'Ink Frontier', text, url }); this.toast(this.t.shared); return true; }
      throw new Error('no share');
    } catch {
      try { await navigator.clipboard.writeText(`${text} ${url}`); this.toast(this.t.copied); return true; }
      catch { this.toast(this.t.copied); return true; }
    }
  }

  // ----- 标题背景世界 -----
  setupTitleWorld() {
    this.buildMap(this.save.map);
    this.ents = [];
    const player = this.newEnt(0, 'player', this.t.you, SKIN_COLORS[this.save.skin]);
    player.alive = true;
    const s = this.mapId === 3 || this.save.map === 3 ? { x: 90, y: 28 } : { x: 90, y: 90 };
    this.grantSpawn(player, s.x, s.y);
    this.ents.push(player);
    const kinds: BotKind[] = ['greedy', 'greedy', 'greedy', 'hunter', 'hunter', 'safe', 'safe'];
    kinds.forEach((kind, i) => {
      const bot = this.newEnt(i + 1, kind, BOT_NAMES[i], BOT_COLORS[i]);
      bot.alive = true;
      bot.pLoop = 0.7 + Math.random() * 0.6; bot.pHunt = 0.7 + Math.random() * 0.6; bot.pSafe = 0.7 + Math.random() * 0.6;
      bot.effLoop = bot.pLoop; bot.effHunt = bot.pHunt; bot.effSafe = bot.pSafe;
      const bs = this.findSpawn(90 + Math.cos(i / 7 * Math.PI * 2) * 30, 90 + Math.sin(i / 7 * Math.PI * 2) * 30, this.ents);
      this.grantSpawn(bot, bs.x, bs.y);
      this.ents.push(bot);
    });
    this.time = 0; this.kills = 0;
    this.snapCamera();
  }
  snapCamera() {
    if (!this.scene || !this.ents[0]) return;
    const cam = this.scene.cameras.main;
    cam.centerOn(this.ents[0].x * CELL, (this.ents[0].y - (this.state === 'title' ? 16 : 0)) * CELL);
  }

  // ----- 输入：摇杆落点锁定 + 键盘 -----
  bindInput() {
    const joy = $('joy'), knob = $('joy-knob');
    window.addEventListener('pointerdown', (e) => {
      this.audio.init();
      if (this.state !== 'playing' || this.joyId >= 0) return;
      if ((e.target as HTMLElement).closest('button, .panel')) return;
      this.joyId = e.pointerId; this.joyOX = e.clientX; this.joyOY = e.clientY;
      joy.style.display = 'block'; joy.style.left = `${e.clientX}px`; joy.style.top = `${e.clientY}px`;
      knob.style.transform = 'translate(-50%,-50%)';
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyId) return;
      const dx = e.clientX - this.joyOX, dy = e.clientY - this.joyOY;
      const d = Math.hypot(dx, dy);
      if (d > 12) this.joyAngle = Math.atan2(dy, dx);
      const cl = Math.min(d, 42);
      const a = Math.atan2(dy, dx);
      knob.style.transform = `translate(calc(-50% + ${Math.cos(a) * cl}px), calc(-50% + ${Math.sin(a) * cl}px))`;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.joyId) return;
      this.joyId = -1; this.joyAngle = null; joy.style.display = 'none';
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.key.toLowerCase());
      if (e.key === 'Escape' && this.state === 'playing') { this.state = 'paused'; this.showPause(); }
      else if (e.key === 'Escape' && this.state === 'paused') { this.closePanel(); this.state = 'playing'; }
      else if (e.key === 'Escape' && this.panelKind === 'sub') this.showTitle();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    $('btn-pause').addEventListener('click', () => {
      this.audio.init();
      if (this.state === 'playing') { this.state = 'paused'; this.showPause(); }
    });
    $('btn-sound').addEventListener('click', () => { this.audio.init(); this.toggleSound(); });
    $('btn-sound').textContent = this.save.sound ? '🔊' : '🔇';
  }
  playerDesired(): number | null {
    if (this.joyAngle !== null) return this.joyAngle;
    let dx = 0, dy = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) dx -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) dx += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) dy -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) dy += 1;
    return dx || dy ? Math.atan2(dy, dx) : null;
  }

  boot() {
    const game = this;
    class Scene extends Phaser.Scene {
      preload() {
        for (let i = 0; i < 12; i++) this.load.image(`skin-${i}`, skinArt(i));
        this.load.image('arena', `${ART}arena.webp`); // 只作地面烘焙采样源，不上屏叠层
      }
      create() {
        game.scene = this;
        this.cameras.main.setBackgroundColor('#101a4a');
        this.cameras.main.setBounds(0, 0, WORLD, WORLD);
        // arena 墨浪烘焙进领地纹理（空地垫底+领地墨迹明暗），与标题同色板；
        // 纹理直接用 texCanvas 本体（省整图拷贝），NEAREST 子像素边缘清晰不糊
        const arenaSrc = this.textures.exists('arena')
          ? this.textures.get('arena').getSourceImage() as CanvasImageSource : null;
        game.buildGround(arenaSrc);
        const tex = this.textures.addCanvas('territory', game.texCanvas) as Phaser.Textures.CanvasTexture;
        game.setupTitleWorld();
        game.onTexRefresh = () => tex.refresh();
        game.refreshTerritoryTexture();
        const img = this.add.image(0, 0, 'territory').setOrigin(0, 0).setDepth(1);
        img.setDisplaySize(WORLD, WORLD);
        (img.texture as Phaser.Textures.Texture).setFilter(Phaser.Textures.FilterMode.NEAREST);
        game.gfx = this.add.graphics().setDepth(5);
        game.headSprites = Array.from({ length: 8 }, () =>
          this.add.image(0, 0, 'skin-0').setDepth(6).setDisplaySize(56, 56).setVisible(false));
        game.arrow = this.add.triangle(0, 0, 0, 26, 15, -14, -15, -14, 0xffd75d)
          .setDepth(20).setVisible(false).setStrokeStyle(3, 0xffffff);
        game.nameTexts = Array.from({ length: 8 }, () =>
          this.add.text(0, 0, '', { fontSize: '19px', fontStyle: 'bold', color: '#eaf6ff',
            stroke: '#05081c', strokeThickness: 5, backgroundColor: 'rgba(5,8,28,0.55)',
            padding: { x: 7, y: 3 } })
            .setOrigin(0.5).setDepth(15)); // 描边+底牌代阴影模糊（shadowBlur 每帧重栅格）
        const applyZoom = () => {
          const w = this.scale.width, h = this.scale.height;
          const title = game.state === 'title';
          if (w < h) this.cameras.main.setZoom(w / ((title ? 46 : 26) * CELL));
          else this.cameras.main.setZoom(h / ((title ? 52 : 30) * CELL));
        };
        game.applyZoom = applyZoom;
        applyZoom();
        this.scale.on('resize', applyZoom);
        game.bindInput();
        game.showTitle();
        game.snapCamera();
        game.track('session_start', { games: game.save.games, best: game.save.best });
        if (params.has('test_ping')) {
          game.track('test_ping', { ping: params.get('test_ping') || '1' });
          void game.telemetry.flush();
        }
      }
      update(_t: number, deltaMs: number) {
        const rawDt = Math.min(deltaMs / 1000, 0.05);
        game.timeScale = performance.now() < game.slowmoUntil ? 0.25 : 1;
        const dt = rawDt * game.timeScale;
        if (game.state === 'playing') {
          const desired = game.playerDesired();
          if (desired !== null && game.ents[0]?.alive) game.ents[0].desired = desired;
          game.updateSim(dt);
        } else if (game.state === 'title') {
          // 标题背景机器人自己圈地（活画面）
          game.time += dt;
          for (const e of game.ents) {
            if (e.id === 0 || !e.alive) continue;
            e.think -= dt;
            if (e.think <= 0) { e.think = 0.22; game.botThink(e); }
            e.desired = Math.atan2(e.ty - e.y, e.tx - e.x);
            game.stepEnt(e, dt);
          }
        }
        if (game.dirtyTex) game.refreshTerritoryTexture();
        // 暂停/选卡/结算画面静止：只画一帧，后续跳过 Graphics 全量重绘
        const staticState = game.state === 'paused' || game.state === 'draft' || game.state === 'settled';
        if (!staticState || !game.staticDrawn) game.drawWorld(rawDt);
        game.staticDrawn = staticState;
        if (game.state === 'playing' || game.state === 'dead') {
          const p = game.ents[0];
          if (p) this.cameras.main.centerOn(
            Phaser.Math.Linear(this.cameras.main.midPoint.x, p.x * CELL, 0.12),
            Phaser.Math.Linear(this.cameras.main.midPoint.y, p.y * CELL, 0.12));
          game.updateHud(performance.now());
        }
      }
    }
    // 渲染分辨率封顶（横屏长边 832/竖屏 768，CSS 拉满）：软件 Canvas 全屏栅格是帧率主成本，DOM HUD 原生
    const capEdge = window.innerWidth >= window.innerHeight ? 832 : 768;
    const capK = Math.min(1, capEdge / Math.max(window.innerWidth, window.innerHeight));
    new Phaser.Game({
      type: Phaser.CANVAS, parent: 'app', backgroundColor: '#101a4a',
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH,
        width: Math.round(window.innerWidth * capK), height: Math.round(window.innerHeight * capK) },
      scene: [Scene], render: { antialias: true }, fps: { target: 60 },
    });
  }

  // ----- QA / 机器人分布模拟钩子 -----
  simulate(runs: number, firstRun: boolean, expert = false) {
    const saved = { state: this.state, save: JSON.stringify(this.save) };
    this.simMode = true; this.simExpert = expert; this.simSerious = !expert;
    const results: { t: number; pct: number; kills: number; died: boolean; firstClose: number; peak: number; arch: string[] }[] = [];
    for (let r = 0; r < runs; r++) {
      this.simRun = r;
      this.save.firstDone = !firstRun;
      this.mission = 'occupy';
      this.startRun('normal');
      this.missionDone = true; // 不提前结算，量满 5 分钟/死亡的真实分布
      let peak = 0;
      // 玩家换成贪心机器人打法
      const p = this.ents[0]; (p as Ent).kind = 'greedy';
      let died = false;
      const origKill = this.killEnt.bind(this);
      this.killEnt = (v: Ent, k: Ent | null, s = false) => { if (v.id === 0) died = true; origKill(v, k, s); };
      let guard = 0;
      while (this.state === 'playing' && this.time < TIME_LIMIT && guard++ < 60 * 320) {
        this.updateSim(1 / 30);
        peak = Math.max(peak, this.pct(0) * 100);
        if (died) break;
      }
      this.killEnt = origKill;
      results.push({ t: Math.round(this.time), pct: +(this.pct(0) * 100).toFixed(1), kills: this.kills, died, firstClose: Math.round(this.firstCloseAt), peak: +peak.toFixed(1), arch: [...this.archActive] });
    }
    this.simMode = false; this.simExpert = false; this.simSerious = false;
    this.save = JSON.parse(saved.save) as Save;
    this.state = 'title';
    this.setupTitleWorld();
    this.showTitle();
    const avg = (f: (r: typeof results[0]) => number) => Math.round(results.reduce((s, r) => s + f(r), 0) / results.length * 10) / 10;
    const sortedPeak = [...results].map(r => r.peak).sort((a, b) => a - b);
    const q = (f: number) => sortedPeak[Math.min(runs - 1, Math.floor(f * runs))];
    const rate = (f: (r: typeof results[0]) => boolean) => Math.round(results.filter(f).length / runs * 100) / 100;
    return {
      runs, firstRun, expert,
      deathRate60: rate(r => r.died && r.t <= 60),
      deathRate: rate(r => r.died),
      avgDuration: avg(r => r.t), avgPct: avg(r => r.pct), avgPeak: avg(r => r.peak),
      medianPeak: q(0.5), p90Peak: q(0.9), maxPeak: sortedPeak[runs - 1],
      avgKills: avg(r => r.kills),
      avgFirstClose: avg(r => Math.max(0, r.firstClose)),
      over3min: rate(r => r.t >= 180),
      reach15: rate(r => r.peak >= 15), reach25: rate(r => r.peak >= 25), reach40: rate(r => r.peak >= 40),
      kill3: rate(r => r.kills >= 3),
      missionAny: rate(r => r.peak >= 15 || r.kills >= 3 || r.t >= 180),
      survivors: results.filter(r => r.t >= 300).length,
      survivorAvgPeak: (() => { const s = results.filter(r => r.t >= 300); return s.length ? Math.round(s.reduce((a, r) => a + r.peak, 0) / s.length * 10) / 10 : 0; })(),
      archAny: rate(r => r.arch.length > 0),
      archRates: Object.fromEntries(ARCHETYPES.map(a => [a.id, rate(r => r.arch.includes(a.id))])),
    };
  }
}

const game = new Game();
game.boot();

declare global { interface Window { __ink: unknown } }
window.__ink = {
  game,
  state: () => ({
    state: game.state, time: Math.round(game.time), pct: +(game.pct(0) * 100).toFixed(2),
    kills: game.kills, rank: game.rankOf(0), counts: [...game.counts],
    player: game.ents[0] ? { x: +game.ents[0].x.toFixed(1), y: +game.ents[0].y.toFixed(1), alive: game.ents[0].alive, trail: game.ents[0].trail.length } : null,
    botsAlive: game.ents.filter(e => e.id > 0 && e.alive).length,
    mission: game.mission, coins: game.save.coins, best: game.save.best, lang: game.save.lang,
    firstCloseAt: game.firstCloseAt, maxLoop: +(game.maxLoop * 100).toFixed(2),
    buffs: { ...game.buffs }, draftIdx: game.draftIdx, skin: game.save.skin,
    achDone: game.save.achDone.length, unlocked: game.unlockedCount(), boostKind: game.save.boostKind,
    mode: game.mode, chain: game.chain, runBonus: game.runBonus, escapes: game.escapes,
    rival: game.save.rival, rivalAtStart: game.rivalAtStart, dangerArmed: game.dangerArmedAt > 0,
    archActive: [...game.archActive], shieldUsed: game.shieldUsed, seedArch: ARCHETYPES[game.seedArch].id,
    bots: game.ents.slice(1).map(e => ({ name: e.name, kind: e.kind, mood: e.mood,
      pLoop: +e.pLoop.toFixed(2), pHunt: +e.pHunt.toFixed(2), pSafe: +e.pSafe.toFixed(2),
      effLoop: +e.effLoop.toFixed(2), effHunt: +e.effHunt.toFixed(2), effSafe: +e.effSafe.toFixed(2) })),
    weeklyDone: game.save.weeklyDoneWeek === game.weeklyKey(), weeklyBest: game.save.weeklyBest,
    weeklyRewardGot: game.weeklyRewardGot, banner: document.getElementById('banner')?.textContent || '',
  }),
  simulate: (runs: number, first: boolean, expert = false) => game.simulate(runs, first, expert),
  // QA：把一只机器人的尾迹摆到玩家正前方（真拖切尾用）
  placeBotTrailAhead: (id = 1) => {
    const p = game.ents[0], bot = game.ents[id];
    bot.alive = true; bot.scripted = false;
    for (const c of bot.trail) game.trailOwner[c] = -1;
    bot.trail = [];
    const bx = clamp(Math.round(p.x) + 5, 10, N - 30), by = clamp(Math.round(p.y), 10, N - 10);
    game.grantSpawn(bot, bx, by);
    bot.x = bx + 3.5; bot.y = p.y; bot.angle = 0; bot.desired = 0;
    bot.phase = 'script'; bot.tx = bx + 26; bot.ty = by; bot.scripted = true;
    return { bx, by };
  },
  killPlayer: () => { if (game.ents[0].alive) game.killEnt(game.ents[0], game.ents[1]); },
  grant: (coins: number, best: number) => { game.save.coins += coins; game.save.best = Math.max(game.save.best, best); game.persist(); },
};
