"""Job run form: variables composed from the Job's other variables (`StringVar(compose=...)`)."""

import pytest

from nautobot.extras.tests.integration.pages.job_run_page import JobRunPage

CLASS_PATH = "example_app.jobs.ExampleDynamicFormJob"


class JobComposedVariablesTestCase:
    """The live preview of composed Job variables, as the variables they are composed from are filled in."""

    @pytest.mark.behavioral
    def test_read_only_variable_is_composed_as_the_form_is_filled_in(
        self, auth_page, base_url, example_dynamic_form_job, created_device
    ):
        """A read-only composed variable shows the composition, and follows every change to its sources."""
        device = created_device["device"]
        page = JobRunPage(auth_page, base_url)
        page.navigate(CLASS_PATH)
        page.expect_field_read_only("full_name")

        page.fill_input("interface_name", "GigabitEthernet10")
        page.expect_field_value("full_name", "-GigabitEthernet10")

        page.select2_filter_pick("device", search=device["name"], pick_text=device["display"])
        page.expect_field_value("full_name", f"{device['name']}-GigabitEthernet10")

        page.fill_input("interface_name", "GigabitEthernet11")
        page.expect_field_value("full_name", f"{device['name']}-GigabitEthernet11")

    @pytest.mark.behavioral
    def test_editable_variable_follows_until_overwritten(
        self, auth_page, base_url, example_dynamic_form_job, created_device
    ):
        """An editable composed variable keeps the user's own value, and is composed again once that is cleared."""
        device = created_device["device"]
        location = created_device["location"]
        page = JobRunPage(auth_page, base_url)
        page.navigate(CLASS_PATH)
        page.expect_field_editable("interface_description")

        page.select2_filter_pick("device", search=device["name"], pick_text=device["display"])
        page.fill_input("interface_name", "GigabitEthernet10")
        page.expect_field_value(
            "interface_description", f"Uplink GigabitEthernet10 on {device['name']} ({location['name']})"
        )

        page.fill_input("interface_description", "My own description")
        page.fill_input("interface_name", "GigabitEthernet11")
        # The read-only variable shows that the form has been composed again; the overwritten one is left alone.
        page.expect_field_value("full_name", f"{device['name']}-GigabitEthernet11")
        page.expect_field_value("interface_description", "My own description")

        page.fill_input("interface_description", "")
        page.leave_field("interface_description")
        page.expect_field_value(
            "interface_description", f"Uplink GigabitEthernet11 on {device['name']} ({location['name']})"
        )
