import htmx from 'htmx.org';
import { createElement } from './utils.js';

/*
 * Dynamic behavior of a Job's form, which follows the values the user fills in:
 *
 * - A composed variable, `StringVar(compose="{{ device }}-{{ interface_name }}")`, shows what it comes to.
 * - A conditional variable, `ChoiceVar(..., show_if="total_count | int == 26")`, is shown only while that holds.
 *
 * Both are worked out by the server, which is asked each time the user pauses, so that what the form shows is what
 * the Job's `run()` is given.
 */

// Where the server is asked; `BaseJob.as_form_class()` gives it to the widget of every dynamic field.
const URL_ATTRIBUTE = 'data-nb-job-form-url';

/*
 * Attributes that `ScriptVariable.as_field()` gives a composed field's widget. A disabled field is left as it is:
 * `BaseJob.as_form(approval_view=True)` disables every field to show a submission for review, and what was submitted
 * is not to be composed again from a form that would itself submit nothing.
 */
const COMPOSED_SELECTOR = '[data-nb-compose]:not(:disabled)';
const EDITABLE_ATTRIBUTE = 'data-nb-compose-editable';

// The composition last received for a field, which is how an editable one is known to have been overwritten.
const LAST_ATTRIBUTE = 'data-nb-compose-last';
const ERROR_ATTRIBUTE = 'data-nb-job-form-error';

// The row of a conditional field, which `render_field.html` renders hidden and names after the field.
const ROW_ATTRIBUTE = 'data-nb-show-if-row';
const ROW_SELECTOR = `[${ROW_ATTRIBUTE}]`;

// Marks the controls of a hidden row that were disabled here, as opposed to those the server rendered disabled.
const DISABLED_ATTRIBUTE = 'data-nb-job-form-disabled';
const CONTROL_SELECTOR = 'button, input, select, textarea';

// A form with something to ask the server about: a dynamic field that the user, or this module, has a say in.
const LIVE_SELECTOR = `[${URL_ATTRIBUTE}]:not(:disabled), [${URL_ATTRIBUTE}][${DISABLED_ATTRIBUTE}]`;

// How long the user must pause before the server is asked.
const DEBOUNCE_MS = 250;

// Per form, the timer counting down to the next request and the request in flight.
const timers = new WeakMap();
const requests = new WeakMap();

/*
 * The form as it stands. Files play no part in this and are left out. A field that the Job modal shows but does not
 * let the user change is disabled, so it submits nothing and its value rides in `hx-vals` instead.
 */
const getFormData = (form) => {
  const data = new FormData(form);
  [...data.entries()].filter(([, value]) => value instanceof File).forEach(([name]) => data.delete(name));

  try {
    Object.entries(JSON.parse(form.getAttribute('hx-vals') ?? '{}'))
      .filter(([name]) => !data.has(name))
      .forEach(([name, value]) => [value].flat().forEach((item) => data.append(name, item)));
  } catch {
    // Not JSON, which `hx-vals` need not be; there is nothing to add then.
  }

  return data;
};

const showError = (field, message) => {
  const feedback = field.parentElement.querySelector(`[${ERROR_ATTRIBUTE}]`);
  field.classList.toggle('is-invalid', Boolean(message));

  if (!message) {
    feedback?.remove();
  } else if (feedback) {
    feedback.textContent = message;
  } else {
    field.after(createElement('div', { [ERROR_ATTRIBUTE]: '', className: 'invalid-feedback', role: 'alert' }, message));
  }
};

/*
 * A read-only field always takes the composition. An editable one takes it for as long as it holds nothing else,
 * i.e. until the user types a value of their own, and takes it again once they clear that value.
 */
const showValue = (field, value) => {
  const isEditable = field.hasAttribute(EDITABLE_ATTRIBUTE);

  // Leave a field alone while the user is in it; it is brought up to date when they leave (see `onFocusOut`).
  if (isEditable && document.activeElement === field) {
    return;
  }

  const isOverwritten = isEditable && field.value !== '' && field.value !== field.getAttribute(LAST_ATTRIBUTE);
  field.setAttribute(LAST_ATTRIBUTE, value);
  if (!isOverwritten) {
    field.value = value;
  }
};

