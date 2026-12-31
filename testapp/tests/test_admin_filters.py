from unittest.mock import patch

from django.contrib import admin
from django.test import TestCase
from django.urls import reverse

from testapp.models import Company


class AdminFilterTests(TestCase):
    def test_save_returns_to_filtered_page(self):
        company = Company.objects.create(name="First", created_by="A & B")
        Company.objects.create(name="Second", created_by="A & B")
        Company.objects.create(name="Third", created_by="Other")
        changelist = reverse('admin:testapp_company_changelist')
        change = reverse('admin:testapp_company_change', args=[company.pk])
        model_admin = admin.site.get_model_admin(Company)
        with patch.object(model_admin, 'list_filter', ['created_by']), patch.object(model_admin, 'list_per_page', 1):
            response = self.client.get(changelist, {'created_by': 'A & B', 'p': 2})
            cl = response.context['cl']
            self.assertEqual(list(cl.result_list), [company])
            edit_url = f'{change}?{cl.preserved_filters}'
            self.assertContains(response, edit_url)
            self.assertContains(self.client.get(edit_url), 'django-formset')
            data = {
                'formset_data': {'company': {'name': "Edited"}, 'departments': []},
                'extra_data': {'name': '_save'},
            }
            result = self.client.post(edit_url, data, content_type='application/json')
            company.refresh_from_db()
            self.assertEqual(company.name, "Edited")
            self.assertURLEqual(result.json()['success_url'], response.wsgi_request.get_full_path())
            restored = self.client.get(result.json()['success_url']).context['cl']
            self.assertEqual(restored.paginator.count, 2)
            self.assertEqual(restored.page_num, 2)
            self.assertEqual(list(restored.result_list), [company])

    def test_preserved_filters_depend_on_destination(self):
        company = Company.objects.create(name="Example")
        change = reverse('admin:testapp_company_change', args=[company.pk])
        add = reverse('admin:testapp_company_add')
        changelist = reverse('admin:testapp_company_changelist')
        query = '?o=1&created_by=Other&_changelist_filters=created_by%3DA%26created_by%3DB'
        for action, destination in [('_continue', change), ('_addanother', add), ('_save', changelist)]:
            with self.subTest(action=action):
                data = {
                    'formset_data': {'company': {'name': company.name}, 'departments': []},
                    'extra_data': {'name': action},
                }
                result = self.client.post(change + query, data, content_type='application/json')
                expected = '?o=1&created_by=A&created_by=B' if action == '_save' else query
                self.assertURLEqual(result.json()['success_url'], destination + expected)

    def test_save_without_preserving_filters(self):
        company = Company.objects.create(name="Example")
        change = reverse('admin:testapp_company_change', args=[company.pk])
        changelist = reverse('admin:testapp_company_changelist')
        data = {
            'formset_data': {'company': {'name': company.name}, 'departments': []},
            'extra_data': {'name': '_save'},
        }
        with patch.object(admin.site.get_model_admin(Company), 'preserve_filters', False):
            result = self.client.post(change + '?_changelist_filters=p%3D2&o=1', data, content_type='application/json')
        self.assertURLEqual(result.json()['success_url'], changelist + '?o=1')
