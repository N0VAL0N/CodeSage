/**
 * Мини-`expect` для скрытых тестов. Живёт **внутри** `node:vm`-контекста:
 * если пробросить матчеры из хоста, студент получит функцию из основного realm
 * и через её `constructor` сможет дотянуться до `process`. Здесь только код,
 * который исполняется в песочнице, — хосту остаются лишь строки и таймаут.
 *
 * Поддержаны матчеры, которые реально пишет преподаватель в заданиях MVP:
 * toBe/toEqual, истинность, длина, вхождения, сравнения и toThrow. Асинхронные
 * тесты не поддерживаются: `vm`-таймаут не умеет прерывать `await`.
 */
export const TEST_PRELUDE = String.raw`
var console = { log: function () {}, warn: function () {}, error: function () {} };
var module = { exports: {} };
var exports = module.exports;

function __format(value) {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'function') return '[function ' + (value.name || 'anonymous') + ']';
  if (typeof value === 'undefined') return 'undefined';
  if (value === null) return 'null';
  try {
    var text = JSON.stringify(value);
    return text.length > 300 ? text.slice(0, 300) + '…' : text;
  } catch (error) {
    return String(value);
  }
}

function __equal(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object' || a === null || b === null) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (var index = 0; index < a.length; index += 1) {
      if (!__equal(a[index], b[index])) return false;
    }
    return true;
  }

  if (Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)) return false;

  var keysA = Object.keys(a);
  var keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;

  for (var keyIndex = 0; keyIndex < keysA.length; keyIndex += 1) {
    var key = keysA[keyIndex];
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!__equal(a[key], b[key])) return false;
  }

  return true;
}

function __fail(message) {
  var error = new Error(message);
  error.name = 'AssertionError';
  throw error;
}

function __expect(actual) {
  function build(negated) {
    var api = {};

    function check(ok, message) {
      if (ok === negated) {
        __fail((negated ? 'Не ожидалось: ' : '') + message);
      }
    }

    api.toBe = function (expected) {
      check(Object.is(actual, expected), 'ожидалось ' + __format(expected) + ', получено ' + __format(actual));
    };

    api.toEqual = function (expected) {
      check(__equal(actual, expected), 'ожидалось ' + __format(expected) + ', получено ' + __format(actual));
    };

    api.toStrictEqual = api.toEqual;

    api.toBeTruthy = function () {
      check(Boolean(actual), 'ожидалось истинное значение, получено ' + __format(actual));
    };

    api.toBeFalsy = function () {
      check(!actual, 'ожидалось ложное значение, получено ' + __format(actual));
    };

    api.toBeNull = function () {
      check(actual === null, 'ожидалось null, получено ' + __format(actual));
    };

    api.toBeUndefined = function () {
      check(actual === undefined, 'ожидалось undefined, получено ' + __format(actual));
    };

    api.toBeDefined = function () {
      check(actual !== undefined, 'ожидалось определённое значение, получено undefined');
    };

    api.toContain = function (expected) {
      var ok = typeof actual === 'string'
        ? actual.indexOf(String(expected)) !== -1
        : Array.isArray(actual)
          ? actual.some(function (item) { return __equal(item, expected); })
          : false;
      check(ok, 'ожидалось вхождение ' + __format(expected) + ' в ' + __format(actual));
    };

    api.toHaveLength = function (expected) {
      var ok = actual !== null && actual !== undefined && actual.length === expected;
      check(ok, 'ожидалась длина ' + expected + ', получено ' + __format(actual && actual.length));
    };

    api.toBeGreaterThan = function (expected) {
      check(actual > expected, 'ожидалось больше ' + __format(expected) + ', получено ' + __format(actual));
    };

    api.toBeGreaterThanOrEqual = function (expected) {
      check(actual >= expected, 'ожидалось не меньше ' + __format(expected) + ', получено ' + __format(actual));
    };

    api.toBeLessThan = function (expected) {
      check(actual < expected, 'ожидалось меньше ' + __format(expected) + ', получено ' + __format(actual));
    };

    api.toBeLessThanOrEqual = function (expected) {
      check(actual <= expected, 'ожидалось не больше ' + __format(expected) + ', получено ' + __format(actual));
    };

    api.toMatch = function (expected) {
      var pattern = expected instanceof RegExp ? expected : new RegExp(String(expected));
      check(typeof actual === 'string' && pattern.test(actual), 'ожидалось совпадение ' + pattern + ' с ' + __format(actual));
    };

    api.toThrow = function (expected) {
      if (typeof actual !== 'function') {
        __fail('toThrow принимает функцию, получено ' + __format(actual));
      }

      var threw = false;
      var thrown = null;
      try {
        actual();
      } catch (error) {
        threw = true;
        thrown = error;
      }

      var matches = true;
      if (expected !== undefined) {
        if (expected instanceof RegExp) {
          matches = threw && expected.test(String(thrown && thrown.message !== undefined ? thrown.message : thrown));
        } else if (typeof expected === 'function') {
          matches = threw && thrown instanceof expected;
        } else {
          matches = threw && String(thrown && thrown.message !== undefined ? thrown.message : thrown).indexOf(String(expected)) !== -1;
        }
      }

      check(
        threw && matches,
        expected === undefined
          ? 'ожидалось исключение, функция выполнилась без ошибки'
          : 'ожидалось исключение ' + __format(String(expected)) + ', получено ' + (threw ? __format(String(thrown)) : 'ничего'),
      );
    };

    // Ленивый .not: если строить его сразу, build() рекурсивно вызывает сам
    // себя и тест падает с RangeError ещё до первого матчера.
    Object.defineProperty(api, 'not', {
      enumerable: true,
      get: function () { return build(!negated); },
    });
    return api;
  }

  return build(false);
}

var expect = __expect;
var __scope = Object.create(null);
__scope.expect = expect;
`;
