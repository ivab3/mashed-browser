# Mashed: Fully Loaded — browser revival roadmap

Статус: рабочая версия v0.4

Цель документа: удерживать техническое направление, границы проекта и измеримые критерии готовности.

## 1. Цель проекта

Создать браузерную реализацию Mashed: Fully Loaded, сохраняющую главное ощущение оригинала:

- локальные заезды для 1–4 игроков;
- общую камеру, удерживающую игроков в кадре;
- выбывание от отрыва от лидера и края экрана;
- аркадную физику машин;
- оружие, усиления и разрушаемые объекты;
- оригинальные трассы, машины, звук и визуальный стиль, когда пользователь предоставляет собственные игровые данные.

Мы не пытаемся запускать `MFL.exe` в браузере и не стремимся к побайтовой декомпиляции. Мы создаём новый движок, который читает или конвертирует оригинальные ресурсы и воспроизводит поведение игры.

## 2. Принятые решения

### Основной стек

- TypeScript в строгом режиме.
- Vite для разработки и сборки.
- Three.js как слой рендеринга.
- Rapier 3D (`@dimforge/rapier3d`) для физики.
- WebGL2 как обязательный графический backend.
- WebGPU — возможная поздняя оптимизация, не зависимость MVP.
- Web Audio API для звука.
- Gamepad API и клавиатура для локального мультиплеера.
- Vitest для модульных тестов.
- Playwright для браузерных и визуальных smoke-тестов.

### Продуктовые ограничения первой версии

- Desktop-браузеры прежде мобильных устройств.
- Локальный мультиплеер прежде сетевого.
- Одна общая камера прежде split-screen.
- Точное ощущение управления важнее полного совпадения графических эффектов.
- Оригинальные игровые данные не коммитятся в репозиторий.
- Для разработки сохранён локальный CLI-экстрактор; срез 7.2 добавляет браузерный импорт эталонного `.bin/.cue`.

### Принцип совместимости с оригиналом

Проект разделяется на две части:

1. Свободно распространяемый браузерный движок и инструменты.
2. Пользовательские данные, извлекаемые из принадлежащего пользователю образа или установленной игры.

До получения отдельных прав проект не должен публиковать оригинальные EXE, модели, текстуры, музыку, речь или видеоролики.

## 3. Предлагаемая архитектура

Ориентировочная структура после bootstrap:

```text
apps/
  web/                  браузерная игра и UI
  asset-viewer/         просмотр DFF/TXD/BSP и отладка материалов
packages/
  assets/               PIZ/RWS/RenderWare readers и manifest
  core/                 игровой state, правила, fixed-step loop
  input/                клавиатура, Gamepad API, remapping
  physics/              адаптер Rapier и модель автомобиля
  renderer/             Three.js сцена, материалы, эффекты
  audio/                события звука и Web Audio runtime
  replay/               запись input frames и проверки детерминизма
tools/
  extractor/            BIN/CUE → ISO → InstallShield → PIZ/RWS
  converter/            DFF/TXD/BSP/RWS → web-ready assets
game-data/              локальные извлечённые данные, всегда ignored
```

Ключевое правило зависимостей:

```text
input ──> core ──> physics
           │          │
           ├──> audio │
           └──> renderer <── assets
```

`core` не должен зависеть от DOM или Three.js. Это позволит запускать симуляцию в тестах, воспроизводить реплеи и в будущем вынести её в Worker.

## 4. Этапы и контрольные точки

Оценки ниже предполагают одного опытного разработчика full-time. Для part-time их разумно умножать на 2–3. Это ориентиры, а не обещанные сроки.

### Этап 0. Эталон и границы — 3–5 дней

Прогресс и протокол измерений: [REFERENCE.md](./REFERENCE.md).

Задачи:

- [x] Зафиксировать SHA-256 образа и `MFL.exe`.
- [x] Запустить оригинал в совместимой Windows-среде без `launch.exe`.
- [x] Провести многочасовой ручной compatibility/smoke-test оригинала.
- [x] Зафиксировать сценарии ручной приёмки управления, камеры, столкновений, оружия и выбывания.
- [x] Составить каталог трасс, машин, режимов и языков.
- [x] Зафиксировать границы распространения оригинальных данных для разработки.

Критерий готовности:

- Есть воспроизводимый запуск оригинала и подтверждённый ручной baseline совместимости.
- Есть `REFERENCE.md` со сценариями будущей приёмки и нормализованный каталог контента.
- Видео снимается точечно только для спорной или трудно воспроизводимой механики; покадровое
  сравнение не является обязательным условием этапа или браузерной версии.

### Этап 1. Воспроизводимое извлечение ресурсов — 1–2 недели

