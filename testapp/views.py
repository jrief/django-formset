import functools
import json
import types
from urllib.parse import urlparse

from django.conf import settings
from django.contrib.sites.shortcuts import get_current_site
from django.core.files.uploadedfile import UploadedFile
from django.core.serializers.json import DjangoJSONEncoder
from django.db.models import Model
from django.db.models.fields.files import FieldFile
from django.forms.forms import BaseForm
from django.forms.models import BaseModelForm, construct_instance
from django.forms.renderers import get_default_renderer
from django.http import HttpResponse, HttpResponseBadRequest, JsonResponse
from django.template.loader import get_template
from django.urls import get_resolver, path, resolve, Resolver404
from django.utils.module_loading import import_string
from django.utils.safestring import mark_safe
from django.views.generic import FormView, TemplateView, UpdateView

from docutils.frontend import OptionParser
from docutils.io import StringOutput
from docutils.utils import new_document
from docutils.parsers.rst import Parser
from docutils.writers import get_writer_class

from formset.calendar import CalendarResponseMixin
from formset.forms import DeclarativeFieldsetMetaclass, FormsetModelFormMetaclass, FormMixin
from formset.translation.view import AutoTranslateResponseMixin
from formset.richtext.view import RichtextConversionResponseMixin
from formset.views import (
    FileUploadMixin,
    IncompleteSelectResponseMixin,
    FormCollectionView,
    FormCollectionViewMixin,
    FormViewMixin,
    EditCollectionView,
    BulkEditCollectionView,
)

from testapp.demo_helpers import SessionFormCollectionViewMixin
from testapp.forms.accordion import AccordionForm
from testapp.forms.address import AddressForm
from testapp.forms.advertisement import AdvertisementForm, initial_json
from testapp.forms.article import ArticleForm
from testapp.forms.blog import BlogModelForm
from testapp.forms.captcha import CaptchaForm
from testapp.forms.company import CompanyCollection, CompaniesCollection
from testapp.forms.complete import CompleteForm
from testapp.forms.contact import (
    SimpleContactCollection, ContactCollection, ContactCollectionList, IntermediateContactCollectionList,
    SortableContactCollection, SortableContactCollectionList
)
from testapp.forms.birthdate import BirthdateBoxForm, BirthdateCalendarForm, BirthdateInputForm, BirthdatePickerForm
from testapp.forms.booking import (
    BookingBoxForm, BookingCalendarForm, BookingDualCalendarForm, BookingPickerForm, BookingDualPickerForm
)
from testapp.forms.button import ButtonActionsForm
from testapp.forms.cafeteria import CafeteriaCollection, CoffeeOrderCollection
from testapp.forms.carousel import CarouselForm
from testapp.forms.checkout import CheckoutCollection
from testapp.forms.church import ChurchModelForm
from testapp.forms.country import CountryForm
from testapp.forms.county import CountyForm
from testapp.forms.customer import CustomerForm
from testapp.forms.event import EventOccurrenceCollection, EventSeriesCollection
from testapp.forms.gallerycollection import GalleryCollection
from testapp.forms.galleryform import GalleryImageForm
from testapp.forms.instructions import InstructionModelForm
from testapp.forms.issue import EditIssueCollection, EditIssueManyCollection
from testapp.forms.moment import MomentBoxForm, MomentCalendarForm, MomentInputForm, MomentPickerForm
from testapp.forms.moon import MoonForm, MoonCalendarRenderer
from testapp.forms.opinion import OpinionForm
from testapp.forms.person import (
    sample_person_data, BootstrapRenderedPersonForm, ModelPersonForm, PersonForm,
)
from testapp.forms.pet import PetModelForm
from testapp.forms.price import PriceForm
from testapp.forms.phone import PhoneForm
from testapp.forms.product import ProductForm
from testapp.forms.poll import ModelPollForm, PollCollection
from testapp.forms.profile import ProfileCollection
from testapp.forms.questionnaire import QuestionnaireForm
from testapp.forms.range import RangeForm
from testapp.forms.simpsons import SimpsonsForm
from testapp.forms.schedule import (
    ScheduleBoxForm, ScheduleCalendarForm, ScheduleDualCalendarForm, ScheduleDualPickerForm, SchedulePickerForm
)
from testapp.forms.state import StateFilteredForm, StateForm, StatesForm
from testapp.forms.terms_of_use import AcceptTermsCollection
from testapp.forms.user import UserCollection, UserExtensionCollection
from testapp.forms.upload import UploadForm
from testapp.forms.wedding import WeddingForm
from testapp.models import (
    BlogModel, ChurchModel, Company, EventSeriesModel, IssueModel, InstructionModel, PersonModel, PageModel, PollModel,
    PetModel, ProductModel, Reporter, User
)
from testapp.models.gallery import Gallery


