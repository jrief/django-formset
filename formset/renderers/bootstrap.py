from django.utils.html import format_html

from formset.renderers import ButtonSize, ButtonVariant, ClassList
from formset.renderers.default import FormRenderer as DefaultFormRenderer


class FormRenderer(DefaultFormRenderer):
    max_options_per_line = 4
    framework = 'bootstrap'

    def __init__(self, **kwargs):
        kwargs.setdefault('label_css_classes', 'form-label')
        super().__init__(**kwargs)

    _template_mapping = dict(DefaultFormRenderer._template_mapping, **{
        'django/forms/div.html': 'formset/bootstrap/form.html',
        'django/forms/widgets/checkbox.html': 'formset/bootstrap/widgets/checkbox.html',
        'django/forms/widgets/radio.html': 'formset/bootstrap/widgets/multiple_input.html',
        'django/forms/widgets/checkbox_select.html': 'formset/bootstrap/widgets/multiple_input.html',
        'formset/default/form.html': 'formset/bootstrap/form.html',
        'formset/default/collection.html': 'formset/bootstrap/collection.html',
        'formset/default/widgets/collection.html': 'formset/bootstrap/widgets/collection.html',
        'formset/default/widgets/dual_selector.html': 'formset/bootstrap/widgets/dual_selector.html',
        'formset/default/widgets/file.html': 'formset/bootstrap/widgets/file.html',
        'formset/default/widgets/richtextarea.html': 'formset/bootstrap/widgets/richtextarea.html',
        'formset/default/widgets/language_chooser.html': 'formset/bootstrap/widgets/language_chooser.html',
        'formset/default/widgets/translatable.html': 'formset/bootstrap/widgets/translatable.html',
    })

    def _amend_input(self, context):
        super()._amend_input(context)
        context['widget']['attrs']['class'].add('form-control')
        return context

    def _amend_checkbox(self, context):
        context['widget']['attrs']['class'] = ClassList('form-check-input')
        return context

    def _amend_range_input(self, context):
        super()._amend_input(context)
        context['widget']['attrs']['class'] = ClassList('form-range')
        return context

    def _amend_select(self, context):
        context['widget']['attrs']['class'] = ClassList('form-select')
        return context

    def _amend_button(self, context):
        class_list = ClassList(context['widget']['attrs'].get('class'))
        variant = context['widget']['variant']
        if not isinstance(variant, ButtonVariant):
            variant = 'outline-secondary'
        class_list.add(f'btn btn-{variant}')
        size = context['widget']['size']
        if size is ButtonSize.SMALL:
            class_list.add('btn-sm')
        elif size is ButtonSize.LARGE:
            class_list.add('btn-lg')
        context['widget']['attrs']['class'] = class_list
        context['icon_class'] = ' me-1' if context['icon_left'] else ' ms-1'
        return context

    def _amend_dual_selector(self, context):
        context.update(
            select_classes='form-select',
            lookup_field_classes='form-control form-control-sm',
        )
        class_list = ClassList(context['widget']['attrs'].get('class'))
        class_list.add('form-select')
        context['widget']['attrs']['class'] = class_list
        return context

    def _amend_file(self, context):
        return context  # intentionally noop

    def _amend_label(self, context):
        return super()._amend_label(context, hide_checkbox_label=True)

    def _amend_multiple_input(self, context):
        context = super()._amend_multiple_input(context)
        for _, optgroup, _ in context['widget']['optgroups']:
            for option in optgroup:
                option['attrs']['class'] = ClassList('form-check-input')
                option['template_name'] = 'formset/bootstrap/widgets/input_option.html'
        return context

    def _amend_fieldset(self, context):
        context = super()._amend_fieldset(context)
        context.update(
            help_text_template='formset/bootstrap/help_text.html',
        )
        return context

    def _amend_detached_field(self, context):
        context.update(
            help_text_template='formset/bootstrap/help_text.html',
        )
        return context

    _context_modifiers = dict(DefaultFormRenderer._context_modifiers, **{
        'django/forms/label.html': _amend_label,
        'django/forms/widgets/search.html': _amend_input,
        'django/forms/widgets/text.html': _amend_input,
        'django/forms/widgets/tel.html': _amend_input,
        'django/forms/widgets/email.html': _amend_input,
        'django/forms/widgets/date.html': _amend_input,
        'django/forms/widgets/datetime.html': _amend_input,
        'django/forms/widgets/number.html': _amend_input,
        'django/forms/widgets/url.html': _amend_input,
        'django/forms/widgets/password.html': _amend_input,
        'django/forms/widgets/textarea.html': _amend_input,
        'django/forms/widgets/select.html': _amend_select,
        'django/forms/widgets/checkbox.html': _amend_checkbox,
        'django/forms/widgets/checkbox_select.html': _amend_multiple_input,
        'django/forms/widgets/radio.html': _amend_multiple_input,
        'formset/default/detached_field.html': _amend_detached_field,
        'formset/default/fieldset.html': _amend_fieldset,
        'formset/default/widgets/altcha.html': _amend_input,
        'formset/default/widgets/button.html': _amend_button,
        'formset/default/widgets/calendar.html': _amend_input,
        'formset/default/widgets/datetime.html': _amend_input,
        'formset/default/widgets/file.html': _amend_file,
        'formset/default/widgets/range.html': _amend_range_input,
        'formset/default/widgets/selectize.html': _amend_select,
        'formset/default/widgets/selectize_country.html': _amend_select,
        'formset/default/widgets/translatable.html': _amend_input,
        'formset/default/widgets/dual_selector.html': _amend_dual_selector,
        'formset/default/widgets/geomap.html': _amend_input,
        'formset/default/widgets/richtextarea.html': _amend_input,
    })


def richtext_attributes(node):
    """
    Converts the internal representation of node attributes into a specific string such as
    ``class="specfic-css-class"``. This enforces paragraph styling according to Bootstrap's best practice.
    """
    classes = []
    for key, value in node.get('attrs', {}).items():
        if not value:
            continue
        if key == 'textIndent' and value == 'indent':
            classes.append('text-indent')
        elif key == 'textIndent' and value == 'outdent':
            classes.append('text-outdent')
        elif key == 'textMargin':
            classes.append(f'text-margin-{value}')
        elif key == 'textAlign' and value == 'left':
            classes.append('text-start')
        elif key == 'textAlign' and value == 'center':
            classes.append('text-center')
        elif key == 'textAlign' and value == 'right':
            classes.append('text-end')
    if classes:
        return format_html(' class="{classes}"', classes=' '.join(classes))
    return ''
