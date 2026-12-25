import Phaser from 'phaser';
import { Telemetry, detectSource, detectPlatform } from './ui/telemetry';

// 《霓虹墨域 Ink Frontier》领地扩张 .io — SPEC.md 数值写死
const N = 180;                 // 网格 180×180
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
    missionHud: { occupy: (p: string) => `🎯 ${p}/15%`, kill: (k: number) => `🎯 ✂️${k}/3`, survive: (s: string) => `🎯 ⏱${s}/3:00` },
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
    titleHud: (cur: string, next: string, p: string, need: number) => `🏅 ${cur} → ${next} ${p}/${need}%`,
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
  },
  en: {
    title: 'INK FRONTIER', sub: 'Loop land · Cut tails · Flip the game', start: '▶ START', daily: 'Daily', skins: 'Skins', maps: 'Maps',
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
    missionHud: { occupy: (p: string) => `🎯 ${p}/15%`, kill: (k: number) => `🎯 ✂️${k}/3`, survive: (s: string) => `🎯 ⏱${s}/3:00` },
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
    titleHud: (cur: string, next: string, p: string, need: number) => `🏅 ${cur} → ${next} ${p}/${need}%`,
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
}
const SAVE_KEY = 'ink-frontier:save-v1';
function loadSave(): Save {
  const dflt: Save = { coins: 0, best: 0, games: 0, totalKills: 0, skinsOwned: [0], skin: 0, map: 0, lang: 'zh', sound: true, dailyDate: '', dailyBest: 0, firstDone: false, dailyStreak: 0, lastDailyDate: '', achDone: [], maxKills: 0, totalLoops: 0, bigLoops: 0, revives: 0, missionsDone: 0, maxStreak: 0, boostKind: 'speed' };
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
const DRAFT_AT = [0.025, 0.06, 0.11, 0.17];
const BUFFS = [
  { id: 'speed', icon: '⚡', max: 3 }, { id: 'ink', icon: '🌊', max: 3 }, { id: 'cut', icon: '✂️', max: 2 },
  { id: 'turn', icon: '🌀', max: 2 }, { id: 'shield', icon: '🛡️', max: 1 }, { id: 'coins', icon: '🪙', max: 3 },
  { id: 'dominance', icon: '👑', max: 2 }, { id: 'revive', icon: '💖', max: 2 }, { id: 'ignite', icon: '🔥', max: 3 },
] as const;
type BuffId = typeof BUFFS[number]['id'];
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
  mode: 'normal' | 'daily' = 'normal';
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
  boostKind: BoostKind = 'speed'; settleAch: string[] = [];

  constructor() {
    this.texCanvas.width = N; this.texCanvas.height = N;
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
    // 半径 2 邻格一并重绘：领地发光边缘+内圈高光随边界移动（纯纹理，不碰判定）
    const cx = cell % N, cy = (cell / N) | 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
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
      trail: [], homeX: 90, homeY: 90, tx: 90, ty: 90, phase: 'out', wp: [], think: 0, respawnAt: 0, restUntil: 0, scripted: false, invulnUntil: 0, lastCell: -1 };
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
  applyBuff(id: BuffId) {
    this.buffs[id] = (this.buffs[id] || 0) + 1;
    if (id === 'ignite') { // 立刻燃速：无加速在身给 12 秒疾风，有则延长
      if (this.time >= this.boostUntil) this.boostKind = 'speed';
      this.boostUntil = Math.max(this.boostUntil, this.time + 12);
    }
    if (id === 'dominance') this.checkDominance();
    this.track('draft_pick', { buff: id, level: this.draftIdx, pct: +(this.pct(0) * 100).toFixed(1) });
  }
  // 构筑三选一：占领跨门槛暂停选强化；模拟代打自动选（分布含构筑效应）
  checkDraft() {
    if (this.state !== 'playing' || this.draftIdx >= DRAFT_AT.length) return;
    if (this.pct(0) < DRAFT_AT[this.draftIdx]) return;
    const pool = BUFFS.filter(bf => (this.buffs[bf.id] || 0) < bf.max);
    const offer: typeof BUFFS[number][] = [];
    const bag = [...pool];
    while (offer.length < Math.min(3, bag.length)) offer.push(bag.splice(Math.floor(this.rng() * bag.length), 1)[0]);
    if (!offer.length) { this.draftIdx++; return; }
    if (this.simMode) { this.applyBuff(offer[0].id); this.draftIdx++; this.checkDraft(); return; }
    this.state = 'draft'; this.syncHud();
    const t = this.t;
    this.panel(`<h2>${t.draftTitle}</h2><div class="sub">${t.draftSub(pctStr(this.pct(0)))}</div>
      <div class="cards draft">${offer.map(bf => {
        const bi = BUFFS.indexOf(bf), lv = this.buffs[bf.id] || 0;
        return `<button class="card" data-buff="${bf.id}"><span class="ic" style="font-size:40px">${bf.icon}</span>
          <span class="tx">${t.buffs[bi][0]}${lv ? ' Lv' + (lv + 1) : ''}</span><span class="perk">${t.buffs[bi][1]}</span></button>`;
      }).join('')}</div>`, 'draft');
    document.querySelectorAll('[data-buff]').forEach(el => el.addEventListener('click', () => {
      this.audio.init(); this.audio.unlock();
      const id = (el as HTMLElement).dataset.buff as BuffId;
      this.applyBuff(id); this.draftIdx++;
      this.banner(this.t.buffGot(this.t.buffs[BUFFS.findIndex(x => x.id === id)][0]));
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

  startRun(mode: 'normal' | 'daily' = 'normal') {
    this.mode = mode;
    const today = new Date().toISOString().slice(0, 10);
    if (mode === 'daily') {
      let h = 0; for (const c of today) h = (h * 31 + c.charCodeAt(0)) | 0;
      this.rng = mulberry32(h);
      this.mapId = Math.abs(h) % 6;
      this.mission = (['occupy', 'kill', 'survive'] as Mission[])[Math.abs(h >> 3) % 3];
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
    this.buffs = {}; this.shieldUsed = false;
    this.draftIdx = this.firstRun ? 1 : 0; // 首局第一档跳过，先学圈地切尾，6% 再选构筑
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
      const delayed = this.firstRun && i === 6; // 首局第 7 只 28 秒路过引导切尾
      if (!delayed) {
        const s = this.findSpawn(90 + Math.cos(i / 7 * Math.PI * 2) * 55, 90 + Math.sin(i / 7 * Math.PI * 2) * 55, this.ents);
        bot.alive = true; this.grantSpawn(bot, s.x, s.y);
        bot.angle = this.rng() * Math.PI * 2; bot.desired = bot.angle;
      }
      this.ents.push(bot);
    });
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
      let budget = Math.round(gained * inkBonusRate(gained / this.playable) * this.mods().ink);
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
    // 机器人闭合后休整一会再出门，压低占领速度
    if (e.id !== 0 && gained > 0)
      e.restUntil = this.time + (e.kind === 'greedy' ? 2.4 : e.kind === 'safe' ? 4.0 : 3.0) + this.rng() * 2.0;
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
    this.burst(p.x, p.y, p.color, [18, 48, 150][tier], tier);
    this.audio.close(tier);
    if (tier === 1 && !this.simMode) this.waves.push({ x: p.x, y: p.y, r: 1.5, color: p.color, alpha: 0.45 });
    if (frac >= BIG_LOOP) {
      this.waves.push({ x: p.x, y: p.y, r: 2, color: p.color, alpha: 0.85 });
      this.waves.push({ x: p.x, y: p.y, r: 0.5, color: 0xffffff, alpha: 0.6 });
      this.banner(`${this.t.bigLoop} ${pctStr(frac)} · ${this.t.rank(this.rankOf(0))}`);
      this.scene.cameras.main.shake(220, 0.006);
      this.track('big_loop', { frac: +frac.toFixed(4), pct: +pctStr(this.pct(0)).slice(0, -1), rank: this.rankOf(0) });
    }
    if (gained >= 8) this.floatText(p.x, p.y - 2, `+${pctStr(frac)}`, '#7dffb2');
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
        victim.invulnUntil = this.time + 3;
        const hx = clamp(Math.round(victim.homeX), 4, N - 5), hy = clamp(Math.round(victim.homeY), 4, N - 5);
        this.grantSpawn(victim, this.isPlayable(hx, hy) ? hx : 90, this.isPlayable(hx, hy) ? hy : 90);
        victim.angle = -Math.PI / 2; victim.desired = victim.angle;
        if (!this.simMode) { this.banner(this.t.shieldSaved); this.audio.unlock(); }
        this.burst(victim.x, victim.y, 0x7dd3fc, 90, 1);
        return;
      }
      this.deathCause = selfCut ? 'self' : 'cut';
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
    victim.respawnAt = this.time + 6;
    if (killer && killer.id === 0) {
      this.kills++;
      this.slowmoUntil = performance.now() + 300; // 慢动作 0.3s
      this.banner(`${this.t.killBanner} ${victim.name}`);
      this.audio.kill();
      this.scene.cameras.main.shake(200, 0.007);
      if (!this.simMode) {
        this.waves.push({ x: victim.x, y: victim.y, r: 1.5, color: victim.color, alpha: 0.8 });
        this.burst(killer.x, killer.y, killer.color, 50, 1);
        this.floatText(victim.x, victim.y - 2.5, `✂️ ×${this.kills}`, '#f0abfc');
      }
      this.track('kill', { victim: victim.name, kills: this.kills, pct: +(this.pct(0) * 100).toFixed(1) });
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
    // 威胁：敌头靠近我的尾迹 → 回家
    if (e.trail.length > 6) {
      for (const o of this.ents) {
        if (o.id === e.id || !o.alive) continue;
        if (o.id === 0 && noHuntPlayer) continue;
        const d = Math.hypot(o.x - e.x, o.y - e.y);
        if (d < 17 && e.phase !== 'home') { e.phase = 'home'; e.wp = []; }
        if (d < 26 && e.trail.length > 10 && e.phase !== 'home') {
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
    if (aggressive && e.trail.length < (e.id === 0 && this.simExpert ? 16 : 26)) {
      let bestC = -1, bestD = e.id === 0 && this.simExpert ? 24 : this.dominanceOn ? 36 : 15;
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
      const dist = e.id === 0 && this.simExpert ? 18 + this.rng() * 14
        : e.id === 0 && this.simSerious ? 13 + this.rng() * 8
        : e.kind === 'greedy' ? 10 + this.rng() * 8 : e.kind === 'safe' ? 6 + this.rng() * 5 : 8 + this.rng() * 6;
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
      const cap = e.id === 0 && this.simExpert ? 130 : e.id === 0 && this.simSerious ? 80 : e.kind === 'greedy' ? 55 : e.kind === 'safe' ? 32 : 45;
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
      this.save.firstDone = true;
      this.save.maxKills = Math.max(this.save.maxKills, this.kills);
    }
    this.settleAch = forfeit ? [] : this.checkAchievements();
    this.persist();
    this.track('run_end', { reason, pct: +pct100.toFixed(1), kills: this.kills, t: Math.round(this.time),
      maxLoop: +(this.maxLoop * 100).toFixed(1), mission: this.mission, missionDone: this.missionDone, mode: this.mode, coins, forfeit });
    if (!this.simMode) { this.syncHud(); this.showSettle(reason, isBest); }
  }
  syncHud() { this.hudAt = 0; this.updateHud(performance.now()); }

  // ----- 特效（分级：小圈克制、大圈/切尾炸）-----
  burst(x: number, y: number, color: number, count: number, tier: number) {
    if (this.simMode) return;
    for (let i = 0; i < count && this.particles.length < 650; i++) {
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
  refreshTerritoryTexture() {
    const ctx = this.texCanvas.getContext('2d')!;
    if (!this.texImage) this.texImage = ctx.createImageData(N, N);
    const img = this.texImage;
    const rgb = (hex: number) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    const palette = this.ents.map(e => rgb(e.color));
    // 对局美术（2026-12-25 盲判短板修复）：领地高饱和不透填充+发光边缘，空地半透亮靛透出竞技场底，
    // void 边缘霓虹描边读出地图形状；每位主人一种纹样，机器人领地一眼可辨（确定性哈希，纯表现）
    const hash = (x: number, y: number) => { let h = (x * 73856093) ^ (y * 19349663); h = Math.imul(h ^ (h >> 13), 1274126177); return ((h ^ (h >> 16)) >>> 0) / 4294967296; };
    const sat = palette.map(([r, g, b]) => { // 提饱和：离灰轴推远 1.45 倍
      const m = (r + g + b) / 3;
      return [m + (r - m) * 1.3, m + (g - m) * 1.3, m + (b - m) * 1.3];
    });
    const paint = (c: number) => {
      const o = this.owner[c], p = c * 4, x = c % N, y = (c / N) | 0, h = hash(x, y);
      if (o === -2) {
        const rim = (x > 0 && this.owner[c - 1] !== -2) || (x < N - 1 && this.owner[c + 1] !== -2) ||
          (y > 0 && this.owner[c - N] !== -2) || (y < N - 1 && this.owner[c + N] !== -2);
        if (rim) { img.data[p] = 168; img.data[p + 1] = 62; img.data[p + 2] = 196; img.data[p + 3] = 255; }
        else {
          const star = h > 0.985 ? 90 : h > 0.94 ? 34 : 0;
          img.data[p] = 18 + star * 0.6; img.data[p + 1] = 12 + star * 0.8; img.data[p + 2] = 44 + star; img.data[p + 3] = 242;
        }
      } else if (o === -1) {
        // 大块明暗斑（低频正弦）打破均匀暗场，alpha 低让竞技场墨浪透出来
        const patch = Math.sin(x * 0.09) + Math.cos(y * 0.075) + Math.sin((x + y) * 0.04);
        const dot = x % 5 === 0 && y % 5 === 0 ? 26 : 0, n = h * 9;
        img.data[p] = 34 + patch * 7 + n + dot * 0.5;
        img.data[p + 1] = 52 + patch * 9 + n + dot * 0.8;
        img.data[p + 2] = 118 + patch * 16 + n * 1.6 + dot;
        img.data[p + 3] = 86;
      } else {
        const [r, g, b] = sat[o] || [255, 255, 255];
        let f = (x + y) % 2 === 0 ? 0.9 : 0.93;
        // 每人一种纹样：斜纹/反斜纹/墨点/十字，近色领地也分得开
        const pat = o % 4;
        if (pat === 0 && (x - y) % 6 === 0) f += 0.14;
        else if (pat === 1 && (x + y) % 6 === 0) f += 0.14;
        else if (pat === 2 && x % 4 === 0 && y % 4 === 0) f += 0.22;
        else if (pat === 3 && (x % 6 === 0 || y % 6 === 0)) f += 0.1;
        if (h > 0.93) f += 0.2; else if (h < 0.06) f -= 0.1;
        const nb = [x > 0 ? this.owner[c - 1] : -2, x < N - 1 ? this.owner[c + 1] : -2,
          y > 0 ? this.owner[c - N] : -2, y < N - 1 ? this.owner[c + N] : -2];
        const edge = nb.some(v => v !== o);
        if (edge) { // 发光边缘：向白混 55%（玩家 70% 更亮），一眼读出边界
          const w = o === 0 ? 0.45 : 0.32;
          img.data[p] = r + (255 - r) * w; img.data[p + 1] = g + (255 - g) * w; img.data[p + 2] = b + (255 - b) * w;
        } else {
          // 内圈高光：邻格是边缘格时提亮，形成双层光晕
          const nearEdge = nb.some((v, i) => {
            const nc = [c - 1, c + 1, c - N, c + N][i];
            return v === o && ((nc % N > 0 && this.owner[nc - 1] !== o) || (nc % N < N - 1 && this.owner[nc + 1] !== o) ||
              (nc >= N && this.owner[nc - N] !== o) || (nc < N * (N - 1) && this.owner[nc + N] !== o));
          });
          if (nearEdge) f += 0.1;
          img.data[p] = r * f; img.data[p + 1] = g * f; img.data[p + 2] = b * f;
        }
        img.data[p + 3] = 255;
      }
    };
    if (this.fullDirty || this.dirtyCells.size > 9000) { for (let c = 0; c < N * N; c++) paint(c); this.fullDirty = false; }
    else for (const c of this.dirtyCells) paint(c);
    this.dirtyCells.clear();
    ctx.putImageData(img, 0, 0);
    if (this.onTexRefresh) this.onTexRefresh();
    this.dirtyTex = false;
  }
  drawWorld(dt: number) {
    const g = this.gfx; g.clear();
    // 尾迹发光
    for (const e of this.ents) {
      if (!e.alive || e.trail.length === 0) continue;
      const pts = e.trail.map(c => ({ x: ((c % N) + 0.5) * CELL, y: (((c / N) | 0) + 0.5) * CELL }));
      pts.push({ x: e.x * CELL, y: e.y * CELL });
      // 粗霓虹带：外光晕+彩带+白芯，拐点填圆抹平阶梯折线感
      const glowW = e.id === 0 && this.dominanceOn ? 38 : 30;
      for (const [w, a, col] of [[glowW, 0.16, e.color], [20, 0.5, e.color], [13, 1, e.color]] as const) {
        g.lineStyle(w, col, a); g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
        for (const pt of pts) g.lineTo(pt.x, pt.y);
        g.strokePath();
      }
      g.fillStyle(e.color, 1);
      for (const pt of pts) g.fillCircle(pt.x, pt.y, 6.5);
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
      g.fillStyle(e.color, blink ? 0.3 : 0.4); g.fillCircle(x, y, 38);
      g.lineStyle(4, e.color, blink ? 0.4 : 1); g.strokeCircle(x, y, 36);
      g.lineStyle(2, 0xffffff, blink ? 0.3 : 0.75); g.strokeCircle(x, y, 40);
      if (hs) {
        const want = e.id === 0 ? `skin-${this.save.skin}` : `skin-${BOT_TOTEM[e.id - 1]}`;
        if (hs.texture.key !== want && this.scene.textures.exists(want)) hs.setTexture(want);
        const bob = 1 + Math.sin(performance.now() / 240 + e.id * 1.7) * 0.05;
        hs.setVisible(true).setPosition(x, y - 2).setDisplaySize(68 * bob, 68 * bob)
          .setAlpha(blink ? 0.45 : 1).setRotation(Math.sin(performance.now() / 300 + e.id) * 0.06);
      }
      if (nt) { nt.setVisible(true); nt.setPosition(x, y - 52); const nm = e.id === 0 ? this.t.you : e.name; if (nt.text !== nm) nt.setText(nm);
        const hex = '#' + e.color.toString(16).padStart(6, '0'); if (nt.style.color !== hex) nt.setColor(hex); }
      // 移动粒子拖尾：出领地（拉尾迹）更密，主宰/加速金色火花
      const exposed = e.trail.length > 0;
      const rate = exposed ? 0.85 : 0.4;
      if (Math.random() < rate && this.particles.length < 650)
        this.particles.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 1.2, vy: (Math.random() - 0.5) * 1.2,
          life: 0, max: exposed ? 0.6 : 0.45,
          color: e.id === 0 && (this.dominanceOn || this.time < this.boostUntil) && Math.random() < 0.4 ? 0xffd75d : e.color,
          size: 2 + Math.random() * 2.5, shape: 0 });
    }
    // 环境浮尘：镜头附近缓慢漂移的墨点，画面不空（纯表现，上限克制）
    const nowMs = performance.now();
    if (nowMs - this.ambientAt > 90 && this.particles.length < 560 && this.ents[0]) {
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
      } else g.fillCircle(px, py, s);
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
    if (now - this.hudAt < 150) return;
    this.hudAt = now;
    const p = this.pct(0);
    $('pct').textContent = pctStr(p);
    ($('pct') as HTMLElement).style.color = this.dominanceOn ? '#ffd75d' : '';
    $('rank').textContent = `${this.t.rank(this.rankOf(0))} · ${this.t.best} ${this.save.best.toFixed(1)}%`;
    $('timer').textContent = fmtTime(Math.max(0, TIME_LIMIT - this.time));
    $('kills').textContent = this.t.kills(this.kills);
    $('mission').textContent = (this.mission === 'occupy' ? this.t.missionHud.occupy(pctStr(p))
      : this.mission === 'kill' ? this.t.missionHud.kill(this.kills)
      : this.t.missionHud.survive(fmtTime(Math.min(180, this.time))))
      + (this.time < this.boostUntil ? ` · ${this.t.boostKinds[this.boostKind]} ${Math.ceil(this.boostUntil - this.time)}s` : '')
      + ((this.buffs.shield || 0) > 0 && !this.shieldUsed ? ' · 🛡️' : '');
    $('coins-hud').textContent = `🪙 ${this.save.coins}`;
    // 称号进度常驻：本局占领实时逼近下一称号（以本局%与历史最佳取高）
    {
      const ti = this.titleIdx(), el = $('title-progress');
      if (ti >= 7) el.innerHTML = this.t.titleHudMax(this.t.titleNames[ti]);
      else {
        const need = TITLE_BEST[ti + 1], cur = Math.max(p * 100, this.save.best);
        const frac = clamp((cur - TITLE_BEST[ti]) / (need - TITLE_BEST[ti]), 0, 1);
        el.innerHTML = `${this.t.titleHud(this.t.titleNames[ti], this.t.titleNames[ti + 1], cur.toFixed(1), need)}` +
          `<span class="bar"><i style="width:${Math.round(frac * 100)}%"></i></span>`;
      }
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
      ($('danger') as HTMLElement).style.opacity = String(danger * 0.85);
    }
    const sorted = [...this.ents].sort((a, b) => this.counts[b.id] - this.counts[a.id]).slice(0, 5);
    $('board').innerHTML = sorted.map(e =>
      `<div style="${e.id === 0 ? 'color:#fff' : 'color:#9db8d6'}"><span>${e.id === 0 ? this.t.you : e.name}</span>` +
      `<img src="${skinArt(e.id === 0 ? this.save.skin : BOT_TOTEM[e.id - 1])}" alt="" />` +
      `<span>${pctStr(this.pct(e.id))}</span></div>`).join('');
    if (now - this.minimapAt > 400) {
      this.minimapAt = now;
      const mm = $('minimap') as HTMLCanvasElement;
      const mctx = mm.getContext('2d')!;
      mctx.imageSmoothingEnabled = false;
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
    const t = this.t, ti = this.titleIdx();
    const ds = this.dailyState();
    const dailyBadge = `<span class="badge ${ds.playedToday ? 'done' : ''}">${ds.playedToday ? t.dailyDoneToday : t.dailyTodo}${ds.streak > 0 ? ' · ' + t.streak(ds.streak) : ''}</span>`;
    const missions: [Mission, string, string][] = [
      ['occupy', 'occupy', t.missionOccupy], ['kill', 'kill', t.missionKill], ['survive', 'survive', t.missionSurvive]];
    this.panel(`
      ${this.topBar()}
      <img class="mascot-hero" src="${ART}mascot.webp" alt="" />
      <h1>${t.title}</h1>
      <div class="sub">${t.sub} · 🏅 ${t.titleNames[ti]} · ${t.best} ${this.save.best.toFixed(1)}%</div>
      <div class="sub skill-line">🎨 ${t.skinNames[this.save.skin]} · ${t.skinSkills[this.save.skin]}</div>
      <div class="cards">${missions.map(([m, ic, tx]) =>
        `<button class="card ${this.mission === m ? 'sel' : ''}" data-mission="${m}"><span class="ic"><img src="${ART}icons/${ic}.webp" alt="" /></span><span class="tx">${tx}</span><span class="rw">${t.reward2x}</span><span class="perk">${t.missionPerks[m]}</span></button>`).join('')}
      </div>
      <button class="big-btn" id="btn-start">${t.start}</button>
      ${this.save.firstDone ? `<div class="sub" style="margin:8px 0 0">${t.boostPick}</div>
      <div class="cards boost-cards">${(['speed', 'ink', 'cut'] as BoostKind[]).map(k =>
        `<button class="card ${this.save.boostKind === k ? 'sel' : ''}" data-boost="${k}"><span class="tx">${t.boostKinds[k]}</span></button>`).join('')}</div>
      <button class="ghost-btn" id="btn-boost">${this.boostReady ? t.boostOn + ' · ' + t.boostKinds[this.save.boostKind] : '📤 ' + t.boost}</button>` : ''}
      <div class="title-icons">
        <button id="btn-daily"><span class="ic"><img src="${ART}icons/daily.webp" alt="" /></span>${t.daily}${dailyBadge}</button>
        <button id="btn-skins"><span class="ic"><img src="${ART}icons/palette.webp" alt="" /></span>${t.skins}</button>
        <button id="btn-maps"><span class="ic"><img src="${ART}icons/map.webp" alt="" /></span>${t.maps}</button>
        <button id="btn-ach"><span class="ic">🏆</span>${t.achBtn}<span class="badge done">${this.save.achDone.length}/12</span></button>
      </div>${this.chaseHtml('btn-chase')}`);
    this.bindTopBar(() => this.showTitle());
    document.querySelectorAll('[data-mission]').forEach(el => el.addEventListener('click', () => {
      this.audio.init(); this.audio.click();
      this.mission = (el as HTMLElement).dataset.mission as Mission;
      this.showTitle();
    }));
    this.on('btn-start', () => this.beginRun('normal'));
    this.on('btn-boost', async () => {
      if (this.boostReady) return;
      if (await this.shareResult()) { this.boostReady = true; this.track('share_reward', { kind: 'boost', boostKind: this.save.boostKind }); this.showTitle(); }
    });
    document.querySelectorAll('[data-boost]').forEach(el => el.addEventListener('click', () => {
      this.audio.init(); this.audio.click();
      this.save.boostKind = (el as HTMLElement).dataset.boost as BoostKind;
      this.boostReady = false; this.persist(); this.showTitle();
    }));
    this.on('btn-ach', () => this.showAch());
    this.on('btn-daily', () => this.showDaily());
    this.on('btn-skins', () => this.showSkins());
    this.on('btn-maps', () => this.showMaps());
    this.bindChase('btn-chase');
  }
  beginRun(mode: 'normal' | 'daily') {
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
      fresh.push(...this.settleAch);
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
        this.load.image('arena', `${ART}arena.webp`);
        for (let i = 0; i < 12; i++) this.load.image(`skin-${i}`, skinArt(i));
      }
      create() {
        game.scene = this;
        this.cameras.main.setBackgroundColor('#141d45');
        this.cameras.main.setBounds(0, 0, WORLD, WORLD);
        // 竞技场底：单张大图铺满全场（不再平铺镜像重复），提亮后墨浪透过空地半透层
        if (this.textures.exists('arena'))
          this.add.image(WORLD / 2, WORLD / 2, 'arena').setDepth(0).setAlpha(0.96)
            .setDisplaySize(WORLD * 1.12, WORLD * 1.12);
        // 网格底纹压在领地之下：空地透出细格，领地不透填充盖住网格（去代码网格感）
        const grid = this.add.graphics().setDepth(0.5);
        grid.lineStyle(1, 0x5a7fe0, 0.3);
        for (let i = 0; i <= N; i += 5) {
          grid.lineBetween(i * CELL, 0, i * CELL, WORLD);
          grid.lineBetween(0, i * CELL, WORLD, i * CELL);
        }
        grid.lineStyle(2, 0x7d9bff, 0.32);
        for (let i = 0; i <= N; i += 30) {
          grid.lineBetween(i * CELL, 0, i * CELL, WORLD);
          grid.lineBetween(0, i * CELL, WORLD, i * CELL);
        }
        const tex = this.textures.createCanvas('territory', N, N) as Phaser.Textures.CanvasTexture;
        const src = tex.getSourceImage() as HTMLCanvasElement;
        const sctx = src.getContext('2d')!;
        game.setupTitleWorld();
        sctx.drawImage(game.texCanvas, 0, 0);
        game.onTexRefresh = () => { sctx.clearRect(0, 0, N, N); sctx.drawImage(game.texCanvas, 0, 0); tex.refresh(); };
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
          this.add.text(0, 0, '', { fontSize: '19px', fontStyle: 'bold', color: '#eaf6ff' })
            .setOrigin(0.5).setDepth(15).setShadow(0, 1, '#000', 4, true, true));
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
        game.drawWorld(rawDt);
        if (game.state === 'playing' || game.state === 'dead') {
          const p = game.ents[0];
          if (p) this.cameras.main.centerOn(
            Phaser.Math.Linear(this.cameras.main.midPoint.x, p.x * CELL, 0.12),
            Phaser.Math.Linear(this.cameras.main.midPoint.y, p.y * CELL, 0.12));
          game.updateHud(performance.now());
        }
      }
    }
    new Phaser.Game({
      type: Phaser.CANVAS, parent: 'app', backgroundColor: '#141d45',
      scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
      scene: [Scene], render: { antialias: true }, fps: { target: 60 },
    });
  }

  // ----- QA / 机器人分布模拟钩子 -----
  simulate(runs: number, firstRun: boolean, expert = false) {
    const saved = { state: this.state, save: JSON.stringify(this.save) };
    this.simMode = true; this.simExpert = expert; this.simSerious = !expert;
    const results: { t: number; pct: number; kills: number; died: boolean; firstClose: number; peak: number }[] = [];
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
      results.push({ t: Math.round(this.time), pct: +(this.pct(0) * 100).toFixed(1), kills: this.kills, died, firstClose: Math.round(this.firstCloseAt), peak: +peak.toFixed(1) });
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
  }),
  simulate: (runs: number, first: boolean, expert = false) => game.simulate(runs, first, expert),
  // QA：把一只机器人的尾迹摆到玩家正前方（真拖切尾用）
  placeBotTrailAhead: () => {
    const p = game.ents[0], bot = game.ents[1];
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
