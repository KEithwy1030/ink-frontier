#!/usr/bin/env python3
"""打磨轮 QA：连杀连锁/险逃/宿敌/周挑战/幽灵线/标题减负，真点+白盒。"""
import functools, http.server, json, math, sys, threading
from playwright.sync_api import sync_playwright
ROOT = '/home/hatch/workspace/research/ai-game-factory/ink-frontier'
def serve(d, port):
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=d)
    s = http.server.ThreadingHTTPServer(('127.0.0.1', port), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
serve(ROOT + '/dist', 8975)
R, errs = [], []
def chk(name, cond, extra=''):
    R.append(bool(cond)); print(('PASS' if cond else 'FAIL'), name, extra, flush=True)
SAVE = {"coins": 1000, "best": 12.3, "games": 9, "totalKills": 30, "skinsOwned": [0],
        "skin": 0, "map": 0, "lang": "zh", "sound": True, "dailyDate": "", "dailyBest": 0,
        "firstDone": True, "dailyStreak": 0, "lastDailyDate": "", "achDone": list(range(12)),
        "rival": "Kite"}
with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 800},
                        permissions=['clipboard-read', 'clipboard-write'])
    ctx.add_init_script(
        f"if(!sessionStorage.getItem('seeded')){{localStorage.setItem('ink-frontier:save-v1',"
        f"{json.dumps(json.dumps(SAVE))});sessionStorage.setItem('seeded','1')}}")
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://127.0.0.1:8975/?lang=zh&seed=42'); pg.wait_for_timeout(3500)
    st = lambda: pg.evaluate('window.__ink.state()')
    panel = lambda: pg.locator('#panel').inner_text() if pg.locator('#panel').count() else ''
    # 标题减负 + 幽灵线 + 宿敌 + 周挑战徽标
    box = pg.locator('#btn-start').bounding_box()
    chk('hero start prominent', box and box['height'] >= 60, str(box))
    pg.screenshot(path=ROOT + '/shots/art-10-title.png')
    # 首屏文字预算：幽灵/宿敌/周挑战移进图鉴，断言等价迁移
    chk('weekly not on title', pg.locator('#btn-weekly').count() == 0)
    pg.click('#btn-help'); pg.wait_for_timeout(500)
    chk('title ghost best', '👻 最佳 12.3%' in panel(), panel()[:120])
    chk('title rival line', '宿敌 Kite' in panel())
    chk('weekly badge todo', '本周未完成' in pg.locator('#btn-weekly').inner_text())
    pg.click('#btn-weekly'); pg.wait_for_timeout(500)
    chk('weekly panel', pg.locator('#btn-weekly-start').count() == 1 and '周挑战' in panel())
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    chk('weekly esc close', pg.locator('#btn-start').count() == 1)

    def handle_draft():
        for _ in range(4):
            cards = pg.locator('[data-buff]')
            if cards.count() == 0: return
            picked = False
            for i in range(cards.count()):
                if cards.nth(i).get_attribute('data-buff') != 'shield':
                    cards.nth(i).click(); picked = True; break
            if not picked: cards.first.click()
            pg.wait_for_timeout(350)
    def goto(tx, ty, tol=1.6, timeout=14):
        held = set()
        for _ in range(int(timeout * 10)):
            handle_draft()
            p = st()['player']
            if not p['alive']: break
            dx, dy = tx - p['x'], ty - p['y']
            if math.hypot(dx, dy) < tol: break
            want = set()
            if dx > 0.8: want.add('d')
            elif dx < -0.8: want.add('a')
            if dy > 0.8: want.add('s')
            elif dy < -0.8: want.add('w')
            for k in held - want: pg.keyboard.up(k)
            for k in want - held: pg.keyboard.down(k)
            held = want
            pg.wait_for_timeout(90)
        for k in held: pg.keyboard.up(k)
    def cut_bot(bot_id, want_kills):
        for _ in range(3):
            pos = pg.evaluate(f'window.__ink.placeBotTrailAhead({bot_id})')
            pg.wait_for_timeout(550)
            goto(pos['bx'] + 9, pos['by'] + 6, tol=1.4, timeout=8)
            goto(pos['bx'] + 9, pos['by'] - 6, tol=1.4, timeout=8)
            handle_draft()
            if st()['kills'] >= want_kills: return True
        return False

    # 开局：宿敌带入 + HUD 幽灵线
    pg.click('#btn-start'); pg.wait_for_timeout(700)
    s0 = st(); chk('rival carried in', s0['rivalAtStart'] == 'Kite', str(s0))
    # HUD 三条合并为一条：幽灵/称号并入 #hud-sub，轨道刻度并入同一条
    chk('hud ghost label', '距最佳' in pg.locator('#hud-sub').inner_text(),
        pg.locator('#hud-sub').inner_text())
    chk('hud single track ticks', pg.locator('.hud-track').count() == 1
        and pg.locator('#tick-ghost').is_visible() and pg.locator('#tick-title').is_visible())
    chk('board first gold', pg.locator('#board div.first').count() == 1)
    hx, hy = s0['player']['x'], s0['player']['y']
    goto(hx + 10, hy); goto(hx + 10, hy + 10); goto(hx, hy + 10); goto(hx, hy, tol=2.2)
    for _ in range(20):
        pg.wait_for_timeout(200)
        if st()['player']['trail'] == 0: break
    chk('loop closed', st()['pct'] > s0['pct'] and st()['player']['alive'], str(st()['pct']))
    # 宿敌真切（Kite=ents[2]）+ 截图
    pos = pg.evaluate('window.__ink.placeBotTrailAhead(2)'); pg.wait_for_timeout(600)
    pg.screenshot(path=ROOT + '/shots/art-11-gameplay.png')
    cut_bot(2, 1)  # 真键切尾，摆位重试至多 3 次（与连杀段同口径，防布局随机漏切）
    handle_draft(); pg.wait_for_timeout(300)
    s1 = st()
    chk('revenge kill', s1['kills'] >= 1 and s1['runBonus'] >= 100 and s1['rival'] == '',
        str({k: s1[k] for k in ('kills', 'runBonus', 'rival', 'banner')}))
    # 连杀连锁：30 秒内再切一只
    ok = cut_bot(1, 2); pg.wait_for_timeout(300)
    s2 = st()
    chk('kill chain x2', ok and s2['chain'] >= 2 and s2['runBonus'] >= 130,
        str({k: s2[k] for k in ('kills', 'chain', 'runBonus', 'banner')}))
    # 险逃：新局拉尾迹，敌头逼近（白盒摆位）后真键回家闭合
    pg.click('#btn-pause'); pg.wait_for_timeout(400); pg.click('#btn-quit'); pg.wait_for_timeout(600)
    pg.click('#btn-again'); pg.wait_for_timeout(800)
    s3 = st(); hx, hy = s3['player']['x'], s3['player']['y']
    goto(hx + 13, hy, tol=1.2, timeout=8)
    chk('trail out', st()['player']['trail'] >= 8, str(st()['player']))
    pg.evaluate("""() => { const g = window.__ink.game, p = g.ents[0];
      const mid = p.trail[Math.floor(p.trail.length / 2)], bot = g.ents[2];
      bot.alive = true; bot.scripted = true; bot.phase = 'script';
      bot.x = (mid % 180) + 0.5; bot.y = Math.floor(mid / 180) + 5.5;
      bot.tx = bot.x - 40; bot.ty = bot.y; bot.angle = Math.PI; bot.desired = Math.PI; }""")
    pg.wait_for_timeout(800)
    chk('danger armed', st()['dangerArmed'] is True, str(st()['dangerArmed']))
    goto(hx + 13, hy + 9, tol=1.4, timeout=8); goto(hx, hy + 9, tol=1.4, timeout=8)
    goto(hx, hy, tol=2.2, timeout=8)
    for _ in range(20):
        pg.wait_for_timeout(200)
        if st()['player']['trail'] == 0: break
    handle_draft()
    s4 = st()
    chk('close escape reward', s4['escapes'] >= 1 and s4['runBonus'] >= 20 and s4['player']['alive'],
        str({k: s4[k] for k in ('escapes', 'runBonus')}))
    # 死亡记宿敌 + 结算幽灵差
    pg.evaluate('window.__ink.killPlayer()')
    pg.wait_for_selector('#btn-settle', timeout=6000); pg.wait_for_timeout(300)
    chk('death sets rival', st()['rival'] == 'Momo' and '宿敌' in panel(), panel()[:100])
    pg.click('#btn-settle'); pg.wait_for_timeout(600)
    chk('settle ghost diff', '👻' in panel(), panel()[:160])
    pg.click('#btn-settle-home'); pg.wait_for_timeout(600)
    pg.click('#btn-help'); pg.wait_for_timeout(500)
    chk('title rival Momo', '宿敌 Momo' in panel())
    # 周挑战真点开局 + 白盒完成发币
    coins0 = st()['coins']
    pg.click('#btn-weekly'); pg.wait_for_timeout(500)
    pg.click('#btn-weekly-start'); pg.wait_for_timeout(800)
    chk('weekly playing', st()['state'] == 'playing' and st()['mode'] == 'weekly', str(st()['mode']))
    pg.evaluate("() => { const g = window.__ink.game; g.mission = 'survive'; g.time = 181; g.checkMission(); }")
    pg.wait_for_timeout(700)
    s5 = st()
    chk('weekly reward 300', s5['weeklyRewardGot'] == 300 and s5['weeklyDone'] and s5['coins'] >= coins0 + 300,
        str({k: s5[k] for k in ('coins', 'weeklyRewardGot', 'weeklyDone')}))
    chk('settle weekly line', '周挑战完成' in panel(), panel()[:160])
    pg.click('#btn-settle-home'); pg.wait_for_timeout(600)
    pg.click('#btn-help'); pg.wait_for_timeout(500)
    chk('weekly badge done', '本周已完成' in pg.locator('#btn-weekly').inner_text())
    # 英文覆盖
    pg.click('#btn-lang'); pg.wait_for_timeout(500)
    chk('en weekly+rival', 'Weekly' in panel() and 'Rival Momo' in panel(), panel()[:140])
    pg.click('#btn-weekly'); pg.wait_for_timeout(500)
    chk('en weekly panel', 'Weekly Challenge' in panel())
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    # 坏档清洗
    ctx2 = b.new_context(viewport={'width': 900, 'height': 700})
    bad = dict(SAVE, rival='Hacker', weeklyBest=999, weeklyWeek=123, weeklyDoneWeek=None)
    ctx2.add_init_script(
        f"localStorage.setItem('ink-frontier:save-v1', {json.dumps(json.dumps(bad))})")
    bp = ctx2.new_page(); bp.on('pageerror', lambda e: errs.append('bad:' + str(e)))
    bp.goto('http://127.0.0.1:8975/?lang=zh&seed=1'); bp.wait_for_timeout(3000)
    bs = bp.evaluate('window.__ink.state()')
    chk('corrupt save cleaned', bs['rival'] == '' and bs['weeklyBest'] <= 100
        and bp.locator('#btn-start').count() == 1, str({k: bs[k] for k in ('rival', 'weeklyBest')}))
    b.close()
print('PAGEERRORS', errs)
print(f"TOTAL {sum(R)}/{len(R)} pass")
sys.exit(1 if not all(R) or errs else 0)
