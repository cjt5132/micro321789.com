/* 三维智控官网脚本:导航、进场动画、首屏演示、联动演示、定时图上的「现在」、最新固件版本。
   不依赖任何库;脚本出错时页面内容照常可读。 */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var narrowQuery = window.matchMedia ? window.matchMedia('(max-width: 720px)') : { matches: false };

  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $all(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------- 页脚年份 ---------- */
  $all('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });

  /* ---------- 顶部导航 ---------- */
  var header = $('#siteHeader');
  var navToggle = $('.nav-toggle');
  function onScroll() {
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  function setNavOpen(open) {
    if (!header || !navToggle) return;
    header.classList.toggle('is-open', open);
    navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    navToggle.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
    var use = $('use', navToggle);
    if (use) use.setAttribute('href', open ? '#i-close' : '#i-menu');
  }
  if (navToggle) {
    navToggle.addEventListener('click', function () {
      setNavOpen(!header.classList.contains('is-open'));
    });
    $all('#siteNav a').forEach(function (a) {
      a.addEventListener('click', function () { setNavOpen(false); });
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setNavOpen(false);
    });
  }

  /* ---------- 进场动画 ----------
     reveal-ready 由 <head> 里的脚本加上;本脚本来得太晚、它已经被撤掉时,不再做动画 */
  if (root.classList.contains('reveal-ready') && 'IntersectionObserver' in window) {
    window.__revealOn = true;
    var revealIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          revealIo.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    $all('.reveal').forEach(function (el) { revealIo.observe(el); });
  }

  /* ---------- 首屏演示 ---------- */
  var stage = $('#demo');
  if (stage) initDemo(stage);

  function fmtRemaining(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec >= 3600) return Math.floor(sec / 3600) + 'h' + pad2(Math.floor(sec % 3600 / 60)) + 'm';
    if (sec >= 60) return Math.floor(sec / 60) + 'm' + pad2(sec % 60) + 's';
    return sec + 's';
  }

  function initDemo(stage) {
    var cards = $all('.ph-card', stage);
    var relays = $all('.relay', stage);
    var onCountEl = $('[data-on-count]', stage);
    var live = $('#demoLive');
    var svg = $('.link-svg', stage);
    var routes = { cloud: $('#routeCloud'), lan: $('#routeLan') };
    var packetTpl = $('.packet', stage);
    var barDots = $all('.lb-dot', stage);
    var inFlight = 0;

    // 每一路:名字、最长开启秒数(0 = 不自动关)、初始状态
    var now = Date.now();
    var chans = [
      { name: '喂食器', maxSec: 3 },
      { name: '增氧泵', maxSec: 0, on: true },
      { name: '照明灯', maxSec: 14 * 3600, on: true, remain: 6 * 3600 + 12 * 60 + 40 },
      { name: '过滤器', maxSec: 0, on: true },
      { name: '加热棒', maxSec: 4 * 3600 },
      { name: '换水泵', maxSec: 10 * 60 }
    ].map(function (c) {
      c.on = !!c.on;
      c.pending = false;
      c.offAt = c.on && c.maxSec ? now + (c.remain || c.maxSec) * 1000 : null;
      return c;
    });

    function render(i) {
      var c = chans[i];
      var card = cards[i];
      if (!card) return;
      var shownOn = c.pending ? c.target : c.on;
      card.classList.toggle('is-on', shownOn);
      card.setAttribute('aria-pressed', shownOn ? 'true' : 'false');
      $('.ph-pill', card).textContent = shownOn ? 'ON' : 'OFF';
      var status = $('.ph-status', card);
      status.classList.remove('is-count', 'is-pending');
      if (c.pending) {
        status.textContent = '发送中…';
        status.classList.add('is-pending');
      } else if (c.on && c.offAt) {
        status.textContent = '在线 · 自动关 ' + fmtRemaining((c.offAt - Date.now()) / 1000);
        status.classList.add('is-count');
      } else {
        status.textContent = '在线';
      }
      card.setAttribute('aria-label', c.name + (shownOn ? ',已打开' : ',已关闭') + (c.pending ? ',发送中' : ''));
      if (onCountEl) {
        onCountEl.textContent = String(chans.filter(function (x) { return x.pending ? x.target : x.on; }).length);
      }
    }

    function setRelay(i, on) {
      var r = relays[i];
      if (!r) return;
      r.classList.toggle('is-on', on);
      r.classList.remove('is-click');
      void r.offsetWidth; // 重新触发动画
      r.classList.add('is-click');
    }

    function mode() { return stage.getAttribute('data-mode') === 'lan' ? 'lan' : 'cloud'; }

    function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

    // 动画:一个小圆点沿连线走一趟。dir = 'send'(手机 → 设备)或 'report'(设备 → 手机)
    function travel(dir) {
      var duration = mode() === 'cloud' ? 760 : 320;
      if (reduceMotion) return wait(duration / 2);
      inFlight++;
      stage.classList.add('is-busy');
      var done = function () {
        inFlight--;
        if (inFlight <= 0) { inFlight = 0; stage.classList.remove('is-busy'); }
      };
      var p = narrowQuery.matches ? travelBar(dir, duration) : travelSvg(dir, duration);
      return p.then(done, done);
    }

    function travelSvg(dir, duration) {
      var path = routes[mode()];
      if (!svg || !path || !packetTpl || !path.getTotalLength) return wait(duration);
      var len = path.getTotalLength();
      var dot = packetTpl.cloneNode(false);
      dot.classList.add('is-live');
      if (dir === 'report') dot.classList.add('is-report');
      // 圆点放在云节点下面,经过云端时被"接住"一下
      svg.insertBefore(dot, $('.cloud-node', svg));
      return new Promise(function (resolve) {
        var start = null;
        function frame(ts) {
          if (start === null) start = ts;
          var t = Math.min(1, (ts - start) / duration);
          var k = ease(t);
          var pt = path.getPointAtLength(len * (dir === 'send' ? k : 1 - k));
          dot.setAttribute('cx', pt.x.toFixed(2));
          dot.setAttribute('cy', pt.y.toFixed(2));
          if (t < 1) requestAnimationFrame(frame);
          else { dot.remove(); resolve(); }
        }
        requestAnimationFrame(frame);
      });
    }

    function travelBar(dir, duration) {
      if (barDots.length < 2) return wait(duration);
      var order = dir === 'send' ? [0, 1] : [1, 0];
      var half = duration / 2;
      function leg(idx) {
        var track = barDots[idx].parentNode;
        var dot = barDots[idx].cloneNode(false);
        if (dir === 'report') dot.classList.add('is-report');
        track.appendChild(dot);
        dot.style.opacity = '1';
        return new Promise(function (resolve) {
          var start = null;
          function frame(ts) {
            if (start === null) start = ts;
            var t = Math.min(1, (ts - start) / half);
            var k = ease(t);
            dot.style.left = ((dir === 'send' ? k : 1 - k) * 100).toFixed(2) + '%';
            if (t < 1) requestAnimationFrame(frame);
            else { dot.remove(); resolve(); }
          }
          requestAnimationFrame(frame);
        });
      }
      return leg(order[0]).then(function () { return leg(order[1]); });
    }

    function announce(text) {
      if (live) live.textContent = text;
    }

    function markTouched() { stage.classList.add('is-touched'); }

    // 点开关:先改显示(和小程序一样),命令送到设备,继电器动作,设备回报后显示确认的状态
    function toggle(i) {
      var c = chans[i];
      if (c.pending) return;
      markTouched();
      c.pending = true;
      c.target = !c.on;
      render(i);
      travel('send').then(function () {
        c.on = c.target;
        c.offAt = c.on && c.maxSec ? Date.now() + c.maxSec * 1000 : null;
        setRelay(i, c.on);
        return travel('report');
      }).then(function () {
        c.pending = false;
        $('.ph-last', cards[i]).textContent = '刚刚';
        render(i);
        announce(c.name + (c.on ? '已打开' : '已关闭') + (c.offAt ? ',' + fmtRemaining(c.maxSec) + ' 后自动关' : ''));
      });
    }

    // 到点自动关是设备自己做的:先断开继电器,再回报给手机
    function autoOff(i) {
      var c = chans[i];
      c.pending = true;
      c.target = true; // 回报到达前手机上还显示开着
      c.offAt = null;
      setRelay(i, false);
      travel('report').then(function () {
        c.on = false;
        c.pending = false;
        $('.ph-last', cards[i]).textContent = '刚刚';
        render(i);
        announce(c.name + '到点自动关了');
      });
    }

    cards.forEach(function (card, i) {
      card.addEventListener('click', function () { toggle(i); });
    });

    $all('.seg button', stage).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var m = btn.getAttribute('data-mode');
        stage.setAttribute('data-mode', m);
        $all('.seg button', stage).forEach(function (b) {
          b.setAttribute('aria-checked', b === btn ? 'true' : 'false');
        });
        markTouched();
      });
    });

    chans.forEach(function (c, i) { render(i); });

    setInterval(function () {
      var t = Date.now();
      chans.forEach(function (c, i) {
        if (c.pending) return;
        if (c.on && c.offAt) {
          if (t >= c.offAt) autoOff(i);
          else render(i);
        }
      });
    }, 250);
  }

  /* ---------- 联动规则演示 ---------- */
  var ruleDemo = $('#ruleDemo');
  if (ruleDemo) initRuleDemo(ruleDemo);

  function initRuleDemo(box) {
    var nodes = $all('.chain-node', box);
    var feedChip = $('[data-dev="feed"]', box);
    var progress = $('.chain-progress', box);
    var btn = $('.chain-play', box);
    var running = false;

    function reset() {
      nodes.forEach(function (n) { n.classList.remove('is-active', 'is-done'); });
      if (feedChip) feedChip.classList.remove('is-on');
      if (progress) { progress.style.transition = 'none'; progress.style.width = '0'; }
    }

    function activate(idx) {
      nodes.forEach(function (n, j) {
        n.classList.toggle('is-active', j === idx);
        n.classList.toggle('is-done', j < idx);
      });
    }

    function play() {
      if (running) return;
      running = true;
      if (btn) btn.disabled = true;
      reset();
      activate(0);
      if (feedChip) feedChip.classList.add('is-on');
      wait(900).then(function () {
        activate(1);
        return wait(1000);
      }).then(function () {
        activate(2);
        if (progress) {
          void progress.offsetWidth;
          progress.style.transition = reduceMotion ? 'none' : 'width 2.4s linear';
          progress.style.width = '100%';
        }
        return wait(reduceMotion ? 600 : 2500);
      }).then(function () {
        nodes.forEach(function (n) { n.classList.remove('is-active'); n.classList.add('is-done'); });
        return wait(1600);
      }).then(function () {
        reset();
        running = false;
        if (btn) btn.disabled = false;
      });
    }

    if (btn) btn.addEventListener('click', play);

    // 第一次滚到这里时自动演示一遍
    if ('IntersectionObserver' in window && !reduceMotion) {
      var io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) {
          io.disconnect();
          setTimeout(play, 500);
        }
      }, { threshold: 0.6 });
      io.observe(box);
    }
  }

  /* ---------- 定时图:标出北京时间的「现在」 ---------- */
  var nowLine = $('.dp-now');
  var nowLabelWrap = $('.dp-now-label');
  var nowLabel = $('[data-now-label]');
  function updateNow() {
    var d = new Date();
    var bj = new Date(d.getTime() + d.getTimezoneOffset() * 60000 + 8 * 3600000);
    var h = bj.getHours() + bj.getMinutes() / 60;
    if (nowLine) {
      nowLine.style.setProperty('--t', h.toFixed(3));
      nowLine.hidden = false;
    }
    if (nowLabel) nowLabel.textContent = bj.getHours() + ':' + pad2(bj.getMinutes());
    if (nowLabelWrap) nowLabelWrap.hidden = false;
  }
  if (nowLine) {
    updateNow();
    setInterval(updateNow, 30000);
  }

  /* ---------- 小程序码:没放图片时显示「微信搜索」提示 ---------- */
  var qr = $('#mpQr');
  if (qr) {
    var qrImg = $('img', qr);
    var checkQr = function () {
      if (!qrImg || (qrImg.complete && qrImg.naturalWidth === 0)) qr.classList.add('is-missing');
    };
    if (qrImg) {
      qrImg.addEventListener('error', checkQr);
      qrImg.addEventListener('load', checkQr);
    }
    checkQr();
  }

  /* ---------- 安卓安装包:文件还没放上来时,按钮显示「即将提供」 ---------- */
  var apkBtn = $('a[data-store="android"]');
  if (apkBtn && window.fetch && location.protocol !== 'file:') {
    fetch(apkBtn.getAttribute('href'), { method: 'HEAD', cache: 'no-store' }).then(function (res) {
      if (!res.ok) markApkSoon();
    }).catch(function () { /* 网络问题时保留按钮 */ });
  }
  function markApkSoon() {
    var span = doc.createElement('span');
    span.className = 'store-btn is-soon';
    span.setAttribute('data-store', 'android');
    span.innerHTML = apkBtn.innerHTML;
    var label = span.querySelector('span');
    if (label) label.innerHTML = '<small>安卓手机</small>即将提供';
    apkBtn.parentNode.replaceChild(span, apkBtn);
  }

  /* ---------- 最新固件版本(GitHub Release),取不到就显示页面里写好的 ---------- */
  var fwVersion = $('[data-fw-version]');
  var fwDate = $('[data-fw-date]');
  if (fwVersion && window.fetch) {
    var CACHE_KEY = 'sw_fw_latest';
    var applyRelease = function (rel) {
      if (!rel || !rel.tag) return;
      fwVersion.textContent = 'v' + rel.tag.replace(/^fw-/, '').replace(/^v/, '');
      if (fwDate && rel.date) fwDate.textContent = rel.date + ' 发布';
    };
    var cached = null;
    try { cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { cached = null; }
    if (cached) {
      applyRelease(cached);
    } else {
      var ctrl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 6000);
      fetch('https://api.github.com/repos/cjt5132/autofeed_firmware/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' },
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        return res.ok ? res.json() : null;
      }).then(function (data) {
        clearTimeout(timer);
        if (!data || !data.tag_name) return;
        var date = '';
        if (data.published_at) {
          var p = new Date(data.published_at);
          var bj = new Date(p.getTime() + p.getTimezoneOffset() * 60000 + 8 * 3600000);
          date = bj.getFullYear() + '-' + pad2(bj.getMonth() + 1) + '-' + pad2(bj.getDate());
        }
        var rel = { tag: data.tag_name, date: date };
        try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(rel)); } catch (e) { /* 隐私模式 */ }
        applyRelease(rel);
      }).catch(function () { clearTimeout(timer); });
    }
  }
})();