parser = Parser()


class JSONEncoder(DjangoJSONEncoder):
    def default(self, o):
        if isinstance(o, (UploadedFile, FieldFile)):
            return o.name
        if isinstance(o, Model):
            return repr(o)
        if hasattr(o, '__iter__'):
            return [self.default(i) for i in o]
        return super().default(o)


def render_suburls(request, extra_context=None):
    all_urls = filter(lambda url: url, (v[0][0][0] for v in get_resolver(__name__).reverse_dict.values()))
    all_urls = functools.reduce(lambda l, t: l.append(t) or l if t not in l else l, all_urls, [])
    context = {
        'framework': request.resolver_match.app_name,
        'all_urls': all_urls,
    }
    if extra_context:
        context.update(extra_context)
    template = get_template('testapp/index.html')
    return HttpResponse(template.render(context))


class SuccessView(TemplateView):
    template_name = 'success.html'

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context.update({
            'framework': self.request.resolver_match.app_name,
            'leaf_breadcrumb': "Success",
            'valid_formset_data': self.request.session.get('valid_formset_data'),
        })
        return context


class RenderRichtextView(TemplateView):
    template_name = 'testapp/render-richtext.html'

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context.update({
            'framework': self.request.resolver_match.app_name,
            'leaf_breadcrumb': "Success",
            'content': initial_json['ad_text'],
        })
        return context


class DemoViewMixin:
    def get_success_url(self):
        return '/success'

    @property
    def framework(self):
        return self.request.resolver_match.app_name

    @property
    def mode(self):
        if self.request.resolver_match.url_name:
            return self.request.resolver_match.url_name.split('.')[-1]

    def get_css_classes(self):
        css_classes = dict(demo_css_classes[self.framework].get('*', {}))
        css_classes.update(demo_css_classes[self.framework].get(self.mode, {}))
        return css_classes

    def get_context_data(self, **kwargs):
        context_data = super().get_context_data(**kwargs)
        if self.framework != 'default':
            context_data.update(framework=self.framework)
        if isinstance(self, FormCollectionViewMixin):
            holder_class = self.collection_class
        else:
            holder_class = self.form_class
        context_data.update(
            leaf_name=holder_class.__name__,
            valid_formset_data=self.request.session.get('valid_formset_data'),
            extra_data=json.dumps({'foo': 'bar'}, cls=JSONEncoder),
            **self.get_css_classes(),
        )
        self.request.session.pop('valid_formset_data', None)
        if holder_class.__doc__:
            template = settings.BASE_DIR / 'testapp/templates/docutils.txt'
            writer = get_writer_class('html5')()
            docsettings = OptionParser(components=(Parser, writer), defaults={'template': template}).get_default_values()
            document = new_document('rst-doc', settings=docsettings)
            unindent = min(len(l) - len(l.lstrip()) for l in holder_class.__doc__.splitlines() if l)
            docstring = [l[unindent:] for l in holder_class.__doc__.splitlines()]
            if self.extra_doc:
                docstring.append('\n')
                docstring.extend(self.extra_doc.splitlines())
            docstring.extend(['', '------'])
            parser.parse('\n'.join(docstring), document)
            destination = StringOutput(encoding='utf-8')
            writer.write(document, destination)
            context_data['doc'] = mark_safe(destination.destination.decode('utf-8'))

        return context_data

    def extract_docstring(self):
        pass


