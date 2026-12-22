"""Page object for a Job's run form (/extras/jobs/<class_path>/run/)."""

import re

from playwright.sync_api import expect

from nautobot.playwright.base_page import BasePage


class JobRunPage(BasePage):
    """The form a Job is run or scheduled from."""

    def navigate(self, class_path):
        """Go to the run form of the Job with the given *class_path*, e.g. `example_app.jobs.ExampleJob`."""
        self._goto(f"/extras/jobs/{class_path}/run/")

    def stop_following(self):
        """Cut the form off from the server's answers from here on, as for a user who is quicker than they are."""
        self.page.route(re.compile(r"/form-state/$"), lambda route: route.abort())

    def field(self, field_name):
        """Locator for the text input or textarea named *field_name*."""
        return self.page.locator(self._TEXT_FIELD.format(field_name=field_name))

    def leave_field(self, field_name):
        """Move focus out of the field named *field_name*, as a user moving on to the next one does."""
        self.field(field_name).blur()

    def expect_field_read_only(self, field_name):
        """Assert that the field named *field_name* cannot be typed into."""
        expect(self.field(field_name)).not_to_be_editable()

    def expect_field_editable(self, field_name):
        """Assert that the field named *field_name* can be typed into."""
        expect(self.field(field_name)).to_be_editable()

    def expect_field_shown(self, field_name):
        """Assert (auto-retrying) that the field named *field_name* is in view and can be filled in."""
        expect(self.page.locator(self._FIELD_CONTAINER.format(field_name=field_name))).to_be_visible()
        expect(self.page.locator(f"[name='{field_name}']")).to_be_enabled()

    def expect_field_hidden(self, field_name):
        """Assert (auto-retrying) that the field named *field_name* is out of view, and so submits nothing."""
        expect(self.page.locator(self._FIELD_CONTAINER.format(field_name=field_name))).to_be_hidden()
        expect(self.page.locator(f"[name='{field_name}']")).to_be_disabled()

    def select_option(self, field_name, value):
        """Choose *value* in the plain (not Select2) `<select>` named *field_name*."""
        self.page.locator(f"select[name='{field_name}']").select_option(value)

    def run_now(self):
        """Submit the form with "Run Job Now", and return the ID of the job result it redirects to."""
        self.page.locator("button[name='_run']").click()
        return self.wait_for_job_result_redirect("Run Job Now")
