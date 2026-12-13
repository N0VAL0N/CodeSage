/**
 * Скрипт, который живёт внутри предпросмотра.
 *
 * Почему строка, а не модуль: iframe имеет `sandbox="allow-scripts"` и
 * непрозрачный origin — импортировать наш бандл он не может, поэтому мост
 * вставляется в документ текстом. Здесь только чтение DOM и три примитива
 * (клик, ввод, прокрутка к якорю): решение, что делать, принимает harness, а
 * не этот код.
 *
 * `String.raw` — чтобы `\s` в регулярках не съедался шаблонной строкой.
 */
export const PREVIEW_BRIDGE_SCRIPT = String.raw`
(function () {
  var REQ = 'codesage-dom-req';
  var RES = 'codesage-dom-res';
  var REF = 'data-cs-ref';
  var MAX_NODES = 400;
  var TEXT_LIMIT = 120;
  var POLL_MS = 50;
  // Счётчик не сбрасывается: номер узла — это его личность на время жизни
  // документа. Иначе после первого клика нумерация сдвинулась бы и шаг с [15]
  // попал бы в другой элемент — молча и неверно.
  var refCounter = 0;

  function norm(value) { return (value || '').replace(/\s+/g, ' ').trim(); }

  function assignRef(el) {
    var existing = el.getAttribute(REF);
    if (existing) return Number(existing);
    refCounter += 1;
    el.setAttribute(REF, String(refCounter));
    return refCounter;
  }

  function nodeText(el) {
    var value = norm(el.innerText || el.textContent);
    return value.length > TEXT_LIMIT ? value.slice(0, TEXT_LIMIT) : value;
  }

  function visible(el) {
    try {
      var view = el.ownerDocument.defaultView;
      if (!view) return true;
      var style = view.getComputedStyle(el);
      if (!style || style.display === 'none' || style.visibility === 'hidden') return false;
      var rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch (error) { return true; }
  }

  function attrsOf(el) {
    var tag = el.tagName.toLowerCase();
    var out = {};
    if (el.id) out.id = el.id;
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      var type = (el.getAttribute('type') || '').toLowerCase();
      if (type) out.type = type;
      if (el.getAttribute('placeholder')) out.placeholder = el.getAttribute('placeholder');
      if (el.getAttribute('name')) out.name = el.getAttribute('name');
      if (el.disabled) out.disabled = 'true';
      var value = typeof el.value === 'string' ? el.value : '';
      if (value) out.value = type === 'password' ? '***' : value.slice(0, 40);
    }
    if (el.getAttribute('role')) out.role = el.getAttribute('role');
    if (el.getAttribute('aria-label')) out.label = el.getAttribute('aria-label');
    if (tag === 'a') {
      var href = el.getAttribute('href') || '';
      if (href) out.href = href.slice(0, 60);
    }
    return out;
  }

  function isInteractive(el) {
    var tag = el.tagName.toLowerCase();
    if (tag === 'button' || tag === 'a' || tag === 'input' || tag === 'select' || tag === 'textarea') return true;
    var role = el.getAttribute('role');
    if (role === 'button' || role === 'tab' || role === 'link') return true;
    return el.getAttribute('tabindex') === '0';
  }

  function snapshot() {
    var nodes = [];
    var total = 0;
    var body = document.body;
    if (!body) return { nodes: nodes, total: 0, truncated: false, lang: '' };

    function walk(el, depth) {
      if (!el || el.nodeType !== 1) return;
      var tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template') return;
      if (el !== body && !visible(el)) return;
      total += 1;
      if (nodes.length >= MAX_NODES) return;
      var ref = el === body ? 0 : assignRef(el);
      nodes.push({
        depth: depth,
        ref: ref,
        tag: tag,
        text: nodeText(el),
        interactive: isInteractive(el),
        attrs: attrsOf(el)
      });
      var children = el.children;
      for (var i = 0; i < children.length; i += 1) walk(children[i], depth + 1);
    }

    walk(body, 0);
    return {
      nodes: nodes,
      total: total,
      truncated: total > nodes.length,
      lang: document.documentElement.getAttribute('lang') || '',
      viewport: { width: window.innerWidth, height: window.innerHeight }
    };
  }

  function find(args) {
    var el = null;
    if (args && typeof args.ref === 'number' && args.ref > 0) {
      el = document.querySelector('[' + REF + '="' + args.ref + '"]');
    }
    if (!el && args && args.selector) {
      try { el = document.querySelector(args.selector); } catch (error) { el = null; }
    }
    return el;
  }

  function describe(el) {
    var label = nodeText(el) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
    if (!label && typeof el.value === 'string') label = el.value;
    label = norm(label).slice(0, 40);
    return el.tagName.toLowerCase() + (label ? ' "' + label + '"' : '');
  }

  function setValue(el, value) {
    var proto = el.tagName.toLowerCase() === 'textarea'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    var descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    // React перехватывает value: без нативного setter controlled-поле останется прежним.
    if (descriptor && descriptor.set) descriptor.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function waitFor(args) {
    var timeout = args && args.timeoutMs ? args.timeoutMs : 2000;
    var deadline = Date.now() + Math.min(timeout, 4000);
    var text = args && args.text ? String(args.text) : '';

    return new Promise(function (resolve) {
      function poll() {
        var el = find(args);
        if (el && visible(el) && (!text || nodeText(el).indexOf(text) !== -1)) {
          return resolve(describe(el));
        }
        if (!el && text && document.body && norm(document.body.innerText).indexOf(text) !== -1) {
          return resolve('текст "' + text.slice(0, 40) + '"');
        }
        if (Date.now() >= deadline) return resolve(null);
        setTimeout(poll, POLL_MS);
      }

      poll();
    });
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    // Только родитель и только наш канал: посторонние сообщения игнорируем молча.
    if (event.source !== window.parent || !data || data.__codesage !== REQ) return;

    var args = data.args || {};

    function reply(ok, result, error) {
      var payload = { __codesage: RES, id: data.id, ok: ok };
      if (ok) payload.result = result === undefined ? null : result;
      else payload.error = error || 'ошибка';
      try { window.parent.postMessage(payload, '*'); } catch (ignored) {}
    }

    try {
      if (data.action === 'snapshot') return reply(true, snapshot());

      if (data.action === 'open') {
        var target = String(args.target || '');
        if (target.charAt(0) !== '#') return reply(false, null, 'переходы между документами запрещены');
        var anchor = document.getElementById(target.slice(1));
        if (!anchor) return reply(false, null, 'нет элемента ' + target);
        anchor.scrollIntoView({ block: 'start' });
        return reply(true, 'прокрутили к ' + target);
      }

      if (data.action === 'wait') {
        waitFor(args).then(function (found) {
          if (found) return reply(true, found);
          reply(false, null, 'не дождались: ' + (args.text || args.selector || ('[' + args.ref + ']')));
        });
        return;
      }

      var el = find(args);
      if (!el) return reply(false, null, 'элемент не найден');

      if (data.action === 'click') {
        el.scrollIntoView({ block: 'center' });
        el.click();
        return reply(true, describe(el));
      }

      if (data.action === 'type') {
        if (typeof el.focus === 'function') el.focus();
        setValue(el, String(args.text || ''));
        return reply(true, 'ввод в ' + describe(el));
      }

      if (data.action === 'read') return reply(true, nodeText(el));

      if (data.action === 'assert') {
        if (!visible(el)) return reply(false, null, 'узел скрыт: ' + describe(el));
        var expected = args.text ? String(args.text) : '';
        var actual = nodeText(el);
        if (expected && actual.indexOf(expected) === -1) {
          return reply(false, null, 'ожидали "' + expected + '", в узле "' + actual.slice(0, 60) + '"');
        }
        return reply(true, expected ? '"' + expected + '" на месте' : 'узел на месте');
      }

      reply(false, null, 'неизвестное действие: ' + data.action);
    } catch (error) {
      reply(false, null, String((error && error.message) || error));
    }
  });
})();
`;