Реализация: [`tools/extractor`](./tools/extractor/README.md). Метаданные выбранных fixtures:
[`reference/extraction-fixtures.json`](./reference/extraction-fixtures.json).

Задачи:

- [x] Автоматизировать чтение MODE1/2352 `.bin/.cue`.
- [x] Извлекать ISO 9660 и InstallShield CAB без установки игры.
- [x] Реализовать или адаптировать чтение `PIZ` и `RWS`.
- [x] Генерировать manifest: путь, тип, размер, hash и происхождение файла.
- [x] Поддержать источник в виде образа и уже установленной директории.
- [x] Добавить защиту от случайного коммита `game-data/`.

Целевой интерфейс:

```bash
pnpm extract --source "/path/to/game.cue" --out ./game-data
pnpm assets:inspect --manifest ./game-data/manifest.json
```

Критерий готовности:

- Одна команда извлекает `MFL.exe`, все `PIZ/RWS` и открытые файлы.
- Повторный запуск даёт те же hashes.
- Автоматически находятся как минимум одна машина, одна трасса, Lua-скрипт, звук и видео.

Gate A — продолжать проект только если extraction полностью воспроизводим.

Статус 2026-08-23: **Gate A пройден** на эталонном образе. Два последовательных запуска
из CUE дали одинаковый SHA-256 manifest
`e5dac84fbe7ba75adbddbf2e1c74c0e367f5e11d9b4085ddd6526a70b4c48a0c` и нашли 226
исходных файлов плюс 1610 PIZ entries. Отдельно проверен источник установленной директории;
ключевые hashes `MFL.exe`, `Wildfire.piz` и `Warzone.piz` совпадают между обоими путями.

### Этап 2. Asset spike: машина и трасса — 2–4 недели

Это главный технический риск проекта, поэтому он идёт до игрового UI и меню.

Прогресс и технические наблюдения: [reference/ASSET_SPIKE.md](./reference/ASSET_SPIKE.md).

Задачи:

- [x] Извлечь внутреннее содержимое одного архива машины и одной трассы.
- [x] Загрузить DFF-модель машины и TXD-текстуры.
- [x] Определить RenderWare coordinate system, scale, winding и material flags.
- [x] Разобрать `GRAPHICS.BSP` хотя бы до вершин, индексов, материалов и текстур.
- [x] Разобрать `COLLIDE.BSP` до статической collision mesh.
- [x] Проверить DXT/palette/alpha-варианты текстур.
- [x] Сделать отдельный asset viewer с сеткой, осями, wireframe и выбором chunks.
- [x] Решить, читаем ли форматы в runtime или конвертируем заранее в glTF/KTX2/custom binary.

Критерий готовности:

- В браузере отображается узнаваемая машина с корректными текстурами.
- Одна трасса визуально совпадает с оригиналом.
- Collision mesh накладывается на видимую геометрию без систематического смещения.
- Asset viewer загружает файлы повторяемо и сообщает понятные ошибки.

Gate B:

- Если BSP разбирается — продолжаем с оригинальными трассами.
- Если BSP остаётся непрозрачным — отдельно оцениваем ручной конвертер, анализ загрузчика в `MFL.exe` или пересборку трасс. До решения не расширяем игровой код.

Статус 2026-08-23: **Этап 2 и Gate B завершены**. Graphical и collision BSP разбираются и
совмещаются; coordinate/scale/winding, material/MatFX semantics и texture variants закреплены в
reader и viewer. Проверены все 78 TXD: PC palette4/palette8/RGBA32 декодируются, alpha/mip
semantics применяются, DXT/BC в корпусе не найден. По
[ADR-0001](./reference/ADR-0001-runtime-asset-loading.md) оригинальные PC DFF/TXD/BSP читаются в
loading Worker во время runtime; обязательная предварительная конвертация отложена до
подтверждённой profiling-потребности.

### Этап 3. Каркас runtime — 1–2 недели

Прогресс и проверяемые runtime-контракты: [reference/RUNTIME_FOUNDATION.md](./reference/RUNTIME_FOUNDATION.md).

Задачи:

- [x] Fixed-step simulation с шагом 1/60 секунды.
- [x] Раздельные render loop и simulation loop.
- [x] Интерполяция render transforms между physics frames.
- [x] State machine: boot → loading → menu → race ⇄ paused → results.
- [x] Унифицированная система событий между core, audio и renderer.
- [x] Debug overlay: FPS, frame time, physics time, draw calls, bodies и contacts.
- [x] Debug camera и отображение Rapier colliders.
- [x] Seeded random generator для игрового core.

Критерий готовности:

