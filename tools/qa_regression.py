#!/usr/bin/env python3
"""全回归真点（Playwright）：标题/面板/圈地/切尾/暂停放弃/语言/死亡复活/结算/手机/单文件。"""
import functools, http.server, math, sys, threading
from playwright.sync_api import sync_playwright
ROOT = '/home/hatch/workspace/research/ai-game-factory/ink-frontier'
def serve(d, port):
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=d)
    s = http.server.ThreadingHTTPServer(('127.0.0.1', port), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
serve(ROOT + '/dist', 8973); serve(ROOT + '/crazygames-single', 8974)
R, errs = [], []
def chk(name, cond, extra=''):
    R.append(bool(cond)); print(('PASS' if cond else 'FAIL'), name, extra, flush=True)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 800},
                        permissions=['clipboard-read', 'clipboard-write'])
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://127.0.0.1:8973/?lang=zh&seed=42'); pg.wait_for_timeout(3500)
    st = lambda: pg.evaluate('window.__ink.state()')
    chk('title', pg.locator('#btn-start').count() == 1)
    chk('first-run no boost', pg.locator('#btn-boost').count() == 0)
    pg.screenshot(path=ROOT + '/shots/art-05-title.png')
    # 首屏：开始+任务三选（标题可见入口）+4图标，追赶/成就进图鉴
    chk('title slim 4 icons + missions', all(pg.locator(x).is_visible() for x in
        ['#btn-daily', '#btn-skins', '#btn-maps', '#btn-help'])
        and pg.locator('[data-mission]').count() == 3 and pg.locator('#btn-chase').count() == 0)
    pg.click('[data-mission="survive"]'); pg.wait_for_timeout(300)
    chk('title mission selectable', st()['mission'] == 'survive'
        and 'sel' in (pg.locator('[data-mission="survive"]').get_attribute('class') or ''))
    for btn in ['#btn-skins', '#btn-maps', '#btn-daily']:
        pg.click(btn); pg.wait_for_timeout(500)
        chk('panel ' + btn, pg.locator('#btn-back').count() == 1)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
        chk('esc close ' + btn, pg.locator('#btn-start').count() == 1)
    pg.click('#btn-help'); pg.wait_for_timeout(500)
    chk('help has missions+chase', pg.locator('[data-mission]').count() == 3
        and pg.locator('#btn-chase').is_visible())
    pg.click('#btn-ach'); pg.wait_for_timeout(500)
    chk('panel #btn-ach', pg.locator('#btn-back').count() == 1)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    chk('esc close #btn-ach', pg.locator('#btn-start').count() == 1)
    pg.click('#btn-help'); pg.wait_for_timeout(400)
    pg.click('[data-mission="kill"]'); pg.wait_for_timeout(200)
    pg.click('#btn-back'); pg.wait_for_timeout(400)
    pg.click('#btn-start'); pg.wait_for_timeout(600)
    s0 = st(); chk('playing', s0['state'] == 'playing', str(s0))
    # 闭环键盘导航到航点（真键盘，转向半径下也能闭合）
    def handle_draft():
        # 构筑三选一弹出时真点一张（避开护尾，免得后面死亡路径被挡）
        for _ in range(4):
            cards = pg.locator('[data-buff]')
            if cards.count() == 0: return
            picked = False
            for i in range(cards.count()):
                if cards.nth(i).get_attribute('data-buff') != 'shield':
                    cards.nth(i).click(); picked = True; break
            if not picked: cards.first.click()
            pg.wait_for_timeout(400)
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
            pg.wait_for_timeout(100)
        for k in held: pg.keyboard.up(k)
    hx, hy = s0['player']['x'], s0['player']['y']
    goto(hx + 10, hy); goto(hx + 10, hy + 10); goto(hx, hy + 10); goto(hx, hy, tol=2.2)
    for _ in range(20):
        pg.wait_for_timeout(200)
        if st()['player']['trail'] == 0: break
    s1 = st(); chk('loop closed pct up', s1['pct'] > s0['pct'] and s1['player']['alive'],
                   f"{s0['pct']}->{s1['pct']}")
    # 机器人领地+尾迹摆到前方，截对局图后真键切尾
    for attempt in range(3):
        pos = pg.evaluate('window.__ink.placeBotTrailAhead()'); pg.wait_for_timeout(600)
        if attempt == 0: pg.screenshot(path=ROOT + '/shots/art-06-gameplay.png')
        goto(pos['bx'] + 9, pos['by'] + 6, tol=1.4, timeout=8)
        goto(pos['bx'] + 9, pos['by'] - 6, tol=1.4, timeout=8)
        if st()['kills'] >= 1: break
    pg.wait_for_timeout(500)
    handle_draft()
    s2 = st(); chk('tail cut kill', s2['kills'] >= 1, str(s2))
    pg.screenshot(path=ROOT + '/shots/art-07-aftercut.png')
    pg.click('#btn-pause'); pg.wait_for_timeout(400)
    chk('pause', pg.locator('#btn-resume').count() == 1)
    pg.click('#btn-resume'); pg.wait_for_timeout(400)
    chk('resume', st()['state'] == 'playing')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    pg.click('#btn-quit'); pg.wait_for_timeout(600)
    chk('quit settle no double', pg.locator('#btn-again').count() == 1
        and pg.locator('#btn-double').count() == 0)
    pg.click('#btn-settle-home'); pg.wait_for_timeout(600)
    chk('home', pg.locator('#btn-start').count() == 1)
    pg.click('#btn-help'); pg.wait_for_timeout(400)
    chk('mission perk text', '本局' in pg.locator('[data-mission="kill"]').inner_text())
    chk('chase unlock count', '/38' in pg.locator('#btn-chase').inner_text())
    pg.click('#btn-lang'); pg.wait_for_timeout(500); chk('en', st()['lang'] == 'en')
    pg.click('#btn-lang'); pg.wait_for_timeout(500); chk('zh back', st()['lang'] == 'zh')
    pg.click('#btn-back'); pg.wait_for_timeout(400)
    pg.click('#btn-start'); pg.wait_for_timeout(800)
    pg.evaluate('window.__ink.killPlayer()'); pg.wait_for_selector('#btn-revive', timeout=6000)
    chk('death panel revive', pg.locator('#btn-revive').count() == 1)
    pg.click('#btn-revive'); pg.wait_for_timeout(900)
    chk('revived playing', st()['state'] == 'playing' and st()['player']['alive'], str(st()))
    pg.evaluate('window.__ink.killPlayer()'); pg.wait_for_selector('#btn-settle', timeout=6000); pg.wait_for_timeout(300)
    chk('second death no revive', pg.locator('#btn-revive').count() == 0
        and pg.locator('#btn-settle').count() == 1)
    pg.click('#btn-settle'); pg.wait_for_timeout(600)
    chk('settle panel', pg.locator('#btn-again').count() == 1)
    pg.click('#btn-again'); pg.wait_for_timeout(800)
    chk('again playing', st()['state'] == 'playing')
    sim = pg.evaluate('window.__ink.simulate(40,true,false)')
    print('SIM first-serious', sim, flush=True)
    chk('sim sane', sim['avgPeak'] > 8 and sim['missionAny'] > 0.3)
    mp = ctx.new_page(); mp.set_viewport_size({'width': 390, 'height': 844})
    mp.goto('http://127.0.0.1:8973/?lang=zh&seed=7'); mp.wait_for_timeout(3000)
    mp.click('#btn-start'); mp.wait_for_timeout(900)
    chk('mobile playing', mp.evaluate('window.__ink.state()')['state'] == 'playing')
    mp.screenshot(path=ROOT + '/shots/art-08-mobile.png')
    sp = ctx.new_page(); sp.on('pageerror', lambda e: errs.append('single:' + str(e)))
    sp.goto('http://127.0.0.1:8974/'); sp.wait_for_timeout(3500)
    chk('single en', sp.evaluate('window.__ink.state()')['lang'] == 'en')
    sp.click('#btn-start'); sp.wait_for_timeout(900)
    chk('single playing', sp.evaluate('window.__ink.state()')['state'] == 'playing')
    sp.screenshot(path=ROOT + '/shots/art-09-single.png')
    b.close()
print('PAGEERRORS', errs)
print(f"TOTAL {sum(R)}/{len(R)} pass")
sys.exit(1 if not all(R) or errs else 0)
