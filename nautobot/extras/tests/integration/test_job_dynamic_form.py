"""Job run form: variables composed from the Job's other variables, or shown only on a condition."""

import pytest


class JobComposedVariablesTestCase:
    """The live preview of composed Job variables, as the variables they are composed from are filled in."""

    @pytest.mark.behavioral
    def test_read_only_variable_is_composed_as_the_form_is_filled_in(self, dynamic_form_page, created_device):
        """A read-only composed variable shows the composition, and follows every change to its sources."""
        device = created_device["device"]
        page = dynamic_form_page
        page.expect_field_read_only("full_name")

        page.fill_input("interface_name", "GigabitEthernet10")
        page.expect_input_value("full_name", "-GigabitEthernet10")

        page.pick_related("device", device)
        page.expect_input_value("full_name", f"{device['name']}-GigabitEthernet10")

        page.fill_input("interface_name", "GigabitEthernet11")
        page.expect_input_value("full_name", f"{device['name']}-GigabitEthernet11")

    @pytest.mark.behavioral
    def test_editable_variable_follows_until_overwritten(self, dynamic_form_page, created_device):
        """An editable composed variable keeps the user's own value, and is composed again once that is cleared."""
        device = created_device["device"]
        location = created_device["location"]
        page = dynamic_form_page
        page.expect_field_editable("interface_description")

        page.pick_related("device", device)
        page.fill_input("interface_name", "GigabitEthernet10")
        page.expect_input_value(
            "interface_description", f"Uplink GigabitEthernet10 on {device['name']} ({location['name']})"
        )

        page.fill_input("interface_description", "My own description")
        page.fill_input("interface_name", "GigabitEthernet11")
        # The read-only variable shows that the form has been composed again; the overwritten one is left alone.
        page.expect_input_value("full_name", f"{device['name']}-GigabitEthernet11")
        page.expect_input_value("interface_description", "My own description")

        page.fill_input("interface_description", "")
        page.leave_field("interface_description")
        page.expect_input_value(
            "interface_description", f"Uplink GigabitEthernet11 on {device['name']} ({location['name']})"
        )

    @pytest.mark.behavioral
    @pytest.mark.usefixtures("require_celery_worker")
    def test_untouched_suggestion_is_composed_again_when_submitted(
        self, dynamic_form_page, created_device, wait_for_job_result
    ):
        """A suggestion that the user left alone is not their value, however out of date it is when they submit."""
        device = created_device["device"]
        location = created_device["location"]
        page = dynamic_form_page
        page.pick_related("device", device)
        page.fill_input("interface_name", "GigabitEthernet1")
        suggestion = f"Uplink GigabitEthernet1 on {device['name']} ({location['name']})"
        page.expect_input_value("interface_description", suggestion)

        # The user finishes the name and submits before the form has caught up
        page.stop_following()
        page.fill_input("interface_name", "GigabitEthernet10")
        page.expect_input_value("interface_description", suggestion)

        job_result = wait_for_job_result(page.run_now())
        assert job_result["status"]["value"] == "SUCCESS"
        assert job_result["task_kwargs"]["interface_description"] == (
            f"Uplink GigabitEthernet10 on {device['name']} ({location['name']})"
        )


class JobConditionalVariablesTestCase:
    """A Job variable with `show_if`, shown only while its condition holds."""

    @pytest.mark.behavioral
    def test_variable_is_shown_while_its_condition_holds(self, dynamic_form_page):
        """`gbic` is shown while the composed total count is 26, and hidden again once it is not."""
        page = dynamic_form_page
        # The defaults: 24 interfaces and 4 uplinks
        page.expect_input_value("total_count", "28")
        page.expect_field_hidden("gbic")

        page.select_option("uplink_count", "2")
        page.expect_input_value("total_count", "26")
        page.expect_field_shown("gbic")

        page.select_option("int_count", "48")
        page.expect_input_value("total_count", "50")
        page.expect_field_hidden("gbic")

    @pytest.mark.behavioral
    def test_variable_composed_from_a_conditional_variable_follows_it(self, dynamic_form_page):
        """`summary` shows the GBIC type that the form holds: its default while hidden, and its value once shown."""
        page = dynamic_form_page
        page.expect_field_hidden("gbic")
        page.expect_input_value("summary", "28 ports, 1G GBIC")

        # Revealed, it submits a value again, which is what the summary is then composed from
        page.select_option("uplink_count", "2")
        page.expect_field_shown("gbic")
        page.expect_input_value("summary", "26 ports, 1G GBIC")
        page.select_option("gbic", "10G")
        page.expect_input_value("summary", "26 ports, 10G GBIC")

        page.select_option("uplink_count", "4")
        page.expect_field_hidden("gbic")
        page.expect_input_value("summary", "28 ports, 1G GBIC")

    @pytest.mark.behavioral
    @pytest.mark.usefixtures("require_celery_worker")
    def test_job_is_given_the_default_of_a_hidden_variable(
        self, dynamic_form_page, api, created_device, wait_for_job_result
    ):
        """A value chosen while the variable was shown is not what the Job is run with once it is hidden."""
        device = created_device["device"]
        page = dynamic_form_page
        page.pick_related("device", device)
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