- Симуляция не зависит от частоты монитора.
- При 30, 60 и 120 Hz один replay приводит к одинаковому результату.
- Потеря фокуса или длинный кадр не вызывает «взрыва» физики.

Статус 2026-08-23: **этап 3 завершён**. Чистое ядро выделено в `@mashed/core`, запись
input frames — в `@mashed/replay`, Rapier/Web Audio/Three.js подключены через отдельные адаптеры.
Replay с одним seed и input tape даёт побитово одинаковое итоговое состояние при synthetic
presentation clocks 30/60/120 Hz. Catch-up ограничен восемью шагами, потерянное время учитывается
в telemetry, а focus/visibility transitions сбрасывают presentation clock. Browser smoke подтвердил
WebGL/WASM boot, весь state flow, остановку simulation в results, debug camera/colliders и отсутствие
ошибок консоли. Loading Worker разбирает DFF/TXD/BSP и возвращает typed arrays как transferables.

### Этап 4. Управление автомобилем — 3–6 недель

Прогресс первого рабочего среза: [reference/VEHICLE_FOUNDATION.md](./reference/VEHICLE_FOUNDATION.md).

Задачи:

- [x] Chassis rigid body и compound colliders.
- [x] Ray-cast или упрощённая модель подвески.
- [x] Газ, тормоз, задний ход, steering и handbrake.
- [x] Боковое сцепление, контролируемый занос и стабилизация корпуса.
- [x] Поверхности с разным сцеплением: асфальт, лёд, песок и грязь.
- [x] Столкновения стен, динамических и разрушаемых объектов.
- [x] Столкновения машина–машина.
- [x] Reset/recovery при перевороте или застревании.
- [x] Chase camera.
- [x] Общая multiplayer camera.
- [x] Параметры машины в data-файлах, а не в коде.

Метод настройки:

- Проводить одинаковые игровые сценарии в оригинале и ремейке.
- Сравнивать разгон, торможение, поворот, занос и реакцию на удар человеческим игровым тестом.
- При необходимости сохранять input sequence или короткое видео конкретного расхождения.
- Настраивать «по ощущению», не пытаться сразу восстановить все константы из EXE.

Критерий готовности:

- Машина проходит полный круг без специальных debug-команд.
- Управление предсказуемо с клавиатуры и аналогового стика.
- Столкновения не дают постоянных тоннелирований и неконтролируемых выбросов.
- Fixed-step input tapes и acceptance-driver детерминированы в автоматических runtime-тестах;
  расширенная browser replay matrix переносится в hardening этапа 5.

Gate C — физика должна уже ощущаться как аркадная Mashed. Если нет, следующая работа посвящается физике, а не контенту.

Статус 2026-08-24: **этап 4 завершён, Gate C закрыт продуктовой приёмкой**. Каждый блок физики
прошёл ручную A/B-проверку и был принят как добротный и близкий к оригиналу; переносимые параметры
брались напрямую из исходных data-файлов и извлечённых констант. Реализован первый интерактивный срез:
data-driven chassis, compound colliders, четыре ray-cast колеса, полный базовый ввод,
surface-aware grip, ручник, стабилизация/recovery и chase camera. Тестовая арена позволяет сразу
сравнивать асфальт, лёд, песок и грязь. Второй срез добавил воспроизводимые acceleration/braking/
slalom/drift-метрики, динамические и разрушаемые props и runtime binding parsed `COLLIDE.BSP` в
Rapier trimeshes. Следующие срезы собрали playable Warzone из BSP/TXD/COURSE/LAPDATA/DFF, подключили
оригинальный track spawn и заменили debug proxy на intact-геометрию и текстуры исходной машины.
Idle rollover устранён исправлением направления upright-торка и закреплён 15-секундным regression
soak. Route-aware collision отделяет проезжую поверхность от декораций и добавляет непрерывную
опорную ленту по 136 AI-чекпоинтам. Автоматизированный acceptance-driver завершает полный круг
Warzone за 60,8 с через обычные input frames, без recovery, reverse и телепортов; сценарий запускается
командой `pnpm lap:validate`. Tuning harness v3 принимает альтернативные JSON-профили, сравнивает их
с baseline и измеряет семь сценариев: разгон, торможение, slalom, drift, hard corner, prop impact и
wall impact. Принятый impact-профиль использует извлечённую из трасс конвенцию `BOUNCE = 0` для стен
арены и динамических props; схема v3 отделяет отскок от стены от свободной slalom-ленты.
Vehicle-pair collision slice теперь даёт второй машине те же mass/inertia, compound colliders и
ray-cast controller, а также независимый keyboard/gamepad input, recovery и telemetry stream.
Детерминированные тесты проверяют фронтальный перенос импульса, самостоятельное движение P2 и reset
обоих кузовов. Shared multiplayer camera центрирует интерполированные позиции активных машин и
увеличивает высоту/trailing distance по радиусу группы, сохраняя прежний одиночный framing.
Расширенная browser replay matrix остаётся неблокирующей hardening-задачей этапа 5. Независимый
original-vehicle render instance для P2 был завершён и обобщён до P1–P4 в срезе 5.2.

