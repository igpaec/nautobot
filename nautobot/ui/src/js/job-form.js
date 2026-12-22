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
 * Attributes that `ScriptVariable.as_field()` gives a composed field's widget. A disabled field is left as it is: one
 * in a hidden row (see `showRow`), or one that the Job modal shows but does not let the user change.
 */
const COMPOSED_SELECTOR = '[data-nb-compose]:not(:disabled)';
const EDITABLE_ATTRIBUTE = 'data-nb-compose-editable';

// The composition last received for a field, which is how an editable one is known to have been overwritten.
const LAST_ATTRIBUTE = 'data-nb-compose-last';
const ERROR_ATTRIBUTE = 'data-nb-job-form-error';

/*
 * The attribute that `ScriptVariable.as_field()` gives a conditional field's widget, and the row `render_field.html`
 * renders the field in, which starts out hidden.
 */
const CONDITIONAL_SELECTOR = '[data-nb-show-if]';

// Marks the controls of a hidden row that were disabled here, as opposed to those the server rendered disabled.
const DISABLED_ATTRIBUTE = 'data-nb-job-form-disabled';
const CONTROL_SELECTOR = 'button, input, select, textarea';

// How long the user must pause before the server is asked.
const DEBOUNCE_MS = 250;

/*
 * How many times in a row the server is asked on its own account, i.e. because its answer changed what the form
 * submits (see `update`). More than enough for a chain of conditions to settle, and an end to one that never would.
 */
const MAX_PASSES = 5;

// Per form: the timer counting down to the next request, the request in flight, and the last one answered.
const timers = new WeakMap();
const requests = new WeakMap();
const answers = new WeakMap();

/*
 * A composed field that holds the composition it was last given submits nothing, here and when the form is submitted
 * for good, and so leaves the server to compose it. What it holds may be out of date -- the user can be quicker than
 * the answer -- and is in any case not a value of the user's own, which is what the server takes a submitted value of
 * an editable field to be.
 */
const onFormData = ({ formData, target: form }) => {
  form.querySelectorAll(COMPOSED_SELECTOR).forEach((field) => {
    if (formData.has(field.name) && field.value === field.getAttribute(LAST_ATTRIBUTE)) {
      formData.set(field.name, '');
    }
  });
};

/*
 * The form as it stands, as a query string. Files play no part in this and are left out. A field that the Job modal
 * shows but does not let the user change is disabled, so it submits nothing and its value rides in `hx-vals` instead.
 */
const serialize = (form) => {
  const data = new URLSearchParams([...new FormData(form)].filter(([, value]) => typeof value === 'string'));

  try {
    Object.entries(JSON.parse(form.getAttribute('hx-vals') ?? '{}'))
      .filter(([name]) => !data.has(name))
      .forEach(([name, value]) => [value].flat().forEach((item) => data.append(name, item)));
  } catch {
    // Not JSON, which `hx-vals` need not be; there is nothing to add then.
  }

  return data.toString();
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

const showRows = (form, isShown) =>
  form.querySelectorAll(CONDITIONAL_SELECTOR).forEach((field) => {
    // The field's own row and nothing else: a template that lays the field out some other way has no row to hide.
    const row = field.id ? field.closest(`#${CSS.escape(`${field.id}-container`)}`) : null;
    if (row) {
      showRow(row, isShown(field.name));
    }
  });

const showState = (form, { errors = {}, hidden = [], values = {} }) => {
  // Rows first: a composed field in a row that is now shown is one to bring up to date.
  showRows(form, (name) => !hidden.includes(name));

  form.querySelectorAll(COMPOSED_SELECTOR).forEach((field) => {
    if (field.name in values) {
      showValue(field, values[field.name]);
    }
  });

  form.querySelectorAll(`[${URL_ATTRIBUTE}]`).forEach((field) => showError(field, errors[field.name] ?? null));
};

const ask = async (url, body, signal) => {
  const response = await fetch(url, {
    body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    method: 'POST',
    signal,
  });
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return response.json();
};

const update = async (form, passes = MAX_PASSES) => {
  const url = form.querySelector(`[${URL_ATTRIBUTE}]`)?.getAttribute(URL_ATTRIBUTE);
  if (!url) {
    return;
  }

  // Only the latest answer is of any use, as an earlier one describes a form that has since changed.
  requests.get(form)?.abort();
  const controller = new AbortController();
  requests.set(form, controller);

  const body = serialize(form);
  try {
    /*
     * Typing in a field and then leaving it are two edits of the same form, so the answer to the first is shown
     * again rather than asked for again. Showing it again matters: it is what brings an editable field up to date
     * when the user leaves it (see `showValue`).
     */
    const answer = answers.get(form);
    const state = answer?.body === body ? answer.state : await ask(url, body, controller.signal);
    if (controller.signal.aborted) {
      return;
    }
    answers.set(form, { body, state });
    showState(form, state);
  } catch (error) {
    if (error.name !== 'AbortError') {
      /*
       * The composed fields keep what they show, and every conditional field is shown rather than risk hiding one
       * that is wanted. The server resolves the form again, in full, when it is submitted.
       */
      showRows(form, () => true);
      // eslint-disable-next-line no-console
      console.error('Unable to update the Job form:', error);
    }
    return;
  }

  /*
   * A hidden row submits nothing, so the answer that reveals one was worked out without its value, and whatever is
   * composed from or shown on that value is yet to be resolved. Ask again, now that the form submits something else.
   */
  if (passes > 1 && serialize(form) !== body) {
    await update(form, passes - 1);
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
  const forms = [...root.querySelectorAll(`[${URL_ATTRIBUTE}]`)].map((field) => field.form).filter(Boolean);
  new Set(forms).forEach((form) => schedule(form, 0));
};

const onEdit = (event) => {
  const form = event.currentTarget;
  if (form.querySelector(`[${URL_ATTRIBUTE}]`)) {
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
  document.addEventListener('formdata', onFormData);

  /*
   * Resolve what a form already holds: defaults, values from the URL, or a submission that was rejected. htmx raises
   * this for the page itself as well as for what it brings in later.
   */
  htmx.onLoad(scheduleAllIn);
};