/*
 * Show or hide the row of a conditional field. The controls of a hidden row are disabled, so that a required field
 * the user cannot see does not stop the browser from submitting the form; a disabled control submits nothing, which
 * is as well, since the server gives a hidden variable its default whatever is submitted for it.
 */
const showRow = (row, isShown) => {
  row.classList.toggle('d-none', !isShown);

  if (isShown) {
    row.querySelectorAll(`[${DISABLED_ATTRIBUTE}]`).forEach((control) => {
      control.disabled = false;
      control.removeAttribute(DISABLED_ATTRIBUTE);
    });
  } else {
    [...row.querySelectorAll(CONTROL_SELECTOR)]
      .filter((control) => !control.disabled)
      .forEach((control) => {
        control.disabled = true;
        control.setAttribute(DISABLED_ATTRIBUTE, '');
      });
  }
};

const showAllRows = (form) => form.querySelectorAll(ROW_SELECTOR).forEach((row) => showRow(row, true));

const showState = (form, { errors = {}, hidden = [], values = {} }) => {
  // Rows first: a composed field in a row that is now shown is one to bring up to date.
  form.querySelectorAll(ROW_SELECTOR).forEach((row) => showRow(row, !hidden.includes(row.getAttribute(ROW_ATTRIBUTE))));

  form.querySelectorAll(COMPOSED_SELECTOR).forEach((field) => {
    if (field.name in values) {
      showValue(field, values[field.name]);
    }
  });

  form.querySelectorAll(`[${URL_ATTRIBUTE}]`).forEach((field) => showError(field, errors[field.name] ?? null));
};

const update = async (form) => {
  const url = form.querySelector(LIVE_SELECTOR)?.getAttribute(URL_ATTRIBUTE);
  if (!url) {
    // Nothing to ask, as of a form shown for review, so nothing is hidden either.
    showAllRows(form);
    return;
  }

  // Only the latest answer is of any use, as an earlier one describes a form that has since changed.
  requests.get(form)?.abort();
  const controller = new AbortController();
  requests.set(form, controller);

  try {
    const response = await fetch(url, {
      body: getFormData(form),
      credentials: 'same-origin',
      method: 'POST',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }

    const state = await response.json();
    if (!controller.signal.aborted) {
      showState(form, state);
    }
  } catch (error) {
    if (error.name !== 'AbortError') {
      /*
       * The composed fields keep what they show, and every conditional field is shown rather than risk hiding one
       * that is wanted. The server resolves the form again, in full, when it is submitted.
       */
      showAllRows(form);
      // eslint-disable-next-line no-console
      console.error('Unable to update the Job form:', error);
    }
  }
};

const schedule = (form, delay) => {
  clearTimeout(timers.get(form));
  timers.set(
    form,
    setTimeout(() => update(form), delay),
  );
};

const scheduleAllIn = (root) => {
  const forms = [...root.querySelectorAll(`[${URL_ATTRIBUTE}], ${ROW_SELECTOR}`)]
    .map((element) => element.closest('form'))
    .filter(Boolean);
  new Set(forms).forEach((form) => schedule(form, 0));
};

const onEdit = (event) => {
  const form = event.currentTarget;
  if (form.querySelector(LIVE_SELECTOR)) {
    schedule(form, DEBOUNCE_MS);
  }
};

const onFocusOut = (event) => {
  const field = event.target;
  if (field.matches?.(`${COMPOSED_SELECTOR}[${EDITABLE_ATTRIBUTE}]`) && field.form) {
    schedule(field.form, 0);
  }
};

/**
 * Initialize the dynamic behavior of Job forms, for those on the page and those HTMX brings in later.
 * @returns {void} Do not return any value, attach event listeners.
 */
export const initializeJobForm = () => {
  /*
   * Listened for with jQuery, which hears native events as well as its own: Select2 announces a pick with a jQuery
   * event only (https://github.com/select2/select2/issues/1908), and an object picked is as much a change as a
   * character typed.
   */
  $(document).on('input change', 'form', onEdit);
  document.addEventListener('focusout', onFocusOut);

  // Resolve what the form already holds: defaults, values from the URL, or a submission that was rejected.
  scheduleAllIn(document);
  htmx.onLoad((content) => scheduleAllIn(content));
};
