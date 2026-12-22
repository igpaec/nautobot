from nautobot.core.celery import register_jobs
from nautobot.dcim.models import Location
from nautobot.extras.jobs import Job, ObjectVar, StringVar, TextVar
from nautobot.extras.models import Role


class TestComposeVars(Job):
    """Variables composed from other variables, read-only and editable."""

    role = ObjectVar(model=Role, required=False)
    interface_name = StringVar()
    # Read-only: always composed, with the variable's own validation applied to the result.
    full_name = StringVar(compose="{{ role }}-{{ interface_name }}", regex=r"^\S*$")
    # Editable, and composed from a variable that is itself composed.
    label = StringVar(compose="{{ full_name | upper }}", compose_editable=True, max_length=20)
    # Required, but composed from a variable that is not.
    role_name = StringVar(compose="{{ role.name }}")
    notes = TextVar(compose="{{ interface_name }} ({{ role.name }})", required=False)

    def run(self, role, interface_name, full_name, label, role_name, notes):  # pylint: disable=arguments-differ
        return f"{full_name} / {label} / {role_name} / {notes}"


class TestComposeBadTemplate(Job):
    """A composed variable whose template cannot be rendered."""

    interface_name = StringVar()
    full_name = StringVar(compose="{{ interface_name")

    def run(self, interface_name, full_name):  # pylint: disable=arguments-differ
        return full_name


class TestComposeThroughRelation(Job):
    """A variable composed through relations that may be empty."""

    location = ObjectVar(model=Location)
    path = StringVar(compose="{{ location.name }}/{{ location.tenant.name }}/{{ location.tenant.tenant_group.name }}")

    def run(self, location, path):  # pylint: disable=arguments-differ
        return path


class TestComposeUnknownName(Job):
    """A composed variable whose template names something that is not a variable of the Job."""

    interface_name = StringVar()
    full_name = StringVar(compose="{{ interface_nmae }}-{{ interface_name }}")

    def run(self, interface_name, full_name):  # pylint: disable=arguments-differ
        return full_name


register_jobs(TestComposeVars, TestComposeBadTemplate, TestComposeThroughRelation, TestComposeUnknownName)