### Этап 5. Вертикальный срез — 4–6 недель ✅

Прогресс и порядок рабочих срезов: [reference/VERTICAL_SLICE.md](./reference/VERTICAL_SLICE.md).

Содержание vertical slice:

- одна законченная трасса;
- четыре выбираемых автомобиля;
- 1–4 локальных игрока;
- клавиатура и несколько gamepads;
- общая камера;
- правила старта, круга, финиша и выбывания;
- минимум три оружия или power-up;
- damage/knockback и базовые эффекты;
- HUD, pause и results screen;
- звук двигателя, столкновений, оружия и UI;
- один игровой режим, предпочтительно стандартный battle/race loop.
- browser replay matrix для принятой физики и multiplayer input tapes.

Критерий готовности:

- Четыре человека могут сыграть несколько полных матчей без перезагрузки страницы.
- Нет blocker-багов за 30 минут игры.
- На целевом компьютере поддерживается 60 fps при 1080p.
- После первой загрузки матч запускается без сетевых запросов к игровым данным.

Статус 2026-08-29: **этап 5 завершён, Milestone M1 закрыт**. Первый срез добавил чистую fixed-step `RaceSession` для 1–4
игроков: трёхсекундный countdown, независимые ordered checkpoints/круги, финиш, явное выбывание и
детерминированную таблицу результатов. Однопользовательский Warzone runtime использует этот цикл и
показывает countdown/final-time banner. Второй срез заменил специальную P2-ветку на production roster:
heading-aware сетка 1–4, четыре независимых input/physics/telemetry-потока, выбор всех загруженных
DFF/TXD-пар и отдельный original render instance на каждый слот. P3/P4 используют gamepad 3/4;
все машины пока разделяют принятый Crusader physics profile. Третий срез добавил deterministic
shared-camera elimination: route-aware выбор лидера, 1,5-секундный grace period, физическую
деактивацию выбывших машин, last-car-standing winner, полную таблицу результатов и rematch без
перезагрузки страницы. Четвёртый срез добавил deterministic combat session: pickup/respawn,
machine gun, splash rockets и proximity mines, ammo/cooldown/projectile lifetime, swept hits,
damage, Rapier knockback и уничтожение через общий race-elimination flow. Runtime показывает
цветные pickup/projectile meshes и health/weapon HUD; E, / и gamepad X активируют предмет.
Пятый срез добавил явное состояние pause/resume, автоматическую паузу при потере фокуса без
simulation catch-up, per-player engine voices, UI cues и baseline particles для pickup, выстрелов,
урона и разрушений. Шестой срез добавил validated reader исходных PC RWS dictionaries, Worker
transfer 422 PCM sample, привязку `PERMDICT` engine/weapon/collision/UI cues с synthesized fallback,
а также Rapier world raycasts для projectiles, wall-truncated player hits, rocket splash в точке
world impact и projectile destruction/impulse для props. M1.1 hardening добавил единый записанный
race/combat/camera сценарий: полные snapshots и упорядоченный event log совпадают при презентации
30/60/120 Гц, а terminal fixed-step больше не пропускает дополнительную симуляцию внутри 30 Гц кадра.
M1.2 прогнал 1029 полных rematch за 1800,75 с симуляции: 108045 fixed-step, чередование 30/60/120 Гц,
52 pause/resume и finite/bounded-state проверки без reset divergence; retained heap после GC вырос
примерно на 0,4 МБ. M1.3 на production build с пользовательскими Warzone/Crusader/RWS данными и
четырьмя машинами удержал median 60,01 fps (p95 frame 17,7 мс, physics 0,9 мс) в WebGL-буфере
2560×1440, без dropped simulation time и без сетевых запросов после завершения загрузки. Voice
streams, authored pickup placement, trails и decals не блокируют proof of concept.
Воспроизводимые evidence-команды описаны в
[`reference/M1_HARDENING.md`](./reference/M1_HARDENING.md).

Milestone M1: публично показываемый proof of concept.

### Этап 6. Alpha: правила и контент — 6–12 недель

Прогресс и порядок рабочих срезов: [reference/ALPHA.md](./reference/ALPHA.md).

Задачи:

- Все базовые типы оружия и power-ups.
- Все ключевые режимы оригинала.
- AI opponents и навигация по трассе.
- Tournament/championship flow.
- Разрушаемые объекты, traps и scripted track events.
- Полный vehicle roster.
- Постепенное подключение трасс пакетами, а не всех сразу.
- Настройки сложности, управления, звука и графики.
- Сохранение настроек и прогресса локально.
- Английская локализация; остальные языки после стабилизации UI.

Критерий готовности:

- Пройден полный игровой цикл от главного меню до серии матчей и результатов.
- Каждая подключённая трасса имеет smoke-test загрузки и один replay-test.
- Известные несовместимые ресурсы перечислены явно.

Milestone M2: feature-complete alpha. **Завершён 2026-09-01.**

Статус 2026-09-01: **этап 6 и Milestone M2 завершены; принята явно ограниченная Alpha-совместимость**. Срез 6.1 вводит безопасный reader исходных
`POWERUPS_ALL.LUA`/`POWERUPS_GOLD.LUA`: нормализованы все встречающиеся type ID, глобальные loadout
для 26 course ID и source-authored position/respawn metadata. Срез 6.2 подключает девять подтверждённых
обучающими строками типов: machine gun, guided missile, mortar, rear flame, oil, proximity mine, drum
bomb, shotgun и flash. У каждого есть отдельная deterministic delivery/effect модель; oil/flash
добавляют timed status, guided missile — homing, mortar — gravity arc, а flame — self-boost. Исходные
позиции и respawn теперь напрямую создают все поддержанные типы. Срез 6.3 добавляет чистую
multi-round `MatchModeSession` для Standard Play, Team Play, Hold the Flag и The Fugitive, связывает
режимы с race/combat runtime, objective/score HUD и same-page round reset. Отдельные replay каждого
режима дают одинаковый результат при presentation clocks 30/60/120 Hz; production-browser smoke
проверил старт и завершение всех четырёх режимов с четырьмя локальными игроками без ошибок консоли.
Срез 6.4a добавляет чистый seeded `AiRouteDriver`, профили Easy/Normal/Hard, per-slot Human/CPU выбор
и replay 30/60/120 Hz. CPU проходит тот же input/status/Rapier путь, что игрок. Структурные readers
приняли все 28 `.AI` и 29 `.LED` файлов локального reference set; неподтверждённые поля остаются
нейтральными и пока не участвуют в рулении. Weapon-aware AI стреляет только при сопернике в полезном
секторе/дальности конкретного типа. `pnpm ai:lap` проводит production Hard controller через все 136
checkpoint Warzone за 56,02 с без reverse/recovery; двухпроцессорный browser-раунд естественно дошёл
до results без debug completion и ошибок консоли.
Срез 6.5 добавляет чистую data-driven `ChampionshipSession`: очки за полную event ranking, строгие
переходы серии, детерминированные tie breakers, финальные медали и проверяемый versioned save/restore.
Исходные English identifiers подтверждают cup/qualification/league vocabulary, но отдельной таблицы
оригинального event order в извлечённом PIZ не найдено, поэтому текущий clean-room alpha cup не
выдаётся за точное восстановление оригинальной сетки. Browser runtime связывает три события с live
standings, event/final results, medal table, next-event/restart flow и отказоустойчивым local save.
Полный UI-проход восстановил финальную таблицу после navigation. Первый пакет 6.6a допускает City
(course 26) и Wildfire через source-free registry: 117-checkpoint replay совпадает на 30/60/120 Hz,
обычный browser loader связывает world/collision/course/Wildfire, а validator отклоняет любой
неклассифицированный source file. `.AID/.ANM/.MTS/.UVA`, scripted KTC, local-template placement,
vehicle lights/ghost/debris перечислены явно как deferred или parsed-only. Второй пакет 6.6b допускает
Neustein (course 39) и Crusader: 72-checkpoint replay совпадает на 30/60/120 Hz, shared loadout
разрешает пять исходных типов оружия, а browser smoke связывает 13 342 world и 4 102 filtered
collision triangles; Hard CPU достигает checkpoint 23 при 60 FPS без dropped simulation time.
Позиционное соответствие `Crusader` локализованному имени остаётся только inferred metadata. Третий
пакет 6.6c допускает Arctic (course 0) и Shorty, одновременно добавляя строгую поддержку исходного
`Lap_Line(-1)` sentinel и привязку нестандартных BSP-имён из `COURSE.LUA`. Arctic даёт полный
94-checkpoint replay на 30/60/120 Hz, 18 authored pickups и browser-bound world/collision/vehicle при
60 FPS без dropped time или console errors. Hard CPU доходит до checkpoint 8, где статическое
препятствие оставляет obstacle-aware AI physics отдельной границей. Roster-only пакет 6.6d закрывает
все 15 source vehicle archives и 90 numbered skins: validator проверяет 4 182 atomics и 508 956
triangles, а browser smoke связывает по очереди все 12 новых skin-0/TXD пар без ошибок. Все
позиционно выведенные display names остаются metadata, и UI продолжает показывать source labels.
Пакет 6.6e переводит существующий M1 Warzone baseline под тот же строгий admission contract: полный
136-checkpoint replay совпадает на 30/60/120 Hz, validator учитывает 23 077 world и 5 661 source
collision triangles, 85 textures и все 40 declared DFF, а обычный 51-file browser load завершился
естественным Hard CPU финишем за 55,78 с при 60 FPS без dropped time или console warnings/errors.
Срез 6.7a добавляет реальные настройки CPU difficulty, gamepad deadzone, master volume/mute и трёх
graphics profiles. Строгий versioned local record проверяет enum, boolean и numeric ranges, безопасно
переживает corrupted/unavailable storage и не смешивается с championship progress. Browser acceptance
изменил все категории, восстановил их после navigation, проверил reset и завершил двухпользовательский
CPU round без console warnings/errors. Срез 6.7b добавляет переназначение восьми P1 keyboard actions:
capture/Escape cancel, swap занятых клавиш, защиту P2/runtime keys, строгий независимый versioned save
и обновляемые подсказки. UI focus не передаёт ввод машине; переход к матчу отменяет незавершённый
capture. Browser acceptance проверил capture/swap/reject/restore/results/reset без console errors,
а production-input тест отдельно подтвердил работу новой клавиши и освобождение старой. Полный gate:
173 теста, typecheck/build, content validation, replay, soak и AI lap. Срез 6.7c выносит cup definition,
match thresholds и ranking в общий production contract, добавляет 36 полных rules/save series replay
на 30/60/120 Hz и доводит suite до 178 тестов. [M2 acceptance report](./reference/M2_ACCEPTANCE.md)
явно отделяет loading smoke от physics navigation. Срез 6.7d исправляет live audio через общий
master gain bus для уже звучащих original/synthesized cues, сохраняет engine pause и добавляет
четыре graph-level regression tests (182 теста всего). Follow-up 6.4b добавляет collision feelers,
reapproach/reverse steering и curvature speed cap. `ai:tracks` завершает все четыре admitted tracks
для двух Hard seed, плюс settled-start P1, дважды каждый: 24 совпадающих физических круга без input/automatic recovery.
Arctic всё ещё требует много заднего хода, но проходит весь круг. Suite — 187 тестов. M2 ещё не закрыт:
traps/scripted events требуют дальнейшего среза; расширение
трасс продолжается пакетами 6.6f+. Срез 6.8a добавляет strict MTS reader (188 файлов / 2 856 matrices
локального корпуса), source explosive-pair registry и pure fixed-step warning/blast/chain timeline.
Срез 6.8b связывает 93 source barrel instances с original mesh, physical cylinder, delayed explosion,
chain reaction и environmental damage. `track-events:validate`, 202 теста и browser death/reset/cache
smoke проходят. Срез 6.8c применяет все элиминации одного fixed step атомарно и завершает
одновременную гибель всех участников явной ничьей без очков во всех четырёх режимах. Replay на
30/60/120 Hz, 211 тестов и двухпользовательский browser draw/reset smoke проходят. Не-barrel, ANM и
KTC ресурсы остаются явно unsupported. Итоговый gate после 6.8c принял все 211 тестов, typecheck/build,
36 championship series, content/match replay, 30-минутный soak, Warzone AI lap, 24 повторных физических
AI lap по четырём трассам и lifecycle всех 93 source barrels. Полный отчёт и границы — в
[M2 acceptance report](./reference/M2_ACCEPTANCE.md).