class DemoFormViewMixin(
    DemoViewMixin,
    CalendarResponseMixin,
    IncompleteSelectResponseMixin,
    FileUploadMixin,
    RichtextConversionResponseMixin,
    AutoTranslateResponseMixin,
    FormViewMixin,
):
    template_name = 'testapp/native-form.html'
    extra_context = {
        'click_actions': 'disable -> submit -> reload !~ scrollToError',
    }
    extra_doc = None

    def form_valid(self, form):
        formset_data = json.loads(self.request.body)['formset_data']
        self.request.session['valid_formset_data'] = json.dumps(
            formset_data, cls=JSONEncoder, indent=2, ensure_ascii=False
        )
        return super().form_valid(form)

    def get_form_class(self):
        form_class = super().get_form_class()
        renderer_class = import_string(f'formset.renderers.{self.framework}.FormRenderer')
        attrs = self.get_css_classes()
        attrs.pop('button_css_classes', None)
        renderer = renderer_class(**attrs)
        if issubclass(form_class, FormMixin):
            if form_class.default_renderer is None:
                form_class.default_renderer = renderer
            return form_class
        if self.mode != 'native':
            if issubclass(form_class, BaseModelForm):
                metaclass = FormsetModelFormMetaclass
            elif issubclass(form_class, BaseForm):
                metaclass = DeclarativeFieldsetMetaclass
            else:
                raise RuntimeError("Must never reach this point.")
            form_class = types.new_class(
                form_class.__name__,
                bases=(FormMixin, form_class),
                kwds={'metaclass': metaclass},
                exec_body=lambda ns: ns.update(default_renderer=renderer),
            )
        return form_class

    def formset_to_document(self, request):
        body = dict(self._request_body)
        if body.pop('custom_hyperlink', None):
            if page_id := body.get('page_id'):
                # assert that the page_id is valid, otherwise  and return the page_id in the response
                try:
                    page = PageModel.objects.get(id=page_id)
                    return {'href': None, 'page_id': page.id, 'link_type': 'internal'}
                except (KeyError, PageModel.DoesNotExist, Resolver404):
                    body['page_id'] = None

            if href := body.get('href'):
                # if an external URL is provided, rewrite it as internal link if it matches
                try:
                    parseres = urlparse(href)
                    if get_current_site(request).domain == parseres.netloc:
                        match = resolve(parseres.path)
                        page = PageModel.objects.get(slug=match.kwargs['slug'])
                        return {'href': None, 'page_id': page.id, 'link_type': 'internal'}
                except (KeyError, PageModel.DoesNotExist, Resolver404):
                    pass

            return body
        return super().formset_to_document(request)

class DemoFormView(DemoFormViewMixin, FormView):
    pass


class DemoModelFormView(DemoFormViewMixin, UpdateView):
    def get_queryset(self):
        queryset = super().get_queryset()
        return queryset.filter(created_by=self.request.session.session_key)

    def get_object(self, queryset=None):
        if queryset is None:
            queryset = self.get_queryset()
        return queryset.last()

    def form_valid(self, form):
        response = super().form_valid(form)
        if not self.request.session.session_key:
            self.request.session.cycle_key()
        if form.instance.created_by != self.request.session.session_key:
            form.instance.created_by = self.request.session.session_key
            form.instance.save(update_fields=['created_by'])
        return response


class DemoFormCollectionViewMixin(DemoViewMixin, CalendarResponseMixin, IncompleteSelectResponseMixin, FileUploadMixin):
    template_name = 'testapp/form-collection.html'
    extra_doc = None
    extra_context = {
        'click_actions': 'disable -> submit -> reload !~ scrollToError',
        #'auto_disable': True,
    }

    def get_collection_class(self):
        collection_class = super().get_collection_class()
        attrs = self.get_css_classes()
        attrs.pop('button_css_classes', None)
        renderer_class = import_string(f'formset.renderers.{self.framework}.FormRenderer')
        collection_class.default_renderer = renderer_class(**attrs)
        return collection_class

    def get_form_collection(self):
        """
        This method replaces the form renderer by a specialized version which is specified in css_classes.
        Used to show how to style forms nested inside collections.
        """
        def traverse_holders(declared_holders, path=None):
            for name, holder in declared_holders.items():
                key = f'{path}.{name}' if path else name
                if hasattr(holder, 'declared_holders'):
                    traverse_holders(holder.declared_holders, key)
                elif key in css_classes:
                    holder.renderer = form_collection.default_renderer.__class__(**css_classes[key])
                else:
                    holder.renderer = get_default_renderer()

        css_classes = demo_css_classes[self.framework]
        form_collection = super().get_form_collection()
        traverse_holders(form_collection.declared_holders)
        return form_collection

    def form_collection_valid(self, form_collection):
        formset_data = json.loads(self.request.body)['formset_data']
        self.request.session['valid_formset_data'] = json.dumps(
            formset_data, cls=JSONEncoder, indent=2, ensure_ascii=False
        )
        return super().form_collection_valid(form_collection)


