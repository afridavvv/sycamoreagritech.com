(function () {
  'use strict';

  var header = document.querySelector('.site-header');
  var I18N = window.I18N || {};
  var lang = I18N.lang || 'en';
  var LANG_TAGS = { zh: 'zh-Hans', en: 'en', fr: 'fr', pt: 'pt' };

  // Old links used ?lang=xx on one page; each language now has its own URL.
  var asked = new URLSearchParams(location.search).get('lang');
  if (asked && asked !== lang && I18N.suggest && I18N.suggest[asked]) {
    location.replace(I18N.suggest[asked].url + location.hash);
    return;
  }

  var recipient = 'reception@sycamoreagritech.com';

  function store(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }
  function stored(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  // ---- Language menu (links to the same page in other languages) ----
  var langBtn = document.getElementById('langBtn');
  var langMenu = document.getElementById('langMenu');

  function setLangMenu(open) {
    langMenu.hidden = !open;
    langBtn.setAttribute('aria-expanded', String(open));
  }
  langBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    setMenu(false);
    setLangMenu(langMenu.hidden);
  });
  document.addEventListener('click', function (e) {
    if (!langMenu.hidden && !langMenu.contains(e.target)) setLangMenu(false);
  });
  document.querySelectorAll('a[hreflang]').forEach(function (a) {
    a.addEventListener('click', function () { store('lang', a.getAttribute('hreflang').slice(0, 2)); });
  });

  // ---- Suggest the visitor's own language (never redirects automatically) ----
  var suggest = document.getElementById('langSuggest');
  var preferred = stored('lang') || (navigator.language || '').slice(0, 2).toLowerCase();
  if (suggest && preferred !== lang && I18N.suggest && I18N.suggest[preferred] && stored('langSuggestClosed') !== lang) {
    var s = I18N.suggest[preferred];
    var text = document.getElementById('langSuggestText');
    var link = document.getElementById('langSuggestLink');
    text.textContent = s.text;
    text.lang = LANG_TAGS[preferred];
    link.textContent = s.go;
    link.lang = LANG_TAGS[preferred];
    link.href = s.url + location.hash;
    suggest.hidden = false;
    document.getElementById('langSuggestClose').addEventListener('click', function () {
      suggest.hidden = true;
      store('langSuggestClosed', lang);
    });
  }

  // ---- Mobile menu ----
  var menuBtn = document.getElementById('menuToggle');

  function setMenu(open) {
    header.classList.toggle('nav-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  }
  menuBtn.addEventListener('click', function () {
    var opening = !header.classList.contains('nav-open');
    setMenu(opening);
    if (opening) document.querySelector('#nav a').focus({preventScroll: true});
  });
  document.addEventListener('click', function (e) {
    if (!header.contains(e.target)) setMenu(false);
  });
  document.addEventListener('focusin', function (e) {
    if (!header.contains(e.target)) setMenu(false);
    if (!document.getElementById('lang').contains(e.target)) setLangMenu(false);
  });
  document.querySelectorAll('#nav a').forEach(function (a) {
    a.addEventListener('click', function () { setMenu(false); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (header.classList.contains('nav-open')) menuBtn.focus();
    setMenu(false);
    if (!langMenu.hidden) { setLangMenu(false); langBtn.focus(); }
  });

  // ---- Header shadow on scroll ----
  function onScroll() {
    header.classList.toggle('scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ---- Month names on the farming calendar ----
  var months = document.getElementById('scMonths');
  if (months && window.Intl) {
    var narrow = window.matchMedia && window.matchMedia('(max-width: 560px)').matches;
    var fmt = new Intl.DateTimeFormat(LANG_TAGS[lang], { month: lang === 'zh' ? 'numeric' : (narrow ? 'narrow' : 'short') });
    Array.prototype.forEach.call(months.children, function (el, i) {
      el.textContent = fmt.format(new Date(2026, i, 15)).replace('.', '');
    });
  }

  // ---- Gallery lightbox ----
  var lb = document.getElementById('lightbox');
  var lbImg = document.getElementById('lbImg');
  var lbCap = document.getElementById('lbCap');
  var items = Array.prototype.slice.call(document.querySelectorAll('.g-item'));
  var current = 0;

  function show(i) {
    current = (i + items.length) % items.length;
    var cap = items[current].querySelector('.g-cap');
    lbImg.src = items[current].getAttribute('data-full');
    lbImg.alt = cap ? cap.textContent : '';
    lbCap.textContent = cap ? cap.textContent : '';
  }

  if (lb && lb.showModal && items.length) {
    items.forEach(function (item, i) {
      item.addEventListener('click', function () {
        show(i);
        lb.showModal();
        document.body.classList.add('lb-lock');
      });
    });
    lb.addEventListener('close', function () {
      document.body.classList.remove('lb-lock');
      items[current].focus();
    });
    lb.querySelector('.lb-close').addEventListener('click', function () { lb.close(); });
    lb.querySelector('.lb-prev').addEventListener('click', function () { show(current - 1); });
    lb.querySelector('.lb-next').addEventListener('click', function () { show(current + 1); });
    lb.addEventListener('click', function (e) {
      if (e.target === lb || e.target.classList.contains('lb-figure')) lb.close();
    });
    lb.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') show(current - 1);
      if (e.key === 'ArrowRight') show(current + 1);
    });
  }

  // ---- Footer year ----
  document.querySelectorAll('[data-year]').forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });

  // Filter the nine machines by their existing work tags.
  var filters = document.getElementById('fleetFilters');
  if (filters) {
    filters.hidden = false;
    filters.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-work]');
      if (!button) return;
      filters.querySelectorAll('button').forEach(function (item) {
        item.setAttribute('aria-pressed', String(item === button));
      });
      var task = button.dataset.work;
      document.querySelectorAll('.equip').forEach(function (card) {
        card.hidden = task !== 'all' && !card.dataset.tags.split(',').includes(task);
      });
    });
  }

  // Online submissions use the website-only Supabase function. Drafts stay in the browser.
  var form = document.getElementById('quoteForm');
  if (!form) return;
  var fields = form.elements;
  var product = fields.namedItem('product');
  var status = document.getElementById('formStatus');
  var draft = document.getElementById('draft');
  var box = document.getElementById('draftBox');
  var copy = document.getElementById('copyEnquiry');
  var L = I18N.mail;
  var receipt = document.getElementById('receipt');
  var submitButton = form.querySelector('button[type="submit"]');
  var submitLabel = submitButton.textContent;
  var sending = false;
  var lastAttempt = null;
  var endpoint = 'https://yibtunwkafcboeyonkdf.supabase.co/functions/v1/enquiry';

  function newEnquiry() {
    receipt.hidden = true;
    form.hidden = false;
    lastAttempt = null;
    updateFields();
    form.focus({preventScroll: true});
  }
  document.getElementById('newEnquiry').addEventListener('click', function () {
    newEnquiry();
    form.scrollIntoView({block: 'start'});
  });

  function resetDraft() {
    status.textContent = '';
    box.hidden = true;
    draft.value = '';
  }
  function showMachine() {
    var selected = fields.namedItem('machine').selectedOptions[0];
    document.getElementById('machineName').textContent = selected.dataset.description || '';
  }
  fields.namedItem('machine').addEventListener('change', showMachine);
  function updateFields() {
    showMachine();
    var type = product.value;
    form.querySelectorAll('[data-for]').forEach(function (group) {
      group.hidden = !group.dataset.for.split(' ').includes(type);
      group.querySelector('input, select').disabled = group.hidden;
    });
    var label = form.querySelector('[for="f-qty"]');
    label.textContent = type === 'hire' ? label.dataset.area :
      type === 'other' ? label.dataset.other : label.dataset.tonnes;
    resetDraft();
  }
  product.addEventListener('change', updateFields);
  document.querySelectorAll('a[data-product]').forEach(function (link) {
    link.addEventListener('click', function () {
      if (sending) return;
      if (form.hidden) newEnquiry();
      product.value = link.dataset.product;
      if (link.dataset.item) {
        fields.namedItem(product.value === 'hire' ? 'machine' : 'crop').value = link.dataset.item;
      }
      updateFields();
      form.focus({preventScroll: true});
    });
  });

  function error(input, message) {
    var hint = document.getElementById(input.id.replace('f-', 'err-'));
    hint.textContent = message || '';
    hint.hidden = !message;
    input.classList.toggle('invalid', !!message);
    input.setAttribute('aria-invalid', String(!!message));
  }
  function validate() {
    var name = fields.namedItem('fullname');
    var email = fields.namedItem('email');
    var phone = fields.namedItem('phone');
    var noContact = !email.value.trim() && !phone.value.trim();
    error(name, name.value.trim() ? '' : L.invalidName);
    error(email, noContact ? document.getElementById('replyHelp').textContent :
      email.checkValidity() ? '' : L.invalidEmail);
    error(phone, phone.value.trim() && (!/^[+0-9() .-]+$/.test(phone.value.trim()) ||
      phone.value.replace(/\D/g, '').length < 6) ? L.invalidPhone : '');
    var invalid = form.querySelector('.invalid');
    if (invalid) invalid.focus();
    return !invalid;
  }
  form.addEventListener('input', function (event) {
    resetDraft();
    var target = event.target;
    if (target.classList.contains('invalid')) error(target, '');
    if (target.name === 'phone' && !fields.namedItem('email').value) error(fields.namedItem('email'), '');
  });

  function value(input) {
    return input.tagName === 'SELECT' ? (input.selectedOptions[0].dataset.description || input.selectedOptions[0].textContent) : input.value.trim();
  }
  function prepare() {
    var item = product.value === 'hire' ? fields.namedItem('machine') :
      product.value === 'trade' ? fields.namedItem('crop') : null;
    var subject = [L.subject, value(product), item && item.value && value(item), value(fields.namedItem('fullname'))]
      .filter(Boolean).join(' - ');
    var lines = [];
    form.querySelectorAll('input, select, textarea[name]').forEach(function (input) {
      if (input.name === 'website' || input.disabled || !input.value.trim()) return;
      var label = input.labels[0].textContent.replace(/\s*\*$/, '');
      lines.push(label + (lang === 'zh' ? '：' : lang === 'fr' ? ' : ' : ': ') + value(input));
    });
    var body = lines.join('\r\n');
    draft.value = subject + '\n\n' + body;
    box.hidden = false;
    return 'mailto:' + recipient + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }
  function showMessage(message) {
    status.textContent = message + ' ' + recipient;
    status.scrollIntoView({block: 'nearest'});
  }
  function setSending(active) {
    sending = active;
    submitButton.textContent = active ? L.sending : submitLabel;
    form.setAttribute('aria-busy', String(active));
    form.querySelectorAll('input,select,textarea,button').forEach(function (control) {
      control.disabled = active || !!control.closest('[data-for][hidden]');
    });
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (sending || !validate()) return;
    resetDraft();
    var data = Object.fromEntries(new FormData(form));
    data.lang = lang;
    data.page = location.pathname.replace(/index\.html$/, '');
    if (document.querySelector('.notfound')) data.page = '/404.html';
    var fingerprint = JSON.stringify(data);
    var timer;
    try {
      // Reuse the request ID after an ambiguous network failure.
      if (!lastAttempt || lastAttempt.body !== fingerprint) {
        lastAttempt = {body: fingerprint, id: crypto.randomUUID()};
      }
      data.id = lastAttempt.id;
      var controller = new AbortController();
      timer = setTimeout(function () { controller.abort(); }, 18000);
      setSending(true);
      var response = await fetch(endpoint, {
        method: 'POST', headers: {'Content-Type':'application/json'},
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
        body: JSON.stringify(data)
      });
      if (!response.ok) {
        status.textContent = response.status === 429 ? L.slow : response.status === 400 ? L.review : L.retry;
        return;
      }
      var result = await response.json();
      if (!/^SAL-[0-9A-F]{12}$/.test(result.reference)) throw new Error();
      document.getElementById('receiptNumber').textContent = result.reference;
      form.reset();
      lastAttempt = null;
      form.hidden = true;
      receipt.hidden = false;
      receipt.focus({preventScroll: true});
      receipt.scrollIntoView({block: 'center'});
    } catch (e) {
      status.textContent = L.retry;
    } finally {
      clearTimeout(timer);
      setSending(false);
      if (status.textContent) status.scrollIntoView({block: 'center'});
    }
  });

  document.getElementById('openEmail').addEventListener('click', function () {
    if (!validate()) return;
    var url = prepare();
    if (url.length > 1900) {
      showMessage(L.manual);
      draft.select();
      return;
    }
    showMessage(L.opened);
    window.location.href = url;
  });
  copy.addEventListener('click', async function () {
    if (!validate()) return;
    prepare();
    try {
      await navigator.clipboard.writeText(draft.value);
      showMessage(L.copied);
    } catch (e) {
      showMessage(L.manual);
      draft.focus();
      draft.select();
    }
  });
  form.noValidate = true;
  updateFields();
  form.hidden = false;
})();
