/**
 * Кнопки-рекомендации после завершённой задачи.
 *
 * Модель не дописывает их сама: это детерминированные подсказки по запросу,
 * файлам и тексту ответа. Пользователь нажимает кнопку явно — и только тогда
 * «отзывы», «таблица» или «анимации» становятся запрошенным контентом, а не
 * выдумкой агента. Никаких лишних токенов на генерацию подсказок нет.
 */

export interface FollowUpSuggestion {
  /** Короткая подпись на кнопке. */
  label: string;
  /** Текст, который уходит агенту при нажатии. */
  prompt: string;
}

export const MAX_FOLLOW_UP_SUGGESTIONS = 3;

export interface FollowUpSuggestionInput {
  request: string;
  response?: string;
  files?: readonly string[];
  /** Начало содержимого изменённых файлов: чтобы не предлагать уже готовое. */
  contentSample?: string;
}

const UI_TASK =
  /(лендинг|страниц|сайт|интерфейс|\bui\b|\breact\b|\bhtml\b|\bcss\b|\bjsx\b|\btsx\b|tailwind|шаблон|портфолио|лендинг)/i;
const HAS_REVIEWS = /(отзыв|review|testimonial)/i;
const HAS_TABLE = /(<table\b|таблиц|\btable\b)/i;
const HAS_ANIMATION = /(анимац|animation|@keyframes|transition\s*:|motion)/i;
const CODE_TASK =
  /(функц|api|класс|компонент|логик|баг|ошибк|refactor|рефактор|алгоритм|скрипт|валидац)/i;
const HAS_TESTS = /(\bjest\b|\bvitest\b|\bpytest\b|describe\s*\(|\bit\s*\(|\btest\s*\()/i;
const HAS_ERROR_HANDLING = /(try\s*\{|catch\s*\(|error|ошибк)/i;
const HAS_VISUAL_POLISH = /(linear-gradient|radial-gradient|backdrop-filter|@keyframes)/i;

export function buildFollowUpSuggestions({
  request,
  response = '',
  files = [],
  contentSample = '',
}: FollowUpSuggestionInput): FollowUpSuggestion[] {
  const haystack = [request, response, files.join(' '), contentSample].join('\n');
  const list: FollowUpSuggestion[] = [];

  const add = (suggestion: FollowUpSuggestion) => {
    if (list.length >= MAX_FOLLOW_UP_SUGGESTIONS) return;
    if (list.some((item) => item.label === suggestion.label)) return;
    list.push(suggestion);
  };

  if (UI_TASK.test(haystack)) {
    if (!HAS_VISUAL_POLISH.test(haystack)) {
      add({
        label: 'Усилить визуал',
        prompt:
          'Усиль визуал страницы: градиентный hero, мягкое свечение и тени, выразительная типографика, аккуратные hover-состояния и адаптивность. Сохрани существующую вёрстку и честные тексты без выдуманных фактов.',
      });
    }
    if (!HAS_REVIEWS.test(haystack)) {
      add({
        label: 'Добавить отзывы',
        prompt:
          'Добавь на страницу блок отзывов. Это явно запрошенный контент: сделай аккуратные карточки с именами и текстами.',
      });
    }
    if (!HAS_TABLE.test(haystack)) {
      add({
        label: 'Добавить таблицу',
        prompt:
          'Добавь на страницу сравнительную таблицу с реальными данными проекта: колонки, строки и адаптивность.',
      });
    }
    if (!HAS_ANIMATION.test(haystack)) {
      add({
        label: 'Добавить анимации',
        prompt:
          'Добавь аккуратные анимации появления и наведения для ключевых блоков, не ломая адаптивность.',
      });
    }
    if (list.length < MAX_FOLLOW_UP_SUGGESTIONS && !/мобильн|адаптив|media/i.test(haystack)) {
      add({
        label: 'Улучшить мобильную версию',
        prompt: 'Проверь мобильную версию страницы и поправь адаптивность и отступы.',
      });
    }
  }

  if (CODE_TASK.test(haystack) || list.length < 2) {
    if (!HAS_TESTS.test(haystack)) {
      add({
        label: 'Добавить тесты',
        prompt: 'Добавь тесты на ключевое поведение изменённого кода и проверь, что они проходят.',
      });
    }
    if (!HAS_ERROR_HANDLING.test(haystack)) {
      add({
        label: 'Улучшить обработку ошибок',
        prompt: 'Добавь понятную обработку ошибок и пустых состояний в изменённый код.',
      });
    }
  }

  if (list.length === 0) {
    add({
      label: 'Объяснить изменения',
      prompt: 'Коротко объясни, что изменилось и как это проверить.',
    });
  }

  return list.slice(0, MAX_FOLLOW_UP_SUGGESTIONS);
}