class DemoFormCollectionView(DemoFormCollectionViewMixin, FormCollectionView):
    pass


class DemoModelCollectionView(DemoFormCollectionViewMixin, SessionFormCollectionViewMixin, EditCollectionView):
    pass


class EventSeriesCollectionView(DemoFormCollectionViewMixin, SessionFormCollectionViewMixin, EditCollectionView):
    collection_class = EventSeriesCollection
    model = EventSeriesModel
    template_name = 'testapp/form-collection-no-buttons.html'

    def form_collection_valid(self, form_collection):
        if (
            form_collection.partial and
            isinstance(form_collection.valid_holders.get('occurrences'), EventOccurrenceCollection)
        ):
            occurrences = {
                index: {'event_occurrence': {'id': entry['event_occurrence'].instance.id}}
                for index, entry in enumerate(form_collection.valid_holders['occurrences'].valid_holders)
                if entry['event_occurrence'].created
            }
            return JsonResponse({'occurrences': occurrences})
        return super().form_collection_valid(form_collection)

    def get_success_url(self):
        return super().get_success_url()


class CompanyCollectionView(DemoFormCollectionViewMixin, SessionFormCollectionViewMixin, EditCollectionView):
    model = Company
    collection_class = CompanyCollection
    template_name = 'testapp/form-collection.html'
    extra_context = {
        'click_actions': 'disable -> submit -> reload !~ scrollToError',
        'force_submission': False,
    }


class CompaniesCollectionView(DemoFormCollectionViewMixin, BulkEditCollectionView):
    model = Company
    collection_class = CompaniesCollection
    template_name = 'testapp/form-collection.html'
    extra_context = {
        'click_actions': 'disable -> submit -> reload !~ scrollToError',
    }

    def get_queryset(self):
        queryset = super().get_queryset()
        if not self.request.session.session_key:
            self.request.session.cycle_key()
        return queryset.filter(created_by=self.request.session.session_key)

    def get_form_collection(self):
        form_collection = super().get_form_collection()
        if self.request.method == 'POST':
            # when posting, assign all instances to the current user
            if not self.request.session.session_key:
                self.request.session.cycle_key()
            created_by = self.request.session.session_key
            for data in form_collection.data:
                data['company']['created_by'] = created_by
        return form_collection

    def form_collection_valid(self, form_collection):
        for holder in form_collection.valid_holders:
            holder['company'].instance.created_by = self.request.session.session_key
        return super().form_collection_valid(form_collection)


class ComponentFormView(DemoModelFormView):
    filtered_type = None

    def get_queryset(self):
        queryset = super().get_queryset()
        return queryset.filter(type=self.filtered_type)

    def get_form_kwargs(self):
        form_kwargs = super().get_form_kwargs()
        attrs = self.get_css_classes()
        attrs.pop('button_css_classes', None)
        renderer_class = import_string(f'formset.renderers.{self.framework}.FormRenderer')
        form_kwargs['renderer'] = renderer_class(**attrs)
        return form_kwargs

    def form_valid(self, form):
        form.instance.type = self.filtered_type
        return super().form_valid(form)


class GalleryCollectionView(DemoFormCollectionViewMixin, SessionFormCollectionViewMixin, EditCollectionView):
    model = Gallery
    collection_class = GalleryCollection
    template_name = 'testapp/form-collection.html'
    extra_context = {
        'click_actions': 'disable -> submit -> reload !~ scrollToError',
        'force_submission': False,
    }


