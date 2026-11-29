import { Project, Step } from './models';
import { newId } from './tree';

type Seed = [title: string, done: boolean, children?: Seed[]];

function build(seeds: Seed[]): Step[] {
  return seeds.map(([title, done, children = []]) => ({
    id: newId(),
    title,
    done: children.length ? children.every(([, childDone]) => childDone) : done,
    collapsed: false,
    children: build(children),
  }));
}

function project(name: string, seeds: Seed[]): Project {
  return { id: newId(), name, steps: build(seeds) };
}

/** Стартові проекти з макету (.mock/mockup.html); з'являються, поки немає збереженого стану. */
export function demoProjects(): Project[] {
  return [
    project('StepTree', [
      [
        'Підготовка',
        false,
        [
          ['Створити репозиторій', true],
          ['Scaffold Tauri 2 + Angular', true],
          ['Налаштувати CI', true],
        ],
      ],
      [
        'Модель даних',
        false,
        [
          ['Схема проектів і кроків', true],
          ['Міграції PostgreSQL', false],
          ['Запити через SQLx', false],
        ],
      ],
      [
        'Інтерфейс',
        false,
        [
          ['Список проектів', true],
          [
            'Дерево кроків',
            false,
            [
              ['Чекбокси з каскадом', true],
              ['Нумерація 1 / 1.1 / 1.1.1', true],
              ['Згортання гілок', false],
            ],
          ],
          ['Гарячі клавіші', false],
        ],
      ],
      [
        'Випуск',
        false,
        [
          ['Збірка інсталятора', false],
          ['Автооновлення', false],
        ],
      ],
    ]),
    project('Лендінг студії', [
      [
        'Бриф і структура',
        true,
        [
          ['Бриф від клієнта', true],
          ['Карта сайту', true],
        ],
      ],
      [
        'Дизайн',
        true,
        [
          ['Головний екран', true],
          ['Адаптив', true],
        ],
      ],
      [
        'Верстка',
        true,
        [
          ['HTML і SCSS', true],
          ['Анімації', true],
          ['Форма заявки', true],
        ],
      ],
      [
        'Запуск',
        true,
        [
          ['Домен і хостинг', true],
          ['Аналітика', true],
        ],
      ],
    ]),
    project('Мобільний клієнт', [
      [
        'Дослідження',
        false,
        [
          ['Інтервʼю з користувачами', true],
          ['Аналіз конкурентів', true],
          [
            'Сценарії використання',
            false,
            [
              ['Профіль і налаштування', false],
              ['Онбординг', false],
            ],
          ],
        ],
      ],
      [
        'Дизайн',
        false,
        [
          ['Вайрфрейми', false],
          ['Дизайн-система', false],
          ['Макети екранів', false],
        ],
      ],
      [
        'Розробка',
        false,
        [
          ['Авторизація', false],
          ['Синхронізація з сервером', false],
          ['Push-сповіщення', false],
          ['Офлайн-режим', false],
        ],
      ],
      [
        'Тестування',
        false,
        [
          ['Юніт-тести', false],
          ['Бета-тестування', false],
        ],
      ],
      [
        'Публікація',
        false,
        [
          ['App Store', false],
          ['Google Play', false],
          ['Сторінка в магазині', false],
        ],
      ],
    ]),
  ];
}
