from nautobot.core.celery import register_jobs
from nautobot.extras.jobs import BooleanVar, ChoiceVar, Job, StringVar


class TestConditionalVars(Job):
    """Variables shown only on a condition, some of it on a composed value."""

    int_count = ChoiceVar(choices=(("12", "12"), ("24", "24"), ("48", "48")), default="24")
    uplink_count = ChoiceVar(choices=(("2", "2"), ("4", "4")), default="4")
    total_count = StringVar(compose="{{ int_count | int + uplink_count | int }}")
    # Shown on a composed value, and holding a default while hidden.
    gbic = ChoiceVar(choices=(("1G", "1G"), ("10G", "10G")), default="1G", show_if="total_count | int == 26")
    # Shown on a conditional variable; required, and with no default.
    serial = StringVar(show_if="gbic == '10G'")
    # Composed from variables that may be hidden.
    summary = StringVar(compose="{{ total_count }}/{{ gbic }}/{{ serial }}")
    advanced = BooleanVar()
    notes = StringVar(required=False, show_if="advanced")

    def run(  # pylint: disable=arguments-differ
        self, int_count, uplink_count, total_count, gbic, serial, summary, advanced, notes
    ):
        return summary


class TestConditionalBadExpression(Job):
    """A conditional variable whose expression cannot be evaluated."""

    interface_name = StringVar()
    full_name = StringVar(required=False, show_if="interface_name ==")

    def run(self, interface_name, full_name):  # pylint: disable=arguments-differ
        return full_name


register_jobs(TestConditionalVars, TestConditionalBadExpression)
