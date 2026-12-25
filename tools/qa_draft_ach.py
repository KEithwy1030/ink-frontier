#!/usr/bin/env python3
"""独立QA：构筑三选一/皮肤技能/任务加成/加速三选/成就解锁追赶，真点+白盒触发。"""
import functools, http.server, json, os, threading, sys
from playwright.sync_api import sync_playwright
ROOT='/home/hatch/workspace/research/ai-game-factory/ink-frontier'
def serve(d,port):
    h=functools.partial(http.server.SimpleHTTPRequestHandler,directory=d)
    s=http.server.ThreadingHTTPServer(('127.0.0.1',port),h)
    threading.Thread(target=s.serve_forever,daemon=True).start()
serve(ROOT+'/dist',8933)
R,errs=[],[]
def chk(n,c,x=''):
    R.append(bool(c)); print(('PASS' if c else 'FAIL'),n,x,flush=True)
SAVE={"coins":5000,"best":12,"games":9,"totalKills":10,"skinsOwned":[0],"skin":0,"map":0,
"lang":"zh","sound":True,"dailyDate":"","dailyBest":0,"firstDone":True,"dailyStreak":0,"lastDailyDate":""}
with sync_playwright() as pw:
    b=pw.chromium.launch()
    ctx=b.new_context(viewport={'width':1280,'height':800},permissions=['clipboard-read','clipboard-write'])
    ctx.add_init_script(f"if(!sessionStorage.getItem('seeded')){{localStorage.setItem('ink-frontier:save-v1', {json.dumps(json.dumps(SAVE))});sessionStorage.setItem('seeded','1')}}")
    pg=ctx.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://127.0.0.1:8933/?lang=zh&seed=42'); pg.wait_for_timeout(3500)
    st=lambda: pg.evaluate('window.__ink.state()')
    pg.screenshot(path=ROOT+'/shots/qa-90-title-build.png')
    s0=st(); print('STATE0',s0)
    # 回溯成就: best12->初露50+占领者100, totalKills10->首切50+猎手150 = +350
    chk('retro achievements coins', s0['coins']==5350, str(s0['coins']))
    chk('retro ach count', s0['achDone']==4, str(s0['achDone']))
    chk('unlock count /38 chase', '/38' in pg.locator('#btn-chase').inner_text(), pg.locator('#btn-chase').inner_text())
    chk('boost picker 3', pg.locator('[data-boost]').count()==3)
    pg.click('[data-boost="ink"]'); pg.wait_for_timeout(400)
    chk('boost kind ink saved', st()['boostKind']=='ink')
    pg.click('#btn-boost'); pg.wait_for_timeout(700)
    chk('boost armed', '加速已备好' in pg.locator('#btn-boost').inner_text(), pg.locator('#btn-boost').inner_text())
    chk('mission perks', all('本局' in pg.locator(f'[data-mission="{m}"]').inner_text() or '转向' in pg.locator(f'[data-mission="{m}"]').inner_text() for m in ['occupy','kill','survive']))
    pg.click('#btn-ach'); pg.wait_for_timeout(500)
    chk('ach panel 12 rows', pg.locator('.lb-row').count()==12)
    pg.screenshot(path=ROOT+'/shots/qa-91-ach.png')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    pg.click('#btn-skins'); pg.wait_for_timeout(500)
    chk('skin skill texts 12', pg.locator('.tile .skill').count()==12)
    pg.screenshot(path=ROOT+'/shots/qa-92-skins-skill.png')
    coins_before=st()['coins']
    pg.click('[data-skin="2"]'); pg.wait_for_timeout(500)  # 猎手 150币
    s1=st(); chk('buy hunter skin equip+deduct', s1['skin']==2 and s1['coins']==coins_before-150, str(s1))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400)
    chk('title skill line hunter', '划转82%' in pg.locator('.skill-line').inner_text(), pg.locator('.skill-line').inner_text())
    pg.click('[data-mission="kill"]'); pg.wait_for_timeout(300)
    pg.click('#btn-start'); pg.wait_for_timeout(800)
    chk('playing boost hud', st()['state']=='playing' and '墨扩+40%' in pg.locator('#mission').inner_text(), pg.locator('#mission').inner_text())
    # 白盒灌领地到 3%+ 触发构筑（真点选卡）
    pg.evaluate("""() => { const g=window.__ink.game; let n=0;
      for(let y=20;y<70&&n<1200;y++)for(let x=20;x<70&&n<1200;x++){const c=y*180+x;
        if(g.owner[c]===-1){g.setOwner(c,0);n++;}} g.checkDraft(); }""")
    pg.wait_for_timeout(600)
    chk('draft panel 3 cards', pg.locator('[data-buff]').count()==3 and st()['state']=='draft', str(st()))
    pg.screenshot(path=ROOT+'/shots/qa-93-draft.png')
    buff=pg.locator('[data-buff]').first.get_attribute('data-buff')
    pg.locator('[data-buff]').first.click(); pg.wait_for_timeout(600)
    s2=st(); chk('draft picked resumes', s2['state']=='playing' and s2['buffs'].get(buff,0)>=1, f"{buff} {s2['buffs']}")
    # 护尾: 白盒上护尾后真杀一次应存活, 再杀进死亡面板
    pg.evaluate("window.__ink.game.applyBuff('shield')")
    pg.evaluate('window.__ink.killPlayer()'); pg.wait_for_timeout(700)
    chk('shield blocks cut', st()['state']=='playing' and st()['player']['alive'], str(st()))
    pg.evaluate('window.__ink.killPlayer()'); pg.wait_for_selector('#btn-revive',timeout=6000)
    chk('second cut death panel', pg.locator('#btn-revive').count()==1)
    # 成就防重复发: 刷新后金币不变(死亡未结算)
    c_before=st()['coins']; pg.reload(); pg.wait_for_timeout(3200)
    chk('ach no double grant on reload', st()['coins']==c_before, f"{c_before}->{st()['coins']}")
    for label,args in ([] if os.environ.get('QA_SKIP_SIM') else [('first-serious','40,true,false'),('nonfirst-serious','40,false,false'),('expert','40,false,true')]):
        sim=pg.evaluate(f'window.__ink.simulate({args})'); print('SIM',label,sim,flush=True)
        chk('sim sane '+label, sim['avgPeak']>8 and sim['missionAny']>0.3)
    b.close()
print('PAGEERRORS',errs); print(f"TOTAL {sum(R)}/{len(R)} pass")
sys.exit(1 if not all(R) or errs else 0)