class IssueCollectionView(DemoFormCollectionViewMixin, SessionFormCollectionViewMixin, EditCollectionView):
    model = IssueModel
    collection_class = EditIssueCollection
    template_name = 'testapp/form-collection.html'

    def form_collection_valid(self, form_collection):
        if form_collection.partial:
            if valid_holder := form_collection.valid_holders.get('create_reporter'):
                reporter = construct_instance(valid_holder, Reporter())
            elif valid_holder := form_collection.valid_holders.get('edit_reporter'):
                reporter = Reporter.objects.get(id=valid_holder.cleaned_data['id'])
                construct_instance(valid_holder, reporter)
            else:
                return HttpResponseBadRequest("Form data is missing.")
            reporter.save()
            return JsonResponse({'reporter_id': reporter.id})
        return super().form_collection_valid(form_collection)


demo_css_classes = {
    'default': {'*': {}},
    'bootstrap': {
        '*': {
            'field_css_classes': {
                '*': 'mb-2',
                'submit': 'd-grid col-3',
                'reset': 'd-grid col-3',
            },
            'fieldset_css_classes': 'border rounded p-3 mt-3 mb-2',
            'button_css_classes': 'mt-3',
        },
        'address': {
            'form_css_classes': 'row',
            'field_css_classes': {
                '*': 'mb-2 col-12',
                'postal_code': 'mb-2 col-4',
                'city': 'mb-2 col-8',
                'submit': 'd-grid col-6 col-md-5 col-lg-4 col-xl-3',
                'reset': 'd-grid col-6 col-md-5 col-lg-4 col-xl-3',
            },
        },
        'contact': {
            'form_css_classes': 'row',
            'field_css_classes': {
                '*': 'mb-2 col-12',
                'next': 'mt-2 offset-6 col-6',
            },
        },
        'shipping': {
            'form_css_classes': 'row',
            'field_css_classes': {
                '*': 'mb-2 col-12',
                'postal_code': 'mb-2 col-4',
                'city': 'mb-2 col-8',
                'previous': 'mt-2 col-6',
                'next': 'mt-2 col-6',
            },
        },
        'payment': {
            'form_css_classes': 'row',
            'field_css_classes': {
                '*': 'mb-2 col-12',
                'previous': 'mt-2 col-6',
                'submit': 'mt-2 col-6',
            },
        },
        'horizontal': {
            'field_css_classes': 'row mb-3',
            'label_css_classes': 'col-sm-3',
            'control_css_classes': 'col-sm-9',
            'button_css_classes': 'offset-sm-3',
        },
        'page': {
            'form_css_classes': 'row',
            'field_css_classes': {
                '*': 'mb-2 col-12',
                'reporter': 'mb-2 col-lg-8 col-md-6',
                'edit_reporter': 'mt-4 pt-2 col-lg-2 col-md-3',
                'add_reporter': 'mt-4 pt-2 col-lg-2 col-md-3',
            },
        },
        'simplecontact': {
            'form_css_classes': 'row',
            'field_css_classes': {
                '*': 'col-12 mb-2',
                'profession.company': 'col-6 mb-2',
                'profession.job_title': 'col-6 mb-2',
            },
        },
        'numbers.number': {
            'form_css_classes': 'row',
            'field_css_classes': {
                'phone_number': 'mb-2 col-8',
                'label': 'mb-2 col-4',
                '*': 'mb-2 col-12',
            },
        },
        # 'terms_of_use': {
        #     'field_css_classes': {
        #         '*': 'mb-2 col-12',
        #         'submit': 'd-grid col-3',
        #         'reset': 'd-grid col-3',
        #     },
        # },
    },
    'bulma': {
        '*': {
            'field_css_classes': 'mb-2',
        },
    },
    'foundation': {},
    'tailwind': {
        '*': {'field_css_classes': 'mb-4'},
        'address': {
            'form_css_classes': 'flex flex-wrap -mx-3',
            'field_css_classes': {
                '*': 'mb-4 px-3 w-full',
                'postal_code': 'mb-4 px-3 w-2/5',
                'city': 'mb-4 px-3 w-3/5',
            },
        },
        'numbers.number': {
            'form_css_classes': 'flex flex-wrap -mx-3',
            'field_css_classes': {
                '*': 'mb-4 px-3 w-full',
                'phone_number': 'mb-4 px-3 w-3/4',
                'label': 'mb-4 px-3 w-1/4',
            },
        }
    },
    'uikit': {
        '*': {'field_css_classes': 'uk-margin-bottom'},
    },
}