### Этап 7. Beta: доставка, производительность и совместимость — 3–6 недель

Статус: **в работе**, срез 7.1 — импорт папки установленной игры / извлечённых данных в браузере,
распаковка и проверка ресурсов в Worker, IndexedDB-кэш, прогресс, отмена и продолжение после повторного
выбора папки. Предыдущая библиотека сохраняется до атомарной активации нового набора.
Описание и границы проверки: [reference/BETA_IMPORT.md](./reference/BETA_IMPORT.md).
Срез 7.2 добавляет выбор CUE/BIN, чтение MODE1/2352 и ISO 9660, выборочное извлечение InstallShield v6
с MD5-проверкой. Эталонный образ даёт те же 280 ресурсов, что и CLI. В срезе 7.3 production-сборка
сохраняет файлы приложения для офлайн-запуска. После импорта можно закрыть браузер и вернуться
к гонке без сети. В срезе 7.4 выбор трассы загружает её игровые ресурсы по описанию COURSE.LUA,
а первый старт со звуком загружает общий звуковой банк. Банк используется и на следующих трассах.
В срезе 7.5 добавлено опциональное сжатие текстур трасс и машин в KTX2/Basis и звукового банка
в Opus. Worker готовит копии по запросу и сохраняет их в IndexedDB. Исходная библиотека остаётся
доступна без повторного импорта. Срез 7.6 добавляет отдельные профили геймпадов для P1–P4.
Восемь действий можно назначать на кнопки и направления осей. При отключении геймпада игрока
матч ставится на паузу. Можно переподключить устройство или выбрать замену и продолжить вручную.
Срез 7.7 добавляет проверки production-сборки в Chromium, Firefox и WebKit через Playwright.
Исправлено сохранение ресурсов в IndexedDB для Safari и WebKit. На macOS в Safari 18.2 проверены
повторный импорт папки, восстановление библиотеки и полный круг Warzone при выключенном сервере.
Срез 7.8 добавляет `pnpm perf:browser` для проверки производительности в Chrome с аппаратным WebGL.
На Apple M1 все четыре трассы прошли проверку в 1080p с четырьмя CPU-водителями и боевыми эффектами.
За первые шесть секунд после прогрева p95 шага симуляции составил до 1,8 мс, отрисовки на CPU — до 2,5 мс.
В срезе 7.9 старт и продолжение гонки больше не зависят от готовности аудиоустройства.
В Safari 18.2 проверены импорт CUE/BIN, сохранность библиотеки после выбора неполного образа
и два полных круга Warzone без сервера, в том числе с включением звука во время гонки.
В GitHub Actions на Windows, Ubuntu и macOS прошли по 9 проверок Chromium, Firefox и WebKit
без игровых файлов. Для M3 остаются физические геймпады и проверка импорта локальных данных
на Windows и Linux.

