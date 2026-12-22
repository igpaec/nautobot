"""Job run form: variables composed from the Job's other variables, or shown only on a condition."""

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


class JobConditionalVariablesTestCase:
    """A Job variable with `show_if`, shown only while its condition holds."""

    @pytest.mark.behavioral
    def test_variable_is_shown_while_its_condition_holds(self, auth_page, base_url, example_dynamic_form_job):
        """`gbic` is shown while the composed total count is 26, and hidden again once it is not."""
        page = JobRunPage(auth_page, base_url)
        page.navigate(CLASS_PATH)
        # The defaults: 24 interfaces and 4 uplinks
        page.expect_field_value("total_count", "28")
        page.expect_field_hidden("gbic")

        page.select_option("uplink_count", "2")
        page.expect_field_value("total_count", "26")
        page.expect_field_shown("gbic")

        page.select_option("int_count", "48")
        page.expect_field_value("total_count", "50")
        page.expect_field_hidden("gbic")

    @pytest.mark.behavioral
    @pytest.mark.usefixtures("require_celery_worker")
    def test_job_is_given_the_default_of_a_hidden_variable(
        self, auth_page, base_url, api, example_dynamic_form_job, created_device, wait_for_job_result
    ):
        """A value chosen while the variable was shown is not what the Job is run with once it is hidden."""
        device = created_device["device"]
        page = JobRunPage(auth_page, base_url)
        page.navigate(CLASS_PATH)
        page.select2_filter_pick("device", search=device["name"], pick_text=device["display"])
        page.fill_input("interface_name", "GigabitEthernet10")

        page.select_option("uplink_count", "2")
        page.expect_field_shown("gbic")
        page.select_option("gbic", "100G")
        page.select_option("uplink_count", "4")
        page.expect_field_hidden("gbic")

        job_result = wait_for_job_result(page.run_now())
        assert job_result["status"]["value"] == "SUCCESS"
        assert job_result["task_kwargs"]["total_count"] == "28"
        assert job_result["task_kwargs"]["gbic"] == "1G"
        assert job_result["task_kwargs"]["full_name"] == f"{device['name']}-GigabitEthernet10"
        # And they are what the Job's `run()` was given, by a worker that is running the same code as the server.
        logs = api.get(f"/api/extras/job-results/{job_result['id']}/logs/").json()
        messages = [entry["message"] for entry in logs]
        assert "Total count is 28" in messages
        assert "GBIC type is 1G" in messages