extra_doc_native = """
Here we use a native Django Form instance to render the form suitable for the ``<django-formset>``-widget.

Then that form instance is rendered using the special template tag ``render_form``. The template used to
render such a form shall be written as:

.. code-block:: django

	{% load render_form from formsetify %}

	<django-formset endpoint="{{ request.path }}" csrf-token="{{ csrf_token }}">
	  {% render_form form field_classes=... form_classes=... fieldset_classes=... label_classes=... control_classes=... %}
	</django-formset>
"""


extra_doc_extended = """
Here we use a Django Form instance with a overridden render method suitable for the ``<django-formset>``-widget.

This allows us to use the built-in ``__str__()``-method and hence render the form using ``{{ form }}`` inside a
template. In this use case, our Form class must additionally inherit from ``formset.utils.FormMixin``.

Such a Form class can for instance be defined as:

.. code-block:: python

	from django.forms import forms, fields
	from formset.utils import FormMixin

	class CompleteForm(FormMixin, forms.Form):
	    last_name = …

An instantiated Form object then can be rendered by a template using Django's variable expansion instead of a special
templatetag:

.. code-block:: django

	<django-formset endpoint="{{ request.path }}" csrf-token="{{ csrf_token }}">
	  {{ form }}
	  ...
	</django-formset>
"""


extra_doc_horizontal = """
Here we render a Django Form instance using the template tag with different CSS classes:

.. code-block:: django

	{% render_form form "bootstrap" field_css_classes="row mb-3" label_css_classes="col-sm-3" control_css_classes="col-sm-9" %}

When using the Bootstrap framework, they align the label and the field on the same row rather
than placing them below each other.
"""


