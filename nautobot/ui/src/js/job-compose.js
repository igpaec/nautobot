import htmx from 'htmx.org';
import { createElement } from './utils.js';

/*
 * Live preview of composed Job variables: a `StringVar(compose="{{ device }}-{{ interface_name }}")` shows what it
 * comes to as the user fills in the variables it is composed from. The composing is done by the server, which is
 * asked each time the user pauses, so that what is shown is what the Job's `run()` is given.
 */

/*
 * Attributes that `ScriptVariable.as_field()` and `BaseJob.as_form_class()` give a composed field's widget. A disabled
 * field is left as it is: `BaseJob.as_form(approval_view=True)` disables every field to show a submission for review,
 * and what was submitted is not to be composed again from a form that would itself submit nothing.
 */
const FIELD_SELECTOR = '[data-nb-compose]:not(:disabled)';
const EDITABLE_ATTRIBUTE = 'data-nb-compose-editable';
const URL_ATTRIBUTE = 'data-nb-compose-url';

// The composition last received for a field, which is how an editable one is known to have been overwritten.
const LAST_ATTRIBUTE = 'data-nb-compose-last';
const ERROR_ATTRIBUTE = 'data-nb-compose-error';

// How long the user must pause before the server is asked.
const DEBOUNCE_MS = 250;

// Per form, the timer counting down to the next request and the request in flight.
const timers = new WeakMap();
const requests = new WeakMap();

const composedFieldsOf = (form) => [...form.querySelectorAll(FIELD_SELECTOR)];

/*
 * The form as it stands. Files play no part in a composition and are left out. A field that the Job modal shows but
 * does not let the user change is disabled, so it submits nothing and its value rides in `hx-vals` instead.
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

const compose = async (form) => {
  const url = form.querySelector(`${FIELD_SELECTOR}[${URL_ATTRIBUTE}]`)?.getAttribute(URL_ATTRIBUTE);
  if (!url) {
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

    const { errors = {}, values = {} } = await response.json();
    if (controller.signal.aborted) {
      return;
    }

    composedFieldsOf(form).forEach((field) => {
      if (field.name in values) {
        showValue(field, values[field.name]);
        showError(field, null);
      } else if (field.name in errors) {
        showError(field, errors[field.name]);
      }
    });
  } catch (error) {
    if (error.name !== 'AbortError') {
      // The fields keep what they show; the value is composed again by the server when the form is submitted.
      // eslint-disable-next-line no-console
      console.error('Unable to compose Job variables:', error);
    }
  }
};

const schedule = (form, delay) => {
  clearTimeout(timers.get(form));
  timers.set(
    form,
    setTimeout(() => compose(form), delay),
  );
};

const scheduleAllIn = (root) => {
  const forms = [...root.querySelectorAll(FIELD_SELECTOR)].map((field) => field.form).filter(Boolean);
  new Set(forms).forEach((form) => schedule(form, 0));
};

const onEdit = (event) => {
  const form = event.currentTarget;
  if (form.querySelector(FIELD_SELECTOR)) {
    schedule(form, DEBOUNCE_MS);
  }
};

const onFocusOut = (event) => {
  const field = event.target;
  if (field.matches?.(`${FIELD_SELECTOR}[${EDITABLE_ATTRIBUTE}]`) && field.form) {
    schedule(field.form, 0);
  }
};

/**
 * Initialize the live preview of composed Job variables, for Job forms on the page and those HTMX brings in later.
 * @returns {void} Do not return any value, attach event listeners.
 */
export const initializeJobCompose = () => {
  /*
   * Listened for with jQuery, which hears native events as well as its own: Select2 announces a pick with a jQuery
   * event only (https://github.com/select2/select2/issues/1908), and an object picked is as much a change as a
   * character typed.
   */
  $(document).on('input change', 'form', onEdit);
  document.addEventListener('focusout', onFocusOut);

  // Compose from what the form already holds: defaults, values from the URL, or a submission that was rejected.
  scheduleAllIn(document);
  htmx.onLoad((content) => scheduleAllIn(content));
};