Задачи:

- Импорт пользовательского `.bin/.cue` или установленной директории в браузере.
- Извлечение в Web Worker без зависания UI.
- Кэширование подготовленных ресурсов через OPFS/IndexedDB.
- Progress UI, отмена и восстановление прерванного импорта.
- Lazy loading трасс и audio banks.
- Конвертация видео в браузерно-дружественный формат или возможность пропуска роликов.
- Сжатие web-ready ресурсов: KTX2/Basis для текстур, Opus для аудио.
- Настраиваемый gamepad mapping и обработка disconnect/reconnect.
- Проверка Chromium, Firefox и Safari на macOS/Windows/Linux.
- PWA/offline mode после первой подготовки данных.

Критерий готовности:

- Новый пользователь с корректным образом проходит путь от импорта до первого матча без терминала.
- Повторный запуск использует кэш и не повторяет extraction.
- Ошибочный или неподдерживаемый образ даёт диагностируемую ошибку.
- Нет утечки оригинальных ресурсов в публичный build или CI artifacts.

Milestone M3: закрытая beta.

### Этап 8. Release candidate — 2–4 недели

Задачи:

- Заморозка форматов manifest и save data.
- Миграции сохранений.
- Crash/error reporting без отправки игровых ресурсов.
- Accessibility: remapping, субтитры, громкость категорий, screen shake и flashing controls.
- Лицензии зависимостей и понятная политика относительно оригинальных данных.
- Документация установки, импорта и совместимости образов.
- Regression pass по трассам, машинам, режимам и браузерам.

Milestone M4: release candidate.

## 5. Первый практический спринт

Цель первого спринта — не «начать игру», а закрыть самый дорогой вопрос: можем ли мы надёжно показать оригинальную машину и трассу в браузере.

### Sprint 1 — extraction foundation

- Инициализировать TypeScript workspace.
- Добавить `tools/extractor` и manifest schema.
- Автоматизировать BIN/CUE → ISO и InstallShield extraction.
- Подключить PIZ/RWS extraction.
- Выбрать одну машину (`Wildfire`) и одну трассу (`Warzone`) как fixtures разработки.
- Записать hashes и перечень их внутренних файлов.

### Sprint 2 — asset viewer

- Поднять минимальный Three.js viewer.
- Загрузить TXD и показать одну текстуру.
- Загрузить DFF и показать автомобиль.
- Добавить axes, orbit camera, wireframe и material inspection.
- Разобрать `GRAPHICS.BSP` и добавить overlay для `COLLIDE.BSP`.

Результат двух спринтов:

- URL локального asset viewer;
- автомобиль в браузере;
- отчёт о структуре одной трассы;
- обновлённая оценка Gate B и следующих сроков.