urlpatterns = [
    path('', render_suburls),
    # path('success', SuccessView.as_view(), name='form_data_valid'),
    path('complete.native', DemoFormView.as_view(
        form_class=CompleteForm,
        extra_doc=extra_doc_native,
    ), name='complete.native'),
    path('complete.extended', DemoFormView.as_view(
        form_class=CompleteForm,
        template_name='testapp/extended-form.html',
        extra_doc=extra_doc_extended,
    ), name='complete.extended'),
    path('complete.field-by-field', DemoFormView.as_view(
        form_class=CompleteForm,
        template_name='testapp/field-by-field.html',
    ), name='complete.field-by-field'),
    path('complete.horizontal', DemoFormView.as_view(
        form_class=CompleteForm,
        extra_doc=extra_doc_horizontal,
    ), name='complete.horizontal'),
    path('address', DemoFormView.as_view(
        form_class=AddressForm,
        template_name='testapp/native-form-no-buttons.html'
    ), name='address'),
    path('article', DemoFormView.as_view(
        form_class=ArticleForm,
    ), name='article'),
    path('birthdate.box', DemoFormView.as_view(
        form_class=BirthdateBoxForm,
    ), name='birthdate.box'),
    path('birthdate.calendar', DemoFormView.as_view(
        form_class=BirthdateCalendarForm,
    ), name='birthdate.calendar'),
    path('birthdate.input', DemoFormView.as_view(
        form_class=BirthdateInputForm,
    ), name='birthdate.input'),
    path('birthdate.picker', DemoFormView.as_view(
        form_class=BirthdatePickerForm,
    ), name='birthdate.picker'),
    path('moment.box', DemoFormView.as_view(
        form_class=MomentBoxForm,
    ), name='moment.box'),
    path('moment.calendar', DemoFormView.as_view(
        form_class=MomentCalendarForm,
    ), name='moment.calendar'),
    path('moment.input', DemoFormView.as_view(
        form_class=MomentInputForm,
    ), name='moment.input'),
    path('moment.picker', DemoFormView.as_view(
        form_class=MomentPickerForm,
    ), name='moment.picker'),
    path('booking.box', DemoFormView.as_view(
        form_class=BookingBoxForm,
    ), name='booking.box'),
    path('booking.calendar', DemoFormView.as_view(
        form_class=BookingCalendarForm,
    ), name='booking.calendar'),
    path('booking.dualcalendar', DemoFormView.as_view(
        form_class=BookingDualCalendarForm,
    ), name='booking.dualcalendar'),
    path('booking.picker', DemoFormView.as_view(
        form_class=BookingPickerForm,
    ), name='booking.picker'),
    path('booking.dualpicker', DemoFormView.as_view(
        form_class=BookingDualPickerForm,
    ), name='booking.dualpicker'),
    path('instructions', DemoModelFormView.as_view(
        form_class=InstructionModelForm,
        model=InstructionModel,
    ), name='instructions'),
    path('schedule.box', DemoFormView.as_view(
        form_class=ScheduleBoxForm,
    ), name='schedule.box'),
    path('schedule.calendar', DemoFormView.as_view(
        form_class=ScheduleCalendarForm,
    ), name='schedule.calendar'),
    path('schedule.dualcalendar', DemoFormView.as_view(
        form_class=ScheduleDualCalendarForm,
    ), name='schedule.dualcalendar'),
    path('schedule.picker', DemoFormView.as_view(
        form_class=SchedulePickerForm,
    ), name='schedule.picker'),
    path('schedule.dualpicker', DemoFormView.as_view(
        form_class=ScheduleDualPickerForm,
    ), name='schedule.dualpicker'),
    path('opinion', DemoFormView.as_view(
        form_class=OpinionForm,
    ), name='opinion'),
    path('pet', DemoModelFormView.as_view(
        form_class=PetModelForm,
        model=PetModel,
    ), name='pet'),
    path('price', DemoFormView.as_view(
        form_class=PriceForm,
    ), name='price'),
    path('phone', DemoFormView.as_view(
        form_class=PhoneForm,
    ), name='phone'),
    path('questionnaire', DemoFormView.as_view(
        form_class=QuestionnaireForm,
    ), name='questionnaire'),
    path('simpsons', DemoFormView.as_view(
        form_class=SimpsonsForm,
        template_name='testapp/simpsons-form.html',
    ), name='simpsons'),
    path('simplecontact', DemoFormCollectionView.as_view(
        collection_class=SimpleContactCollection,
        # initial={'person': sample_person_data},
        initial={'person': {'first_name': "Jack", 'last_name': "Lee"}, 'profession': {'company': "Awesto"}},
        extra_context={'click_actions': 'disable -> submit -> setFieldValue(profession.company, ^success_url) !~ scrollToError'},
    ), name='simplecontact'),
    path('event', EventSeriesCollectionView.as_view(), name='event'),
    path('church', DemoModelFormView.as_view(
        form_class=ChurchModelForm,
        model=ChurchModel,
    ), name='church'),
    path('checkout', DemoFormCollectionView.as_view(
        collection_class=CheckoutCollection,
        template_name='testapp/form-collection-no-buttons.html',
    ), name='checkout'),
    path('terms_of_use', DemoFormCollectionView.as_view(
        collection_class=AcceptTermsCollection,
        template_name='testapp/form-collection-no-buttons.html',
    ), name='terms_of_use'),
    path('issue', IssueCollectionView.as_view(), name='issue'),
    path('issue-many', IssueCollectionView.as_view(collection_class=EditIssueManyCollection), name='issue-many'),
    path('coffe', DemoFormCollectionView.as_view(
        collection_class=CoffeeOrderCollection,
    ), name='coffe'),
    path('cafeteria', DemoFormCollectionView.as_view(
        collection_class=CafeteriaCollection,
    ), name='cafeteria'),
    path('customer', DemoFormView.as_view(
        form_class=CustomerForm,
        initial={'billing_address.recipient': "John Doe", 'billing_address.postal_code': "12345",
                 'billing_address.city': "Springfield", 'use_billing_address': True},
    ), name='customer'),
    path('contact', DemoFormCollectionView.as_view(
        collection_class=ContactCollection,
        initial={
            'person': sample_person_data,
            'numbers': [
                {'number': {'phone_number': "+1 234 567 8900", 'label': 'home'}},
                {'number': {'phone_number': "+43 1 2345678", 'label': 'mobile'}}
            ]},
    ), name='contact'),
    path('contactlist', DemoFormCollectionView.as_view(
        collection_class=ContactCollectionList,
    ), name='contactlist'),
    path('sortablecontact', DemoFormCollectionView.as_view(
        collection_class=SortableContactCollection,
    ), name='sortablecontact'),
    path('sortablecontactlist', DemoFormCollectionView.as_view(
        collection_class=SortableContactCollectionList,
    ), name='sortablecontactlist'),
    path('intermediatecontactlist', DemoFormCollectionView.as_view(
        collection_class=IntermediateContactCollectionList,
    ), name='intermediatecontactlist'),
    path('upload', DemoFormView.as_view(
        form_class=UploadForm,
    ), name='upload'),
    path('moon', DemoFormView.as_view(
        form_class=MoonForm,
        calendar_renderer_class=MoonCalendarRenderer,
    ), name='moon'),
    path('country', DemoFormView.as_view(
        form_class=CountryForm,
    ), name='country'),
    path('counties', DemoFormView.as_view(
        form_class=CountyForm,
    ), name='counties'),
    path('state-filtered', DemoFormView.as_view(
        form_class=StateFilteredForm,
    ), name='state-filtered'),
    path('state', DemoFormView.as_view(
        form_class=StateForm,
    ), name='state'),
    path('states', DemoFormView.as_view(
        form_class=StatesForm,
    ), name='states'),
    path('wedding', DemoFormView.as_view(
        form_class=WeddingForm,
    ), name='wedding'),
    path('person', DemoModelFormView.as_view(
        form_class=ModelPersonForm,
        model=PersonModel,
        extra_context={
            'click_actions': 'disable -> submit -> reload !~ scrollToError',
        }
    ), name='person'),
    path('product', DemoModelFormView.as_view(
        form_class=ProductForm,
        model=ProductModel,
        extra_context={
            'click_actions': 'disable -> submit -> reload !~ scrollToError',
        }
    ), name='product'),
    path('person-bootstrap-renderer', DemoFormView.as_view(
        form_class=BootstrapRenderedPersonForm,
        template_name='testapp/extended-form.html',
    ), name='person-bootstrap-renderer'),
    path('person-bootstrap-params', DemoFormView.as_view(
        form_class=PersonForm,
        template_name='bootstrap/person-form.html',
    ), name='person-bootstrap-params'),
    path('poll', DemoModelFormView.as_view(
        form_class=ModelPollForm,
        model=PollModel,
    ), name='poll'),
    path('pollcollection', DemoFormCollectionView.as_view(
        collection_class=PollCollection,
    ), name='poll'),
    path('company', CompanyCollectionView.as_view(), name='company'),
    path('companies', CompaniesCollectionView.as_view(), name='company'),
    path('user-collection', DemoModelCollectionView.as_view(
        collection_class=UserCollection,
        model=User,
    ), name='user-collection'),
    path('user-extensions', DemoModelCollectionView.as_view(
        collection_class=UserExtensionCollection,
        model=User,
    ), name='user-extensions'),
    path('profile', DemoFormCollectionView.as_view(
        collection_class=ProfileCollection
    ), name='profile'),
    path('blog', DemoModelFormView.as_view(
        form_class=BlogModelForm,
        model=BlogModel,
        template_name='testapp/native-form-tiptap.html'
    ), name='blog'),
    path('advertisement', DemoFormView.as_view(
        form_class=AdvertisementForm,
        #initial={'text': initial_html},
    ), name='advertisement'),
    path('button-actions', DemoFormView.as_view(
        form_class=ButtonActionsForm,
        template_name='testapp/button-actions.html',
        extra_context={'click_actions': 'clearErrors -> disable -> spinner -> submit -> okay(1500) -> proceed !~ enable -> bummer(9999)'},
    ), name='button-actions'),
    path('gallerycollection', GalleryCollectionView.as_view(), name='gallerycollection'),
    path('galleryform', DemoModelFormView.as_view(
        form_class=GalleryImageForm,
        model=Gallery,
    ), name='galleryform'),
    path('rangeform', DemoFormView.as_view(
        form_class=RangeForm,
    ), name='range'),
    path('accordion', ComponentFormView.as_view(
        form_class=AccordionForm,
        model=AccordionForm._meta.model,
        filtered_type='accordion',
    ), name='accordion'),
    path('carousel', ComponentFormView.as_view(
        form_class=CarouselForm,
        model=CarouselForm._meta.model,
        filtered_type='carousel',
    ), name='carousel'),
    path('richtext', RenderRichtextView.as_view(), name='richtext'),
    path('captcha', DemoFormView.as_view(form_class=CaptchaForm), name='captcha'),
]
