'use strict';

const demos = {
  rental: { name: 'Прокатная', mark: 'П', subtitle: 'Аренда инструмента' },
  market: { name: 'Рядом', mark: 'р', subtitle: 'Объявления по соседству' },
  workshops: { name: 'Глина и линии', mark: 'Г', subtitle: 'Студия мастер-классов' },
  repair: { name: 'Точный сервис', mark: 'Т', subtitle: 'Кабинет мастерской' },
  wholesale: { name: 'Полка.Снаб', mark: 'П', subtitle: 'Оптовый кабинет' },
};
const site = location.pathname.split('/')[1];
const app = document.querySelector('#app');
const dialog = document.querySelector('#modal');
const notice = document.querySelector('#toast');
const state = { view: 'main', search: '', category: '', data: {} };
const rubles = new Intl.NumberFormat('ru-RU');
const html = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const money = (value) => `${rubles.format(value)} ₽`;
const plural = (value, forms) => {
  const teens = value % 100;
  const suffix = value % 10;
  if (teens >= 11 && teens <= 14) return forms[2];
  if (suffix === 1) return forms[0];
  return suffix >= 2 && suffix <= 4 ? forms[1] : forms[2];
};

async function api(path, body) {
  const options = body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
  const response = await fetch(`/api/${path}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Не удалось сохранить данные.');
  return data;
}

let toastTimeout;
function showNotice(message, error = false) {
  clearTimeout(toastTimeout);
  notice.textContent = message;
  notice.dataset.kind = error ? 'error' : 'success';
  notice.hidden = false;
  toastTimeout = setTimeout(() => { notice.hidden = true; }, 8500);
}

function button(label, action, id = '', kind = 'primary') {
  return `<button type="button" class="button ${kind}" data-action="${action}"
    data-id="${html(id)}">${html(label)}</button>`;
}

function nav(label, action, selected) {
  return `<button type="button" class="nav-button${selected ? ' active' : ''}"
    data-action="${action}">${label}</button>`;
}

function brand() {
  const demo = demos[site];
  return `<a class="brand" href="/"><span class="brand-mark">${demo.mark}</span>
    <span>${demo.name}<small>${demo.subtitle}</small></span></a>`;
}

function topbar(navigation, action) {
  return `<header class="topbar"><div class="topbar-inner">
    ${brand()}<nav aria-label="Разделы">${navigation}</nav>${action}</div></header>`;
}

function hero(title, description, photo, action = '') {
  return `<section class="hero"><div class="hero-copy"><h1>${title}</h1>
    <p>${description}</p>${action}</div><div class="hero-image ${photo}" aria-hidden="true"></div></section>`;
}

function sectionHeading(title, size, type = ['запись', 'записи', 'записей']) {
  return `<div class="section-title"><h2>${title}</h2><span>${size} ${plural(size, type)}</span></div>`;
}

function empty(message) {
  return `<div class="empty">${message}</div>`;
}

function selectOptions(items, current = '') {
  return items.map((item) => `<option value="${html(item)}"${item === current ? ' selected' : ''}>${html(item)}</option>`).join('');
}

function filterBar(categories, placeholder) {
  return `<form class="filter-bar" data-form="filter">
    <input type="search" name="query" aria-label="Поиск" placeholder="${placeholder}" value="${html(state.search)}">
    <select name="category" aria-label="Категория"><option value="">Все категории</option>${selectOptions(categories, state.category)}</select>
    <button class="button primary" type="submit">Найти</button>
    ${state.search || state.category ? button('Сбросить', 'clear', '', 'ghost') : ''}
  </form>`;
}

function visible(items) {
  const query = state.search.toLocaleLowerCase('ru').trim();
  return items.filter((item) =>
    (!state.category || item.category === state.category) &&
    (!query || `${item.title} ${item.sku ?? ''}`.toLocaleLowerCase('ru').includes(query)));
}

function categoryList(items) {
  return [...new Set(items.map((item) => item.category))];
}

function rentalPage() {
  const { items, bookings } = state.data;
  const isBooking = state.view === 'bookings';
  const filtered = visible(items);
  const header = topbar(nav('Инструменты', 'main', !isBooking), button('Мои брони', 'bookings', '', 'outline'));
  const bookingsBody = bookings.length ? bookings.map((item) =>
    `<article class="record"><div class="record-mark">Б</div><div class="record-main">
      <h3>${html(item.title)}</h3><p>${dateLabel(item.start_date)} — ${dateLabel(item.end_date)}</p>
      </div><span class="tag success">Бронь создана</span><strong>${money(item.total)}</strong></article>`).join('')
    : empty('Выберите инструмент в каталоге, чтобы забронировать его.');
  const catalogue = filtered.map((item) => `<article class="record tool-row">
    <div class="record-mark">${html(item.code.split('–')[1])}</div>
    <div class="record-main"><h3>${html(item.title)}</h3><p>${html(item.detail)}</p></div>
    <span class="tag">${html(item.category)}</span><strong>${money(item.price)}<small> в день</small></strong>
    ${button('Выбрать даты', 'rent', item.id, 'outline')}</article>`).join('');
  return `${header}<main class="wrap">${isBooking
    ? `<section class="simple-title"><h1>Мои брони</h1><p>Даты аренды и итоговая стоимость.</p></section>
       <section class="records" aria-label="Брони">${bookingsBody}</section>`
    : `${hero('Инструменты для ремонта напрокат', 'Найдите нужный инструмент, выберите даты и узнайте стоимость аренды.', 'photo-rental')}
       ${filterBar(categoryList(items), 'Поиск по названию инструмента')}
       ${sectionHeading('Инструменты', filtered.length, ['позиция', 'позиции', 'позиций'])}
       <section class="records" aria-label="Каталог">${catalogue || empty('Инструменты по этому запросу не найдены.')}</section>`}
    </main>`;
}

function marketPage() {
  const { listings } = state.data;
  const mine = state.view === 'mine';
  const publicListings = listings.filter((item) => item.published);
  const filtered = mine ? listings.filter((item) => item.mine) : visible(publicListings);
  const header = topbar(nav('Объявления', 'main', !mine) + nav('Мои объявления', 'mine', mine),
    button('Подать объявление', 'new-listing'));
  const cards = filtered.map((item) => {
    const tools = mine ? button('Редактировать', 'edit-listing', item.id, 'outline') +
      button(item.published ? 'Снять' : 'Опубликовать', 'toggle-listing', item.id, 'ghost')
      : button('Открыть', 'listing-detail', item.id, 'outline');
    return `<article class="market-card">
      <div class="card-meta"><span class="tag">${html(item.category)}</span>${mine
        ? `<span class="tag ${item.published ? 'success' : ''}">${item.published ? 'Опубликовано' : 'Снято'}</span>` : ''}</div>
      <h3>${html(item.title)}</h3><p>${html(item.detail)}</p>
      <div class="market-price"><strong>${money(item.price)}</strong><span>${html(item.district)}</span></div>
      <div class="card-actions">${tools}</div></article>`;
  }).join('');
  return `${header}<main class="wrap">${mine
    ? `<section class="simple-title"><h1>Мои объявления</h1><p>Добавляйте новые предложения и редактируйте опубликованные.</p></section>`
    : `${hero('Вещи от соседей', 'Мебель, вещи для дома и находки для хобби в вашем районе.', 'photo-market')}
       ${filterBar(categoryList(publicListings), 'Поиск по объявлениям')}`}
    ${sectionHeading(mine ? 'Ваши публикации' : 'Объявления рядом', filtered.length, ['объявление', 'объявления', 'объявлений'])}
    <section class="market-grid${mine ? ' personal' : ''}" aria-label="Объявления">${cards || empty(
      mine ? 'Ваше первое объявление появится здесь после публикации.' : 'Объявления не найдены.')}</section>
  </main>`;
}

function workshopPage() {
  const { events } = state.data;
  const isBooked = state.view === 'reservations';
  const filtered = isBooked ? events.filter((item) => item.booked) : visible(events);
  const header = topbar(nav('Расписание', 'main', !isBooked), button('Мои записи', 'reservations', '', 'outline'));
  const cards = filtered.map((item) => `<article class="workshop-card">
    <div class="card-meta"><span class="tag">${html(item.category)}</span><span>${html(item.time_label)}</span></div>
    <h3>${html(item.title)}</h3><p>Ведёт ${html(item.coach)}</p>
    <div class="class-info"><strong>${money(item.price)}</strong>
      <span class="tag ${item.booked ? 'success' : ''}">${item.booked ? 'Вы записаны' :
        `${item.free} ${plural(item.free, ['место', 'места', 'мест'])}`}</span></div>
    ${item.booked ? button('Отменить запись', 'cancel-class', item.id, 'outline') :
      item.free > 0 ? button('Записаться', 'reserve-class', item.id) :
        '<span class="sold-out">Мест нет</span>'}</article>`).join('');
  return `${header}<main class="wrap">${isBooked
    ? `<section class="simple-title"><h1>Мои записи</h1><p>Предстоящие занятия и время начала.</p></section>`
    : `${hero('Гончарный круг, графика и рисунок', 'Посмотрите расписание студии и забронируйте место на занятии.', 'photo-workshops')}`}
    ${sectionHeading(isBooked ? 'Ваши занятия' : 'Ближайшие занятия', filtered.length, ['занятие', 'занятия', 'занятий'])}
    <section class="workshop-grid" aria-label="Мастер-классы">${cards || empty('У вас пока нет записей на занятия.')}</section>
  </main>`;
}

const statuses = {
  new: ['Новые', 'Новая', 'Принять'],
  progress: ['В работе', 'В работе', 'Завершить'],
  done: ['Завершённые', 'Завершена', ''],
};

function repairPage() {
  const { tickets } = state.data;
  const rows = state.view === 'main' ? tickets : tickets.filter((ticket) => ticket.status === state.view);
  const counts = Object.keys(statuses).map((key) => tickets.filter((t) => t.status === key).length);
  const filters = nav('Все заявки', 'main', state.view === 'main') +
    Object.entries(statuses).map(([key, info]) => nav(info[0], `stage-${key}`, state.view === key)).join('');
  const table = rows.map((item) => `<tr><td class="mono">ТС-${String(item.id).padStart(3, '0')}</td>
    <td><strong>${html(item.title)}</strong><small>${html(item.device)}</small></td>
    <td>${html(item.client)}</td><td><span class="tag status-${item.status}">${statuses[item.status][1]}</span></td>
    <td>${statuses[item.status][2] ? button(statuses[item.status][2], 'advance', item.id, 'outline') : '—'}</td></tr>`).join('');
  return `<div class="dashboard"><aside class="sidebar">${brand()}
    <nav aria-label="Фильтр заявок">${filters}</nav><div class="sidebar-end">Рабочее место мастера</div></aside>
    <main class="dashboard-body"><header class="dashboard-top"><span>Мастерская / Журнал ремонта</span><span class="user-chip">Мастер</span></header>
    <section class="dashboard-title"><div><h1>Заявки на ремонт</h1><p>Приём устройств и контроль статусов.</p></div>
    ${button('Новая заявка', 'new-ticket')}</section>
    <section class="metrics" aria-label="Сводка">${Object.entries(statuses).map(([key, info], index) =>
      `<div class="metric"><span class="metric-dot status-${key}"></span><strong>${counts[index]}</strong><span>${info[0]}</span></div>`).join('')}</section>
    <section class="table-panel"><div class="panel-heading"><h2>Журнал работ</h2><span>${rows.length} ${plural(rows.length, ['заявка','заявки','заявок'])}</span></div>
    <div class="table-scroll"><table><thead><tr><th>Номер</th><th>Устройство и проблема</th><th>Клиент</th><th>Статус</th><th>Действие</th></tr></thead>
    <tbody>${table || '<tr><td colspan="5">Нет заявок в этом статусе.</td></tr>'}</tbody></table></div></section>
    </main></div>`;
}

function wholesalePage() {
  const { stock } = state.data;
  const filtered = visible(stock);
  const header = topbar(nav('Каталог', 'main', true),
    `<a class="button outline" href="/api/wholesale/export.csv">Выгрузить каталог</a>`);
  const table = filtered.map((item) => `<tr>
    <td class="mono">${html(item.sku)}</td><td><strong>${html(item.title)}</strong></td>
    <td>${html(item.category)}</td><td><span class="tag ${item.stock ? 'success' : ''}">
    ${item.stock ? `${item.stock} ${html(item.unit)}` : 'Нет в наличии'}</span></td><td class="number">${money(item.price)}</td></tr>`).join('');
  return `${header}<main class="wrap">
    ${hero('Оптовый каталог и остатки', 'Проверяйте наличие, обновляйте позиции из файла поставщика и выгружайте актуальный прайс.', 'photo-wholesale',
       button('Загрузить прайс', 'import-stock'))}
    ${filterBar(categoryList(stock), 'Поиск по названию или артикулу')}
    <section class="table-panel"><div class="panel-heading"><h2>Товары</h2><span>${filtered.length} ${plural(filtered.length, ['позиция','позиции','позиций'])}</span></div>
    <div class="table-scroll"><table><thead><tr><th>Артикул</th><th>Название</th><th>Категория</th><th>Остаток</th><th>Цена</th></tr></thead>
    <tbody>${table || '<tr><td colspan="5">Позиции по этому запросу не найдены.</td></tr>'}</tbody></table></div></section>
  </main>`;
}

const pages = { rental: rentalPage, market: marketPage, workshops: workshopPage, repair: repairPage, wholesale: wholesalePage };

function hub() {
  return `<header class="topbar"><div class="topbar-inner"><span class="brand"><span class="brand-mark">В</span>Веб-сервисы</span></div></header>
    <main class="wrap"><section class="simple-title"><h1>Демонстрационные проекты</h1>
    <p>Пять самостоятельных сценариев работы с веб-сервисом.</p></section>
    <section class="market-grid">${Object.entries(demos).map(([key, demo]) =>
      `<article class="market-card"><div class="record-mark">${demo.mark}</div>
      <h3>${demo.name}</h3><p>${demo.subtitle}</p>
      <a class="button outline" href="/${key}/">Открыть</a></article>`).join('')}</section></main>`;
}

function render() {
  app.innerHTML = pages[site] ? pages[site]() : hub();
}

async function refresh() {
  state.data = await api(site);
  render();
}

function dateLabel(value) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(new Date(`${value}T12:00:00`));
}

function futureDate(offset) {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  const month = String(day.getMonth() + 1).padStart(2, '0');
  return `${day.getFullYear()}-${month}-${String(day.getDate()).padStart(2, '0')}`;
}

function modal(title, content) {
  dialog.innerHTML = `<div class="dialog-inner"><div class="dialog-heading"><h2>${html(title)}</h2>
    <button class="close" type="button" data-action="close" aria-label="Закрыть">×</button></div>${content}</div>`;
  dialog.showModal();
}

function textInput(label, name, value = '', maxLength = 100) {
  return `<label>${label}<input required name="${name}" value="${html(value)}" maxlength="${maxLength}"></label>`;
}

function rentalForm(id) {
  const item = state.data.items.find((entry) => entry.id === id);
  if (!item) return;
  modal('Забронировать инструмент', `<p class="dialog-caption">${html(item.title)} · ${money(item.price)} в день</p>
    <form class="stack" data-form="rent"><input name="id" type="hidden" value="${item.id}">
    <div class="field-pair"><label>С какого числа<input type="date" name="start" min="${futureDate(0)}" value="${futureDate(1)}" required></label>
    <label>По какое число<input type="date" name="end" min="${futureDate(0)}" value="${futureDate(2)}" required></label></div>
    <button type="submit" class="button primary">Забронировать</button></form>`);
}

function marketForm(item = {}) {
  const categories = ['Для дома', 'Мебель', 'Хобби', 'Техника'];
  modal(item.id ? 'Редактировать объявление' : 'Новое объявление', `<form class="stack" data-form="listing">
    <input name="id" type="hidden" value="${item.id ?? ''}">
    ${textInput('Название', 'title', item.title, 65)}
    <div class="field-pair"><label>Категория<select name="category">${selectOptions(categories, item.category)}</select></label>
    ${textInput('Район', 'district', item.district, 35)}</div>
    <label>Цена в рублях<input name="price" type="number" min="0" max="10000000" value="${item.price ?? ''}" required></label>
    <label>Описание<textarea name="detail" maxlength="240" required>${html(item.detail)}</textarea></label>
    <button type="submit" class="button primary">${item.id ? 'Сохранить изменения' : 'Опубликовать объявление'}</button>
    </form>`);
}

function listingDetail(id) {
  const item = state.data.listings.find((entry) => entry.id === id);
  if (!item) return;
  modal(item.title, `<p class="dialog-caption">${html(item.category)} · ${html(item.district)}</p>
    <p>${html(item.detail)}</p><p class="detail-price">${money(item.price)}</p>`);
}

function repairForm() {
  modal('Новая заявка', `<form class="stack" data-form="ticket">
    ${textInput('Проблема', 'title')}${textInput('Устройство', 'device', '', 40)}
    ${textInput('Имя клиента', 'client', '', 40)}
    <button type="submit" class="button primary">Создать заявку</button></form>`);
}

function importForm() {
  modal('Загрузить прайс', `<p class="dialog-caption">Файл CSV с разделителем «;». Столбцы — артикул, название, категория, остаток, цена и единица измерения. Используйте файл выгрузки как шаблон.</p>
    <form class="stack" data-form="import"><label>Файл CSV<input type="file" name="file" accept=".csv,text/csv" required></label>
    <button type="submit" class="button primary">Обновить каталог</button></form>`);
}

async function save(path, values, message, view = state.view) {
  await api(path, values);
  state.view = view;
  await refresh();
  if (dialog.open) dialog.close();
  showNotice(message);
}

const viewActions = new Set(['main', 'bookings', 'mine', 'reservations', 'stage-new', 'stage-progress', 'stage-done']);
const actions = {
  rent: rentalForm,
  'new-listing': () => marketForm(),
  'edit-listing': (id) => marketForm(state.data.listings.find((item) => item.id === id)),
  'listing-detail': listingDetail,
  'toggle-listing': (id) => save('market/toggle', { id }, 'Статус объявления обновлён.'),
  'reserve-class': (id) => save('workshops/reserve', { id }, 'Место забронировано.', 'reservations'),
  'cancel-class': (id) => save('workshops/cancel', { id }, 'Запись отменена. Место снова доступно.'),
  'new-ticket': repairForm,
  'import-stock': importForm,
  advance: (id) => save('repair/advance', { id, status: state.data.tickets.find((t) => t.id === id).status },
    'Статус заявки обновлён.'),
  clear: () => { state.search = ''; state.category = ''; render(); },
  close: () => dialog.close(),
};

document.addEventListener('click', async (event) => {
  const control = event.target.closest('button[data-action]');
  if (!control) return;
  const action = control.dataset.action;
  if (viewActions.has(action)) {
    state.view = action.replace(/^stage-/, '');
    render();
    return;
  }
  if (!actions[action]) return;
  control.disabled = true;
  try {
    await actions[action](Number(control.dataset.id));
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    control.disabled = false;
  }
});

const submissions = {
  rent: (data) => save('rental/book', data, 'Аренда забронирована.', 'bookings'),
  listing: (data) => save('market/save', data, data.id ? 'Изменения сохранены.' : 'Объявление опубликовано.', 'mine'),
  ticket: (data) => save('repair/create', data, 'Заявка добавлена.', 'main'),
  import: async (data) => {
    if (data.file.size > 32000) throw new Error('Для этого демо выберите файл до 32 КБ.');
    return save('wholesale/import', { csv: await data.file.text() }, 'Каталог обновлён из файла.');
  },
  filter: (data) => { state.search = data.query; state.category = data.category; render(); },
};

document.addEventListener('submit', async (event) => {
  const form = event.target;
  const submit = submissions[form.dataset.form];
  if (!submit) return;
  event.preventDefault();
  const control = form.querySelector('button[type="submit"]');
  control.disabled = true;
  try {
    await submit(Object.fromEntries(new FormData(form)));
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    control.disabled = false;
  }
});

if (pages[site]) {
  document.body.dataset.site = site;
  document.title = `${demos[site].name} — ${demos[site].subtitle}`;
  refresh().catch((error) => { app.innerHTML = '<main class="wrap"><h1>Демо недоступно</h1></main>'; showNotice(error.message, true); });
} else {
  render();
}
