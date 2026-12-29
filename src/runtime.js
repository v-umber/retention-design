/* Minimal runtime for the exported prototype screens.
   Each screen is a component: an HTML template (sc-if / sc-for / dc-import / {{path}})
   plus a class with renderVals() and setState(). Re-renders are patched with morphdom. */
(function () {
  'use strict';
  var SRC = window.DC_COMPONENTS; // { Name: { style, tpl, code } }
  var styled = {};
  var classes = {};

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (upd, cb) {
    var inst = this;
    var next = typeof upd === 'function' ? upd(inst.state, inst.props) : upd;
    if (next) inst.state = Object.assign({}, inst.state, next);
    if (cb) (inst.__cbs || (inst.__cbs = [])).push(cb);
    if (!inst.__queued) {
      inst.__queued = true;
      Promise.resolve().then(function () { inst.__queued = false; render(inst); });
    }
  };
  window.DCLogic = DCLogic;

  function getClass(name) {
    if (classes[name]) return classes[name];
    var c = SRC[name];
    if (!c) throw new Error('Unknown screen component: ' + name);
    if (!styled[name] && c.style) {
      var st = document.createElement('style');
      st.setAttribute('data-dc', name);
      st.textContent = c.style;
      document.head.appendChild(st);
    }
    styled[name] = true;
    classes[name] = new Function('DCLogic', c.code + '\n;return Component;')(DCLogic);
    return classes[name];
  }

  function get(scope, p) {
    return p.trim().split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, scope);
  }
  function esc(v) {
    return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function findClose(s, tag, from) {
    var re = new RegExp('<' + tag + '\\b|</' + tag + '>', 'g'), d = 1, m;
    re.lastIndex = from;
    while ((m = re.exec(s))) { if (m[0][1] === '/') { if (--d === 0) return m.index; } else d++; }
    throw new Error('unclosed ' + tag);
  }
  var BOOL = /^(checked|disabled|selected|readonly|hidden|required|open|multiple|autofocus)$/i;

  // ctx: { handlers: [], kids: [] }
  function subst(t, scope, ctx) {
    t = t.replace(/\s(on[A-Z]\w*)="\{\{([^}]*)\}\}"/g, function (_, ev, p) {
      var fn = get(scope, p);
      if (typeof fn !== 'function') return '';
      ctx.handlers.push(fn);
      return ' data-on-' + ev.slice(2).toLowerCase() + '="' + (ctx.handlers.length - 1) + '"';
    });
    t = t.replace(/\s([a-zA-Z-]+)="\{\{([^}]*)\}\}"/g, function (all, a, p) {
      if (!BOOL.test(a)) return all;
      var v = get(scope, p);
      return v && v !== 'false' ? ' ' + a : '';
    });
    return t.replace(/\{\{([^}]*)\}\}/g, function (_, p) { var v = get(scope, p); return v == null ? '' : esc(v); });
  }
  function expand(s, scope, ctx) {
    var out = '', i = 0, re = /<(sc-for|sc-if|dc-import)\b([^>]*)>/g, m;
    while ((m = re.exec(s))) {
      out += subst(s.slice(i, m.index), scope, ctx);
      var tag = m[1], attrs = m[2];
      if (tag === 'dc-import') {
        var props = {}, name = '', am, are = /([a-zA-Z$_:-]+)="([^"]*)"/g;
        while ((am = are.exec(attrs))) {
          var k = am[1], raw = am[2];
          if (k === 'name') { name = raw; continue; }
          if (/^hint-/.test(k)) continue;
          var whole = raw.match(/^\{\{([^}]*)\}\}$/);
          props[k] = whole ? get(scope, whole[1]) : raw.replace(/\{\{([^}]*)\}\}/g, function (_, p) { var v = get(scope, p); return v == null ? '' : v; });
        }
        ctx.kids.push({ name: name, props: props });
        out += '<div data-dc-host="' + (ctx.kids.length - 1) + '" data-dc-name="' + esc(name) + '" style="display:contents"></div>';
        var close = s.indexOf('</dc-import>', re.lastIndex);
        i = close + 12; re.lastIndex = i; continue;
      }
      var close2 = findClose(s, tag, re.lastIndex), inner = s.slice(re.lastIndex, close2);
      var vm = attrs.match(/(?:value|list)="\{\{([^}]*)\}\}"/);
      if (tag === 'sc-if') { if (vm && get(scope, vm[1])) out += expand(inner, scope, ctx); }
      else {
        var list = (vm && get(scope, vm[1])) || [], asm = attrs.match(/as="([^"]*)"/), as = asm ? asm[1] : 'item';
        for (var j = 0; j < list.length; j++) { var sc = Object.create(scope); sc[as] = list[j]; out += expand(inner, sc, ctx); }
      }
      i = close2 + tag.length + 3; re.lastIndex = i;
    }
    return out + subst(s.slice(i), scope, ctx);
  }

  // Mark inputs whose value/checked come from state, so re-renders leave the others alone.
  function prep(tpl) {
    tpl = tpl.replace(/<(input|select)\b([^>]*)>/g, function (all, tg, a) {
      var f = (/\svalue="\{\{/.test(a) ? 'v' : '') + (/\schecked="\{\{/.test(a) ? 'c' : '');
      return f ? '<' + tg + ' data-dc-bound="' + f + '"' + a + '>' : all;
    });
    return tpl.replace(/<textarea\b([^>]*)>(\s*\{\{)/g, '<textarea data-dc-bound="v"$1>$2');
  }

  function withDefaults(name, props) {
    var spec = SRC[name].props || {}, out = {};
    Object.keys(spec).forEach(function (k) { if (k[0] !== '$' && 'default' in spec[k]) out[k] = spec[k]['default']; });
    Object.keys(props || {}).forEach(function (k) {
      var v = props[k];
      if (spec[k] && spec[k].editor === 'number' && typeof v === 'string' && v !== '' && !isNaN(+v)) v = +v;
      if (spec[k] && spec[k].editor === 'boolean' && typeof v === 'string') v = v === 'true';
      out[k] = v;
    });
    return out;
  }

  function mount(host, name, props) {
    props = withDefaults(name, props);
    var C = getClass(name);
    var inst = new C(props);
    inst.__name = name;
    inst.__host = host;
    inst.__tpl = SRC[name].__prepped || (SRC[name].__prepped = prep(SRC[name].tpl));
    host.__dc = inst;
    render(inst);
    return inst;
  }

  function sameProps(a, b) {
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var i = 0; i < ka.length; i++) if (a[ka[i]] !== b[ka[i]]) return false;
    return true;
  }

  function render(inst) {
    var ctx = { handlers: [], kids: [] };
    var vals = inst.renderVals() || {};
    var html = expand(inst.__tpl, vals, ctx);
    inst.__handlers = ctx.handlers;
    var host = inst.__host;
    var next = host.cloneNode(false);
    next.innerHTML = html;
    if (!inst.__mounted) {
      while (host.firstChild) host.removeChild(host.firstChild);
      while (next.firstChild) host.appendChild(next.firstChild);
      inst.__mounted = true;
    } else {
      window.morphdom(host, next, {
        childrenOnly: true,
        onBeforeElUpdated: function (from, to) {
          if (from !== host && from.hasAttribute && from.hasAttribute('data-dc-host')) {
            var k = ctx.kids[+to.getAttribute('data-dc-host')];
            var child = from.__dc;
            from.setAttribute('data-dc-host', to.getAttribute('data-dc-host'));
            if (child && child.__name === k.name) {
              var np = withDefaults(k.name, k.props); if (!sameProps(child.props, np)) { child.props = np; render(child); }
              return false;
            }
            while (from.firstChild) from.removeChild(from.firstChild);
            from.__dc = null;
            return true;
          }
          var tg = from.tagName;
          if (tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT') {
            var b = to.getAttribute('data-dc-bound') || '';
            if (b.indexOf('v') < 0 && from.type !== 'checkbox' && from.type !== 'radio') to.value = from.value;
            if (b.indexOf('c') < 0 && (from.type === 'checkbox' || from.type === 'radio')) to.checked = from.checked;
          }
          if (from.isEqualNode(to)) return false;
          return true;
        },
        onBeforeNodeDiscarded: function () { return true; }
      });
    }
    // mount new child hosts that belong to this component (not nested ones)
    var hosts = host.querySelectorAll('[data-dc-host]');
    for (var i = 0; i < hosts.length; i++) {
      var h = hosts[i];
      if (h.__dc) continue;
      var owner = h.parentElement && h.parentElement.closest('[data-dc-host],[data-dc-root]');
      if (owner !== host) continue;
      var k = ctx.kids[+h.getAttribute('data-dc-host')];
      if (k) mount(h, k.name, k.props);
    }
    var cbs = inst.__cbs; inst.__cbs = null;
    if (cbs) cbs.forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
  }

  // Event delegation: React-like names mapped to native events.
  function ownerOf(el) {
    var h = el.closest('[data-dc-host],[data-dc-root]');
    return h && h.__dc;
  }
  function dispatch(native, names) {
    var stopped = false;
    for (var el = native.target; el && el.nodeType === 1; el = el.parentElement) {
      for (var n = 0; n < names.length; n++) {
        var id = el.getAttribute('data-on-' + names[n]);
        if (id == null) continue;
        var inst = ownerOf(el.hasAttribute('data-dc-host') ? el.parentElement : el);
        var fn = inst && inst.__handlers && inst.__handlers[+id];
        if (!fn) continue;
        var cur = el;
        var ev = new Proxy(native, {
          get: function (t, p) {
            if (p === 'currentTarget') return cur;
            if (p === 'nativeEvent') return t;
            if (p === 'stopPropagation') return function () { stopped = true; t.stopPropagation(); };
            var v = t[p];
            return typeof v === 'function' ? v.bind(t) : v;
          }
        });
        try { fn(ev); } catch (e) { console.error(e); }
      }
      if (stopped) break;
    }
  }
  function isToggle(t) { return t && (t.type === 'checkbox' || t.type === 'radio' || t.tagName === 'SELECT' || t.type === 'file'); }
  function listen(root) {
    root.addEventListener('click', function (e) {
      dispatch(e, ['click']);
      var a = e.target.closest && e.target.closest('a[href="#"]');
      if (a) e.preventDefault();
    });
    root.addEventListener('mousedown', function (e) { dispatch(e, ['mousedown']); });
    root.addEventListener('keydown', function (e) { dispatch(e, ['keydown']); });
    root.addEventListener('input', function (e) { dispatch(e, isToggle(e.target) ? ['input'] : ['input', 'change']); });
    root.addEventListener('change', function (e) { if (isToggle(e.target)) dispatch(e, ['change']); });
    root.addEventListener('focusin', function (e) { dispatch(e, ['focus']); });
    root.addEventListener('focusout', function (e) { dispatch(e, ['blur']); });
    root.addEventListener('paste', function (e) { dispatch(e, ['paste']); });
    root.addEventListener('submit', function (e) { dispatch(e, ['submit']); });
  }

  window.DC_start = function (name, root) {
    root.setAttribute('data-dc-root', '');
    listen(root);
    try { mount(root, name, {}); }
    catch (e) {
      console.error(e);
      root.innerHTML = '<p style="font:14px sans-serif;padding:24px">This screen could not be shown.</p>';
    }
  };
})();
