"""임시 드래그 검증 하니스 생성기.

index.html을 그대로 쓰고, 테스트 훅과 테스트 스크립트만 덧붙여 test-drag.html / test-phone.html을 만든다.
검증이 끝나면 이 파일과 test-*.html은 지운다.
"""
import sys

SRC = 'index.html'
HOOK = """  /* 테스트 하니스 전용 훅(배포본 index.html에는 넣지 않는다) */
  window.__TEST = {S:S, mk:mk, startBuild:startBuild, setPlan:function(o){ PLAN = cleanPlan(Object.assign({}, PLAN, o)); }};
})();"""

SCRIPT = r"""
<pre id="tlog" aria-hidden="true" style="position:fixed;left:-9999px;top:0;width:10px;height:10px;overflow:hidden;margin:0;font:11px monospace">test harness</pre>
<script>
(function(){
  var T = window.__TEST, out = [];
  function log(s){ out.push(s); var p = document.getElementById('tlog'); if (p) p.textContent = out.join('\n'); document.title = String(s).slice(0, 110); }
  window.addEventListener('error', function(e){ log('ERROR ' + e.message); });
  function wait(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  function pev(el, type, x, y, pid, pt){
    el.dispatchEvent(new PointerEvent(type, {bubbles:true, cancelable:true, composed:true, pointerId:pid, pointerType:pt, isPrimary:true, clientX:x, clientY:y, button:(type==='pointerup'?-1:0), buttons:(type==='pointerup'?0:1)}));
  }
  function gi(){
    var g = document.querySelector('.ghost'); if (!g) return {present:false};
    var cs = getComputedStyle(g), b = g.getBoundingClientRect();
    var others = [].slice.call(document.body.children).filter(function(n){ return n !== g; }).map(function(n){ var z = getComputedStyle(n).zIndex; return z === 'auto' ? -999999 : (parseInt(z, 10) || 0); });
    return {present:true, text:(g.textContent||'').trim().slice(0,4), rect:[Math.round(b.x),Math.round(b.y),Math.round(b.width),Math.round(b.height)],
      center:[Math.round(b.x + b.width/2), Math.round(b.y + b.height/2)], op:cs.opacity, vis:cs.visibility, z:cs.zIndex,
      maxOtherZ: Math.max.apply(null, others.concat([-999999])), pos:cs.position, inBody: g.parentNode === document.body,
      lifted: !!document.querySelector('.tray .tile.lifted'), snap: g.classList.contains('snap')};
  }
  function run(mode){
    var pt = mode === 'mouse' ? 'mouse' : 'touch';
    if (mode === 'easy') T.setPlan({set:true, place:'tap'});
    else T.setPlan({set:true, place:''});   /* 그 밖에는 끌어서 놓기(기본) */
    T.S.m = T.mk('빵', '🍞'); T.startBuild('asm1');
    return wait(1000).then(function(){
      var ch = 'ㅏ';
      var tiles = [].slice.call(document.querySelectorAll('.tray .tile'));
      var tile = tiles.filter(function(t){ return (t.childNodes[0] && String(t.childNodes[0].nodeValue).trim()) === ch; })[0];
      var slot = document.querySelector('.slot[data-ch="' + ch + '"]');
      if (!tile || !slot){ log('NO TILE/SLOT tiles=' + tiles.length); return; }
      log('MODE=' + mode + ' pointerType=' + pt + ' tile=' + tile.getAttribute('aria-label') + ' slotIndex=' + slot.getAttribute('data-i'));
      var a = tile.getBoundingClientRect();
      var b = slot.getBoundingClientRect();
      if (mode === 'offdrop'){ var tr = document.querySelector('.tray').getBoundingClientRect(); b = {left: tr.left + tr.width/2, top: tr.top + tr.height/2, width: 0, height: 0}; }
      var x0 = a.left + a.width/2, y0 = a.top + a.height/2, x1 = b.left + b.width/2, y1 = b.top + b.height/2;
      log('tileCenter=' + Math.round(x0) + ',' + Math.round(y0) + ' slotCenter=' + Math.round(x1) + ',' + Math.round(y1) + ' viewport=' + window.innerWidth + 'x' + window.innerHeight);
      pev(tile, 'pointerdown', x0, y0, 7, pt);
      var chain = Promise.resolve();
      [1,2,3,4,5,6].forEach(function(i){
        chain = chain.then(function(){
          var mx = x0 + (x1 - x0) * i / 6, my = y0 + (y1 - y0) * i / 6;
          pev(tile, 'pointermove', mx, my, 7, pt);
          return wait(70).then(function(){
            var g = gi();
            log('step' + i + ' ptr=' + Math.round(mx) + ',' + Math.round(my) + ' ghostCenter=' + JSON.stringify(g.center || null) + ' dy=' + (g.center ? g.center[1] - Math.round(my) : 'NA') + ' snap=' + g.snap + ' over=' + (document.querySelector('.slot.over') ? document.querySelector('.slot.over').getAttribute('data-i') : 'none'));
          });
        });
      });
      return chain.then(function(){
        pev(tile, 'pointermove', x1, y1, 7, pt);
        return wait(250);
      }).then(function(){
        log('HOLDING ' + JSON.stringify(gi()));
        return wait(11000);
      }).then(function(){
        log('beforeUp ' + JSON.stringify(gi()) + ' slotOver=' + (document.querySelector('.slot.over') ? document.querySelector('.slot.over').getAttribute('data-i') : 'none'));
        pev(tile, 'pointerup', x1, y1, 7, pt);
        return wait(800);
      }).then(function(){
        var after = document.querySelector('.slot[data-ch="' + ch + '"]');
        log('DONE ghostAfter=' + JSON.stringify(gi()) + ' slotClass=' + (after ? after.className : 'gone') + ' preview=' + (document.querySelector('.preview') ? document.querySelector('.preview').textContent : '') + ' trayTiles=' + [].slice.call(document.querySelectorAll('.tray .tile')).map(function(t){ return t.getAttribute('aria-label'); }).join('|') + ' overLeft=' + document.querySelectorAll('.slot.over').length);
        document.title = 'DONE ' + mode;
      });
    }).catch(function(e){ log('FAIL ' + (e && e.message)); });
  }
  window.addEventListener('load', function(){
    setTimeout(function(){ run((location.hash || '#touch').slice(1)); }, 700);
  });
})();
</script>
"""

PHONE = """<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1">
<title>phone test</title><style>body{margin:0;background:#333;font:12px monospace;color:#eee}iframe{width:390px;height:844px;border:0;background:#fff;display:block;margin:8px auto}</style></head>
<body><iframe src="test-drag.html#touch"></iframe></body></html>"""


def main():
    src = open(SRC).read()
    idx = src.rstrip().rfind('})();')
    assert idx > 0
    out = src[:idx] + HOOK + src[idx + len('})();'):]
    out = out.replace('</body></html>', SCRIPT + '</body></html>')
    open('test-drag.html', 'w').write(out)
    open('test-phone.html', 'w').write(PHONE)
    print('wrote test-drag.html and test-phone.html')


if __name__ == '__main__':
    main()
