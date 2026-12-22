"""Page object for a Job's run form (/extras/jobs/<class_path>/run/)."""

from playwright.sync_api import expect

from nautobot.playwright.base_page import BasePage


class JobRunPage(BasePage):
    """The form a Job is run or scheduled from."""

    def navigate(self, class_path):
        """Go to the run form of the Job with the given *class_path*, e.g. `example_app.jobs.ExampleJob`."""
        self._goto(f"/extras/jobs/{class_path}/run/")

    def field(self, field_name):
        """Locator for the text input or textarea named *field_name*."""
        return self.page.locator(self._TEXT_FIELD.format(field_name=field_name))

    def leave_field(self, field_name):
        """Move focus out of the field named *field_name*, as a user moving on to the next one does."""
        self.field(field_name).blur()

    def expect_field_value(self, field_name, value):
        """Assert (auto-retrying) that the field named *field_name* holds exactly *value*."""
        expect(self.field(field_name)).to_have_value(value)

    def expect_field_read_only(self, field_name):
        """Assert that the field named *field_name* cannot be typed into."""
        expect(self.field(field_name)).not_to_be_editable()

    def expect_field_editable(self, field_name):
        """Assert that the field named *field_name* can be typed into."""
        expect(self.field(field_name)).to_be_editable()

    def row(self, field_name):
        """Locator for the form row (label, input and help text) of the field named *field_name*."""
        return self.page.locator(f"#id_{field_name}-container")

    def expect_field_shown(self, field_name):
        """Assert (auto-retrying) that the field named *field_name* is in view and can be filled in."""
        expect(self.row(field_name)).to_be_visible()
        expect(self.page.locator(f"[name='{field_name}']")).to_be_enabled()

    def expect_field_hidden(self, field_name):
        """Assert (auto-retrying) that the field named *field_name* is out of view, and so submits nothing."""
        expect(self.row(field_name)).to_be_hidden()
        expect(self.page.locator(f"[name='{field_name}']")).to_be_disabled()

    def select_option(self, field_name, value):
        """Choose *value* in the plain (not Select2) `<select>` named *field_name*."""
        self.page.locator(f"select[name='{field_name}']").select_option(value)

    def run_now(self):
        """Submit the form with "Run Job Now", and return the ID of the job result it redirects to."""
        self.page.locator("button[name='_run']").click()
        return self.wait_for_job_result_redirect("Run Job Now")