## 6. Quality gates и технические бюджеты

### Correctness

- Fixed timestep: 60 Hz.
- Игровая логика не читает wall-clock time напрямую.
- Каждое изменение физики проверяется хотя бы одним сохранённым replay.
- Парсеры всегда проверяют bounds, sizes и magic values.
- Неподдерживаемый chunk не должен приводить к silent corruption.

### Performance

Стартовые бюджеты, уточняемые после vertical slice:

- 60 fps при 1080p на среднем desktop GPU.
- Physics step p95 не более 4 ms.
- Render CPU p95 не более 8 ms.
- Отсутствие аллокаций в основных per-frame hot paths.
- Трассы и аудио загружаются по требованию.

### Delivery

- Initial shell загружается отдельно от игровых данных.
- Подготовленные данные имеют versioned manifest.
- Импорт можно повторить без ручной очистки браузерного storage.
- В репозитории и публичных artifacts отсутствуют оригинальные ресурсы.

## 7. Тестовая стратегия

- Unit tests для binary readers, chunk boundaries и manifest migrations.
- Синтетические fixtures для общих форматов; hashes вместо публикации оригинальных файлов.
- Golden metadata tests для локально доступных оригинальных ресурсов.
- Replay tests для физики и правил матча.
- Screenshot diff для asset viewer и фиксированных камер.
- Playwright smoke-tests в Chromium, Firefox и WebKit.
- Performance scene с четырьмя машинами, projectiles и максимальным числом эффектов.
- Ручные игровые сессии на нескольких моделях gamepad.

## 8. Основные риски

| Риск | Вероятность / влияние | Как снижаем |
|---|---|---|
| Неизвестный формат BSP | Высокая / критичное | Asset spike до разработки игры; анализ loader-функций `MFL.exe`; отдельный конвертер |
| Физика не похожа на оригинал | Высокая / критичное | Ручные сравнительные сессии, точечные записи расхождений, replay harness, data-driven tuning, отдельный physics gate |
| Несовместимые RenderWare extensions | Средняя / высокое | Chunk inspector, graceful fallback, сравнение с `librw` и существующими parsers |
| Слишком большой объём контента | Высокая / высокое | Vertical slice и подключение трасс пакетами |
| Различия gamepad mapping | Высокая / среднее | Экран назначения кнопок, профили, reconnect tests |
| Память браузера и длинные загрузки | Средняя / высокое | Streaming, Workers, OPFS, KTX2/Opus, lazy loading |
| Права на оригинальные данные | Средняя / критичное | Пользовательский импорт, отсутствие assets в репозитории, проверка до публичного релиза |
| Scope creep: online/mobile/modding | Высокая / высокое | Явно держать вне MVP и возвращаться после beta |

## 9. Что не входит в MVP

- Online multiplayer и rollback netcode.
- Mobile touch controls.
- Split-screen.
- VR/WebXR.
- Редактор трасс и полноценный mod SDK.
- Побайтовое совпадение с оригинальной физикой.
- Поддержка произвольных версий Mashed до стабилизации Fully Loaded Europe.
- WebGPU-only эффекты.

## 10. Порядок принятия решений

1. Сначала extraction.
2. Затем BSP и материалы.
3. Затем физика одной машины.
4. Затем полный матч на одной трассе.
5. Только после этого масштабирование контента и UI.
6. Доставка пользовательских данных и PWA — после доказанной игры.
7. Online multiplayer рассматривается после стабильной beta.

Если любой gate не пройден, мы обновляем оценку и устраняем риск до расширения scope. Количество написанного кода само по себе не считается прогрессом; прогрессом считается работающий проверяемый milestone.

## 11. Ближайшая контрольная точка

**M0: Asset feasibility**

Готово, когда одновременно выполнены четыре условия:

1. Образ извлекается одной командой.
2. `Wildfire` отображается в браузере с текстурами.
3. `Warzone` отображается как сцена.
4. Коллизия `Warzone` совпадает с видимой дорогой.

До M0 разработка меню, прогрессии, AI и полного списка оружия не начинается.

## 12. Полезные технические ориентиры

- [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html)
- [Rapier JavaScript getting started](https://rapier.rs/docs/user_guides/templates/getting_started_js/)
- [Rapier determinism](https://rapier.rs/docs/user_guides/javascript/determinism/)
- [librw — RenderWare reimplementation](https://github.com/aap/librw)
- [rw-parser — DFF/TXD parser for JavaScript](https://github.com/Timic3/rw-parser)
- [MashedFileExtractor](https://github.com/SciLor/MashedFileExtractor)
- [MashedRunner](https://github.com/SciLor/MashedRunner)
